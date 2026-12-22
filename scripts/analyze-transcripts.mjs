import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { ANALYSIS_MODEL, PROMPT_VERSION, insightExtra } from "../lib/transcript-insights.mjs";
import { analyzeTranscript } from "../lib/transcript-processing.mjs";

const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY } = process.env;
if (!NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !GEMINI_API_KEY) {
  throw new Error("Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and GEMINI_API_KEY.");
}
const limitArg = process.argv[2] ?? "25";
if (!/^[1-9]\d*$/.test(limitArg) || Number(limitArg) > 1000) throw new Error("Provide a batch limit from 1 to 1000.");
const limit = Number(limitArg);
const supabase = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
let lastId = null;
let processed = 0;
let skipped = 0;
while (processed < limit) {
  let query = supabase.from("call_transcripts").select("id,transcript_text").order("id").limit(50);
  if (lastId != null) query = query.gt("id", lastId);
  const { data: transcripts, error } = await query;
  if (error) throw new Error(`Could not load transcripts: ${error.message}`);
  if (!transcripts.length) break;
  const ids = transcripts.map((row) => row.id);
  const { data: existing, error: existingError } = await supabase.from("call_transcript_insights")
    .select("transcript_id").in("transcript_id", ids);
  if (existingError) throw new Error(`Could not check existing analyses: ${existingError.message}`);
  const analyzed = new Set(existing.map((row) => String(row.transcript_id)));
  for (const transcript of transcripts) {
    lastId = transcript.id;
    if (analyzed.has(String(transcript.id)) || typeof transcript.transcript_text !== "string" || !transcript.transcript_text.trim()) {
      skipped += 1;
      continue;
    }
    const text = transcript.transcript_text;
    let insight;
    try {
      insight = await analyzeTranscript(text, GEMINI_API_KEY);
    } catch (error) {
      throw new Error(`Analysis failed for transcript ${transcript.id}: ${error.message}`);
    }
    const { error: saveError } = await supabase.rpc("save_transcript_insight_v2", {
      p_transcript_id: transcript.id,
      p_source_hash: createHash("md5").update(text, "utf8").digest("hex"),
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
    if (saveError) throw new Error(`Could not save transcript ${transcript.id}: ${saveError.message}`);
    processed += 1;
    console.log(`Analyzed ${processed} transcripts; skipped ${skipped}.`);
    if (processed >= limit) break;
  }
}
console.log(`Finished: analyzed ${processed}, skipped ${skipped}.`);
