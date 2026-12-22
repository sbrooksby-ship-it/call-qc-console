import { getRequestContext } from "@cloudflare/next-on-pages";
import { createClient } from "@supabase/supabase-js";
import { groupInsightReasons, groupInsightTopics } from "@/lib/insight-topics";
import { secretsMatch } from "@/lib/server/secrets";

export const runtime = "edge";

type Environment = Partial<Record<"COMPILE_WIKI_SECRET" | "NEXT_PUBLIC_SUPABASE_URL" | "SUPABASE_SERVICE_ROLE_KEY", string>>;
type Count = { label: string; count: number };
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const metrics = ["topics", "reasons", "sentiments", "satisfaction", "outcomes", "cancellation", "followups", "escalations"] as const;
type Metric = typeof metrics[number];

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function POST(request: Request): Promise<Response> {
  let env: Environment = {};
  try {
    env = getRequestContext().env as Environment;
  } catch {
    // Local development does not provide a Cloudflare request context.
  }
  const secret = env.COMPILE_WIKI_SECRET || process.env.COMPILE_WIKI_SECRET;
  const url = env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !url || !key) return Response.json({ error: "AI Insights is not configured." }, { status: 500, headers });
  if (Number(request.headers.get("content-length") ?? 0) > 8192) {
    return Response.json({ error: "Request too large." }, { status: 413, headers });
  }
  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > 8192) return Response.json({ error: "Request too large." }, { status: 413, headers });
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid body");
    body = parsed as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400, headers });
  }
  if (typeof body.secret !== "string" || !body.secret.trim() || body.secret.length > 4096
    || !await secretsMatch(body.secret, secret)) {
    return Response.json({ error: "Invalid admin secret." }, { status: 401, headers });
  }
  const start = body.startDate === "" || body.startDate == null ? null : body.startDate;
  const end = body.endDate === "" || body.endDate == null ? null : body.endDate;
  const offset = body.offset ?? 0;
  const transcriptId = body.transcriptId ?? null;
  if ((start !== null && !validDate(start)) || (end !== null && !validDate(end))
    || (typeof start === "string" && typeof end === "string" && start > end)
    || typeof body.metric !== "string" || !metrics.includes(body.metric as Metric)
    || typeof body.category !== "string" || !body.category || body.category.length > 500
    || (body.detail != null && (typeof body.detail !== "string" || body.detail.length > 200 || body.metric !== "topics"))
    || typeof offset !== "number" || !Number.isInteger(offset) || offset < 0 || offset > 2147483647
    || (transcriptId !== null && (typeof transcriptId !== "string" || !/^[1-9]\d{0,18}$/.test(transcriptId)
      || BigInt(transcriptId) > 9223372036854775807n))) {
    return Response.json({ error: "Invalid drill-down parameters." }, { status: 400, headers });
  }

  const metric = body.metric as Metric;
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: overview, error: overviewError } = await supabase.rpc("ai_insights_overview", { p_start_date: start, p_end_date: end });
  const counts: unknown = overview?.[metric];
  if (overviewError || !Array.isArray(counts)
    || !counts.every((item: unknown) => item && typeof item === "object"
      && typeof (item as Count).label === "string" && Number.isSafeInteger((item as Count).count))) {
    console.error("AI Insights drill-down overview failed:", overviewError?.code ?? "invalid result");
    return Response.json({ error: "Could not load matching categories." }, { status: 502, headers });
  }
  let values: string[];
  if (metric === "topics" || metric === "reasons") {
    const groups = metric === "topics" ? groupInsightTopics(counts) : groupInsightReasons(counts);
    const group = groups.find((item) => item.key === body.category);
    values = group?.members.filter((item) => body.detail == null || item.detail === body.detail).map((item) => item.label) ?? [];
  } else {
    values = counts.some((item: Count) => item.label === body.category) ? [body.category] : [];
  }
  if (!values.length) return Response.json({ error: "This category is no longer available. Reload insights and try again." }, { status: 404, headers });

  const { data, error } = await supabase.rpc("ai_insights_transcripts", {
    p_start_date: start, p_end_date: end, p_metric: metric, p_values: values,
    p_offset: offset, p_transcript_id: transcriptId,
  });
  if (error || !data || !Array.isArray(data.items) || !Number.isSafeInteger(data.total)) {
    console.error("AI Insights transcript query failed:", error?.code ?? "invalid result");
    return Response.json({ error: "Could not load transcripts. Check the drill-down database migration." }, { status: 502, headers });
  }
  if (transcriptId !== null && data.items.length === 0) {
    return Response.json({ error: "Transcript not found in this category and date range." }, { status: 404, headers });
  }
  return Response.json(data, { headers });
}
