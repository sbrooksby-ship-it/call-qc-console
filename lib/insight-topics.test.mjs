import assert from "node:assert/strict";
import test from "node:test";
import { groupInsightReasons, groupInsightTopics } from "./insight-topics.ts";

test("combines clear topic duplicates without details, but retains meaningful qualifiers", () => {
  const topics = [
    { label: "Cancel Subscription", count: 8 },
    { label: "Account Cancellation", count: 5 },
    { label: "Subscription Cancellation", count: 3 },
    { label: "Account Cancelation and Billing Inquiry", count: 1 },
    { label: "CANCEL MY ACCOUNT", count: 2 },
    { label: "Membership cancellation and refund request", count: 1 },
    { label: "Cancel Order", count: 2 },
    { label: "Order Cancellation Inquiry", count: 2 },
    { label: "Account Hold", count: 2 },
    { label: "Account Pause Request", count: 2 },
    { label: "Pause Subscription", count: 3 },
    { label: "Subscription Hold", count: 2 },
    { label: "Update Credit Card Information", count: 2 },
    { label: "Update Payment Card Information", count: 2 },
    { label: "Update Payment Method And Process Order", count: 2 },
    { label: "Place Order On Hold", count: 2 },
    { label: "Restart Subscription", count: 2 },
  ];
  const original = structuredClone(topics);
  const groups = groupInsightTopics(topics);
  const find = (label) => groups.find((group) => group.label === label);
  assert.equal(find("Account & subscription cancellation").count, 20);
  assert.deepEqual(find("Account & subscription cancellation").variants.map((item) => item.count), [1, 1]);
  assert.deepEqual(find("Order cancellation"), { label: "Order cancellation", count: 4, variants: [] });
  assert.deepEqual(find("Account & subscription pause or hold"), { label: "Account & subscription pause or hold", count: 9, variants: [] });
  assert.deepEqual(find("Payment method update").variants.map((item) => item.label), ["Update Payment Method And Process Order"]);
  assert.equal(find("Payment method update").count, 6);
  assert.equal(find("Place Order On Hold").count, 2);
  assert.equal(find("Restart Subscription").count, 2);
  assert.deepEqual(topics, original);
});

test("groups simple duplicate reasons and counts compound reasons in every applicable group", () => {
  const reasons = [
    { label: "Accumulated Surplus Of Product", count: 1 },
    { label: "Accumulated Product Surplus", count: 2 },
    { label: "Accumulated Too Many Bottles Of Product", count: 1 },
    { label: "Accumulated Product Surplus And High Cost", count: 3 },
    { label: "Accumulated Product Surplus And Health Issues", count: 1 },
    { label: "Cannot Afford The Product Anymore", count: 2 },
    { label: "Accumulation Of Excess Product Due To Shipments Arriving Too Frequently", count: 1 },
    { label: "Accumulation Of Unopened Product Shipments And Inability To Previously Delay Orders Flexibly", count: 1 },
    { label: "Bank Freezing Account And Declining Payments For The Product", count: 1 },
  ];
  const groups = groupInsightReasons(reasons);
  const find = (label) => groups.find((group) => group.label === label);
  assert.equal(find("Too much product").count, 10);
  assert.deepEqual(find("Too much product").variants.map((item) => item.count), [3, 1, 1, 1]);
  assert.equal(find("Cost or affordability").count, 5);
  assert.equal(find("Health concerns").count, 1);
  assert.equal(find("Shipments too frequent").count, 1);
  assert.equal(find("Difficulty delaying shipments").count, 1);
  assert.equal(find("Bank Freezing Account And Declining Payments For The Product").count, 1);
});

test("leaves negated and unrecognized reasons separate without inventing categories", () => {
  const reasons = ["Not too expensive", "No health concerns", "Customer called to say hello"]
    .map((label) => ({ label, count: 1 }));
  assert.deepEqual(new Set(groupInsightReasons(reasons).map((item) => item.label)), new Set(reasons.map((item) => item.label)));
  assert.deepEqual(groupInsightTopics([{ label: "Do not cancel account", count: 1 }])[0].label, "Do not cancel account");
  assert.deepEqual(groupInsightReasons([]), []);
});

test("groups before applying the top 15 limit", () => {
  const topics = [
    ...Array.from({ length: 15 }, (_, index) => ({ label: `Other ${index}`, count: 5 })),
    { label: "Cancel Subscription", count: 4 },
    { label: "Account Cancelation", count: 4 },
  ];
  const displayed = groupInsightTopics(topics).slice(0, 15);
  assert.equal(displayed.length, 15);
  assert.equal(displayed[0].count, 8);
  assert.equal(displayed[0].label, "Account & subscription cancellation");
});
