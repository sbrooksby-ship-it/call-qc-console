const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

function compile(relativePath, overrides = {}) {
  const filename = path.resolve(relativePath);
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const originalRequire = loaded.require.bind(loaded);
  loaded.require = (name) => overrides[name] ?? originalRequire(name);
  loaded._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, filename);
  return loaded.exports;
}

const route = compile("app/api/ai-insights/transcripts/route.ts", {
  "@cloudflare/next-on-pages": { getRequestContext: () => { throw new Error("No context"); } },
  "@/lib/server/secrets": { secretsMatch: async (actual, expected) => actual === expected },
  "@/lib/insight-topics": compile("lib/insight-topics.ts"),
});

test("authorizes drill-down and resolves exact grouped members, dates and transcript scope", async () => {
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };
  Object.assign(process.env, {
    COMPILE_WIKI_SECRET: "admin-test", NEXT_PUBLIC_SUPABASE_URL: "https://database.test", SUPABASE_SERVICE_ROLE_KEY: "test",
  });
  const calls = [];
  global.fetch = async (input, init) => {
    const url = new URL(String(input));
    const params = JSON.parse(init.body);
    calls.push({ path: url.pathname, params });
    if (url.pathname.endsWith("/ai_insights_overview")) return Response.json({
      topics: [
        { label: "Cancel subscription", count: 2 },
        { label: "Account cancellation and refund request", count: 1 },
        { label: "Cancel order", count: 3 },
      ],
      satisfaction: [{ label: "not_analyzed", count: 2 }],
      reasons: [{ label: "Accumulated product surplus and high cost", count: 1 }],
    });
    if (url.pathname.endsWith("/ai_insights_transcripts")) {
      return Response.json({ total: 1, items: params.p_transcript_id === "8" ? [] : [{ id: "7" }] });
    }
    throw new Error("Unexpected request");
  };
  const request = (extra) => new Request("https://dashboard.test/api/ai-insights/transcripts", {
    method: "POST",
    body: JSON.stringify({ secret: "admin-test", startDate: "2026-03-01", endDate: "2026-03-31",
      metric: "topics", category: "account-cancellation", ...extra }),
  });
  try {
    assert.equal((await route.POST(request({ secret: "bad" }))).status, 401);
    assert.equal((await route.POST(request({ startDate: "2026-02-30" }))).status, 400);
    assert.equal(calls.length, 0);

    const response = await route.POST(request({ detail: "Refund request", offset: 25 }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(calls[1].params, {
      p_start_date: "2026-03-01", p_end_date: "2026-03-31", p_metric: "topics",
      p_values: ["Account cancellation and refund request"], p_offset: 25, p_transcript_id: null,
    });

    await route.POST(request({}));
    assert.deepEqual(calls[3].params.p_values, ["Cancel subscription", "Account cancellation and refund request"]);
    await route.POST(request({ metric: "reasons", category: "reason:Cost or affordability" }));
    assert.deepEqual(calls[5].params.p_values, ["Accumulated product surplus and high cost"]);
    await route.POST(request({ metric: "satisfaction", category: "not_analyzed" }));
    assert.deepEqual(calls[7].params.p_values, ["not_analyzed"]);
    assert.equal((await route.POST(request({ detail: "Unrelated" }))).status, 404);
    assert.equal((await route.POST(request({ transcriptId: "8" }))).status, 404);
    assert.equal((await route.POST(request({ transcriptId: "9999999999999999999" }))).status, 400);
  } finally {
    global.fetch = originalFetch;
    process.env = originalEnv;
  }
});
