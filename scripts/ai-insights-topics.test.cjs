const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function compile(relativePath, overrides = {}) {
  const filename = path.resolve(relativePath);
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const originalRequire = loaded.require.bind(loaded);
  loaded.require = (name) => overrides[name] ?? (name === "./InsightTranscripts" ? { default: () => null } : originalRequire(name));
  loaded._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, filename);
  return loaded.exports;
}

test("renders merged reasons without dropdowns and meaningful topic details with accurate percentages", () => {
  const overview = {
    eligible: 20, tagged: 20, undated: 0, suggested: 20,
    topics: [
      { label: "Cancel Subscription", count: 100 },
      { label: "Account Cancellation", count: 48 },
      { label: "Account Cancellation And Billing Inquiry", count: 2 },
      { label: "Cancel Order", count: 7 },
      { label: "Restart subscription", count: 7 },
      { label: "Account reactivation and order placement", count: 3 },
      { label: "Delay upcoming shipment", count: 4 },
    ],
    sentiments: [], outcomes: [], satisfaction: [], cancellation: [],
    followups: [], escalations: [],
    reasons: [
      { label: "Accumulated Surplus Of Product", count: 2 },
      { label: "Accumulated Product Surplus And High Cost", count: 1 },
      { label: "Cannot Afford The Product Anymore", count: 1 },
    ],
    reason_count: 4, competitors: [{ label: "Example competitor", count: 1 }], daily: [],
  };
  let stateIndex = 0;
  const { default: AIInsights } = compile("components/AIInsights.tsx", {
    react: { ...React, useState: (initial) => [stateIndex++ === 2 ? overview : initial, () => {}] },
    "@/lib/insight-topics": compile("lib/insight-topics.ts"),
  });
  const html = renderToStaticMarkup(React.createElement(AIInsights, {
    secret: "", setSecret: () => {}, onBack: () => {},
  }));
  const details = html.match(/<details\b[^>]*>[\s\S]*?<\/details>/g)
    .filter((entry) => entry.includes("additional details"));
  assert.equal(details.length, 2);
  assert.doesNotMatch(details[0], /<details[^>]*\bopen\b/);
  assert.match(details[0], /<summary[^>]*>[\s\S]*Account &amp; subscription cancellation[\s\S]*150 · 87\.7%/);
  assert.doesNotMatch(details[0], /Cancel Subscription<\/span>/);
  assert.doesNotMatch(details[0], /Account Cancellation<\/span>/);
  assert.match(details[0], /Billing inquiry[\s\S]*?2 · 1\.3%/);
  assert.doesNotMatch(details[0], /Account Cancellation And Billing Inquiry/);
  assert.doesNotMatch(details[0], /Cancel Order/);
  assert.match(details[1], /Account &amp; subscription reactivation[\s\S]*10 · 5\.8%/);
  assert.match(details[1], /Order placement[\s\S]*?3 · 30\.0%/);
  assert.match(html, /Account &amp; subscription pause or hold<\/button><span[^>]*>4 · 2\.3%/);
  assert.match(html, /Order cancellation \(individual order\)<\/button><span[^>]*>7 · 4\.1%/);
  assert.match(html, /Too much product[\s\S]*?3 · 75\.0%/);
  assert.match(html, /Cost or affordability[\s\S]*?2 · 50\.0%/);
  assert.match(html, /A call may appear in multiple groups/);
  assert.doesNotMatch(html, /Competitor mentions|Example competitor/);
});

