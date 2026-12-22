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
  loaded.require = (name) => overrides[name] ?? originalRequire(name);
  loaded._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, filename);
  return loaded.exports;
}

test("renders a collapsed cancellation breakdown with original labels and correct totals", () => {
  const overview = {
    eligible: 20, tagged: 20, undated: 0, suggested: 20,
    topics: [
      { label: "Cancel Subscription", count: 8 },
      { label: "Account Cancellation", count: 5 },
      { label: "Cancel Order", count: 7 },
    ],
    sentiments: [], outcomes: [], satisfaction: [], cancellation: [],
    followups: [], escalations: [], reasons: [], competitors: [], daily: [],
  };
  let stateIndex = 0;
  const { default: AIInsights } = compile("components/AIInsights.tsx", {
    react: { ...React, useState: (initial) => [stateIndex++ === 2 ? overview : initial, () => {}] },
    "@/lib/insight-topics": compile("lib/insight-topics.ts"),
  });
  const html = renderToStaticMarkup(React.createElement(AIInsights, {
    secret: "", setSecret: () => {}, onBack: () => {},
  }));
  const details = html.match(/<details\b[^>]*>[\s\S]*?<\/details>/g);
  assert.equal(details.length, 1);
  assert.doesNotMatch(details[0], /<details[^>]*\bopen\b/);
  assert.match(details[0], /<summary[^>]*>[\s\S]*Account &amp; subscription cancellation[\s\S]*13 · 65\.0%/);
  assert.match(details[0], /Cancel Subscription<\/span><span[^>]*>8<\/span>/);
  assert.match(details[0], /Account Cancellation<\/span><span[^>]*>5<\/span>/);
  assert.doesNotMatch(details[0], /Cancel Order/);
  assert.match(html, /Cancel Order<\/span><span[^>]*>7 · 35\.0%/);
});
