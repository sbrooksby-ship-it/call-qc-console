# One-time spreadsheet score backfill

This manually triggered workflow backfills missing score rows without calling
Apps Script's URL Fetch service. It is restricted to December 22, 2026.
Only explicit `call_date` values matching that date are included; yearless
12/22 is interpreted as 2026, matching the dashboard. Rows with missing,
invalid or other dates are excluded, even when their weekly `date_range`
includes December 22. Preview is the default and does not write.
It relies on the existing `sb_find_missing_score_rows` Supabase function.
The existing score-row unique constraint and insert triggers remain in use.

1. Stop the Apps Script sync timer using **Agent → Supabase Sync → Stop sync
   timer** and ensure no sync is running. Keep it stopped through the backfill;
   the GitHub workflow cannot take the Apps Script lock. Concurrent dashboard
   deletions or hiding changes can race the lookup and insert, so do not make
   those changes during the backfill.
2. Add `scripts/export-score-backfill.gs` to the existing spreadsheet Apps
   Script project and run `sbExportScoreBackfill`. It uses that project's
   existing parser, baseline and blocked-agent rules, and creates a new private
   `score-backfill-private.json` in the user's Drive. The file contains score
   rows and agent names. Don't post its contents or commit it to GitHub.
3. Share that file with the service account in `GOOGLE_SERVICE_ACCOUNT_JSON`,
   as Viewer. Add its Drive file ID (the portion between `/d/` and `/view` in
   its link) to repository Actions secrets as `SCORE_BACKFILL_FILE_ID`.
   The workflow also needs the existing `GOOGLE_SERVICE_ACCOUNT_JSON`,
   `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` secrets.
4. Run **Backfill spreadsheet scores** with `preview`. Review both score-row
   and distinct-call-ID counts in the log. The comparison skips existing and
   deleted scores and preserves hidden status for new scores. A distinct call
   with one missing category is counted once even if it is already displayed.
5. After reviewing the preview, run the workflow with `apply`. It returns
   actual inserted-row counts as well as submitted counts; database triggers
   and conflicts can cause these to differ. Failures may leave partial writes:
   fix the error and rerun, since existing rows are ignored.
6. Verify the dashboard and database. Remove the private export file and the
   `SCORE_BACKFILL_FILE_ID` secret when no longer needed, then restart the
   Apps Script timer after its URL Fetch quota has reset. Starting that timer
   uses its configured 15-minute interval.

The export is a snapshot: scores added after it was created require another
export or a later Apps Script sync. This workflow does not sync coaching
feedback. It does not disclose score contents or agent names in logs.
