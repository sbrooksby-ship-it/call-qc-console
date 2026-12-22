import assert from "node:assert/strict";
import test from "node:test";
import { groupInsightReasons as reasonsWithMembers, groupInsightTopics as topicsWithMembers } from "./insight-topics.ts";

const withoutMembers = (groups) => groups.map(({ key, members, ...group }) => group);
const groupInsightReasons = (reasons) => withoutMembers(reasonsWithMembers(reasons));
const groupInsightTopics = (topics) => withoutMembers(topicsWithMembers(topics));

test("retains the original labels for exact group and subcategory drill-down", () => {
  const topics = topicsWithMembers([
    { label: "Cancel subscription", count: 2 },
    { label: "Account cancellation and refund request", count: 1 },
  ]);
  assert.deepEqual(topics[0].members, [
    { label: "Cancel subscription", detail: undefined },
    { label: "Account cancellation and refund request", detail: "Refund request" },
  ]);
  const reasons = reasonsWithMembers([{ label: "Accumulated product surplus and high cost", count: 1 }]);
  assert.equal(reasons.filter((group) => group.members[0].label.includes("surplus")).length, 2);
});

test("combines clear topic duplicates without details, but retains meaningful qualifiers", () => {
  const topics = [
    { label: "Cancel Subscription", count: 8 },
    { label: "Account Cancellation", count: 5 },
    { label: "Subscription Cancellation", count: 3 },
    { label: "Account Cancelation and Billing Inquiry", count: 1 },
    { label: "account cancellation and billing inquiry", count: 1 },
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
  assert.equal(find("Account & subscription cancellation").count, 21);
  assert.deepEqual(find("Account & subscription cancellation").variants, [
    { label: "Billing inquiry", count: 2 },
    { label: "Refund request", count: 1 },
  ]);
  assert.deepEqual(find("Order cancellation (individual order)"), { label: "Order cancellation (individual order)", count: 4, variants: [] });
  assert.deepEqual(find("Account & subscription pause or hold"), { label: "Account & subscription pause or hold", count: 11, variants: [] });
  assert.deepEqual(find("Payment method update").variants.map((item) => item.label), ["Order also requested"]);
  assert.equal(find("Payment method update").count, 6);
  assert.deepEqual(find("Account & subscription reactivation"), { label: "Account & subscription reactivation", count: 2, variants: [] });
  assert.deepEqual(topics, original);
});

test("groups delay, hold and reactivation topics while keeping cancellations and delivery issues distinct", () => {
  const topics = [
    ["Delay order", 2], ["Delay shipment", 3], ["Delay upcoming shipment", 4],
    ["Place order on hold", 5], ["Pause subscription", 6], ["Subscription hold", 7],
    ["Restart subscription", 8], ["Reactivate subscription", 9], ["Reinstate subscription", 10],
    ["Account reactivation and order placement", 3], ["Reactivate account and place order", 2],
    ["Order cancellation", 4], ["Account cancellation", 5], ["Delayed shipment inquiry", 1],
    ["Do not reactivate subscription", 1],
  ].map(([label, count]) => ({ label, count }));
  const groups = groupInsightTopics(topics);
  const find = (label) => groups.find((group) => group.label === label);
  assert.deepEqual(find("Account & subscription pause or hold"), {
    label: "Account & subscription pause or hold", count: 27, variants: [],
  });
  assert.deepEqual(find("Account & subscription reactivation"), {
    label: "Account & subscription reactivation", count: 32,
    variants: [{ label: "Order placement", count: 5 }],
  });
  assert.equal(find("Order cancellation (individual order)").count, 4);
  assert.equal(find("Account & subscription cancellation").count, 5);
  assert.equal(find("Delayed shipment inquiry").count, 1);
  assert.equal(find("Do not reactivate subscription").count, 1);
});

test("groups screenshot topics and counts only meaningful subcategories", () => {
  const topics = [
    ["Account hold", 10], ["Suspend subscription", 5], ["Postpone subscription shipment", 4],
    ["Place a one-time product order", 9], ["Place a one-time order for fruits and vegetables supplements", 3],
    ["Place an order", 3], ["Missing delivery inquiry", 4], ["Missing order inquiry and replacement", 3],
    ["Shipping status inquiry", 4], ["Cancel order", 2], ["Place order on hold", 2],
    ["Do not place an order", 1],
  ].map(([label, count]) => ({ label, count }));
  const groups = groupInsightTopics(topics);
  const find = (label) => groups.find((group) => group.label === label);
  assert.deepEqual(find("Account & subscription pause or hold"), {
    label: "Account & subscription pause or hold", count: 21, variants: [],
  });
  assert.deepEqual(find("Order placement"), {
    label: "Order placement", count: 15, variants: [{ label: "One-time order", count: 12 }],
  });
  assert.deepEqual(find("Missing order or delivery"), {
    label: "Missing order or delivery", count: 7, variants: [{ label: "Replacement requested", count: 3 }],
  });
  assert.equal(find("Shipping status inquiry").count, 4);
  assert.equal(find("Order cancellation (individual order)").count, 2);
  assert.equal(find("Do not place an order").count, 1);
});

test("groups order suspensions, product orders and address changes without merging other topics", () => {
  const topics = [
    ["Account hold", 10], ["Suspend order", 4], ["Order cancellation", 2],
    ["Place an order", 9], ["Product order", 3], ["Product reorder", 3], ["Reorder products", 2],
    ["Update shipping address", 4], ["Address change", 3], ["Change shipping address", 2],
    ["Update billing address", 1], ["Order status inquiry", 3], ["Do not suspend order", 1],
  ].map(([label, count]) => ({ label, count }));
  const groups = groupInsightTopics(topics);
  const find = (label) => groups.find((group) => group.label === label);
  assert.deepEqual(find("Account & subscription pause or hold"), {
    label: "Account & subscription pause or hold", count: 14, variants: [],
  });
  assert.deepEqual(find("Order placement"), { label: "Order placement", count: 17, variants: [] });
  assert.deepEqual(find("Address change"), { label: "Address change", count: 9, variants: [] });
  assert.equal(find("Order cancellation (individual order)").count, 2);
  assert.equal(find("Order status inquiry").count, 3);
  assert.equal(find("Update billing address").count, 1);
  assert.equal(find("Do not suspend order").count, 1);
});

test("includes doctor advice in health or medical reasons without inferring negated advice", () => {
  const reasons = [
    { label: "Doctor advised against taking the product", count: 2 },
    { label: "Medical advice against taking supplements", count: 1 },
    { label: "Health concerns", count: 3 },
    { label: "Doctor did not advise against taking the product", count: 1 },
  ];
  const groups = groupInsightReasons(reasons);
  assert.deepEqual(groups.find((group) => group.label === "Health or medical reasons"), {
    label: "Health or medical reasons", count: 6, variants: [],
  });
  assert.equal(groups.find((group) => group.label === "Doctor did not advise against taking the product").count, 1);
});

test("merges cancellation wording without listing each reason for cancellation", () => {
  const topics = [
    "Cancel subscription", "Cancel monthly subscription", "Cancellation of subscription",
    "Account subscription cancellation", "subscription cancellation request",
    "Account cancellation due to excess supply", "Account cancellation due to medical advice",
  ].map((label) => ({ label, count: 1 }));
  assert.deepEqual(groupInsightTopics(topics), [
    { label: "Account & subscription cancellation", count: 7, variants: [] },
  ]);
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
  assert.deepEqual(find("Too much product").variants, []);
  assert.equal(find("Cost or affordability").count, 5);
  assert.equal(find("Health or medical reasons").count, 1);
  assert.equal(find("Shipments too frequent").count, 1);
  assert.equal(find("Difficulty delaying shipments").count, 1);
  assert.equal(find("Bank Freezing Account And Declining Payments For The Product").count, 1);
});

test("groups representative customer descriptions without repetitive dropdowns", () => {
  const examples = [
    ["Accumulated too much product", "Too much product"],
    ["Customer has a backlog of unused product bottles.", "Too much product"],
    ["Product piling up due to travel and monthly shipping cost concerns", "Too much product"],
    ["financial constraints", "Cost or affordability"],
    ["increasing cost and inability to afford the subscription", "Cost or affordability"],
    ["Product piling up due to travel and monthly shipping cost concerns", "Cost or affordability"],
    ["Cannot afford the product anymore", "Cost or affordability"],
    ["husband did not notice any difference from taking the product and wanted to save money", "Cost or affordability"],
    ["husband did not notice any difference from taking the product and wanted to save money", "No perceived product benefit"],
    ["Customer felt the product was no longer doing anything for them.", "No perceived product benefit"],
    ["Lack of visible results from the product", "No perceived product benefit"],
    ["receiving shipments too frequently leading to an oversupply", "Shipments too frequent"],
    ["receiving shipments too frequently leading to an oversupply", "Too much product"],
    ["Orders were sent too far ahead, causing product to pile up.", "Shipments too frequent"],
    ["Capsules are difficult to swallow and cause choking", "Difficulty swallowing capsules"],
    ["Recipient of the product is unable to swallow capsules.", "Difficulty swallowing capsules"],
    ["did not receive the monthly shipment", "Missing or delayed delivery"],
    ["delayed delivery", "Missing or delayed delivery"],
    ["Order marked as delivered but not received", "Missing or delayed delivery"],
    ["Unwanted order shipped after previous cancellation request", "Unwanted shipments or charges after cancellation or hold"],
    ["Customer believes they were billed twice for their order", "Unexpected charges or billing"],
    ["Surplus of product and indigestion from the vegetable capsules", "Health or medical reasons"],
  ];
  for (const [label, expected] of examples) {
    const groups = groupInsightReasons([{ label, count: 1 }]);
    assert.ok(groups.some((group) => group.label === expected), `${label} should be ${expected}`);
    assert.ok(groups.every((group) => group.variants.length === 0), label);
  }
});

test("leaves negated and unrecognized reasons separate without inventing categories", () => {
  const reasons = ["Not too expensive", "No health concerns", "No surplus of product", "No issues with taste", "Customer called to say hello"]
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
