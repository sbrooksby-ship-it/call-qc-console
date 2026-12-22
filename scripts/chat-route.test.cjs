const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

function compileTs(filename) {
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const originalRequire = loaded.require.bind(loaded);
  loaded.require = (name) => {
    if (name.startsWith(".")) {
      const candidate = path.resolve(path.dirname(filename), `${name}.ts`);
      if (fs.existsSync(candidate)) return compileTs(candidate);
    }
    return originalRequire(name);
  };
  loaded._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, filename);
  return loaded.exports;
}

const routePath = path.resolve("app/api/chat/route.ts");
const compiled = ts.transpileModule(fs.readFileSync(routePath, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText;
const routeModule = new Module(routePath, module);
routeModule.filename = routePath;
routeModule.paths = Module._nodeModulePaths(path.dirname(routePath));
const routeRequire = routeModule.require.bind(routeModule);
routeModule.require = (name) => {
  if (name === "@cloudflare/next-on-pages") return { getRequestContext: () => { throw new Error("No Cloudflare context in test"); } };
  if (name === "../../../lib/chat-coaching") return compileTs(path.resolve("lib/chat-coaching.ts"));
  return routeRequire(name);
};
routeModule._compile(compiled, routePath);
const { POST } = routeModule.exports;
const { resolveCoachingAgent, summarizeCoaching } = compileTs(path.resolve("lib/chat-coaching.ts"));

test("coaching summaries respect dates, qualifying calls, duplicates and ambiguous names", () => {
  const rows = ["BG 1", "BG 2", "ARC 1", "ARC 2", "ARC 3", "ARC 4"].map((category, i) => ({
    id: i + 1, agent_name: "Adriel Hezraí Gámez García", call_id: "1234567",
    call_date: "2026-12-10", date_range: null, category, score: 3,
  }));
  rows.push({ ...rows[0], id: 8, call_id: "1234567 (Care)", score: 1 });
  rows.push({ ...rows[0], id: 9, call_id: "2345678", call_date: "2026-11-10" });
  rows.push({ ...rows[0], id: 10, call_id: "3456789" });
  const summary = summarizeCoaching(rows, "Adriel Hezraí Gámez García", "2026-12-01", "2026-12-31");
  assert.equal(summary.qualifying_calls, 1);
  assert.equal(summary.average_overall_score, 18);
  assert.equal(summary.criteria.find((item) => item.category === "BG 1").average_score, 3);
  assert.deepEqual(resolveCoachingAgent(rows, "Adriel Gamez"), ["Adriel Hezraí Gámez García"]);
  rows.push({ ...rows[0], agent_name: "Adriel Perez" });
  assert.equal(resolveCoachingAgent(rows, "Adriel").length, 2);
  assert.equal(summarizeCoaching(rows, "Adriel Perez", "2026-12-01", "2026-12-31").qualifying_calls, 0);
});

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

test("coaching tool summarizes the requested agent and month using visible scores", async () => {
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://database.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
  process.env.GEMINI_API_KEY = "test";
  let generation = 0;
  let summary;
  const rows = ["BG 1", "BG 2", "ARC 1", "ARC 2", "ARC 3", "ARC 4"].map((category, i) => ({
    id: i + 1, agent_name: "Adriel Hezraí Gámez García", call_id: "1234567 (Care)",
    call_date: "2026-12-10", date_range: null, category, score: i === 0 ? 1 : 4,
  }));
  global.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.hostname === "generativelanguage.googleapis.com" && url.pathname.endsWith(":embedContent")) {
      return Response.json({ embedding: { values: Array(768).fill(0.5) } });
    }
    if (url.hostname === "database.test") {
      if (url.pathname.endsWith("/rpc/match_wiki_pages") || url.pathname.endsWith("/rpc/match_transcript_chunks")) return Response.json([]);
      if (url.pathname.endsWith("/call_scores")) {
        assert.equal(url.searchParams.get("dashboard_hidden"), "eq.false");
        assert.equal(url.searchParams.get("agent_name"), "ilike.Adriel%");
        return Response.json(rows);
      }
    }
    if (url.hostname === "generativelanguage.googleapis.com" && url.pathname.endsWith(":generateContent")) {
      generation += 1;
      if (generation === 1) {
        assert.match(JSON.parse(init.body).systemInstruction.parts[0].text, /do not infer counts, prevalence, primary reasons/i);
        return Response.json({ candidates: [{ content: { role: "model", parts: [{
          functionCall: { name: "summarize_agent_coaching", args: { agent_name: "Adriel Gamez", start_date: "2026-12-01", end_date: "2026-12-31" } },
        }] }, finishReason: "STOP" }] });
      }
      const contents = JSON.parse(init.body).contents;
      summary = contents.flatMap((item) => item.parts).find((part) => part.functionResponse)?.functionResponse.response.result;
      return Response.json({ candidates: [{ content: { role: "model", parts: [{ text: "Coaching answer" }] }, finishReason: "STOP" }] });
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  try {
    const response = await POST(new Request("https://dashboard.test/api/chat", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "How could Adriel Gamez improve in December 2026?" }),
    }));
    assert.equal(response.status, 200);
    assert.equal(summary.qualifying_calls, 1);
    assert.equal(summary.average_overall_score, 21);
    assert.equal(summary.criteria[0].category, "BG 1");
    assert.equal(summary.criteria[0].average_score, 1);
    assert.match(summary.criteria[0].description, /first 30 seconds/i);
  } finally {
    global.fetch = originalFetch;
    process.env = originalEnv;
  }
});

test("coaching defaults to the current UTC month rather than the dashboard range", async () => {
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://database.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
  process.env.GEMINI_API_KEY = "test";
  const today = new Date();
  const start = `${today.toISOString().slice(0, 7)}-01`;
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  let generation = 0;
  let summary;
  global.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.hostname === "generativelanguage.googleapis.com" && url.pathname.endsWith(":embedContent")) {
      return Response.json({ embedding: { values: Array(768).fill(0.5) } });
    }
    if (url.hostname === "database.test") {
      if (url.pathname.endsWith("/rpc/match_wiki_pages") || url.pathname.endsWith("/rpc/match_transcript_chunks")) return Response.json([]);
      if (url.pathname.endsWith("/call_scores")) return Response.json([{
        id: 1, agent_name: "Adriel", call_id: "1234567", call_date: start, date_range: null, category: "BG 1", score: 3,
      }]);
    }
    if (url.hostname === "generativelanguage.googleapis.com" && url.pathname.endsWith(":generateContent")) {
      if (generation++ === 0) return Response.json({ candidates: [{ content: { role: "model", parts: [{
        functionCall: { name: "summarize_agent_coaching", args: { agent_name: "Adriel" } },
      }] }, finishReason: "STOP" }] });
      summary = JSON.parse(init.body).contents.flatMap((item) => item.parts).find((part) => part.functionResponse).functionResponse.response.result;
      return Response.json({ candidates: [{ content: { role: "model", parts: [{ text: "No qualifying calls" }] }, finishReason: "STOP" }] });
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  try {
    const response = await POST(new Request("https://dashboard.test/api/chat", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "How can Adriel improve?", startDate: "2020-01-01", endDate: "2020-01-31" }),
    }));
    assert.equal(response.status, 200);
    assert.equal(summary.start_date, start);
    assert.equal(summary.end_date, end);
    assert.equal(summary.qualifying_calls, 0);
  } finally {
    global.fetch = originalFetch;
    process.env = originalEnv;
  }
});
