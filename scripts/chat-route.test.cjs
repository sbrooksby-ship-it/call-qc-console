const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const routePath = path.resolve("app/api/chat/route.ts");
const compiled = ts.transpileModule(fs.readFileSync(routePath, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText;
const routeModule = new Module(routePath, module);
routeModule.filename = routePath;
routeModule.paths = Module._nodeModulePaths(path.dirname(routePath));
const routeRequire = routeModule.require.bind(routeModule);
routeModule.require = (name) => name === "@cloudflare/next-on-pages"
  ? { getRequestContext: () => { throw new Error("No Cloudflare context in test"); } }
  : routeRequire(name);
routeModule._compile(compiled, routePath);
const { POST } = routeModule.exports;

test("retrieves wiki, linked pages and transcript evidence for a call question", async () => {
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://database.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
  process.env.GEMINI_API_KEY = "test";
  let prompt = "";
  global.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.hostname === "generativelanguage.googleapis.com" && url.pathname.endsWith(":embedContent")) {
      return Response.json({ embedding: { values: Array(768).fill(0.5) } });
    }
    if (url.hostname === "database.test") {
      if (url.pathname.endsWith("/rpc/match_wiki_pages")) return Response.json([{ id: "page-1", title: "Wiki topic", content: "Wiki evidence" }]);
      if (url.pathname.endsWith("/rpc/match_transcript_chunks")) return Response.json([{ call_id: "1234567", agent_name: "Example", call_date: "2026-01-02", content: "Passage evidence" }]);
      if (url.pathname.endsWith("/call_transcripts")) return Response.json([{ call_id: "1234567", agent_name: "Example", call_date: "2026-01-02", transcript_text: "Direct evidence" }]);
      if (url.pathname.endsWith("/call_scores")) {
        assert.match(url.searchParams.get("call_id"), /^imatch\.\^1234567/);
        assert.equal(url.searchParams.get("dashboard_hidden"), "eq.false");
        return Response.json([{ call_id: "1234567 (Care)", category: "BG 1", criteria: "Greeting criterion", score: 2 }]);
      }
      if (url.pathname.endsWith("/page_links")) {
        return Response.json(url.searchParams.has("source_page_id")
          ? [{ target_page_id: "page-2", relationship_context: "Related topic" }]
          : []);
      }
      if (url.pathname.endsWith("/wiki_pages")) return Response.json([{ id: "page-2", title: "Linked topic", content: "Linked evidence" }]);
    }
    if (url.hostname === "generativelanguage.googleapis.com" && url.pathname.endsWith(":generateContent")) {
      const request = JSON.parse(init.body);
      prompt = request.systemInstruction.parts[0].text;
      return Response.json({ candidates: [{ content: { role: "model", parts: [{ text: "Synthetic answer" }] }, finishReason: "STOP" }] });
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  try {
    const response = await POST(new Request("https://dashboard.test/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "What happened on call 1234567?" }),
    }));
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "Synthetic answer");
    for (const expected of ["Wiki evidence", "Linked evidence", "Related topic", "Passage evidence", "Direct evidence", "1234567", "Greeting criterion", "BG 1"]) {
      assert.ok(prompt.includes(expected), expected);
    }
  } finally {
    global.fetch = originalFetch;
    process.env = originalEnv;
  }
});

test("ranking tool uses dashboard dates and returns database-computed results", async () => {
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://database.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
  process.env.GEMINI_API_KEY = "test";
  let generation = 0;
  let rankingRequest;
  let toolResponse;
  global.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.hostname === "generativelanguage.googleapis.com" && url.pathname.endsWith(":embedContent")) {
      return Response.json({ embedding: { values: Array(768).fill(0.5) } });
    }
    if (url.hostname === "database.test") {
      if (url.pathname.endsWith("/rpc/match_wiki_pages") || url.pathname.endsWith("/rpc/match_transcript_chunks")) return Response.json([]);
      if (url.pathname.endsWith("/rpc/chat_rank_calls")) {
        rankingRequest = JSON.parse(init.body);
        return Response.json([{ call_date: "2026-12-10", agent_name: "Raul Canales", call_id: "1234567", total_score: 170 }]);
      }
    }
    if (url.hostname === "generativelanguage.googleapis.com" && url.pathname.endsWith(":generateContent")) {
      generation += 1;
      if (generation === 1) {
        return Response.json({ candidates: [{ content: { role: "model", parts: [{
          functionCall: { name: "rank_calls", args: { direction: "highest", limit: 1, agent_name: "Raul Canales" } },
        }] }, finishReason: "STOP" }] });
      }
      toolResponse = JSON.stringify(JSON.parse(init.body).contents);
      return Response.json({ candidates: [{ content: { role: "model", parts: [{ text: "Highest call: 1234567" }] }, finishReason: "STOP" }] });
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  try {
    const response = await POST(new Request("https://dashboard.test/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Raul Canales highest call?", startDate: "2026-12-01", endDate: "2026-12-31" }),
    }));
    assert.equal(response.status, 200);
    assert.deepEqual(rankingRequest, {
      p_start_date: "2026-12-01", p_end_date: "2026-12-31", p_agent_name: "Raul Canales", p_direction: "highest", p_limit: 1,
    });
    assert.match(toolResponse, /170/);
  } finally {
    global.fetch = originalFetch;
    process.env = originalEnv;
  }
});

test("rejects invalid dashboard dates", async () => {
  const originalEnv = { ...process.env };
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://database.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
  process.env.GEMINI_API_KEY = "test";
  try {
    const response = await POST(new Request("https://dashboard.test/api/chat", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "top calls", startDate: "2026-02-30", endDate: "2026-03-01" }),
    }));
    assert.equal(response.status, 400);
  } finally {
    process.env = originalEnv;
  }
});
