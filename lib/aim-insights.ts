import { summarizeCalls, summarizeSections, type ScoreRow } from "./dashboard-metrics";

export type Period = { start: string; end: string };
export type CallTypeFilter = "All" | "Sales" | "Care";

export function monthWeeks(month: string): Period[] {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month.startsWith("0000")) return [];
  const [year, monthNumber] = month.split("-").map(Number);
  const start = new Date(`${month}-01T00:00:00Z`);
  const end = new Date(0);
  end.setUTCFullYear(year, monthNumber, 0);
  end.setUTCHours(0, 0, 0, 0);
  const weeks: Period[] = [];
  while (start <= end) {
    const weekEnd = new Date(start);
    weekEnd.setUTCDate(weekEnd.getUTCDate() + 6 - ((weekEnd.getUTCDay() + 6) % 7));
    if (weekEnd > end) weekEnd.setTime(end.getTime());
    weeks.push({ start: start.toISOString().slice(0, 10), end: weekEnd.toISOString().slice(0, 10) });
    start.setTime(weekEnd.getTime());
    start.setUTCDate(start.getUTCDate() + 1);
  }
  return weeks;
}

export function aimRankings(rows: ScoreRow[], period: Period, callType: CallTypeFilter, section: string) {
  const filtered = rows.filter((row) => row.date && row.date >= period.start && row.date <= period.end
    && (callType === "All" || row.callType === callType));
  const calls = summarizeCalls(filtered);
  const callCounts = new Map<string, number>();
  const agentRows = new Map<string, ScoreRow[]>();
  for (const call of calls) callCounts.set(call.agent, (callCounts.get(call.agent) ?? 0) + 1);
  for (const row of filtered) {
    const group = agentRows.get(row.agent) ?? [];
    group.push(row);
    agentRows.set(row.agent, group);
  }
  const topCalls = [...calls].sort((a, b) => b.percentage - a.percentage).slice(0, 5)
    .map((call) => ({ ...call, agentCallCount: callCounts.get(call.agent) ?? 0 }));
  const sectionAgents = Array.from(agentRows, ([agent, agentScores]) => {
    const summary = summarizeSections(agentScores).find((item) => item.section === section);
    return summary ? { agent, ...summary } : null;
  }).filter((item) => item !== null)
    .sort((a, b) => b.percentage - a.percentage).slice(0, 5);
  return { topCalls, sectionAgents, callCount: calls.length };
}
