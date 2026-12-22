type TopicCount = { label: string; count: number };
export type TopicGroup = TopicCount & { variants: TopicCount[] };

function normalized(label: string) {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function finish(groups: Map<string, TopicGroup>): TopicGroup[] {
  return [...groups.values()].map((group) => ({
    ...group,
    variants: group.variants.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
  })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function add(groups: Map<string, TopicGroup>, key: string, label: string, item: TopicCount, detail: boolean) {
  const group = groups.get(key) ?? { label, count: 0, variants: [] };
  group.count += item.count;
  if (detail) group.variants.push({ ...item });
  groups.set(key, group);
}

const cancel = /\b(?:cancel|cancels|canceled|cancelled|canceling|cancelling|cancelation|cancellation|cancellations|cancelations)\b/;
const account = /\b(?:accounts?|subscriptions?|memberships?)\b/;
const simpleAccountCancellation = /^(?:(?:cancel|canceling|cancelling|cancellation|cancelation) (?:my |the )?(?:account|subscription|membership)|(?:account|subscription|membership) (?:cancel|cancellation|cancelation))$/;
const simpleOrderCancellation = /^(?:(?:cancel|canceling|cancelling|cancellation|cancelation) (?:my |the )?order|order (?:cancel|cancellation|cancelation)(?: inquiry)?)$/;
const simpleAccountPause = /^(?:(?:pause|hold) (?:my |the )?(?:account|subscription|membership)|(?:account|subscription|membership) (?:pause|hold)(?: request)?)$/;
const simplePayment = /^(?:update|change) (?:my |the )?(?:(?:credit|debit|payment) card(?: information| details)?|payment (?:method|information|details))$/;

export function groupInsightTopics(topics: TopicCount[]): TopicGroup[] {
  const groups = new Map<string, TopicGroup>();
  for (const topic of topics) {
    const words = normalized(topic.label);
    if (/\b(?:no|not|never|without)\b/.test(words)) {
      add(groups, `other:${words}`, topic.label, topic, false);
    } else if (cancel.test(words) && account.test(words)) {
      add(groups, "account-cancellation", "Account & subscription cancellation", topic, !simpleAccountCancellation.test(words));
    } else if (cancel.test(words) && /\borders?\b/.test(words)) {
      add(groups, "order-cancellation", "Order cancellation", topic, !simpleOrderCancellation.test(words));
    } else if (/\b(?:pause|hold)\b/.test(words) && account.test(words) && !/\borders?\b/.test(words)) {
      add(groups, "account-pause", "Account & subscription pause or hold", topic, !simpleAccountPause.test(words));
    } else if (/\b(?:update|change)\b/.test(words) && /\b(?:payment|credit|debit)\b/.test(words)
      && /\b(?:card|method|information|details)\b/.test(words)) {
      add(groups, "payment-update", "Payment method update", topic, !simplePayment.test(words));
    } else {
      add(groups, `other:${words}`, topic.label, topic, false);
    }
  }
  return finish(groups);
}

type ReasonRule = { label: string; matches: (words: string) => boolean; simple: RegExp };
const reasonRules: ReasonRule[] = [
  {
    label: "Too much product",
    matches: (words) => (/\b(?:surplus|excess|extra|too many|too much|accumulated|accumulating|accumulation)\b/.test(words)
      && /\b(?:products?|bottles?|boxes|shipments?)\b/.test(words)),
    simple: /^(?:(?:accumulated|accumulating|accumulation of) )?(?:(?:(?:a |an )?(?:surplus|excess)(?: of)?|extra|too (?:many|much)) (?:unopened )?(?:products?|bottles?|boxes|shipments?)(?: orders?| of products?)?|(?:products?|bottles?|boxes|shipments?) (?:surplus|excess)|too many product boxes)$/,
  },
  {
    label: "Cost or affordability",
    matches: (words) => /\b(?:high cost|too expensive|expensive|costly|afford|affordability|financial difficulties|financial hardship)\b/.test(words),
    simple: /^(?:high cost|too expensive|expensive|costly|cannot afford(?: the product)?(?: anymore)?|can t afford(?: the product)?(?: anymore)?|affordability)$/,
  },
  {
    label: "Health concerns",
    matches: (words) => /\b(?:health (?:issues|concerns|problems)|side effects?)\b/.test(words),
    simple: /^(?:health (?:issues|concerns|problems)|side effects?)$/,
  },
  {
    label: "Taste or flavor",
    matches: (words) => /\b(?:taste|flavo(?:u)?r|spicy)\b/.test(words),
    simple: /^(?:(?:bad|unpleasant|dislike of) )?(?:taste|flavo(?:u)?r)$/,
  },
  {
    label: "Difficulty cancelling",
    matches: (words) => /\b(?:difficulty|difficult|unable|inability|problem|problems|struggling)\b(?: \w+){0,4} (?:cancel|canceling|cancelling|cancellation|cancelation)\b/.test(words),
    simple: /^(?:difficulty|difficulties|problems) (?:canceling|cancelling|with cancellation)$/,
  },
  {
    label: "Shipments too frequent",
    matches: (words) => /\b(?:shipments?|deliveries)\b(?: \w+){0,5} (?:too frequently|too often)\b/.test(words),
    simple: /^(?:shipments?|deliveries) (?:arriving |arrive )?(?:too frequently|too often)$/,
  },
  {
    label: "Difficulty delaying shipments",
    matches: (words) => /\b(?:difficulty|difficult|unable|inability|problem|problems|struggling)\b(?: \w+){0,5} (?:delay|postpone|pause)\b.*\b(?:orders?|shipments?|deliveries)\b/.test(words),
    simple: /^(?:difficulty|difficulties|problems) (?:delaying|postponing) (?:orders?|shipments?|deliveries)$/,
  },
];

export function groupInsightReasons(reasons: TopicCount[]): TopicGroup[] {
  const groups = new Map<string, TopicGroup>();
  for (const reason of reasons) {
    const words = normalized(reason.label);
    const matches = /\b(?:no|not|never|without)\b/.test(words) ? [] : reasonRules.filter((rule) => rule.matches(words));
    if (!matches.length) {
      add(groups, `other:${words}`, reason.label, reason, false);
    } else {
      for (const rule of matches) add(groups, `reason:${rule.label}`, rule.label, reason, matches.length > 1 || !rule.simple.test(words));
    }
  }
  return finish(groups);
}
