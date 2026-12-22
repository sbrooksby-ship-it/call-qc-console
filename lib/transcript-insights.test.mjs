import assert from "node:assert/strict";
import test from "node:test";
import { validateInsight } from "./transcript-insights.mjs";

const valid = {
  intent: " Billing question ",
  sentiment: "negative",
  resolution_status: "unknown",
  product: null,
  escalation_reason: null,
  summary: ["Issue described", "Agent investigated", "Outcome unclear"],
  satisfaction: "unknown", cancellation_intent: "not_expressed", dissatisfaction_reason: null,
  competitors: [], follow_up_requested: "unknown", escalation_requested: "no",
};

test("validates and normalizes a suggested transcript analysis", () => {
  assert.equal(validateInsight(valid).intent, "Billing question");
  assert.equal(validateInsight(valid).product, null);
});

test("normalizes missing and blank dissatisfaction reasons and retains meaningful text", () => {
  for (const reason of ["", "  \n "]) {
    assert.equal(validateInsight({ ...valid, dissatisfaction_reason: reason }).dissatisfaction_reason, null);
  }
  assert.equal(validateInsight({ ...valid, dissatisfaction_reason: " billing issue " }).dissatisfaction_reason, "billing issue");
  assert.equal(validateInsight({ ...valid, dissatisfaction_reason: "a".repeat(200) }).dissatisfaction_reason.length, 200);
  assert.throws(() => validateInsight({ ...valid, dissatisfaction_reason: "a".repeat(201) }), /exceeds 200 characters/);
  const { dissatisfaction_reason: _reason, ...missingReason } = valid;
  assert.equal(validateInsight(missingReason).dissatisfaction_reason, null);
  assert.equal(validateInsight({ ...valid, dissatisfaction_reason: undefined }).dissatisfaction_reason, null);
  assert.throws(() => validateInsight({ ...valid, dissatisfaction_reason: 42 }), /expected text or null/);
  assert.throws(() => validateInsight({ ...valid, product: "" }), /Invalid product/);
});

test("rejects malformed or incomplete model output", () => {
  for (const change of [
    { sentiment: "angry" },
    { resolution_status: "yes" },
    { summary: ["one", "two"] },
    { summary: ["one", "", "three"] },
    { product: undefined },
    { intent: "" },
    { satisfaction: "happy" },
    { cancellation_intent: "predicted" },
    { competitors: ["a", "b", "c", "d", "e", "f"] },
    { follow_up_requested: undefined },
  ]) {
    assert.throws(() => validateInsight({ ...valid, ...change }));
  }
});
