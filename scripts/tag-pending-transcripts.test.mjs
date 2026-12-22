import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { makeDatabase } from "./sync-drive-transcripts.mjs";
import { main, tagPending } from "./tag-pending-transcripts.mjs";

const insight = {
  intent: "billing", sentiment: "negative", resolution_status: "unknown",
  product: null, escalation_reason: null, summary: ["one", "two", "three"],
  satisfaction: "unknown", cancellation_intent: "not_expressed", dissatisfaction_reason: null,
  competitors: [], follow_up_requested: "unknown", escalation_requested: "no",
};

function installGeminiMock(t, responseForText = () => insight) {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  let calls = 0;
  globalThis.fetch = async (input, init) => {
    assert.equal(new URL(input).hostname, "generativelanguage.googleapis.com");
    const body = JSON.parse(init.body);
    calls += 1;
    const value = responseForText(body.contents[0].parts[0].text, calls);
    if (value instanceof Response) return value;
    return Response.json({ candidates: [{ content: { parts: [{ text: typeof value === "string" ? value : JSON.stringify(value) }] } }] });
  };
  return () => calls;
}

function databaseFor(items) {
  const saved = [];
  return {
    saved,
    async nextPendingTag(afterId) {
      return items.filter((item) => (afterId === null || BigInt(item.id) > BigInt(afterId))
        && !saved.some((payload) => payload.p_transcript_id === item.id)).slice(0, 1);
    },
    async rpc(name, payload) {
      assert.equal(name, "save_transcript_insight_v2");
      saved.push(payload);
    },
  };
}

test("queries untagged transcripts in ID order using a cursor", async (t) => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    assert.equal(url.pathname, "/rest/v1/call_transcripts");
    assert.equal(url.searchParams.get("select"), "id,transcript_text,call_transcript_insights!left(transcript_id)");
    assert.equal(url.searchParams.get("call_transcript_insights"), "is.null");
    assert.equal(url.searchParams.get("transcript_text"), "not.is.null");
    assert.equal(url.searchParams.get("id"), "gt.113");
    assert.equal(url.searchParams.get("order"), "id.asc");
    assert.equal(url.searchParams.get("limit"), "1");
    return Response.json([{ id: 114, transcript_text: "test", call_transcript_insights: [] }]);
  };
  const rows = await makeDatabase("https://example.test", "fake-key").nextPendingTag(113);
  assert.equal(rows[0].id, 114);
});

test("continues after exhausted validation retries and preserves failed transcripts for another run", async (t) => {
  const count = installGeminiMock(t, (text) => text === "bad" ? { ...insight, dissatisfaction_reason: 42 } : insight);
  const database = databaseFor([{ id: 113, transcript_text: "bad" }, { id: 114, transcript_text: "good" }]);
  assert.deepEqual(await tagPending(database, "fake-key"), { processed: 1, failed: 1, complete: false, hasMore: false, afterId: 114 });
  assert.equal(count(), 4);
  assert.equal(database.saved.length, 1);
  assert.equal(database.saved[0].p_transcript_id, 114);
  assert.equal(database.saved[0].p_source_hash, createHash("md5").update("good").digest("hex"));
  assert.deepEqual((await database.nextPendingTag(null)).map((row) => row.id), [113]);
});

test("saves a blank dissatisfaction reason as null and logs no model text", async (t) => {
  const count = installGeminiMock(t, () => ({ ...insight, dissatisfaction_reason: "  " }));
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (message) => warnings.push(message);
  t.after(() => { console.warn = originalWarn; });
  const database = databaseFor([{ id: 152, transcript_text: "private transcript" }]);
  assert.deepEqual(await tagPending(database, "fake-key"), { processed: 1, failed: 0, complete: true, hasMore: false, afterId: 152 });
  assert.equal(count(), 1);
  assert.equal(database.saved[0].p_extra.dissatisfaction_reason, null);
  assert.deepEqual(warnings, ["Analysis validation: blank dissatisfaction reason treated as not provided."]);
});

