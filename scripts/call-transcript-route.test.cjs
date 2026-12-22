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

const route = compile("app/api/call-transcript/route.ts", {
  "@cloudflare/next-on-pages": { getRequestContext: () => { throw new Error("No context"); } },
  "@/lib/dashboard-dates": compile("lib/dashboard-dates.ts"),
});

test("requires a visible score for the selected agent and matches the exact transcript ID", async () => {
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: "https://database.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-test", SUPABASE_SERVICE_ROLE_KEY: "service-test",
  });
  let queries = 0;
  let scoreMatches = true;
  let results = [{ call_id: "9428136", call_date: "2026-11-30", transcript_text: "Example transcript" }];
  global.fetch = async (input, init) => {
    queries += 1;
    const url = new URL(String(input));
    if (url.pathname === "/rest/v1/call_scores") {
      assert.equal(url.searchParams.get("agent_name"), "eq.Example Agent");
      assert.match(url.searchParams.get("call_id"), /^eq\.9428136(?: \((?:Sales|Care)\))?$/);
      assert.equal(url.searchParams.get("dashboard_hidden"), "eq.false");
      assert.equal(new Headers(init.headers).get("apikey"), "anon-test");
      return Response.json(scoreMatches ? [{ id: 1 }] : []);
    }
    assert.equal(url.pathname, "/rest/v1/call_transcripts");
    assert.equal(url.searchParams.get("call_id"), "eq.9428136");
    assert.equal(url.searchParams.get("limit"), "2");
    assert.equal(new Headers(init.headers).get("apikey"), "service-test");
    return Response.json(results);
  };
  const request = (extra = {}) => new Request("https://dashboard.test/api/call-transcript", {
    method: "POST", body: JSON.stringify({ agent: "Example Agent", callId: "9428136 (Sales)", ...extra }),
  });
  try {
    assert.equal((await route.POST(request({ callId: " \n " }))).status, 400);
    assert.equal((await route.POST(request({ agent: "" }))).status, 400);
    assert.equal(queries, 0);
    scoreMatches = false;
    assert.equal((await route.POST(request())).status, 404);
    assert.equal(queries, 1);
    scoreMatches = true;
    const response = await route.POST(request());
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal((await response.json()).transcript_text, "Example transcript");
    assert.equal(queries, 3);
    results = [];
    assert.equal((await route.POST(request({ callId: "9428136 (Care)" }))).status, 404);
    results = [{ transcript_text: " " }];
    assert.equal((await route.POST(request({ callId: "9428136" }))).status, 404);
    results = [{ transcript_text: "first" }, { transcript_text: "second" }];
    const originalError = console.error;
    try {
      console.error = () => {};
      assert.equal((await route.POST(request())).status, 409);
    } finally {
      console.error = originalError;
    }
  } finally {
    global.fetch = originalFetch;
    process.env = originalEnv;
  }
});
