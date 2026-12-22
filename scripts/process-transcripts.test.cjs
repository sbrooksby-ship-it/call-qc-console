const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const filename = path.resolve("app/api/process-transcripts/route.ts");
const compiled = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText;
const route = new Module(filename, module);
route.filename = filename;
route.paths = Module._nodeModulePaths(path.dirname(filename));
const originalRequire = route.require.bind(route);
route.require = (name) => {
  if (name === "@cloudflare/next-on-pages") return { getRequestContext: () => { throw new Error("No context"); } };
  if (name === "@/lib/server/secrets") return { secretsMatch: async (actual, expected) => actual === expected };
  if (name.startsWith("@/")) return originalRequire(path.resolve(name.slice(2)));
  return originalRequire(name);
};
route._compile(compiled, filename);

test("admin backfill processes one transcript, reports completion, and rejects unauthenticated requests", async () => {
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };
  Object.assign(process.env, {
    COMPILE_WIKI_SECRET: "admin-test", GEMINI_API_KEY: "test",
    NEXT_PUBLIC_SUPABASE_URL: "https://database.test", SUPABASE_SERVICE_ROLE_KEY: "test",
  });
  let queueEmpty = false;
  let saved = 0;
  let embeddingsSaved = 0;
  let failEmbedding = false;
  global.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/rpc/next_transcript_backfill")) {
      return Response.json(queueEmpty ? [] : [{ transcript_id: 7, transcript_text: "synthetic call", source_hash: "original-hash" }]);
    }
    if (url.hostname === "generativelanguage.googleapis.com") {
      const body = JSON.parse(init.body);
      if (url.pathname.endsWith(":batchEmbedContents")) {
        if (failEmbedding) return Response.json({ error: "quota" }, { status: 429 });
        return Response.json({ embeddings: body.requests.map(() => ({ values: Array(768).fill(0.5) })) });
      }
      assert.equal(body.contents[0].parts[0].text, "synthetic call");
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({
        intent: "billing", sentiment: "neutral", resolution_status: "unknown",
        product: null, escalation_reason: null, summary: ["one", "two", "three"],
        satisfaction: "unknown", cancellation_intent: "not_expressed", dissatisfaction_reason: null,
        competitors: [], follow_up_requested: "unknown", escalation_requested: "no",
      }) }] } }] });
    }
    if (url.pathname.endsWith("/rpc/save_transcript_insight_v2")) {
      const body = JSON.parse(init.body);
      assert.equal(body.p_source_hash, "original-hash");
      assert.equal(body.p_transcript_id, 7);
      assert.equal(body.p_extra.satisfaction, "unknown");
      saved++;
      return Response.json(null);
    }
    if (url.pathname.endsWith("/rpc/replace_transcript_chunks")) {
      const body = JSON.parse(init.body);
      assert.equal(body.p_source_hash, "original-hash");
      assert.equal(body.p_chunks[0].content, "synthetic call");
      embeddingsSaved++;
      return Response.json(null);
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  const request = (secret, mode) => new Request("https://dashboard.test/api/process-transcripts", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ secret, mode }),
  });
  try {
    assert.equal((await route.exports.POST(request("wrong", "insights"))).status, 401);
    assert.equal((await route.exports.POST(request("admin-test", "bad"))).status, 400);
    const processed = await route.exports.POST(request("admin-test", "insights"));
    assert.deepEqual(await processed.json(), { done: false, processed: 1 });
    assert.equal(saved, 1);
    const embedded = await route.exports.POST(request("admin-test", "embeddings"));
    assert.deepEqual(await embedded.json(), { done: false, processed: 1 });
    assert.equal(embeddingsSaved, 1);
    failEmbedding = true;
    const failed = await route.exports.POST(request("admin-test", "embeddings"));
    assert.equal(failed.status, 502);
    assert.match((await failed.json()).error, /429/);
    assert.equal(embeddingsSaved, 1);
    queueEmpty = true;
    const finished = await route.exports.POST(request("admin-test", "insights"));
    assert.deepEqual(await finished.json(), { done: true });
  } finally {
    global.fetch = originalFetch;
    process.env = originalEnv;
  }
});
