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

export function previousPeriod(period: Period): Period {
  const start = new Date(`${period.start}T00:00:00Z`);
  const end = new Date(`${period.end}T00:00:00Z`);
  const duration = end.getTime() - start.getTime() + 86400000;
  return {
    start: new Date(start.getTime() - duration).toISOString().slice(0, 10),
    end: new Date(start.getTime() - 86400000).toISOString().slice(0, 10),
  };
}

export function aimRankings(rows: ScoreRow[], period: Period, callType: CallTypeFilter, section: string, minimumCalls = 0) {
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
    .filter((item) => item.callCount >= minimumCalls)
    .sort((a, b) => b.percentage - a.percentage).slice(0, 5);
  const dailyCounts = new Map<string, number>();
  for (const call of calls) {
    if (call.date) dailyCounts.set(call.date, (dailyCounts.get(call.date) ?? 0) + 1);
  }
  const dailyCalls: { date: string; count: number }[] = [];
  const day = new Date(`${period.start}T00:00:00Z`);
  while (day.toISOString().slice(0, 10) <= period.end) {
    const date = day.toISOString().slice(0, 10);
    dailyCalls.push({ date, count: dailyCounts.get(date) ?? 0 });
    day.setUTCDate(day.getUTCDate() + 1);
  }
  const leaderRows = agentRows.get(sectionAgents[0]?.agent) ?? [];
  const leaderDays = new Map<string, ScoreRow[]>();
  for (const row of leaderRows) {
    if (!row.date) continue;
    const group = leaderDays.get(row.date) ?? [];
    group.push(row);
    leaderDays.set(row.date, group);
  }
  const leaderDailyScores = Array.from(leaderDays, ([date, dayRows]) => {
    const summary = summarizeSections(dayRows).find((item) => item.section === section);
    return summary ? { date, percentage: summary.percentage } : null;
  }).filter((item) => item !== null).sort((a, b) => a.date.localeCompare(b.date));
  const teamAverage = summarizeSections(filtered).find((item) => item.section === section)?.percentage ?? null;
  return { topCalls, sectionAgents, callCount: calls.length, dailyCalls, leaderDailyScores, teamAverage };
}
