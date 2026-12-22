const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const filename = path.resolve("components/AssistantAnswer.tsx");
const component = new Module(filename, module);
component.filename = filename;
component.paths = Module._nodeModulePaths(path.dirname(filename));
component._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
}).outputText, filename);
const AssistantAnswer = component.exports.default;

test("renders readable paragraphs, bullets, emphasis and call IDs safely", () => {
  const html = renderToStaticMarkup(React.createElement(AssistantAnswer, {
    text: "Examples:\n\n* **Product surplus:** Call `9488304`.\n* **Price:** <script>alert(1)</script>",
  }));
  assert.match(html, /<ul /);
  assert.match(html, /<strong [^>]+>Product surplus:<\/strong>/);
  assert.match(html, /<code [^>]+>9488304<\/code>/);
  assert.doesNotMatch(html, /\*\*|<script>/);
  assert.match(html, /&lt;script&gt;/);
});
