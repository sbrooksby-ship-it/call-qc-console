import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { splitTranscript } from "../lib/transcript-chunks.mjs";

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
    const chunks = splitTranscript(text);
    const embeddings = [];
    for (let offset = 0; offset < chunks.length; offset += 10) {
      const batch = chunks.slice(offset, offset + 10);
      const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
        body: JSON.stringify({
          requests: batch.map((content) => ({
            model: "models/gemini-embedding-001",
            content: { parts: [{ text: content }] },
            outputDimensionality: 768,
          })),
        }),
      });
      if (!response.ok) throw new Error(`Embedding request failed (${response.status}); rerun to resume.`);
      const result = await response.json();
      if (!Array.isArray(result.embeddings) || result.embeddings.length !== batch.length) {
        throw new Error("Embedding service returned an unexpected batch size.");
      }
      for (let index = 0; index < batch.length; index += 1) {
        const values = result.embeddings[index]?.values;
        if (!Array.isArray(values) || values.length !== 768 || values.some((value) => !Number.isFinite(value))) {
          throw new Error("Embedding service returned an invalid vector.");
        }
        embeddings.push({ content: batch[index], embedding: values });
      }
    }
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
