import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { backfill, isDecember22Call, validateExport } from "./backfill-score-export.mjs";

function row(n) {
  return {
    date_range: "12/21-12/25", agent_name: "Agent", call_id: String(1000000 + n),
    category: "Q1", criteria: "Question", score: 3, call_date: "12/22", call_type: "Care",
  };
}

test("export uses baseline and blocked-agent rules without URL Fetch", () => {
  let exported;
  let released = false;
  const rows = [row(0), row(1), { ...row(2), agent_name: "Blocked" }];
  const context = {
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => { released = true; } }) },
    sbLoadBaseline: () => new Set(["1000000"]),
    sbReadAgentTabs: () => ({ records: rows, invalidScores: 0 }),
    sbCallIdentity: (_date, _agent, id) => id,
    sbIsBlockedAgent: name => name === "Blocked",
    Utilities: { newBlob: text => text },
    DriveApp: { createFile: text => { exported = JSON.parse(text); } },
    console: { log() {} },
  };
  runInNewContext(`${readFileSync(new URL("./export-score-backfill.gs", import.meta.url), "utf8")}\nsbExportScoreBackfill();`, context);
  assert.equal(released, true);
  assert.deepEqual(exported.records, [row(1)]);
  assert.equal(validateExport(exported).length, 1);
});

test("validates the private export before processing", () => {
  const file = { version: 1, source: "sbExportScoreBackfill", created_at: "2026-12-22", records: [row(1)] };
  assert.equal(validateExport(file).length, 1);
  assert.throws(() => validateExport({ ...file, records: [{ ...row(1), score: 7 }] }), /invalid row/);
  assert.throws(() => validateExport({ ...file, records: [{ ...row(1), unknown: "x" }] }), /invalid row/);
  assert.throws(() => validateExport({ ...file, source: "other" }), /Invalid score export/);
});

test("preview looks up all batches without writes", async () => {
  let lookups = 0;
  const database = {
    async lookup(keys) {
      lookups++;
      return [{ input_index: keys.length - 1, hidden: true }];
    },
    async insert() { assert.fail("preview must not insert"); },
  };
  const counts = await backfill(Array.from({ length: 501 }, (_, i) => row(i)), database, "preview");
  assert.equal(lookups, 2);
  assert.deepEqual(counts, { scanned: 501, excluded: 0, withoutCallDate: 0, eligible: 2, missingCalls: 2, submitted: 0, inserted: 0 });
});

test("apply sends only missing rows, retains hidden state and reports actual insertions", async () => {
  const writes = [];
  const database = {
    async lookup() { return [{ input_index: 1, hidden: true }, { input_index: 2, hidden: false }]; },
    async insert(rows) { writes.push(rows); return [{ id: 12 }]; },
  };
  const counts = await backfill([row(0), row(1), row(2)], database, "apply");
  assert.deepEqual(writes[0].map(r => [r.call_id, r.dashboard_hidden]), [["1000001", true], ["1000002", false]]);
  assert.deepEqual(counts, { scanned: 3, excluded: 0, withoutCallDate: 0, eligible: 2, missingCalls: 2, submitted: 2, inserted: 1 });
});

test("date scope excludes missing, other, and unsupported dates even when the week matches", async () => {
  for (const date of ["12/22", "12-22-26", "12/22/2026", "2026-12-22"]) {
    assert.equal(isDecember22Call({ call_date: date }), true);
  }
  for (const date of [null, "", "12/21", "12/22/25", "12/22-12/25", "bad"]) {
    assert.equal(isDecember22Call({ call_date: date, date_range: "12/22-12/25" }), false);
  }
  const lookedUp = [];
  const inserted = [];
  const database = {
    async lookup(keys) {
      lookedUp.push(...keys);
      return keys.map(k => ({ input_index: k.input_index, hidden: false }));
    },
    async insert(rows) {
      inserted.push(...rows);
      return rows.map((_, id) => ({ id }));
    },
  };
  const counts = await backfill([
    row(0), { ...row(1), call_date: null }, { ...row(2), call_date: "12/23" },
    { ...row(3), call_date: "12/22/2026" },
  ], database, "apply");
  assert.deepEqual(lookedUp.map(k => k.call_id), ["1000000", "1000003"]);
  assert.deepEqual(inserted.map(r => r.call_id), ["1000000", "1000003"]);
  assert.equal(counts.excluded, 2);
  assert.equal(counts.withoutCallDate, 1);
});

test("writes in batches and stops on invalid or failed lookup", async () => {
  const lengths = [];
  const database = {
    async lookup(keys) { return keys.map(k => ({ input_index: k.input_index, hidden: false })); },
    async insert(rows) { lengths.push(rows.length); return rows.map((_, id) => ({ id })); },
  };
  await backfill(Array.from({ length: 401 }, (_, i) => row(i)), database, "apply");
  assert.deepEqual(lengths, [200, 200, 1]);
  await assert.rejects(backfill([row(1)], {
    async lookup() { return [{ input_index: 0, hidden: false }, { input_index: 0, hidden: false }]; },
    async insert() { assert.fail("invalid lookup must not write"); },
  }, "apply"), /Invalid missing-score lookup/);
});
