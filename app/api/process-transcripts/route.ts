import { getRequestContext } from "@cloudflare/next-on-pages";
import { createClient } from "@supabase/supabase-js";
import { secretsMatch } from "@/lib/server/secrets";
import { ANALYSIS_MODEL, PROMPT_VERSION, insightExtra } from "@/lib/transcript-insights.mjs";
import { analyzeTranscript, embedTranscript } from "@/lib/transcript-processing.mjs";

export const runtime = "edge";

type Environment = Partial<Record<
  "COMPILE_WIKI_SECRET" | "GEMINI_API_KEY" | "NEXT_PUBLIC_SUPABASE_URL" | "SUPABASE_SERVICE_ROLE_KEY",
  string
>>;

function failure(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request): Promise<Response> {
  let env: Environment = {};
  try {
    env = getRequestContext().env as Environment;
  } catch {
    // Cloudflare request context is unavailable during local development.
  }
  const secret = env.COMPILE_WIKI_SECRET || process.env.COMPILE_WIKI_SECRET;
  const apiKey = env.GEMINI_API_KEY || process.env.GEMINI_API_KEY;
  const url = env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !apiKey || !url || !key) return failure("Transcript processing is not configured on the server.", 500);

  if (Number(request.headers.get("content-length") ?? 0) > 8192) return failure("Request too large.", 413);
  let body: { secret?: unknown; mode?: unknown };
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 8192) return failure("Request too large.", 413);
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return failure("Invalid request.", 400);
    body = parsed as { secret?: unknown; mode?: unknown };
  } catch {
    return failure("Invalid request.", 400);
  }
  if (typeof body.secret !== "string" || !body.secret.trim() || body.secret.length > 4096
    || !await secretsMatch(body.secret, secret)) return failure("Invalid admin secret.", 401);
  if (body.mode !== "insights" && body.mode !== "embeddings") return failure("Invalid processing mode.", 400);

  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc("next_transcript_backfill", { p_mode: body.mode });
  if (error) {
    console.error("Transcript queue lookup failed:", error.code);
    return failure("Cannot load transcript queue. Check that the backfill migration was applied.", 502);
  }
  const item = data?.[0] as { transcript_id: number; transcript_text: string; source_hash: string } | undefined;
  if (!item) return Response.json({ done: true }, { headers: { "Cache-Control": "no-store" } });

  try {
    if (body.mode === "insights") {
      const insight = await analyzeTranscript(item.transcript_text, apiKey, request.signal);
      const { error: saveError } = await supabase.rpc("save_transcript_insight_v2", {
        p_transcript_id: item.transcript_id,
        p_source_hash: item.source_hash,
        p_prompt_version: PROMPT_VERSION,
        p_model: ANALYSIS_MODEL,
        p_intent: insight.intent,
        p_sentiment: insight.sentiment,
        p_resolution_status: insight.resolution_status,
        p_product: insight.product,
        p_escalation_reason: insight.escalation_reason,
        p_summary: insight.summary,
        p_extra: insightExtra(insight),
      });
      if (saveError) {
        console.error("Transcript insight save failed:", saveError.code);
        return failure("Could not save the insight. The transcript may have changed; retry.", 502);
      }
    } else {
      const chunks = await embedTranscript(item.transcript_text, apiKey, request.signal);
      const { error: saveError } = await supabase.rpc("replace_transcript_chunks", {
        p_transcript_id: item.transcript_id,
        p_source_hash: item.source_hash,
        p_chunks: chunks,
      });
      if (saveError) {
        console.error("Transcript embedding save failed:", saveError.code);
        return failure("Could not save embeddings. The transcript may have changed; retry.", 502);
      }
    }
  } catch (processingError) {
    const message = processingError instanceof Error ? processingError.message : "Transcript processing failed.";
    return failure(`Transcript ${item.transcript_id}: ${message}`, 502);
  }
  return Response.json({ done: false, processed: 1 }, { headers: { "Cache-Control": "no-store" } });
}
