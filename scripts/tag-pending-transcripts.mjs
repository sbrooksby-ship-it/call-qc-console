import { createHash } from "node:crypto";
import { appendFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { ANALYSIS_MODEL, PROMPT_VERSION, InsightValidationError, insightExtra } from "../lib/transcript-insights.mjs";
import { analyzeTranscript } from "../lib/transcript-processing.mjs";
import { makeDatabase } from "./sync-drive-transcripts.mjs";

const BATCH_LIMIT = 500;

export async function tagPending(database, apiKey, startAfter = null) {
  let processed = 0;
  let failed = 0;
  let afterId = startAfter;
  for (;;) {
    const rows = await database.nextPendingTag(afterId);
    if (!Array.isArray(rows) || rows.length > 1) throw new Error("Invalid transcript tagging queue response.");
    if (!rows.length) return { processed, failed, complete: failed === 0, hasMore: false, afterId };
    const item = rows[0];
    if (!item || typeof item.transcript_text !== "string"
      || !(typeof item.id === "string" && /^\d+$/.test(item.id) || Number.isSafeInteger(item.id) && item.id >= 0)) {
      throw new Error("Invalid transcript tagging queue item.");
    }
    if (afterId !== null && BigInt(item.id) <= BigInt(afterId)) throw new Error("Transcript tagging queue is not ordered.");
    if (!item.transcript_text.trim()) {
      afterId = item.id;
      continue;
    }
    if (processed + failed === BATCH_LIMIT) return { processed, failed, complete: false, hasMore: true, afterId };
    afterId = item.id;
    const hash = createHash("md5").update(item.transcript_text, "utf8").digest("hex");
    let insight;
    for (let attempt = 0; ; attempt += 1) {
      try {
        insight = await analyzeTranscript(item.transcript_text, apiKey);
        break;
      } catch (error) {
        if (error instanceof InsightValidationError) {
          failed += 1;
          console.error(`Tagging transcript ${item.id} failed validation: ${error.message}`);
          break;
        }
        if (attempt === 4 || !(error instanceof Error)
          || !/^Analysis request failed \((429|5\d\d)\)/.test(error.message)) {
          const message = error instanceof Error ? error.message : "Unexpected analysis error.";
          throw new Error(`Tagging transcript ${item.id} failed: ${message}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
      }
    }
    if (!insight) continue;
    try {
      await database.rpc("save_transcript_insight_v2", {
        p_transcript_id: item.id,
        p_source_hash: hash,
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
      throw new Error(`Could not save tagging for transcript ${item.id}: ${message}`);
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
  const startAfter = env.TAG_AFTER_ID || null;
  if (startAfter !== null && (!/^\d{1,19}$/.test(startAfter) || BigInt(startAfter) > 9223372036854775807n)) {
    throw new Error("Invalid tagging continuation cursor.");
  }
  const priorFailed = env.TAG_PRIOR_FAILED || "0";
  if (!/^\d{1,15}$/.test(priorFailed)) throw new Error("Invalid tagging failure count.");
  const result = await tagPending(makeDatabase(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY), GEMINI_API_KEY, startAfter);
  const totalFailed = Number(priorFailed) + result.failed;
  if (env.GITHUB_OUTPUT) {
    await appendFile(env.GITHUB_OUTPUT, `has_more=${result.hasMore}\nafter_id=${result.afterId ?? ""}\nfailed_so_far=${totalFailed}\n`);
  }
  if (result.failed || (!result.hasMore && totalFailed > 0)) {
    throw new Error(`${result.processed} transcripts tagged; ${result.failed} failed validation in this batch; ${totalFailed} failed in this pass and remain pending.${result.hasMore ? " Continuing with later transcripts." : ""}`);
  }
  console.log(result.complete
    ? `Tagging complete: ${result.processed} transcripts tagged in this run.`
    : `Tagging batch complete: ${result.processed} transcripts tagged; continuing with later transcripts.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error("Transcript tagging failed:", error.message);
    process.exitCode = 1;
  });
}
