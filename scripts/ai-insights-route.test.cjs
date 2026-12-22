const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const filename = path.resolve("app/api/ai-insights/route.ts");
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
  return originalRequire(name);
};
route._compile(compiled, filename);

test("requires server-verified secret and returns aggregate results without caching", async () => {
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };
  Object.assign(process.env, {
    COMPILE_WIKI_SECRET: "admin-test", NEXT_PUBLIC_SUPABASE_URL: "https://database.test", SUPABASE_SERVICE_ROLE_KEY: "test",
  });

  let queries = 0;
  global.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, "/rest/v1/rpc/ai_insights_overview");
    assert.deepEqual(JSON.parse(init.body), { p_start_date: "2026-01-01", p_end_date: "2026-12-31" });
    queries += 1;
    return Response.json({ eligible: 10, tagged: 5, topics: [], reasons: [], reason_count: 0 });
  };
  const request = (body) => new Request("https://dashboard.test/api/ai-insights", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  try {
    const rejected = await route.exports.POST(request({ secret: "bad" }));
    assert.equal(rejected.status, 401);
    assert.equal(queries, 0);
    const invalid = await route.exports.POST(request({ secret: "admin-test", startDate: "2026-02-30" }));
    assert.equal(invalid.status, 400);
    assert.equal(queries, 0);
    const response = await route.exports.POST(request({ secret: "admin-test", startDate: "2026-01-01", endDate: "2026-12-31" }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal((await response.json()).tagged, 5);
    assert.equal(queries, 1);
  } finally {
    global.fetch = originalFetch;
    process.env = originalEnv;
  }
});

test("reports a missing grouped-reasons migration instead of showing incomplete counts", async () => {
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };
  const originalError = console.error;
  Object.assign(process.env, {
    COMPILE_WIKI_SECRET: "admin-test", NEXT_PUBLIC_SUPABASE_URL: "https://database.test", SUPABASE_SERVICE_ROLE_KEY: "test",
  });
  global.fetch = async () => Response.json({ eligible: 10, tagged: 5, reasons: [] });
  console.error = () => {};
  try {
    const response = await route.exports.POST(new Request("https://dashboard.test/api/ai-insights", {
      method: "POST", body: JSON.stringify({ secret: "admin-test" }),
    }));
    assert.equal(response.status, 502);
    assert.match((await response.json()).error, /grouped reasons database migration/);
  } finally {
    global.fetch = originalFetch;
    process.env = originalEnv;
    console.error = originalError;
  }
});