test("saves an omitted dissatisfaction reason as null without retrying", async (t) => {
  const { dissatisfaction_reason: _reason, ...missingReason } = insight;
  const count = installGeminiMock(t, () => missingReason);
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (message) => warnings.push(message);
  t.after(() => { console.warn = originalWarn; });
  const database = databaseFor([{ id: 337, transcript_text: "private transcript" }]);
  assert.deepEqual(await tagPending(database, "fake-key"), { processed: 1, failed: 0, complete: true, hasMore: false, afterId: 337 });
  assert.equal(count(), 1);
  assert.equal(database.saved[0].p_extra.dissatisfaction_reason, null);
  assert.deepEqual(warnings, ["Analysis validation: missing dissatisfaction reason treated as not provided."]);
});

test("asks for an overlong dissatisfaction reason to be shortened before saving", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const warnings = [];
  const instructions = [];
  t.after(() => { globalThis.fetch = originalFetch; console.warn = originalWarn; });
  console.warn = (message) => warnings.push(message);
  globalThis.fetch = async (_, init) => {
    instructions.push(JSON.parse(init.body).systemInstruction.parts[0].text);
    const result = { ...insight, dissatisfaction_reason: instructions.length === 1 ? "sensitive".repeat(30) : "Billing issue" };
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }] });
  };
  const database = databaseFor([{ id: 335, transcript_text: "private transcript" }]);
  assert.deepEqual(await tagPending(database, "fake-key"), { processed: 1, failed: 0, complete: true, hasMore: false, afterId: 335 });
  assert.equal(database.saved[0].p_extra.dissatisfaction_reason, "Billing issue");
  assert.match(instructions[1], /Shorten dissatisfaction_reason to 200 characters or fewer/);
  assert.deepEqual(warnings, ["Analysis validation failed: Invalid dissatisfaction reason: exceeds 200 characters."]);
});

test("retries malformed output and saves only a validated result", async (t) => {
  const count = installGeminiMock(t, (_, calls) => calls === 1 ? { ...insight, sentiment: "invalid" } : insight);
  const database = databaseFor([{ id: 44, transcript_text: "test" }]);
  assert.deepEqual(await tagPending(database, "fake-key"), { processed: 1, failed: 0, complete: true, hasMore: false, afterId: 44 });
  assert.equal(count(), 2);
  assert.equal(database.saved[0].p_sentiment, "negative");
});

test("retries invalid JSON and other invalid fields before saving", async (t) => {
  const count = installGeminiMock(t, (_, calls) => calls === 1 ? "not json"
    : calls === 2 ? { ...insight, resolution_status: "invalid" } : insight);
  const database = databaseFor([{ id: 44, transcript_text: "test" }]);
  assert.deepEqual(await tagPending(database, "fake-key"), { processed: 1, failed: 0, complete: true, hasMore: false, afterId: 44 });
  assert.equal(count(), 3);
  assert.equal(database.saved[0].p_resolution_status, "unknown");
});

test("caps attempted transcripts including validation failures", async (t) => {
  const count = installGeminiMock(t, (text) => text === "bad" ? { ...insight, summary: [] } : insight);
  const items = Array.from({ length: 502 }, (_, index) => ({
    id: index + 1, transcript_text: index === 0 ? "bad" : index === 500 ? " " : "good",
  }));
  const database = databaseFor(items);
  const first = await tagPending(database, "fake-key");
  assert.deepEqual(first, { processed: 499, failed: 1, complete: false, hasMore: true, afterId: 501 });
  assert.equal(count(), 502);
  assert.equal(database.saved.length, 499);
  assert.equal(database.saved.at(-1).p_transcript_id, 500);
  const second = await tagPending(database, "fake-key", first.afterId);
  assert.deepEqual(second, { processed: 1, failed: 0, complete: true, hasMore: false, afterId: 502 });
  assert.equal(database.saved.at(-1).p_transcript_id, 502);
  assert.equal(database.saved.length, 500);
  assert.deepEqual((await database.nextPendingTag(null)).map((row) => row.id), [1]);
});

test("reports completion when exactly 500 transcripts were pending", async (t) => {
  installGeminiMock(t);
  const database = databaseFor(Array.from({ length: 500 }, (_, index) => ({ id: index + 1, transcript_text: "good" })));
  assert.deepEqual(await tagPending(database, "fake-key"), { processed: 500, failed: 0, complete: true, hasMore: false, afterId: 500 });
});

