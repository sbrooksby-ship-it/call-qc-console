type TrendCall = {
  agent: string;
  date: string | null;
  percentage: number;
};

type MonthScore = {
  count: number;
  total: number;
};

export function comparisonMonths(now: Date): { current: string; previous: string } {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const previousYear = month === 1 ? year - 1 : year;
  const previousMonth = month === 1 ? 12 : month - 1;
  return {
    current: `${year}-${String(month).padStart(2, "0")}`,
    previous: `${previousYear}-${String(previousMonth).padStart(2, "0")}`,
  };
}

export function monthlyTrends(calls: TrendCall[], current: string, previous: string) {
  const byAgent = new Map<string, { current: MonthScore; previous: MonthScore }>();
  for (const call of calls) {
    const month = call.date?.slice(0, 7);
    if (month !== current && month !== previous) continue;
    const scores = byAgent.get(call.agent) ?? {
      current: { count: 0, total: 0 },
      previous: { count: 0, total: 0 },
    };
    const period = month === current ? scores.current : scores.previous;
    period.count += 1;
    period.total += call.percentage;
    byAgent.set(call.agent, scores);
  }
  return byAgent;
}
