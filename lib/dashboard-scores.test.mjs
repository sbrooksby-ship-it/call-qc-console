import assert from "node:assert/strict";
import test from "node:test";
import { deduplicateCallCategories } from "./dashboard-scores.ts";

const row = (callKey, call, category, score) => ({ callKey, call, category, score });

test("prefers unsuffixed categories regardless of input order without mutating source rows", () => {
  const rows = [
    row("a", "123 (Sales)", "BG 1", 5),
    row("a", "123", "BG 1", 2),
    row("a", "123 (Care)", "BG 2", 4),
    row("a", "123", "BG 3", 3),
  ];
  assert.deepEqual(deduplicateCallCategories(rows).map((item) => item.score), [2, 4, 3]);
  assert.equal(deduplicateCallCategories([...rows].reverse()).find((item) => item.category === "BG 1").score, 2);
  assert.equal(rows.length, 4);
});

test("deduplicates suffix-only variants deterministically and keeps unrelated calls and categories", () => {
  const rows = [
    row("a", "123 (Sales)", "BG 1", 5),
    row("a", "123 (Care)", "BG 1", 2),
    row("a", "123 (Sales)", "BG 2", 3),
    row("b", "123", "BG 1", 4),
    row("c", "123 (Sales extra)", "BG 1", 1),
  ];
  assert.deepEqual(deduplicateCallCategories(rows).map((item) => item.score), [2, 3, 4, 1]);
  assert.deepEqual(deduplicateCallCategories([...rows].reverse()).map((item) => item.score), [1, 4, 3, 2]);
});

test("does not hide repeated categories on the same ID or cap genuine over-180 scores", () => {
  const rows = Array.from({ length: 37 }, (_, i) => row("a", "123", `Q ${i}`, 5));
  rows.push(row("a", "123", "Q 0", 5), row("a", "123 (sales)", "Q 0", 1));
  const result = deduplicateCallCategories(rows);
  assert.equal(result.length, 38);
  assert.equal(result.reduce((sum, item) => sum + item.score, 0), 190);
});