test("publishes a continuation cursor even when some analyses fail validation", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "tag-batch-"));
  const output = path.join(dir, "output");
  await writeFile(output, "");
  const original = globalThis.fetch;
  t.after(async () => { globalThis.fetch = original; await rm(dir, { recursive: true }); });
  let saved = 0;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === "database.test" && url.pathname.endsWith("/call_transcripts")) {
      const after = Number(url.searchParams.get("id")?.slice(3) || 0);
      return Response.json(after >= 501 ? [] : [{ id: after + 1, transcript_text: after === 0 ? "bad" : "good" }]);
    }
    if (url.hostname === "database.test" && url.pathname.endsWith("/rpc/save_transcript_insight_v2")) {
      saved += 1;
      return new Response(null, { status: 204 });
    }
    assert.equal(url.hostname, "generativelanguage.googleapis.com");
    const value = JSON.parse(init.body).contents[0].parts[0].text === "bad" ? { ...insight, sentiment: "invalid" } : insight;
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] });
  };
  await assert.rejects(main({
    NEXT_PUBLIC_SUPABASE_URL: "https://database.test", SUPABASE_SERVICE_ROLE_KEY: "test",
    GEMINI_API_KEY: "test", TAG_PRIOR_FAILED: "2", GITHUB_OUTPUT: output,
  }), /499 transcripts tagged; 1 failed validation.*3 failed in this pass/);
  assert.equal(saved, 499);
  assert.equal(await readFile(output, "utf8"), "has_more=true\nafter_id=500\nfailed_so_far=3\n");
  await writeFile(output, "");
  await assert.rejects(main({
    NEXT_PUBLIC_SUPABASE_URL: "https://database.test", SUPABASE_SERVICE_ROLE_KEY: "test",
    GEMINI_API_KEY: "test", TAG_AFTER_ID: "500", TAG_PRIOR_FAILED: "3", GITHUB_OUTPUT: output,
  }), /1 transcripts tagged; 0 failed validation.*3 failed in this pass/);
  assert.equal(saved, 500);
  assert.equal(await readFile(output, "utf8"), "has_more=false\nafter_id=501\nfailed_so_far=3\n");
});

test("rejects malformed continuation inputs before contacting services", async () => {
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: "https://database.test", SUPABASE_SERVICE_ROLE_KEY: "test", GEMINI_API_KEY: "test",
  };
  await assert.rejects(main({ ...env, TAG_AFTER_ID: "1\nhas_more=true" }), /Invalid tagging continuation cursor/);
  await assert.rejects(main({ ...env, TAG_AFTER_ID: "9223372036854775808" }), /Invalid tagging continuation cursor/);
  await assert.rejects(main({ ...env, TAG_PRIOR_FAILED: "-1" }), /Invalid tagging failure count/);
});

test("skips empty text and rejects unordered queue results", async (t) => {
  const count = installGeminiMock(t);
  const database = databaseFor([{ id: 1, transcript_text: "  " }, { id: 2, transcript_text: "good" }]);
  assert.deepEqual(await tagPending(database, "fake-key"), { processed: 1, failed: 0, complete: true, hasMore: false, afterId: 2 });
  assert.equal(count(), 1);
  await assert.rejects(tagPending({ async nextPendingTag() { return [{ id: 1, transcript_text: " " }]; } }, "fake-key"), /not ordered/);
});

test("stops on request or save errors instead of treating them as validation failures", async (t) => {
  const count = installGeminiMock(t, () => new Response(null, { status: 400 }));
  const database = databaseFor([{ id: 1, transcript_text: "good" }]);
  await assert.rejects(tagPending(database, "fake-key"), /Analysis request failed \(400\)/);
  assert.equal(count(), 1);
});

test("surfaces save errors", async (t) => {
  installGeminiMock(t);
  const database = databaseFor([{ id: 1, transcript_text: "good" }]);
  database.rpc = async () => { throw new Error("save failed"); };
  await assert.rejects(tagPending(database, "fake-key"), /save failed/);
});
