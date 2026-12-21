# Transcript search deployment

The web chat searches wiki vectors, one-hop wiki links, and indexed transcript
passages. It also looks up an exact numeric call ID when supplied. Search results
are samples, not a basis for corpus-wide counts or claims that something never
occurred. Review answers and cited sources.

For call coaching, the chat also loads the call's rubric criteria and scores.
Written coaching feedback is not used. Direct transcripts longer than 24,000
characters and large scorecards are truncated and identified as incomplete.
The assistant should cite the call and relevant criteria; its suggestions are
not verified facts. Rankings use a separate database query, not search samples,
and default to the dashboard's selected start and end dates unless the user
specifies another period. They follow the dashboard's scored-row aggregation:
more than five rows, total points out of 180, and the same effective-date and
call-ID deduplication rules. Results are limited to ten, with ties ordered by
date, agent and call ID. Other dashboard filters are not applied.

## Before deployment

- The chat endpoint is public and uses a server-side service-role key. Anyone
  who can reach it can request information from the searchable data and consume
  Gemini quota. Confirm all indexed content is suitable for public disclosure,
  and configure appropriate Cloudflare rate limits and monitoring.
- Confirm use of Gemini for the scrubbed transcripts is approved and review
  expected embedding and generation costs. Do not put keys in source control,
  shell history, screenshots, or chat messages.
- Test against a staging database and back it up before production. Existing
  wiki embeddings must have been generated with the same Gemini embedding
  model and dimensionality as query embeddings; dimension alone does not
  prove compatibility. Re-embed the wiki only after verifying the model and
  accepting the cost.

## Migration and backfill

1. Apply `supabase/migrations/20261218190000_transcript_search.sql` through the
   Supabase migration workflow or SQL editor. It creates a separate passage
   table and functions; it does not overwrite the existing transcript JSON
   embedding column. Access to the passage table and search functions is
   restricted to `service_role`. Updates to transcript text invalidate its
   passages, and deletion cascades.
   Apply `supabase/migrations/20261222000000_chat_call_rankings.sql` before
   deploying chat ranking changes. It adds a service-role-only ranking function
   and does not modify existing call scores.
2. To index from the dashboard, apply
   `supabase/migrations/20261218210000_transcript_backfill_queue.sql` after the
   transcript-insights migration. Deploy the web version, enter the compile
   secret and use **Index transcripts**. Each confirmed batch handles at most
   25 calls while the page remains open; repeat until complete. Processing
   sends text to Gemini and can incur charges.

   Alternatively, in a trusted environment with dependencies installed, securely configure
   `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and
   `GEMINI_API_KEY`, then run:

   ```sh
   node scripts/index-transcripts.mjs
   ```

   This sends scrubbed transcript passages to Gemini to create embeddings.
   The script processes missing passages and can be rerun after an error.
   It does not automatically retry rate-limit or API errors. Run it regularly
   to index newly added or changed transcripts; changed transcripts are not
   searchable until they are reindexed. Avoid running multiple copies at once.
3. Verify coverage, without selecting transcript content:

   ```sql
   SELECT count(*) FILTER (WHERE c.transcript_id IS NULL) AS missing,
          count(*) AS nonempty_transcripts
   FROM public.call_transcripts t
   LEFT JOIN (SELECT DISTINCT transcript_id FROM public.call_transcript_chunks) c
     ON c.transcript_id = t.id
   WHERE t.transcript_text IS NOT NULL AND btrim(t.transcript_text) <> '';
   ```

4. Configure the web deployment's server-side `GEMINI_API_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY`, and `NEXT_PUBLIC_SUPABASE_URL`. The migration
   must be applied before deploying the web branch. Until backfill completes,
   semantic transcript search covers only indexed passages. Test a known call ID,
   a topic absent from the wiki but present in a transcript, linked wiki retrieval,
   and an unanswerable question. Confirm citations and no sensitive content
   appears in logs.

If the migration was applied manually in the SQL editor, it may not be recorded
in Supabase's migration history. Reconcile the history before running migrations
through the CLI; do not apply the same SQL a second time.

The database migration and backfill do not configure a scheduler or deploy
Cloudflare. Do not send credentials or raw transcripts in chat.
