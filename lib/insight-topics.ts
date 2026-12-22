type TopicCount = { label: string; count: number };
export type TopicGroup = TopicCount & { variants: TopicCount[] };

export function groupInsightTopics(topics: TopicCount[]): TopicGroup[] {
  const groups = new Map<string, TopicGroup>();
  for (const topic of topics) {
    const words = topic.label.toLowerCase().replace(/[^a-z]+/g, " ").trim();
    const cancellation = /\b(?:cancel|cancels|canceled|cancelled|canceling|cancelling|cancelation|cancellation|cancellations|cancelations)\b/.test(words);
    const accountOrSubscription = /\b(?:accounts?|subscriptions?|memberships?)\b/.test(words);
    const label = cancellation && accountOrSubscription ? "Account & subscription cancellation" : topic.label;
    const group = groups.get(label) ?? { label, count: 0, variants: [] };
    group.count += topic.count;
    group.variants.push({ ...topic });
    groups.set(label, group);
  }
  return [...groups.values()].map((group) => ({
    ...group,
    variants: group.variants.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
  })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}
