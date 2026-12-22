import { getRequestContext } from "@cloudflare/next-on-pages";
import { createClient } from "@supabase/supabase-js";
import { stripCallTypeSuffix } from "@/lib/dashboard-dates";

export const runtime = "edge";

type Environment = Partial<Record<"NEXT_PUBLIC_SUPABASE_URL" | "NEXT_PUBLIC_SUPABASE_ANON_KEY" | "SUPABASE_SERVICE_ROLE_KEY", string>>;
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export async function POST(request: Request): Promise<Response> {
  let env: Environment = {};
  try {
    env = getRequestContext().env as Environment;
  } catch {
    // Local development does not provide a Cloudflare request context.
  }
  const url = env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || !anonKey) return Response.json({ error: "Transcript access is not configured." }, { status: 500, headers });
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
  if (typeof body.callId !== "string" || !body.callId.trim() || body.callId.length > 200
    || /[\u0000-\u001f\u007f]/.test(body.callId)
    || typeof body.agent !== "string" || !body.agent.trim() || body.agent.length > 200
    || /[\u0000-\u001f\u007f]/.test(body.agent)) {
    return Response.json({ error: "Invalid call or agent." }, { status: 400, headers });
  }
  const scoreCallId = body.callId.trim();
  const callId = stripCallTypeSuffix(scoreCallId).trim();
  if (!callId) return Response.json({ error: "Invalid call ID." }, { status: 400, headers });
  const scores = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: matchingScores, error: scoresError } = await scores.from("call_scores")
    .select("id").eq("dashboard_hidden", false).eq("call_id", scoreCallId).eq("agent_name", body.agent.trim()).limit(1);
  if (scoresError || !matchingScores) {
    console.error("Call score lookup failed:", scoresError?.code ?? "empty result");
    return Response.json({ error: "Could not verify the scored call." }, { status: 502, headers });
  }
  if (!matchingScores.length) return Response.json({ error: "No visible scored call found for this agent and call ID." }, { status: 404, headers });
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.from("call_transcripts")
    .select("call_id,call_date,transcript_text").eq("call_id", callId).limit(2);
  if (error || !data) {
    console.error("Call transcript lookup failed:", error?.code ?? "empty result");
    return Response.json({ error: "Could not load the transcript." }, { status: 502, headers });
  }
  if (data.length > 1) {
    console.error("Call transcript lookup returned duplicate call IDs.");
    return Response.json({ error: "Multiple transcripts match this call ID; contact an administrator." }, { status: 409, headers });
  }
  const transcript = data[0];
  if (!transcript || typeof transcript.transcript_text !== "string" || !transcript.transcript_text.trim()) {
    return Response.json({ error: "No transcript found for this call ID." }, { status: 404, headers });
  }
  return Response.json(transcript, { headers });
}
