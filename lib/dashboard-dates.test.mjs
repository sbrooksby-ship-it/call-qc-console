import assert from "node:assert/strict";
import test from "node:test";
import { callDateKey, effectiveCallDate, parseCallDate } from "./dashboard-dates.ts";
import { deduplicateCallCategories } from "./dashboard-scores.ts";

test("parses explicit years and only defaults yearless dates to 2026", () => {
  for (const [input, expected] of [
    ["2025-12-31", "2025-12-31"],
    ["2010-10-12", "2010-10-12"],
    ["10/12/10", "2010-10-12"],
    ["12/31/2024", "2024-12-31"],
    ["12/31/99", "2099-12-31"],
    ["1/2", "2026-01-02"],
    ["1/2-1/8", "2026-01-02"],
    ["1-2 to 1-8", "2026-01-02"],
    ["02/29/2024", "2024-02-29"],
  ]) {
    assert.equal(parseCallDate(input), expected, input);
  }
});

test("rejects invalid and unrecognized dates", () => {
  for (const input of ["", "2025-02-29", "13/2/2024", "1/2/123", "nonsense"]) {
    assert.equal(parseCallDate(input), null, input);
  }
});

test("prefers nonempty call_date, even if invalid, and falls back when missing", () => {
  assert.equal(effectiveCallDate("2025-10-02", "1/2-1/8"), "2025-10-02");
  assert.equal(effectiveCallDate("  ", "1/2-1/8"), "2026-01-02");
  assert.equal(effectiveCallDate(undefined, "1/2/24"), "2024-01-02");
  assert.equal(effectiveCallDate("bad", "1/2/24"), null);
});

test("groups calls by effective date, agent and normalized call ID", () => {
  const first = callDateKey(effectiveCallDate("2025-01-02", "1/1-1/7"), "Alice", "123 (Sales)");
  const same = callDateKey(effectiveCallDate(null, "01/02/2025"), "alice", "123");
  assert.equal(first, same);
  assert.notEqual(first, callDateKey("2026-01-02", "Alice", "123"));
  assert.notEqual(first, callDateKey("2025-01-02", "Bob", "123"));
  assert.notEqual(first, callDateKey("2025-01-02", "Alice", "456"));
});

test("groups and filters scored rows using inclusive effective dates", () => {
  const rawRows = [
    { callDate: "2025-01-02", dateRange: "1/1-1/7", agent: "Alice", call: "123", category: "BG 1" },
    { callDate: null, dateRange: "01/02/2025", agent: "Alice", call: "123", category: "BG 2" },
    { callDate: "", dateRange: "01/03/2025", agent: "Alice", call: "123", category: "BG 1" },
    { callDate: "2025-01-04", dateRange: "1/1-1/7", agent: "Alice", call: "123", category: "BG 1" },
  ];
  const rows = rawRows.map((row) => {
    const date = effectiveCallDate(row.callDate, row.dateRange);
    return { ...row, date, callKey: callDateKey(date, row.agent, row.call) };
  });
  const filtered = deduplicateCallCategories(rows).filter(
    (row) => row.date && row.date >= "2025-01-02" && row.date <= "2025-01-03",
  );
  assert.equal(filtered.length, 3);
  assert.equal(new Set(filtered.map((row) => row.callKey)).size, 2);
  assert.deepEqual([...new Set(filtered.map((row) => row.date))].sort(), ["2025-01-02", "2025-01-03"]);
});
