# Transcript insight foundation

This is the first step toward structured call analytics. It does not expose
insights on the public dashboard or change AI chat. Existing wiki vector search
and graph links remain unchanged.

Each analysis stores a proposed intent and product, controlled sentiment and
resolution values, escalation reason, and three summary bullets. Results are
AI-generated **suggestions**, not verified facts. Intent and product are free
text for taxonomy discovery; group variants and approve a taxonomy before
relying on them for driver counts. Unknown sentiment or resolution stays
unknown, not positive or resolved. Review sample outputs for accuracy and
privacy before exposing summaries or agent-specific coaching on a public site.

## Setup

1. Back up the database and review
   `supabase/migrations/20261218203000_transcript_insights.sql` before applying
   it. It adds a separate service-role-only table, invalidation trigger, and
   source-hash-checked save function. It does not alter transcript content.
   If applied in the SQL editor, reconcile the migration history before using
   the Supabase CLI; do not apply it twice.
2. To use the dashboard buttons, also apply
   `supabase/migrations/20261218210000_transcript_backfill_queue.sql`, then
   deploy the web version with `COMPILE_WIKI_SECRET`, `GEMINI_API_KEY`,
   `NEXT_PUBLIC_SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY` configured
   server-side. Store keys and the compile secret as Cloudflare secrets.
   The queue function is executable only by `service_role`.
3. The **Sync Drive transcripts** GitHub Actions workflow tags up to 100
   pending transcripts after a successful daily sync. It uses the configured
   GitHub Actions secrets and resumes the backlog on later runs. See
   `DRIVE_TRANSCRIPT_SYNC.md` for scheduling, cost and setup details. Do not
   run other tagging jobs concurrently.

   Alternatively, enter the compile secret in the dashboard and choose **Tag transcripts**.
   Each confirmed batch processes up to 25 calls, one request at a time; the
   page must remain open. Pause waits for the current call to finish. Run more
   batches until complete. **Index transcripts** separately builds passage
   embeddings for transcript search. Both send scrubbed text to Gemini and
   may incur charges. The secret stays in page memory between batches, not
   browser storage; use **Clear secret** or reload the page to remove it. After
   an interruption or error, retry; already processed calls are skipped.

   Alternatively, in a trusted environment configure
   `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `GEMINI_API_KEY`
   securely, and run:

   ```sh
   node scripts/analyze-transcripts.mjs 25
   ```

   The optional CLI limit defaults to 25 and cannot exceed 1000 per run. Scrubbed
   transcript text is sent to Gemini. The script skips previously analyzed
   transcripts and can be rerun after an error; it stops rather than silently
   accepting invalid model output. Changes to transcript text remove its stale
   analysis, and deletions cascade. The CLI itself does not schedule a job.
4. Review suggested tags and privacy before classifying them as reviewed. Rows
   record model, prompt version, and source hash. Existing reviewed results
   are not overwritten by rerunning the job.

For coverage without transcript text:

```sql
SELECT count(*) AS eligible,
       count(i.transcript_id) AS analyzed,
       count(*) FILTER (WHERE i.transcript_id IS NULL) AS pending
FROM public.call_transcripts t
LEFT JOIN public.call_transcript_insights i ON i.transcript_id = t.id
WHERE t.transcript_text IS NOT NULL AND btrim(t.transcript_text) <> '';
```

Later phases need a reviewed tag taxonomy, hybrid search with filters, SQL
aggregates that state coverage and distinguish suggestions from verified tags,
and scheduled, versioned wiki rollups with source citations and access controls.
