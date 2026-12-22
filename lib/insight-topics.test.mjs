import assert from "node:assert/strict";
import test from "node:test";
import { groupInsightTopics } from "./insight-topics.ts";

test("combines cancellation variants and preserves original labels and counts", () => {
  const topics = [
    { label: "Cancel Subscription", count: 8 },
    { label: "Account Cancellation", count: 5 },
    { label: "Subscription Cancellation", count: 3 },
    { label: "Account Cancelation and Billing Inquiry", count: 1 },
    { label: "CANCEL MY ACCOUNT", count: 2 },
    { label: "Membership cancellation and refund request", count: 1 },
  ];
  const before = structuredClone(topics);
  const [group] = groupInsightTopics(topics);
  assert.equal(group.label, "Account & subscription cancellation");
  assert.equal(group.count, 20);
  assert.deepEqual(group.variants.map((item) => item.count), [8, 5, 3, 2, 1, 1]);
  assert.deepEqual(new Set(group.variants.map((item) => item.label)), new Set(topics.map((item) => item.label)));
  assert.deepEqual(topics, before);
});

test("keeps order cancellations, pauses, holds, restarts, and uncancelling separate", () => {
  const topics = [
    "Cancel Order", "Account Hold", "Account Pause Request", "Pause Subscription",
    "Subscription Hold", "Restart Subscription", "Uncancel subscription",
  ].map((label) => ({ label, count: 2 }));
  assert.equal(groupInsightTopics(topics).length, topics.length);
  assert.deepEqual(new Set(groupInsightTopics(topics).map((item) => item.label)), new Set(topics.map((item) => item.label)));
  assert.deepEqual(groupInsightTopics([]), []);
});

test("ranks combined totals before limiting to the displayed top 15", () => {
  const topics = [
    ...Array.from({ length: 15 }, (_, index) => ({ label: `Other ${index}`, count: 5 })),
    { label: "Cancel Subscription", count: 4 },
    { label: "Account Cancelation", count: 4 },
  ];
  const displayed = groupInsightTopics(topics).slice(0, 15);
  assert.equal(displayed.length, 15);
  assert.equal(displayed[0].count, 8);
  assert.equal(displayed[0].label, "Account & subscription cancellation");
  assert.equal(displayed.reduce((sum, item) => sum + item.count, 0), 78);
});
