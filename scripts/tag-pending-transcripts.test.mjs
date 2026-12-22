import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { tagPending } from "./tag-pending-transcripts.mjs";

const text = "synthetic transcript";
const hash = createHash("md5").update(text).digest("hex");
const insight = {
  intent: "billing", sentiment: "negative", resolution_status: "unknown",
  product: null, escalation_reason: null, summary: ["one", "two", "three"],
  satisfaction: "unknown", cancellation_intent: "not_expressed", dissatisfaction_reason: null,
  competitors: [], follow_up_requested: "unknown", escalation_requested: "no",
};

function installGeminiMock(t) {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  let calls = 0;
  globalThis.fetch = async (input, init) => {
    assert.equal(new URL(input).hostname, "generativelanguage.googleapis.com");
    assert.equal(JSON.parse(init.body).contents[0].parts[0].text, text);
    calls += 1;
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(insight) }] } }] });
  };
  return () => calls;
}

test("tags missing transcripts, saves verified source hash and reports completion", async (t) => {
  const count = installGeminiMock(t);
  let queueCalls = 0;
  let saved;
  const database = {
    async rpc(name, payload) {
      if (name === "next_transcript_backfill") {
        assert.deepEqual(payload, { p_mode: "insights" });
        return queueCalls++ ? [] : [{ transcript_id: 7, transcript_text: text, source_hash: hash }];
      }
      assert.equal(name, "save_transcript_insight_v2");
      saved = payload;
      return null;
    },
  };
  assert.deepEqual(await tagPending(database, "fake-key"), { processed: 1, complete: true });
  assert.equal(count(), 1);
  assert.equal(saved.p_transcript_id, 7);
  assert.equal(saved.p_source_hash, hash);
  assert.equal(saved.p_intent, "billing");
  assert.equal(saved.p_extra.cancellation_intent, "not_expressed");
  assert.deepEqual(saved.p_summary, ["one", "two", "three"]);
});

test("stops at 100 and reports remaining work without analyzing the next transcript", async (t) => {
  const count = installGeminiMock(t);
  let saved = 0;
  const database = {
    async rpc(name) {
      if (name === "next_transcript_backfill") return [{ transcript_id: saved + 1, transcript_text: text, source_hash: hash }];
      assert.equal(name, "save_transcript_insight_v2");
      saved += 1;
    },
  };
  assert.deepEqual(await tagPending(database, "fake-key"), { processed: 100, complete: false });
  assert.equal(saved, 100);
  assert.equal(count(), 100);
});

test("reports completion when exactly 100 transcripts were pending", async (t) => {
  const count = installGeminiMock(t);
  let saved = 0;
  const database = {
    async rpc(name) {
      if (name === "next_transcript_backfill") {
        return saved === 100 ? [] : [{ transcript_id: saved + 1, transcript_text: text, source_hash: hash }];
      }
      saved += 1;
    },
  };
  assert.deepEqual(await tagPending(database, "fake-key"), { processed: 100, complete: true });
  assert.equal(count(), 100);
});

test("rejects a stale hash before sending text to Gemini", async (t) => {
  const count = installGeminiMock(t);
  const database = {
    async rpc() { return [{ transcript_id: 7, transcript_text: text, source_hash: "stale" }]; },
  };
  await assert.rejects(tagPending(database, "fake-key"), /inconsistent source hash/);
  assert.equal(count(), 0);
});

test("fails explicitly if saving fails", async (t) => {
  installGeminiMock(t);
  const database = {
    async rpc(name) {
      if (name === "next_transcript_backfill") return [{ transcript_id: 7, transcript_text: text, source_hash: hash }];
      throw new Error("save failed");
    },
  };
  await assert.rejects(tagPending(database, "fake-key"), /save failed/);
});
