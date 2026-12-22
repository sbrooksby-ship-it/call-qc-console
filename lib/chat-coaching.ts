import { callDateKey, effectiveCallDate } from "./dashboard-dates";
import { summarizeCalls, type ScoreRow } from "./dashboard-metrics";
import { deduplicateCallCategories } from "./dashboard-scores";
import { CRITERION_DESCRIPTIONS } from "./criterion-descriptions";

export type CoachingScore = {
  id: string | number | null;
  agent_name: string | null;
  call_id: string | null;
  call_date: string | null;
  date_range: string | null;
  category: string | null;
  score: number | null;
};

function normalizedName(name: string): string {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
}

export function resolveCoachingAgent(rows: CoachingScore[], requested: string): string[] {
  const tokens = normalizedName(requested).split(" ");
  const names = Array.from(new Set(rows.map((row) => row.agent_name?.trim()).filter((name): name is string => !!name)));
  const exact = names.filter((name) => normalizedName(name) === normalizedName(requested));
  if (exact.length) return exact;
  return names.filter((name) => {
    const parts = normalizedName(name).split(" ");
    let position = 0;
    for (const token of tokens) {
      position = parts.indexOf(token, position);
      if (position < 0) return false;
      position += 1;
    }
    return true;
  }).sort();
}

export function summarizeCoaching(rows: CoachingScore[], agent: string, start: string, end: string) {
  const normalized: ScoreRow[] = rows
    .filter((row) => row.agent_name?.trim() === agent)
    .map((row) => {
      const date = effectiveCallDate(row.call_date, row.date_range);
      const call = row.call_id?.trim() || "Unknown call";
      const score = Number(row.score);
      return {
        id: row.id == null ? null : String(row.id),
        agent, call, date,
        callKey: callDateKey(date, agent, call),
        category: row.category?.trim() || "Other",
        score: Number.isFinite(score) ? score : 0,
        callType: call.toLowerCase().includes("sales") ? "Sales" as const : "Care" as const,
        jevProbability: null, jevStatus: "",
      };
    }).filter((row) => row.date !== null && row.date >= start && row.date <= end);
  const deduplicated = deduplicateCallCategories(normalized);
  const calls = summarizeCalls(deduplicated);
  const eligible = new Set(calls.map((call) => call.callKey));
  const criteria = new Map<string, { total: number; count: number; examples: { call_id: string; score: number }[] }>();
  for (const row of deduplicated) {
    if (!eligible.has(row.callKey)) continue;
    const current = criteria.get(row.category) ?? { total: 0, count: 0, examples: [] };
    current.total += row.score;
    current.count += 1;
    current.examples.push({ call_id: row.call, score: row.score });
    criteria.set(row.category, current);
  }
  return {
    agent_name: agent, start_date: start, end_date: end,
    qualifying_calls: calls.length,
    average_overall_score: calls.length ? calls.reduce((sum, call) => sum + call.totalScore, 0) / calls.length : null,
    criteria: Array.from(criteria, ([category, value]) => ({
      category,
      description: CRITERION_DESCRIPTIONS[category] ?? null,
      average_score: value.total / value.count,
      scored_rows: value.count,
      lowest_examples: value.examples.sort((a, b) => a.score - b.score || a.call_id.localeCompare(b.call_id)).slice(0, 3),
    })).sort((a, b) => a.average_score - b.average_score || a.category.localeCompare(b.category)),
  };
}
