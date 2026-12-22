import { getRequestContext } from "@cloudflare/next-on-pages";
import { createClient } from "@supabase/supabase-js";
import { secretsMatch } from "@/lib/server/secrets";

export const runtime = "edge";

type Environment = Partial<Record<"COMPILE_WIKI_SECRET" | "NEXT_PUBLIC_SUPABASE_URL" | "SUPABASE_SERVICE_ROLE_KEY", string>>;
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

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
  let body: { secret?: unknown; startDate?: unknown; endDate?: unknown };
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > 8192) return Response.json({ error: "Request too large." }, { status: 413, headers });
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid body");
    body = parsed as typeof body;
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400, headers });
  }
  if (typeof body.secret !== "string" || !body.secret.trim() || body.secret.length > 4096
    || !await secretsMatch(body.secret, secret)) {
    return Response.json({ error: "Invalid admin secret." }, { status: 401, headers });
  }
  const start = body.startDate === "" || body.startDate == null ? null : body.startDate;
  const end = body.endDate === "" || body.endDate == null ? null : body.endDate;
  if ((start !== null && !validDate(start)) || (end !== null && !validDate(end))
    || (typeof start === "string" && typeof end === "string" && start > end)) {
    return Response.json({ error: "Invalid date range." }, { status: 400, headers });
  }
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc("ai_insights_overview", { p_start_date: start, p_end_date: end });
  if (error || !data) {
    console.error("AI Insights query failed:", error?.code ?? "empty result");
    return Response.json({ error: "Could not load AI Insights. Check the database migration." }, { status: 502, headers });
  }
  if (!Number.isSafeInteger(data.reason_count) || data.reason_count < 0 || !Array.isArray(data.reasons)) {
    console.error("AI Insights query returned an outdated reason aggregate.");
    return Response.json({ error: "Could not load AI Insights. Apply the grouped reasons database migration." }, { status: 502, headers });
  }
  return Response.json(data, { headers });
}
