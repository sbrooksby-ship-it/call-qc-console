import { pathToFileURL } from "node:url";
import { makeGoogleClient } from "./sync-drive-transcripts.mjs";

const LOOKUP_BATCH_SIZE = 500;
const WRITE_BATCH_SIZE = 200;
const MAX_FILE_BYTES = 50_000_000;
const fields = ["date_range", "agent_name", "call_id", "category", "criteria", "call_date", "call_type", "score"];

export function isDecember22Call(record) {
  const date = record.call_date?.trim() || "";
  return date === "2026-12-22" || /^12[/-]22(?:[/-](?:26|2026))?$/.test(date);
}

export function validateExport(exported) {
  if (!exported || exported.version !== 1 || exported.source !== "sbExportScoreBackfill" ||
      typeof exported.created_at !== "string" || !Array.isArray(exported.records)) {
    throw new Error("Invalid score export.");
  }
  for (const record of exported.records) {
    if (!record || typeof record !== "object" || Array.isArray(record) ||
        Object.keys(record).some(key => !fields.includes(key)) ||
        !["date_range", "agent_name", "call_id", "category", "criteria"].every(
          key => typeof record[key] === "string" && record[key].trim().length > 0
        ) ||
        !["call_date", "call_type"].every(key => record[key] === null || typeof record[key] === "string") ||
        typeof record.score !== "number" || !Number.isFinite(record.score) ||
        record.score < 1 || record.score > 5) {
      throw new Error("Score export contains an invalid row.");
    }
  }
  return exported.records;
}

export async function backfill(records, database, mode) {
  if (!["preview", "apply"].includes(mode)) throw new Error("Invalid backfill mode.");
  const allRecords = records;
  records = allRecords.filter(isDecember22Call);
  const missingCalls = new Set();
  const counts = {
    scanned: records.length, excluded: allRecords.length - records.length,
    withoutCallDate: allRecords.filter(record => !record.call_date?.trim()).length,
    eligible: 0, missingCalls: 0, submitted: 0, inserted: 0,
  };
  for (let offset = 0; offset < records.length; offset += LOOKUP_BATCH_SIZE) {
    const batch = records.slice(offset, offset + LOOKUP_BATCH_SIZE);
    const keys = batch.map((record, input_index) => ({
      input_index, date_range: record.date_range, agent_name: record.agent_name,
      call_id: record.call_id, category: record.category,
    }));
    const result = await database.lookup(keys);
    if (!Array.isArray(result)) throw new Error("Invalid missing-score lookup response.");
    const seen = new Set();
    const pending = result.map(item => {
      if (!item || !Number.isInteger(item.input_index) || item.input_index < 0 ||
          item.input_index >= batch.length || seen.has(item.input_index) || typeof item.hidden !== "boolean") {
        throw new Error("Invalid missing-score lookup response.");
      }
      seen.add(item.input_index);
      return { ...batch[item.input_index], dashboard_hidden: item.hidden };
    });
    counts.eligible += pending.length;
    for (const record of pending) missingCalls.add(record.call_id.trim().toLowerCase());
    if (mode === "apply") {
      for (let i = 0; i < pending.length; i += WRITE_BATCH_SIZE) {
        const part = pending.slice(i, i + WRITE_BATCH_SIZE);
        const inserted = await database.insert(part);
        if (!Array.isArray(inserted) || inserted.length > part.length ||
            inserted.some(item => !item || (typeof item.id !== "number" && typeof item.id !== "string"))) {
          throw new Error("Invalid score insertion response; rerun to reconcile.");
        }
        counts.submitted += part.length;
        counts.inserted += inserted.length;
      }
    }
  }
  counts.missingCalls = missingCalls.size;
  return counts;
}

function databaseClient(url, key) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("Invalid Supabase URL.");
  }
  const base = new URL("/rest/v1/", parsed);
  const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  async function post(path, body, extraHeaders = {}) {
    const response = await fetch(new URL(path, base), {
      method: "POST", headers: { ...headers, ...extraHeaders }, body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Supabase request failed with HTTP ${response.status}.`);
    try {
      return await response.json();
    } catch {
      throw new Error("Supabase returned an invalid response.");
    }
  }
  return {
    lookup: keys => post("rpc/sb_find_missing_score_rows", { p_keys: keys }),
    insert: rows => post(
      "call_scores?on_conflict=date_range,agent_name,call_id,category&select=id",
      rows, { Prefer: "resolution=ignore-duplicates,return=representation" }
    ),
  };
}

export async function main(env = process.env) {
  const { GOOGLE_SERVICE_ACCOUNT_JSON, SCORE_BACKFILL_FILE_ID, NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY, SCORE_BACKFILL_MODE } = env;
  if (!GOOGLE_SERVICE_ACCOUNT_JSON || !SCORE_BACKFILL_FILE_ID || !NEXT_PUBLIC_SUPABASE_URL ||
      !SUPABASE_SERVICE_ROLE_KEY || !SCORE_BACKFILL_MODE) throw new Error("Required configuration is missing.");
  if (!/^[\w-]+$/.test(SCORE_BACKFILL_FILE_ID)) throw new Error("Invalid Drive file ID.");
  let credentials;
  try {
    credentials = JSON.parse(GOOGLE_SERVICE_ACCOUNT_JSON);
  } catch {
    throw new Error("Invalid Google service account configuration.");
  }
  const google = makeGoogleClient(credentials);
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(SCORE_BACKFILL_FILE_ID)}?alt=media&supportsAllDrives=true`;
  const response = await google(url);
  const declaredSize = Number(response.headers.get("content-length"));
  if (declaredSize > MAX_FILE_BYTES) throw new Error("Score export exceeds the size limit.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > MAX_FILE_BYTES) throw new Error("Score export exceeds the size limit.");
  let exported;
  try {
    exported = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new Error("Score export is not valid UTF-8 JSON.");
  }
  const records = validateExport(exported);
  const counts = await backfill(records, databaseClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY), SCORE_BACKFILL_MODE);
  console.log(`Date scope: December 22, 2026; selected score rows: ${counts.scanned}; excluded score rows: ${counts.excluded}, including ${counts.withoutCallDate} without a call date.`);
  console.log(`Mode: ${SCORE_BACKFILL_MODE}; selected score rows: ${counts.scanned}; missing and eligible score rows: ${counts.eligible}; distinct call IDs with missing scores: ${counts.missingCalls}; submitted: ${counts.submitted}; inserted: ${counts.inserted}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(`Score backfill failed: ${error.message}`);
    process.exitCode = 1;
  });
}
