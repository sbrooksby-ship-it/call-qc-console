export type ScoreRow = {
  id: string | null;
  date: string | null;
  agent: string;
  call: string;
  category: string;
  score: number;
  callType: "Sales" | "Care";
  callKey: string;
  jevProbability: number | null;
  jevStatus: string;
};

export type CallSummary = {
  date: string | null;
  agent: string;
  call: string;
  callKey: string;
  callType: "Sales" | "Care";
  questionCount: number;
  totalScore: number;
  percentage: number;
  jevProbabilityTotal: number;
  jevCount: number;
  jevFlags: number;
};

export type SectionSummary = {
  section: string;
  rawScore: number;
  maxScore: number;
  percentage: number;
  callCount: number;
};

export const SECTION_NAMES: Record<string, string> = {
  BG: "Beginning",
  ARC: "ARC",
  OE: "Ownership & Effort",
  PE: "Personalization & Education",
  QC: "Quality Communication",
  CL: "Closing",
  CC: "Call Control",
  COMP: "Compliance",
};

const SECTION_MAX: Record<string, number> = {
  Beginning: 10,
  ARC: 20,
  "Ownership & Effort": 15,
  "Personalization & Education": 25,
  "Quality Communication": 40,
  Closing: 20,
  "Call Control": 25,
  Compliance: 25,
};

export const SECTION_ORDER = Object.values(SECTION_NAMES);
export const PREFIX_ORDER = ["BG", "ARC", "OE", "PE", "QC", "CL", "CC", "COMP"];

export function sectionName(category: string): string {
  const upper = category.toUpperCase();
  const prefix = PREFIX_ORDER.find((item) => upper.startsWith(item));
  return prefix ? SECTION_NAMES[prefix] : "Other";
}

export function summarizeCalls(rows: ScoreRow[]): CallSummary[] {
  const grouped = new Map<string, CallSummary>();
  for (const row of rows) {
    const current = grouped.get(row.callKey) ?? {
      date: row.date,
      agent: row.agent,
      call: row.call,
      callKey: row.callKey,
      callType: row.callType,
      questionCount: 0,
      totalScore: 0,
      percentage: 0,
      jevProbabilityTotal: 0,
      jevCount: 0,
      jevFlags: 0,
    };
    current.questionCount += 1;
    current.totalScore += row.score;
    if (row.jevStatus === "flag") current.jevFlags += 1;
    if (row.jevProbability != null) {
      current.jevProbabilityTotal += row.jevProbability;
      current.jevCount += 1;
    }
    grouped.set(row.callKey, current);
  }
  return Array.from(grouped.values())
    .filter((call) => call.questionCount > 5)
    .map((call) => ({ ...call, percentage: (call.totalScore / 180) * 100 }));
}

export function summarizeSections(rows: ScoreRow[]): SectionSummary[] {
  const callRowCounts = new Map<string, number>();
  for (const row of rows) {
    callRowCounts.set(row.callKey, (callRowCounts.get(row.callKey) ?? 0) + 1);
  }
  const callSections = new Map<string, { section: string; score: number }>();
  for (const row of rows) {
    if ((callRowCounts.get(row.callKey) ?? 0) <= 5) continue;
    const section = sectionName(row.category);
    const key = `${row.callKey}||${section}`;
    const current = callSections.get(key) ?? { section, score: 0 };
    current.score += row.score;
    callSections.set(key, current);
  }
  const sections = new Map<string, number[]>();
  callSections.forEach((callSection) => {
    const values = sections.get(callSection.section) ?? [];
    values.push(callSection.score);
    sections.set(callSection.section, values);
  });
  return Array.from(sections, ([section, scores]) => {
    const rawScore = scores.reduce((sum, score) => sum + score, 0) / scores.length;
    const maxScore = SECTION_MAX[section] ?? 10;
    return { section, rawScore, maxScore, percentage: (rawScore / maxScore) * 100, callCount: scores.length };
  }).sort((a, b) => SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section));
}