test("filters topics and reasons without changing their percentage denominators", () => {
  const overview = {
    eligible: 10, tagged: 10, undated: 0, suggested: 0,
    topics: [{ label: "Cancel Subscription", count: 6 }, { label: "Cancel Order", count: 4 }],
    sentiments: [], outcomes: [{ label: "resolved", count: 7 }, { label: "unknown", count: 3 }],
    satisfaction: [], cancellation: [], followups: [], escalations: [],
    reasons: [{ label: "Surplus of product", count: 3 }, { label: "Cannot afford the product", count: 2 }],
    reason_count: 5, daily: [],
  };
  let stateIndex = 0;
  const { default: AIInsights } = compile("components/AIInsights.tsx", {
    react: { ...React, useState: (initial) => {
      const index = stateIndex++;
      return [index === 2 ? overview : index === 8 ? "order" : initial === "All" ? "Pricing" : initial, () => {}];
    } },
    "@/lib/insight-topics": compile("lib/insight-topics.ts"),
  });
  const html = renderToStaticMarkup(React.createElement(AIInsights, {
    secret: "", setSecret: () => {}, onBack: () => {},
  }));
  assert.match(html, /Order cancellation \(individual order\)<\/button><span[^>]*>4 · 40\.0%/);
  assert.doesNotMatch(html, /Account &amp; subscription cancellation<\/button>/);
  assert.match(html, /Cost or affordability<\/button><span[^>]*>2 · 40\.0%/);
  assert.doesNotMatch(html, /Too much product<\/button>/);
  assert.match(html, /AI-estimated resolution[\s\S]*70\.0%[\s\S]*7 of 10 tagged calls marked resolved/);
});

test("shows sentiment, status and request counts including unknown and not-analyzed calls", () => {
  const overview = {
    eligible: 20, tagged: 20, undated: 0, suggested: 0, topics: [],
    sentiments: [{ label: "positive", count: 8 }, { label: "neutral", count: 10 }, { label: "unknown", count: 2 }],
    outcomes: [{ label: "resolved", count: 15 }, { label: "unresolved", count: 3 }, { label: "unknown", count: 2 }],
    satisfaction: [], cancellation: [{ label: "expressed", count: 7 }, { label: "not_analyzed", count: 13 }],
    followups: [{ label: "yes", count: 2 }, { label: "no", count: 15 }, { label: "unknown", count: 3 }],
    escalations: [{ label: "no", count: 10 }, { label: "not_analyzed", count: 10 }],
    reasons: [{ label: "Surplus of product", count: 3 }], reason_count: 3, daily: [],
  };
  let stateIndex = 0;
  const { default: AIInsights } = compile("components/AIInsights.tsx", {
    react: { ...React, useState: (initial) => [stateIndex++ === 2 ? overview : initial, () => {}] },
    "@/lib/insight-topics": compile("lib/insight-topics.ts"),
  });
  const html = renderToStaticMarkup(React.createElement(AIInsights, { secret: "", setSecret: () => {}, onBack: () => {} }));
  const section = (heading) => html.slice(html.indexOf(`>${heading}</h3>`), html.indexOf("</section>", html.indexOf(`>${heading}</h3>`)));
  assert.match(section("AI sentiment"), /aria-label="Sentiment breakdown"[\s\S]*positive[\s\S]*8 · 40\.0%/);
  assert.match(section("AI sentiment"), /unknown[\s\S]*2 · 10\.0%/);
  const status = section("Issue status");
  assert.match(status, /resolved[\s\S]*15 · 75\.0%/);
  assert.match(status, /unknown[\s\S]*2 · 10\.0%/);
  assert.equal((status.match(/h-3 overflow-hidden/g) ?? []).length, 1);
  assert.doesNotMatch(status, /h-1\.5/);
  assert.match(section("Expressed cancellation intent"), /Not analyzed for this field[\s\S]*13 · 65\.0%/);
  assert.match(section("Follow-up requested"), /2 <span[^>]*>· 10\.0% requested/);
  assert.match(section("Follow-up requested"), /unknown<\/button>: 3 · 15\.0%/);
  assert.match(section("Escalation requested"), /0 <span[^>]*>· 0\.0% requested/);
  assert.match(section("Escalation requested"), /Not analyzed for this field<\/button>: 10 · 50\.0%/);
  assert.match(section("Reasons for dissatisfaction"), /Too much product[\s\S]*Surplus/);
});
