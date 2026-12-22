# Transcript insight foundation

This is the first step toward structured call analytics. It does not expose
insights on the public dashboard or change AI chat. Existing wiki vector search
and graph links remain unchanged.

Each new analysis stores a proposed intent and product, controlled sentiment and
resolution values, escalation reason, three summary bullets, AI-estimated
satisfaction, expressed cancellation intent, dissatisfaction reason,
competitor mentions, and follow-up and escalation requests. Results are
AI-generated **suggestions**, not verified facts. Intent and product are free
text for taxonomy discovery; group variants and approve a taxonomy before
relying on them for driver counts. Unknown sentiment or resolution stays
unknown, not positive or resolved. Review sample outputs for accuracy and
privacy before exposing summaries or agent-specific coaching on a public site.
Estimated satisfaction is not survey CSAT, and expressed cancellation intent is
not a churn prediction. Older tags are not reprocessed and do not have the new
fields; the dashboard labels them as not analyzed for those fields.

## Setup

1. Back up the database and review
   `supabase/migrations/20261218203000_transcript_insights.sql` before applying
   it. It adds a separate service-role-only table, invalidation trigger, and
   source-hash-checked save function. It does not alter transcript content.
   If applied in the SQL editor, reconcile the migration history before using
   the Supabase CLI; do not apply it twice.
2. Before deploying the new tagging code, back up and apply
   `supabase/migrations/20261222160000_ai_insights_dashboard.sql`. It adds
   nullable fields, a versioned save function and a service-role-only aggregate
   function without rewriting existing tags. Applying it before deploying is
   safe for the existing tagging job. Reconcile manually applied migrations
   with Supabase migration history before using the migration CLI.
3. To use the dashboard buttons, also apply
   `supabase/migrations/20261218210000_transcript_backfill_queue.sql`, then
   deploy the web version with `COMPILE_WIKI_SECRET`, `GEMINI_API_KEY`,
   `NEXT_PUBLIC_SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY` configured
   server-side. Store keys and the compile secret as Cloudflare secrets.
   The queue function is executable only by `service_role`.
4. The **Sync Drive transcripts** GitHub Actions workflow tags pending
   transcripts after a successful daily sync, automatically continuing in
   batches of up to 500 until it reaches the end of the queue. It uses the configured
   GitHub Actions secrets. See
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
   transcripts and can be rerun after an error. If the analysis is invalid,
   analysis retries up to twice with additional instructions; retries send the
   transcript again and may incur extra charges. It stops
   rather than silently accepting invalid model output. Changes to transcript
   text remove its stale analysis, and deletions cascade. The CLI itself does
   not schedule a job.

   Missing or blank dissatisfaction reasons are treated as not provided; this
   does not mean the customer was satisfied. Overlong reasons
   are retried with instructions to shorten them, without truncating them.
   Validation logs describe the error category, not the model's field values.
5. Review suggested tags and privacy before classifying them as reviewed. Rows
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

The AI Insights tab is protected by the existing compile/admin secret, checked
on the server before any data is returned. Anyone with that secret can also use
the app's other administrative operations. Drill-down exposes full transcript
text to anyone with that secret, which can include sensitive customer data.
Configure Cloudflare rate limits for `/api/ai-insights` and
`/api/ai-insights/transcripts`, protect the secret, and prefer individual
authentication for larger deployments. The page uses transcript call dates,
which may be missing; date filters exclude undated calls. Ingested Drive
transcripts may have unknown agent names, so agent breakdowns are not shown.
Dates and counts are scoped to eligible nonempty transcripts; older tags
without expanded fields are included in coverage but shown as not analyzed in
those field breakdowns. No hold time, queue time, actual CSAT, or churn
prediction is calculated.

On the agent dashboard, call IDs in **Individual Calls** and the agent-level
**Meter bank** open the corresponding transcript. Lookup uses an exact call ID
after removing the score record's optional `(Sales)` or `(Care)` suffix; it
does not infer or update the transcript's agent. Missing transcripts are
reported explicitly. **Anyone who can access the dashboard can view full
transcripts for visible scored calls, without an admin secret.** Transcripts
may contain sensitive customer information; restrict access to the site if
public access is not intended. The endpoint verifies that the agent and call
ID belong to a visible score using the anonymous Supabase role, then reads the
matching transcript using the service role. Configure Cloudflare rate limits
for `/api/call-transcript`. AI Insights continues to require the admin secret.

