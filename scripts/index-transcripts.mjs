import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { embedTranscript } from "../lib/transcript-processing.mjs";

const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY } = process.env;
if (!NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !GEMINI_API_KEY) {
  throw new Error("Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and GEMINI_API_KEY.");
}
const supabase = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
let lastId = null;
let processed = 0;
let skipped = 0;
for (;;) {
  let query = supabase.from("call_transcripts").select("id,transcript_text").order("id").limit(50);
  if (lastId != null) query = query.gt("id", lastId);
  const { data: transcripts, error } = await query;
  if (error) throw new Error(`Could not load transcripts: ${error.message}`);
  if (!transcripts.length) break;
  for (const transcript of transcripts) {
    lastId = transcript.id;
    const text = transcript.transcript_text;
    if (typeof text !== "string" || !text.trim()) {
      skipped += 1;
      continue;
    }
    const { count, error: countError } = await supabase.from("call_transcript_chunks")
      .select("transcript_id", { count: "exact", head: true }).eq("transcript_id", transcript.id);
    if (countError) throw new Error(`Could not check transcript index: ${countError.message}`);
    if (count) {
      skipped += 1;
      continue;
    }
    const embeddings = await embedTranscript(text, GEMINI_API_KEY);
    const sourceHash = createHash("md5").update(text, "utf8").digest("hex");
    const { error: saveError } = await supabase.rpc("replace_transcript_chunks", {
      p_transcript_id: transcript.id, p_source_hash: sourceHash, p_chunks: embeddings,
    });
    if (saveError) throw new Error(`Could not index transcript ${transcript.id}: ${saveError.message}`);
    processed += 1;
    console.log(`Indexed ${processed} transcripts; skipped ${skipped}.`);
  }
}
console.log(`Finished: indexed ${processed}, skipped ${skipped}.`);
