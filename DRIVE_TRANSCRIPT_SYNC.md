# Google Drive transcript sync

The `Sync Drive transcripts` GitHub Actions workflow scans two folders daily
at 08:00 UTC and can also be started manually. It imports eligible `.txt` files
into `call_transcripts`, then indexes all eligible transcripts that are missing
embeddings. After a successful sync, a separate job attempts to tag eligible
transcripts missing insights in batches of up to 500. It queues tagging-only
continuations until it reaches the end of the pending queue. GitHub schedules
and queued runs can be delayed.

Only files directly in the configured folders are scanned. Names must follow
`YYYY-MM-DDTHH_MM_SS[.sss]Z_CALLID.txt`, where CALLID is numeric. The UTC date
becomes `call_date`; agent and call type use the table defaults. Files must be
UTF-8, nonempty, no larger than 800,000 bytes or 200,000 JavaScript characters,
and must not contain NUL characters. Unsupported files are recorded as
`invalid` for review rather than imported.

An existing call ID with identical text is recorded as `matched`. If its text
differs, it is recorded as `conflict` and the existing transcript is **not**
overwritten, even when the file is a changed version previously imported by the
sync. A file renamed to a different call ID is also flagged as a conflict.
File removal from Drive does not delete anything from Supabase. Each
successful scan remembers the Drive version, so unchanged files are not
downloaded again. Changes and new files are checked on subsequent runs.

## Setup

1. Back up the database, test in staging, and apply
   `supabase/migrations/20261221210000_drive_transcript_sync.sql` after the
   three transcript-search migrations. If applied in the SQL editor, reconcile
   Supabase migration history before using the migration CLI.
2. Enable the Google Drive API, create a Google service account, and share both
   folders with that account as Viewer. Generate a JSON key and store it
   securely. Never commit the key or paste it into an issue, log, or chat.
3. In repository **Settings → Secrets and variables → Actions**, add these
   repository secrets:

   | Secret | Value |
   | --- | --- |
   | `GOOGLE_SERVICE_ACCOUNT_JSON` | Entire downloaded service-account JSON file |
   | `DRIVE_FOLDER_IDS` | Two folder IDs, separated by a comma |
   | `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
   | `SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role key |
   | `GEMINI_API_KEY` | Gemini API key |

   GitHub Actions does not inherit Cloudflare secrets. Only trusted repository
   administrators should be able to change workflows or access these secrets.
   The workflow sends approved, scrubbed transcript text to Gemini; indexing
   may incur charges. Tagging also sends scrubbed transcripts to Gemini and
   incurs additional usage for the entire backlog, with possible retries. Review
   Gemini quota and charges before starting a backlog run.
4. Commit the workflow to the default branch and enable Actions if needed.
   Start **Actions → Sync Drive transcripts → Run workflow** on `web-version`
   for an initial run. The job has a 350-minute limit and can be rerun safely:
   completed files, indexed calls, and tagged calls are skipped. A failed or
   timed-out run must be retried; automatic runs occur once daily. Each tagging
   job has a separate 120-minute limit and continues in ID order, including old
   transcripts. A continuation skips the Drive scan and resumes after the last
   attempted ID, including when some analyses failed validation. Such calls
   remain pending; failed IDs are logged and the run fails visibly. After a
   complete pass, the next daily or manual run retries them from the start.
   API, permission, and timeout errors stop the chain; rerun the workflow to
   resume. Saved tags are skipped, including on a restart. Actions must permit
   the job's `actions: write` token to dispatch continuations. Cancel any
   queued continuation as well as an active run to stop the backlog. Do not
   run the dashboard tagging button or another tagging script concurrently.

## Monitoring and review

Check the workflow run's result and aggregate counts in Actions. Logs are
visible according to repository Actions access; this public repository's logs
may be public. The workflow must never log transcript contents or credentials.
The first run can take substantial time and generate Gemini usage.

In the Supabase SQL editor, review outstanding files:

```sql
SELECT status, count(*) FROM public.drive_transcript_files
GROUP BY status ORDER BY status;

SELECT drive_file_id, filename, call_id, status, detail, checked_at
FROM public.drive_transcript_files
WHERE status IN ('conflict', 'invalid')
ORDER BY checked_at DESC;
```

These are current per-file states, not a history of all runs. Review conflicts
and resolve them manually; the sync never decides which version is correct.
After resolving a conflict or fixing an invalid file, changing its Drive
version makes it eligible for another check. If only the Supabase copy was
changed, remove that file's tracking row to recheck it on the next run. For a
renamed file, also resolve its old `drive_file_id` association in
`call_transcripts`; otherwise the sync will flag it again:

```sql
DELETE FROM public.drive_transcript_files
WHERE drive_file_id = 'REPLACE_WITH_FILE_ID';
```

This deletes only the tracking record, not the transcript or Drive file.
Use the coverage query in `TRANSCRIPT_SEARCH.md` to check indexing. A successful
job means the two folder scans completed and the indexing queue was empty at
that time, not that conflicts or invalid files were resolved. Keep an eye on
failed Actions runs, Gemini quota, and review counts. The separate tagging job
reports whether its pass reached the end or another batch was queued; use the
query in `TRANSCRIPT_INSIGHTS.md` for counts. Suggested tags require review.