**AIM Insights** uses the dashboard's visible score records independently of
the dashboard's active filters. It defaults to the current month in the
viewer’s local time, offers any month, Monday–Sunday weeks clipped to that
month, and All/Sales/Care filters. The top-call list ranks individual calls;
section rankings average each agent's section score per qualifying call, using
the same section maximums and more-than-five-scored-items rule as the dashboard.
Counts below five are marked low sample. Calls open their transcripts without
the admin secret, subject to the same visible-score check described above.
Agent links open the dashboard for the selected date range; the dashboard
shows both call types.

AIM's executive leaderboard includes daily scored-call and leading-agent
section-score sparklines, plus a top-call score gauge. Call-volume change
compares the selected range with the immediately preceding, equally long
range using the same call-type filter; no percentage is shown when the prior
range has no scored calls. **Min 5 calls** is off by default and filters agents
by their qualifying section-call count before selecting the top five. It does
not filter the overall-call leaderboard. **Team Avg** is weighted by scored
calls across all matching agents, not just the leaders, and is unaffected by
the minimum-call toggle. The scoring info tooltip explains these rules.

For agent coaching questions without a call ID, the AI assistant can summarize
the agent's visible scorecards for the current UTC month, or a requested date
range. It uses the dashboard's call eligibility and deduplication rules and
reports criterion averages and their sample sizes. Ambiguous agent names
require clarification; score averages indicate coaching opportunities, not
proof of a specific behavior. Transcript search results are limited samples
and cannot establish the most common cancellation reasons.

The Top call topics card combines account, subscription, and membership
cancellation labels (including "cancelation") into an
**Account & subscription cancellation** group. Where present, its dropdown
shows counts for distinct additional topics such as refund requests, not a
list of repetitive original labels; stored tags are unchanged.
Order cancellations and account or subscription pauses and holds remain separate
from account cancellations. Requested order or shipment delays, suspended orders,
and orders placed on hold are grouped with account and subscription pauses. Restarts,
reactivations, and reinstatements share a reactivation group; accompanying
order placement appears as a subcategory. Product orders and reorders are grouped
with order placement; shipping address updates and address changes are grouped
together. One-time orders and replacements are shown as subcategories of order
placement and missing delivery respectively. Percentages use the top 15 displayed groups, and
subcategory percentages use their parent group's count.

Obvious duplicate topic labels and common dissatisfaction reasons are combined
for display, including medical advice in health or medical reasons. Reason
groups do not list individual wording variations.
Reason grouping is rule-based and suggestions must still be reviewed. Calls
with multiple recognized reasons count in each matching group; reason
percentages use the number of calls with a recorded reason, so percentages can
sum to more than 100%. Unrecognized labels remain separate and saved tags are
not modified.

Category labels open a paginated list of matching tagged calls, and topic
subcategories can be opened separately. Select a call to view its full
transcript. The list uses the date range last applied to AI Insights, not
unapplied edits in the date fields. Grouped labels use the same source-label
membership as the dashboard; unknown and not-analyzed values remain distinct.
The list and transcript text are loaded on demand, are not cached, and are
restricted to the same server-verified admin secret as the dashboard.
Counts can change if tags or transcripts change after loading the overview.

Before deploying drill-down, back up and apply
`supabase/migrations/20261222220000_insight_transcript_drilldown.sql`. The
function is executable only by `service_role`; it does not change stored
transcripts or tags. Reconcile manually applied migrations with Supabase
migration history before using the migration CLI.

Before deploying the grouped reasons UI, back up and apply
`supabase/migrations/20261222210000_grouped_insight_reasons.sql`. It returns
all reason counts before grouping and adds the count of calls with a recorded
reason; date filters and service-role-only access are unchanged. Reconcile
manually applied migrations with Supabase migration history before using the
migration CLI.

Before deploying this grouping UI, back up and apply
`supabase/migrations/20261222190000_grouped_insight_topics.sql`. This returns all
topic counts so grouping happens before the top-15 cutoff; otherwise totals
could omit less-common cancellation labels. It preserves the other aggregates,
date filtering, and service-role-only access. Reconcile manually applied
migrations with Supabase migration history before using the migration CLI.

The Cloudflare Pages adapter is pinned to `@cloudflare/next-on-pages@1.13.15`
with a committed npm lockfile. Version `1.13.16` declares a Next.js peer range
that excludes this app's Next.js 14.2 release and prevents dependency installation.
Keep the pin until the adapter and Next.js are upgraded together. The Vercel
CLI is a direct dependency so the Pages build's nested npm install does not
remove the CLI or its native executable during a production build.

Later phases need a reviewed tag taxonomy, hybrid search with filters, SQL
aggregates that state coverage and distinguish suggestions from verified tags,
and scheduled, versioned wiki rollups with source citations and access controls.
