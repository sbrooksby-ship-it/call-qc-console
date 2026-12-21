import assert from "node:assert/strict";
import { createHash, createVerify, generateKeyPairSync } from "node:crypto";
import test from "node:test";
import { indexPending, main, makeDatabase, parseFilename, syncFolder } from "./sync-drive-transcripts.mjs";

test("extracts a valid UTC date and call ID without accepting malformed dates", () => {
  assert.deepEqual(parseFilename("2026-12-18T22_04_55.736Z_9503356.txt"), {
    callDate: "2026-12-18", callId: "9503356",
  });
  assert.deepEqual(parseFilename("2024-02-29T00_00_00Z_001.TXT"), {
    callDate: "2024-02-29", callId: "001",
  });
  for (const name of ["2026-02-29T22_04_55Z_1.txt", "2026-12-18T24_00_00Z_1.txt", "unknown.txt"]) {
    assert.equal(parseFilename(name), null);
  }
});

test("scans pages, skips known versions, and records invalid and conflicting files", async () => {
  const file = (id, name, extra = {}) => ({ id, version: "1", name, size: "12", mimeType: "text/plain", ...extra });
  const pages = [
    { files: [
      file("known", "2026-12-18T22_04_55Z_1.txt"),
      file("new", "2026-12-18T22_04_55Z_2.txt"),
      file("bad", "bad.txt"),
      file("binary", "2026-12-18T22_04_55Z_3.txt"),
      file("other", "ignore.pdf"),
    ], nextPageToken: "page2" },
    { files: [file("conflict", "2026-12-19T00_00_00Z_4.txt")] },
  ];
  const invalid = [];
  const imports = [];
  let page = 0;
  const google = async (input) => {
    const url = new URL(input);
    if (url.pathname === "/drive/v3/files/folder") {
      return Response.json({ id: "folder", mimeType: "application/vnd.google-apps.folder", trashed: false });
    }
    if (url.pathname === "/drive/v3/files") {
      if (page === 1) assert.equal(url.searchParams.get("pageToken"), "page2");
      return Response.json(pages[page++]);
    }
    if (url.pathname.endsWith("/binary")) return new Response(new Uint8Array([0xff]));
    return new Response(url.pathname.endsWith("/conflict") ? "different" : "transcript");
  };
  const database = {
    async fileVersion(id) { return id === "known" ? "1" : undefined; },
    async invalidFile(file, reason) { invalid.push([file.id, reason]); },
    async rpc(name, payload) {
      assert.equal(name, "import_drive_transcript");
      imports.push(payload);
      return payload.p_drive_file_id === "conflict" ? "conflict" : "imported";
    },
  };
  const counts = { imported: 0, matched: 0, conflict: 0, invalid: 0, unchanged: 0 };
  await syncFolder("folder", google, database, counts);
  assert.deepEqual(counts, { imported: 1, matched: 0, conflict: 1, invalid: 2, unchanged: 1 });
  assert.deepEqual(invalid.map(([id]) => id), ["bad", "binary"]);
  assert.equal(imports[0].p_call_id, "2");
  assert.equal(imports[0].p_call_date, "2026-12-18");
  assert.equal(imports[0].p_transcript_text, "transcript");
});

test("does not mark a file processed if its download fails", async () => {
  let invalid = false;
  const database = {
    async fileVersion() {},
    async invalidFile() { invalid = true; },
    async rpc() { assert.fail("must not import a failed download"); },
  };
  const google = async (url) => {
    if (new URL(url).pathname === "/drive/v3/files/folder") {
      return Response.json({ id: "folder", mimeType: "application/vnd.google-apps.folder", trashed: false });
    }
    if (new URL(url).pathname === "/drive/v3/files") {
      return Response.json({ files: [{ id: "1", version: "1", name: "2026-12-18T22_04_55Z_1.txt", size: "1" }] });
    }
    throw new Error("download failed");
  };
  await assert.rejects(syncFolder("folder", google, database, {}), /download failed/);
  assert.equal(invalid, false);
});

test("fails rather than treating an inaccessible or invalid folder as empty", async () => {
  const google = async () => Response.json({ id: "folder", mimeType: "text/plain", trashed: false });
  await assert.rejects(syncFolder("folder", google, {}, {}), /folder is unavailable or invalid/);
});

