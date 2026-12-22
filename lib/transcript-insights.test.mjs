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
