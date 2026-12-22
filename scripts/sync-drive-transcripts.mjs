import { createHash, createSign } from "node:crypto";
import { pathToFileURL } from "node:url";
import { embedTranscript } from "../lib/transcript-processing.mjs";

const MAX_BYTES = 800000;
const MAX_CHARS = 200000;
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export function parseFilename(name) {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2})_(\d{2})_(\d{2})(?:\.(\d{1,3}))?Z_(\d+)\.txt$/i.exec(name);
  if (!match) return null;
  const timestamp = `${match[1]}T${match[2]}:${match[3]}:${match[4]}.${(match[5] || "").padEnd(3, "0")}Z`;
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== timestamp) return null;
  return { callDate: match[1], callId: match[6] };
}

async function request(url, options = {}, service = "External service") {
  for (let attempt = 0; ; attempt += 1) {
    let response;
    try {
      response = await fetch(url, options);
    } catch (error) {
      if (attempt === 4) throw new Error(`${service} request failed after retries.`, { cause: error });
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
      continue;
    }
    if (response.ok) return response;
    if (attempt < 4 && (response.status === 429 || response.status >= 500)) {
      await response.body?.cancel();
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
      continue;
    }
    throw new Error(`${service} returned HTTP ${response.status}.`);
  }
}

export function makeGoogleClient(credentials) {
  if (!credentials || typeof credentials.client_email !== "string" || typeof credentials.private_key !== "string") {
    throw new Error("Google service account JSON must contain client_email and private_key.");
  }
  let token;
  let expiresAt = 0;
  async function accessToken() {
    if (token && Date.now() < expiresAt - 60000) return token;
    const now = Math.floor(Date.now() / 1000);
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
      iss: credentials.client_email,
      scope: "https://www.googleapis.com/auth/drive.readonly",
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    })}`;
    const signature = createSign("RSA-SHA256").update(unsigned).end().sign(credentials.private_key, "base64url");
    const body = new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    });
    const response = await request(TOKEN_URL, { method: "POST", body }, "Google authentication");
    const result = await response.json();
    if (typeof result.access_token !== "string" || !Number.isFinite(result.expires_in) || result.expires_in <= 0) {
      throw new Error("Google returned an invalid access token response.");
    }
    token = result.access_token;
    expiresAt = Date.now() + result.expires_in * 1000;
    return token;
  }
  return async (url) => request(url, { headers: { Authorization: `Bearer ${await accessToken()}` } }, "Google Drive");
}

export function makeDatabase(url, key) {
  const base = new URL("/rest/v1/", url);
  const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  async function call(path, options = {}) {
    return request(new URL(path, base), { ...options, headers: { ...headers, ...options.headers } }, "Supabase");
  }
  return {
    async nextPendingTag(afterId) {
      const params = new URLSearchParams({
        select: "id,transcript_text,call_transcript_insights!left(transcript_id)",
        "call_transcript_insights": "is.null",
        transcript_text: "not.is.null",
        order: "id.asc",
        limit: "1",
      });
      if (afterId !== null) params.set("id", `gt.${afterId}`);
      const response = await call(`call_transcripts?${params}`);
      const rows = await response.json();
      if (!Array.isArray(rows) || rows.length > 1) throw new Error("Invalid transcript tagging queue response.");
      return rows;
    },
    async fileVersion(id) {
      const params = new URLSearchParams({ select: "drive_version", drive_file_id: `eq.${id}` });
      const response = await call(`drive_transcript_files?${params}`);
      const rows = await response.json();
      if (!Array.isArray(rows) || rows.length > 1) throw new Error("Invalid Drive state response.");
      return rows[0]?.drive_version;
    },
    async invalidFile(file, detail) {
      const response = await call("rpc/record_invalid_drive_transcript", {
        method: "POST",
        body: JSON.stringify({
          p_drive_file_id: file.id, p_drive_version: file.version,
          p_filename: file.name, p_detail: detail,
        }),
      });
      await response.text();
    },
    async outstanding(status) {
      const params = new URLSearchParams({ select: "drive_file_id", status: `eq.${status}` });
      const response = await call(`drive_transcript_files?${params}`, {
        method: "HEAD", headers: { Prefer: "count=exact" },
      });
      const match = /\/(\d+)$/.exec(response.headers.get("content-range") || "");
      if (!match) throw new Error("Supabase returned an invalid review count.");
      return Number(match[1]);
    },
    async rpc(name, body) {
      const response = await call(`rpc/${name}`, { method: "POST", body: JSON.stringify(body) });
      const text = await response.text();
      return text ? JSON.parse(text) : null;
    },
  };
}

export async function syncFolder(folderId, google, database, counts) {
  const folderUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,mimeType,trashed&supportsAllDrives=true`;
  const folder = await (await google(folderUrl)).json();
  if (folder.id !== folderId || folder.mimeType !== "application/vnd.google-apps.folder" || folder.trashed) {
    throw new Error("A configured Drive folder is unavailable or invalid.");
  }
  let pageToken;
  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed = false`,
      pageSize: "1000",
      fields: "nextPageToken,files(id,name,version,size,mimeType)",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await (await google(`https://www.googleapis.com/drive/v3/files?${params}`)).json();
    if (!Array.isArray(page.files)) throw new Error("Google Drive returned an invalid file list.");
    for (const file of page.files) {
      if (typeof file.name !== "string" || !file.name.toLowerCase().endsWith(".txt")) continue;
      if (typeof file.id !== "string" || typeof file.version !== "string") {
        throw new Error("Google Drive returned incomplete file metadata.");
      }
      if (await database.fileVersion(file.id) === file.version) {
        counts.unchanged += 1;
        continue;
      }
      const info = parseFilename(file.name);
      let reason;
      const size = Number(file.size);
      if (!info) reason = "Filename does not contain a valid UTC timestamp and numeric call ID.";
      else if (file.mimeType?.startsWith("application/vnd.google-apps.")) reason = "File is not a downloadable text file.";
      else if (typeof file.size !== "string" || !Number.isSafeInteger(size) || size < 0 || size > MAX_BYTES) {
        reason = "File size is missing or exceeds the supported limit.";
      }
      if (reason) {
        await database.invalidFile(file, reason);
        counts.invalid += 1;
        continue;
      }
      const response = await google(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      let text;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        await database.invalidFile(file, "File is not valid UTF-8.");
        counts.invalid += 1;
        continue;
      }
      if (bytes.length > MAX_BYTES || text.length > MAX_CHARS || !text.trim() || text.includes("\0")) {
        await database.invalidFile(file, "File is empty, contains a NUL character, or exceeds the supported limit.");
        counts.invalid += 1;
        continue;
      }
      const status = await database.rpc("import_drive_transcript", {
        p_drive_file_id: file.id, p_drive_version: file.version, p_filename: file.name,
        p_call_id: info.callId, p_call_date: info.callDate,
        p_transcript_text: text, p_file_size_bytes: bytes.length,
      });
      if (!["imported", "matched", "conflict"].includes(status)) throw new Error("Invalid transcript import response.");
      counts[status] += 1;
    }
    pageToken = page.nextPageToken;
    if (pageToken != null && typeof pageToken !== "string") throw new Error("Invalid Google Drive page token.");
  } while (pageToken);
}

