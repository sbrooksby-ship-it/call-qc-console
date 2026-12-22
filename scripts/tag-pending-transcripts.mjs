import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { ANALYSIS_MODEL, PROMPT_VERSION, insightExtra } from "../lib/transcript-insights.mjs";
import { analyzeTranscript } from "../lib/transcript-processing.mjs";
import { makeDatabase } from "./sync-drive-transcripts.mjs";

const BATCH_LIMIT = 100;

export async function tagPending(database, apiKey) {
  let processed = 0;
  for (;;) {
    const rows = await database.rpc("next_transcript_backfill", { p_mode: "insights" });
    if (!Array.isArray(rows) || rows.length > 1) throw new Error("Invalid transcript tagging queue response.");
    if (!rows.length) return { processed, complete: true };
    if (processed === BATCH_LIMIT) return { processed, complete: false };
    const item = rows[0];
    if (!item || typeof item.transcript_text !== "string" || typeof item.source_hash !== "string"
      || !(typeof item.transcript_id === "string" || Number.isSafeInteger(item.transcript_id))) {
      throw new Error("Invalid transcript tagging queue item.");
    }
    const hash = createHash("md5").update(item.transcript_text, "utf8").digest("hex");
    if (hash !== item.source_hash) throw new Error("Transcript queue returned an inconsistent source hash.");
    let insight;
    for (let attempt = 0; ; attempt += 1) {
      try {
        insight = await analyzeTranscript(item.transcript_text, apiKey);
        break;
      } catch (error) {
        if (attempt === 4 || !(error instanceof Error)
          || !/^Analysis request failed \((429|5\d\d)\)/.test(error.message)) {
          const message = error instanceof Error ? error.message : "Unexpected analysis error.";
          throw new Error(`Tagging transcript ${item.transcript_id} failed: ${message}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
      }
    }
    try {
      await database.rpc("save_transcript_insight_v2", {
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
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unexpected save error.";
      throw new Error(`Could not save tagging for transcript ${item.transcript_id}: ${message}`);
    }
    processed += 1;
    if (processed % 25 === 0) console.log(`Tagged ${processed} transcripts.`);
  }
}

export async function main(env = process.env) {
  const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY } = env;
  if (!NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !GEMINI_API_KEY) {
    throw new Error("Required tagging secrets are missing.");
  }
  const result = await tagPending(makeDatabase(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY), GEMINI_API_KEY);
  console.log(result.complete
    ? `Tagging complete: ${result.processed} transcripts tagged in this run.`
    : `Tagging batch complete: ${result.processed} transcripts tagged; more remain.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error("Transcript tagging failed:", error.message);
    process.exitCode = 1;
  });
}
