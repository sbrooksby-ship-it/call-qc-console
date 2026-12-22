type TopicCount = { label: string; count: number };
export type TopicGroup = TopicCount & {
  key: string;
  variants: TopicCount[];
  members: { label: string; detail?: string }[];
};

function normalized(label: string) {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function finish(groups: Map<string, TopicGroup>): TopicGroup[] {
  return [...groups.values()].map((group) => ({
    ...group,
    variants: group.variants.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
  })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function add(groups: Map<string, TopicGroup>, key: string, label: string, item: TopicCount, detail?: string) {
  const group = groups.get(key) ?? { key, label, count: 0, variants: [], members: [] };
  group.count += item.count;
  group.members.push({ label: item.label, detail });
  if (detail) {
    const variant = group.variants.find((entry) => entry.label === detail);
    if (variant) variant.count += item.count;
    else group.variants.push({ label: detail, count: item.count });
  }
  groups.set(key, group);
}

const cancel = /\b(?:cancel|cancels|canceled|cancelled|canceling|cancelling|cancelation|cancellation|cancellations|cancelations)\b/;
const account = /\b(?:accounts?|subscriptions?|memberships?)\b/;
const reactivation = /\b(?:restart|restarting|reactivate|reactivating|reactivation|reinstate|reinstating|reinstatement)\b/;
const orderPlacement = /\b(?:order placement|plac(?:e|ing) (?:an? |the |a new )?order)\b/;
const delayOrder = /\b(?:delay|postpone|suspend) (?:my |the |an? |upcoming |next |subscription )*(?:orders?|shipments?|deliver(?:y|ies))\b/;
const holdOrder = /\b(?:place|put) (?:my |the |an? |upcoming |next )*orders? on hold\b|\bhold (?:my |the |an? |upcoming |next )*orders?\b/;
const placeOrder = /\b(?:place|placing) (?:an? |the |my )?(?:one time )?(?:product )?order\b/;
const reorder = /^(?:product )?reorder(?: products?)?$|^reorder(?:ing)? (?:the |my )?products?$/;
const productOrder = /^product order$/;
const addressChange = /\b(?:update|change|updating|changing)\b.*\baddress\b|\baddress (?:update|change)\b/;
const missingOrder = /\bmissing (?:order|delivery|shipment)\b/;

function cancellationDetail(words: string): string | undefined {
  if (/\brefund\b/.test(words)) return "Refund request";
  if (/\bbilling inquiry\b/.test(words)) return "Billing inquiry";
  if (/\b(?:hold|pause)\b/.test(words)) return "Hold or pause also requested";
  return undefined;
}

export function groupInsightTopics(topics: TopicCount[]): TopicGroup[] {
  const groups = new Map<string, TopicGroup>();
  for (const topic of topics) {
    const words = normalized(topic.label);
    if (/\b(?:no|not|never|without)\b/.test(words)) {
      add(groups, `other:${words}`, topic.label, topic);
    } else if (cancel.test(words) && account.test(words)) {
      add(groups, "account-cancellation", "Account & subscription cancellation", topic, cancellationDetail(words));
    } else if (cancel.test(words) && /\borders?\b/.test(words)) {
      add(groups, "order-cancellation", "Order cancellation (individual order)", topic);
    } else if (reactivation.test(words) && account.test(words)) {
      add(groups, "account-reactivation", "Account & subscription reactivation", topic,
        orderPlacement.test(words) ? "Order placement" : undefined);
    } else if ((/\b(?:pause|hold|suspend|suspension)\b/.test(words) && account.test(words)) || delayOrder.test(words) || holdOrder.test(words)) {
      add(groups, "account-pause", "Account & subscription pause or hold", topic);
    } else if (/\b(?:update|change)\b/.test(words) && /\b(?:payment|credit|debit)\b/.test(words)
      && /\b(?:card|method|information|details)\b/.test(words)) {
      add(groups, "payment-update", "Payment method update", topic,
        /\b(?:order|purchase)\b/.test(words) ? "Order also requested" : undefined);
    } else if (missingOrder.test(words)) {
      add(groups, "missing-order", "Missing order or delivery", topic,
        /\breplace(?:ment)?\b/.test(words) ? "Replacement requested" : undefined);
    } else if (addressChange.test(words) && !/\bbilling\b/.test(words)) {
      add(groups, "address-change", "Address change", topic);
    } else if (placeOrder.test(words) || reorder.test(words) || productOrder.test(words)) {
      add(groups, "place-order", "Order placement", topic,
        /\bone time\b/.test(words) ? "One-time order" : undefined);
    } else {
      add(groups, `other:${words}`, topic.label, topic);
    }
  }
  return finish(groups);
}

type ReasonRule = { label: string; matches: (words: string) => boolean };
const reasonRules: ReasonRule[] = [
  {
    label: "Too much product",
    matches: (words) => !/\b(?:no|not|never|without) (?:\w+ ){0,2}(?:surplus|oversupply|excess|excessive|backlog|stockpile|too many|too much)\b/.test(words)
      && ((/\b(?:surplus|oversupply|excess|excessive|backlog|stockpile|pil(?:e|ing) up|built up|accumulat\w*)\b/.test(words)
      && /\b(?:products?|bottles?|boxes|shipments?|inventory|orders?)\b/.test(words))
      || /\b(?:too many|too much|extra)\s+(?:unopened\s+)?(?:products?|bottles?|boxes|shipments?|orders?)\b/.test(words)
      || /\btoo many product boxes\b/.test(words)),
  },
  {
    label: "Cost or affordability",
    matches: (words) => /\b(?:high (?:total )?cost|high price|increasing cost|shipping cost concerns|price increase|too expensive|expensive|costly|unaffordability|afford(?:ability)?|financial (?:difficulties|hardship|constraints|reasons|issues)|low on money|save money|job loss|price is too high|cost of the products)\b/.test(words)
      && !/\b(?:not|never|no longer) (?:too )?(?:expensive|costly)\b/.test(words),
  },
  {
    label: "Health or medical reasons",
    matches: (words) => (/\b(?:health (?:issues|concerns|problems)|side effects?|medical (?:advice|reasons)|stomach problems|indigestion|digestive system|bloated|bloating)\b/.test(words)
      && !/\b(?:no|without) (?:\w+ ){0,2}(?:health (?:issues|concerns|problems)|side effects?)\b/.test(words))
      || /\b(?:doctor|physician|medical professional) (?:has )?advised (?:them |her |him )?against (?:taking|using) (?:the |this )?(?:product|supplements?)\b/.test(words),
  },
  {
    label: "Taste or flavor",
    matches: (words) => /\b(?:taste|flavo(?:u)?r|spicy|too tart)\b/.test(words)
      && !/\b(?:no|without) (?:\w+ ){0,3}(?:taste|flavo(?:u)?r)\b/.test(words),
  },
  {
    label: "Difficulty cancelling",
    matches: (words) => /\b(?:difficulty|difficult|unable|inability|problem|problems|struggling)\b(?: \w+){0,4} (?:cancel|canceling|cancelling|cancellation|cancelation)\b/.test(words),
  },
  {
    label: "Shipments too frequent",
    matches: (words) => /\b(?:shipments?|deliveries|orders?|products?)\b(?: \w+){0,5} (?:too frequently|too often|too quickly|too fast|too far ahead)\b/.test(words)
      || /\b(?:back to back|premature|excessive) (?:and \w+ ){0,2}(?:product )?(?:shipments?|orders?)\b/.test(words),
  },
  {
    label: "Difficulty delaying shipments",
    matches: (words) => /\b(?:difficulty|difficult|unable|inability|problem|problems|struggling)\b(?: \w+){0,5} (?:delay|postpone|pause)\b.*\b(?:orders?|shipments?|deliveries)\b/.test(words),
  },
  {
    label: "No perceived product benefit",
    matches: (words) => /\b(?:no (?:visible |perceived )?(?:results?|benefits?)|no different|lack of (?:visible |perceived )?(?:results?|benefits?)|not (?:feel|notice|see)(?: \w+){0,8} (?:benefits?|results?|difference)|no longer (?:doing|helping)|did not seem to help|not doing (?:them|her|him) any good)\b/.test(words),
  },
  {
    label: "Difficulty swallowing capsules",
    matches: (words) => /\b(?:difficult|difficulty|unable|cannot|can t)\b(?: \w+){0,4} \bswallow(?:ing)?\b|\bswallow(?:ing)?\b(?: \w+){0,4} \b(?:difficult|difficulty|choking)\b/.test(words),
  },
  {
    label: "Missing or delayed delivery",
    matches: (words) => /\b(?:missing (?:shipment|delivery|fruit|items?)|delayed (?:delivery|order|shipment)|(?:order|shipment) (?:was )?not (?:received|delivered)|(?:order|shipment) marked as delivered but not received|did not receive (?:the |a )?(?:monthly )?(?:shipment|order|delivery))\b/.test(words),
  },
  {
    label: "Unwanted shipments or charges after cancellation or hold",
    matches: (words) => /\b(?:ship(?:ment|ped|ments)?|bill(?:ed|ing)?|charg(?:e|ed|es))\b/.test(words)
      && /\b(?:despite|after|previous(?:ly)?|asked|asking|request(?:ed|ing)?)\b/.test(words)
      && /\b(?:cancel\w*|hold)\b/.test(words),
  },
  {
    label: "Unexpected charges or billing",
    matches: (words) => /\b(?:unexpected (?:\w+ ){0,2}(?:charg\w*|tax|price increase)|(?:billed|charged) twice|double (?:billing|charge)|billing confusion|confusion over billing)\b/.test(words),
  },
];

export function groupInsightReasons(reasons: TopicCount[]): TopicGroup[] {
  const groups = new Map<string, TopicGroup>();
  for (const reason of reasons) {
    const words = normalized(reason.label);
    const matches = reasonRules.filter((rule) => rule.matches(words));
    if (!matches.length) {
      add(groups, `other:${words}`, reason.label, reason);
    } else {
      for (const rule of matches) add(groups, `reason:${rule.label}`, rule.label, reason);
    }
  }
  return finish(groups);
}