export async function indexPending(database, apiKey) {
  let count = 0;
  for (;;) {
    const rows = await database.rpc("next_transcript_backfill", { p_mode: "embeddings" });
    if (!Array.isArray(rows) || rows.length > 1) throw new Error("Invalid transcript indexing queue response.");
    if (!rows.length) return count;
    const item = rows[0];
    if (!item || typeof item.transcript_text !== "string" || typeof item.source_hash !== "string"
      || !(typeof item.transcript_id === "string" || Number.isSafeInteger(item.transcript_id))) {
      throw new Error("Invalid transcript indexing queue item.");
    }
    let chunks;
    for (let attempt = 0; ; attempt += 1) {
      try {
        chunks = await embedTranscript(item.transcript_text, apiKey);
        break;
      } catch (error) {
        if (attempt === 4 || !(error instanceof Error)
          || !/^Embedding request failed \((429|5\d\d)\)/.test(error.message)) throw error;
        await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
      }
    }
    const hash = createHash("md5").update(item.transcript_text, "utf8").digest("hex");
    if (hash !== item.source_hash) throw new Error("Transcript queue returned an inconsistent source hash.");
    await database.rpc("replace_transcript_chunks", {
      p_transcript_id: item.transcript_id, p_source_hash: item.source_hash, p_chunks: chunks,
    });
    count += 1;
    if (count % 25 === 0) console.log(`Indexed ${count} transcripts.`);
  }
}

export async function main(env = process.env) {
  const { GOOGLE_SERVICE_ACCOUNT_JSON, DRIVE_FOLDER_IDS, NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY } = env;
  if (!GOOGLE_SERVICE_ACCOUNT_JSON || !DRIVE_FOLDER_IDS || !NEXT_PUBLIC_SUPABASE_URL
    || !SUPABASE_SERVICE_ROLE_KEY || !GEMINI_API_KEY) throw new Error("Required sync secrets are missing.");
  const folderIds = DRIVE_FOLDER_IDS.split(",").map((id) => id.trim());
  if (folderIds.length !== 2 || new Set(folderIds).size !== 2 || folderIds.some((id) => !/^[\w-]+$/.test(id))) {
    throw new Error("DRIVE_FOLDER_IDS must contain two distinct folder IDs separated by a comma.");
  }
  let credentials;
  try {
    credentials = JSON.parse(GOOGLE_SERVICE_ACCOUNT_JSON);
  } catch {
    throw new Error("Google service account secret is not valid JSON.");
  }
  const google = makeGoogleClient(credentials);
  const database = makeDatabase(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const counts = { imported: 0, matched: 0, conflict: 0, invalid: 0, unchanged: 0 };
  for (const folder of folderIds) await syncFolder(folder, google, database, counts);
  console.log("Drive scan finished:", JSON.stringify(counts));
  const conflicts = await database.outstanding("conflict");
  const invalid = await database.outstanding("invalid");
  console.log(`Files awaiting review: ${conflicts} conflicts, ${invalid} invalid.`);
  const indexed = await indexPending(database, GEMINI_API_KEY);
  console.log(`Indexing complete: ${indexed} transcripts indexed.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error("Drive sync failed:", error.message);
    process.exitCode = 1;
  });
}