test("indexes pending calls using their source hash and stops when the queue is empty", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (url) => {
    assert.match(url, /generativelanguage\.googleapis\.com/);
    return Response.json({ embeddings: [{ values: Array(768).fill(0.1) }] });
  };
  const text = "synthetic transcript";
  const hash = createHash("md5").update(text).digest("hex");
  let queueCalls = 0;
  let saved;
  const database = {
    async rpc(name, payload) {
      if (name === "next_transcript_backfill") {
        assert.equal(payload.p_mode, "embeddings");
        return queueCalls++ ? [] : [{ transcript_id: 123, transcript_text: text, source_hash: hash }];
      }
      assert.equal(name, "replace_transcript_chunks");
      saved = payload;
      return null;
    },
  };
  assert.equal(await indexPending(database, "test-key"), 1);
  assert.equal(saved.p_source_hash, hash);
  assert.equal(saved.p_transcript_id, 123);
  assert.equal(saved.p_chunks[0].content, text);
});

test("accepts empty successful RPC responses", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response(null, { status: 204 });
  assert.equal(await makeDatabase("https://database.test", "key").rpc("test", {}), null);
});

test("authenticates, imports and indexes once across repeated runs", async (t) => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const originalFetch = globalThis.fetch;
  const originalLog = console.log;
  t.after(() => { globalThis.fetch = originalFetch; console.log = originalLog; });
  const log = [];
  console.log = (...args) => log.push(args.join(" "));
  let version;
  let indexed = false;
  let imports = 0;
  let embeddings = 0;
  const text = "synthetic transcript only";
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    if (url.hostname === "oauth2.googleapis.com") {
      const assertion = options.body.get("assertion");
      const [header, payload, signature] = assertion.split(".");
      assert.equal(createVerify("RSA-SHA256").update(`${header}.${payload}`).end().verify(publicKey, signature, "base64url"), true);
      const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
      assert.equal(claims.scope, "https://www.googleapis.com/auth/drive.readonly");
      return Response.json({ access_token: "mock-token", expires_in: 3600 });
    }
    if (url.hostname === "www.googleapis.com") {
      assert.equal(options.headers.Authorization, "Bearer mock-token");
      const folder = /^\/drive\/v3\/files\/(folder[12])$/.exec(url.pathname);
      if (folder) return Response.json({ id: folder[1], mimeType: "application/vnd.google-apps.folder" });
      if (url.pathname === "/drive/v3/files") {
        return Response.json({ files: url.searchParams.get("q").startsWith("'folder1'")
          ? [{ id: "file1", name: "2026-12-18T22_04_55.736Z_9503356.txt", version: "1", size: "25", mimeType: "text/plain" }]
          : [] });
      }
      if (url.pathname.endsWith("/file1")) return new Response(text);
    }
    if (url.hostname === "database.test") {
      assert.equal(options.headers.Authorization, "Bearer service-key");
      if (url.pathname.endsWith("/drive_transcript_files")) {
        if (options.method === "HEAD") {
          return new Response(null, { headers: { "content-range": "*/0" } });
        }
        return Response.json(version ? [{ drive_version: version }] : []);
      }
      if (url.pathname.endsWith("/rpc/import_drive_transcript")) {
        const body = JSON.parse(options.body);
        assert.equal(body.p_transcript_text, text);
        assert.equal(body.p_call_id, "9503356");
        version = body.p_drive_version;
        imports += 1;
        return Response.json("imported");
      }
      if (url.pathname.endsWith("/rpc/next_transcript_backfill")) {
        return Response.json(indexed ? [] : [{
          transcript_id: 1, transcript_text: text, source_hash: createHash("md5").update(text).digest("hex"),
        }]);
      }
      if (url.pathname.endsWith("/rpc/replace_transcript_chunks")) {
        assert.equal(JSON.parse(options.body).p_chunks[0].content, text);
        indexed = true;
        return new Response(null, { status: 204 });
      }
    }
    if (url.hostname === "generativelanguage.googleapis.com") {
      embeddings += 1;
      return Response.json({ embeddings: [{ values: Array(768).fill(0.1) }] });
    }
    throw new Error(`Unexpected request: ${url.hostname}${url.pathname}`);
  };
  const env = {
    GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: "test@example.test",
      private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    }),
    DRIVE_FOLDER_IDS: "folder1,folder2",
    NEXT_PUBLIC_SUPABASE_URL: "https://database.test",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    GEMINI_API_KEY: "gemini-key",
  };
  await main(env);
  await main(env);
  assert.equal(imports, 1);
  assert.equal(embeddings, 1);
  assert.equal(log.some((line) => line.includes(text) || line.includes("service-key")), false);
});
