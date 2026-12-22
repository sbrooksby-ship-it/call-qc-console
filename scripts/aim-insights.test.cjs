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

const metrics = compile("lib/dashboard-metrics.ts");
const { aimRankings, monthWeeks, previousPeriod } = compile("lib/aim-insights.ts", { "./dashboard-metrics": metrics });

function call(agent, callId, date, callType, bgScores, count = 6) {
  const categories = ["BG 1", "BG 2", "ARC 1", "ARC 2", "ARC 3", "OE 1"];
  return categories.slice(0, count).map((category, index) => ({
    id: `${callId}-${index}`, agent, call: callId, callKey: `${date}-${agent}-${callId}`,
    date, callType, category, score: index < 2 ? bgScores[index] : 2,
    jevProbability: null, jevStatus: "",
  }));
}

test("weeks are Monday through Sunday clipped to the selected month", () => {
  assert.deepEqual(monthWeeks("2024-02"), [
    { start: "2024-02-01", end: "2024-02-04" },
    { start: "2024-02-05", end: "2024-02-11" },
    { start: "2024-02-12", end: "2024-02-18" },
    { start: "2024-02-19", end: "2024-02-25" },
    { start: "2024-02-26", end: "2024-02-29" },
  ]);
  assert.deepEqual(monthWeeks("2026-13"), []);
});

test("ranks eligible calls and per-agent section averages within period and call type", () => {
  const rows = [
    ...call("Alice", "11", "2026-03-03", "Sales", [4, 3]),
    ...call("Alice", "12", "2026-03-10", "Sales", [1, 1]),
    ...call("Alice", "13", "2026-03-04", "Care", [3, 3]),
    ...call("Bob", "21", "2026-03-02", "Sales", [5, 5]),
    ...call("Eve", "31", "2026-03-02", "Sales", [5, 5], 5),
    ...call("Bob", "22", "2026-04-01", "Sales", [5, 5]),
  ];
  const rankings = aimRankings(rows, { start: "2026-03-01", end: "2026-03-31" }, "Sales", "Beginning");
  assert.equal(rankings.callCount, 3);
  assert.deepEqual(rankings.topCalls.map((item) => item.call), ["21", "11", "12"]);
  assert.equal(rankings.topCalls[1].agentCallCount, 2);
  assert.equal(rankings.topCalls[0].percentage, 18 / 180 * 100);
  assert.deepEqual(rankings.sectionAgents.map(({ agent, rawScore, percentage, callCount }) =>
    ({ agent, rawScore, percentage, callCount })), [
    { agent: "Bob", rawScore: 10, percentage: 100, callCount: 1 },
    { agent: "Alice", rawScore: 4.5, percentage: 45, callCount: 2 },
  ]);

  const week = aimRankings(rows, { start: "2026-03-02", end: "2026-03-08" }, "All", "Beginning");
  assert.equal(week.callCount, 3);
  assert.equal(week.sectionAgents.find((item) => item.agent === "Alice").callCount, 2);
  assert.equal(aimRankings(rows, { start: "2026-02-01", end: "2026-02-28" }, "All", "Beginning").callCount, 0);
});

test("limits the highest individual call scores to five", () => {
  const rows = Array.from({ length: 7 }, (_, index) =>
    call("Agent", String(index), "2026-03-01", "Sales", [Math.min(index, 5), Math.max(0, index - 5)])).flat();
  const rankings = aimRankings(rows, { start: "2026-03-01", end: "2026-03-31" }, "All", "Beginning");
  assert.deepEqual(rankings.topCalls.map((item) => item.call), ["6", "5", "4", "3", "2"]);
  assert.equal(rankings.topCalls[0].agentCallCount, 7);
});

test("limits the highest section averages to five agents", () => {
  const rows = Array.from({ length: 7 }, (_, index) =>
    call(`Agent ${index}`, String(index), "2026-03-01", "Care",
      [Math.min(index, 5), Math.max(0, index - 5)])).flat();
  const rankings = aimRankings(rows, { start: "2026-03-01", end: "2026-03-31" }, "Care", "Beginning");
  assert.deepEqual(rankings.sectionAgents.map((item) => item.agent), ["Agent 6", "Agent 5", "Agent 4", "Agent 3", "Agent 2"]);
});

test("minimum calls filters all agents before the top-five cut without affecting calls or the benchmark", () => {
  const rows = [
    ...Array.from({ length: 5 }, (_, i) => call(`Small ${i}`, `small-${i}`, "2026-03-02", "Care", [5, 5])).flat(),
    ...Array.from({ length: 5 }, (_, i) => call("Established", `large-${i}`, "2026-03-03", "Care", [3, 3])).flat(),
    ...call("Other type", "sales", "2026-03-03", "Sales", [5, 5]),
  ];
  const range = { start: "2026-03-01", end: "2026-03-07" };
  const all = aimRankings(rows, range, "Care", "Beginning");
  const minimum = aimRankings(rows, range, "Care", "Beginning", 5);
  assert.equal(all.sectionAgents.length, 5);
  assert.deepEqual(minimum.sectionAgents.map((agent) => agent.agent), ["Established"]);
  assert.equal(minimum.callCount, 10);
  assert.deepEqual(minimum.topCalls, all.topCalls);
  assert.equal(minimum.teamAverage, 80);
  assert.equal(minimum.teamAverage, all.teamAverage);
});

test("daily chart series use qualifying calls, include zero-volume days, and track the selected section leader", () => {
  const rows = [
    ...call("Alice", "a", "2026-03-02", "Care", [4, 4]),
    ...call("Alice", "b", "2026-03-02", "Care", [2, 2]),
    ...call("Alice", "c", "2026-03-03", "Care", [5, 5]),
    ...call("Incomplete", "d", "2026-03-03", "Care", [5, 5], 5),
  ];
  const result = aimRankings(rows, { start: "2026-03-01", end: "2026-03-04" }, "All", "Beginning");
  assert.deepEqual(result.dailyCalls, [
    { date: "2026-03-01", count: 0 }, { date: "2026-03-02", count: 2 },
    { date: "2026-03-03", count: 1 }, { date: "2026-03-04", count: 0 },
  ]);
  assert.deepEqual(result.leaderDailyScores, [
    { date: "2026-03-02", percentage: 60 }, { date: "2026-03-03", percentage: 100 },
  ]);
  const empty = aimRankings(rows, { start: "2026-03-01", end: "2026-03-04" }, "Sales", "Beginning");
  assert.equal(empty.teamAverage, null);
  assert.deepEqual(empty.leaderDailyScores, []);
});

test("team benchmark is weighted by section calls, including agents outside the top five", () => {
  const rows = [
    ...call("Small", "a", "2026-03-02", "Care", [5, 5]),
    ...Array.from({ length: 4 }, (_, i) => call("Large", `b-${i}`, "2026-03-02", "Care", [1, 1])).flat(),
  ];
  const result = aimRankings(rows, { start: "2026-03-01", end: "2026-03-07" }, "All", "Beginning");
  assert.equal(result.teamAverage, 36);
});

test("previous period covers an equal number of days across month and year boundaries", () => {
  assert.deepEqual(previousPeriod({ start: "2026-03-01", end: "2026-03-07" }), { start: "2026-02-22", end: "2026-02-28" });
  assert.deepEqual(previousPeriod({ start: "2026-01-01", end: "2026-01-31" }), { start: "2025-12-01", end: "2025-12-31" });
  assert.deepEqual(previousPeriod({ start: "2024-03-01", end: "2024-03-01" }), { start: "2024-02-29", end: "2024-02-29" });
});
