import assert from "node:assert/strict";
import test from "node:test";
import { comparisonMonths, monthlyTrends } from "./monthly-trend.ts";

test("chooses calendar months across year boundaries", () => {
  assert.deepEqual(comparisonMonths(new Date(2026, 0, 15)), { current: "2026-01", previous: "2025-12" });
  assert.deepEqual(comparisonMonths(new Date(2026, 11, 15)), { current: "2026-12", previous: "2026-11" });
});

test("compares per-agent averages using only the two calendar months", () => {
  const scores = monthlyTrends([
    { agent: "Felix", date: "2026-12-01", percentage: 80 },
    { agent: "Felix", date: "2026-12-31", percentage: 90 },
    { agent: "Felix", date: "2026-11-30", percentage: 80 },
    { agent: "Felix", date: "2026-10-31", percentage: 0 },
    { agent: "Nestor", date: "2026-11-01", percentage: 90 },
    { agent: "Nestor", date: null, percentage: 100 },
  ], "2026-12", "2026-11");
  const felix = scores.get("Felix");
  assert.equal(felix.current.total / felix.current.count - felix.previous.total / felix.previous.count, 5);
  assert.deepEqual(scores.get("Nestor"), {
    current: { count: 0, total: 0 },
    previous: { count: 1, total: 90 },
  });
});
