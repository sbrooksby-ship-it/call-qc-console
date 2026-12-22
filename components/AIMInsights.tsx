"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, BarChart3, CalendarDays, Trophy } from "lucide-react";
import CallTranscript from "@/components/CallTranscript";
import { aimRankings, monthWeeks, type CallTypeFilter, type Period } from "@/lib/aim-insights";
import { SECTION_ORDER, type ScoreRow } from "@/lib/dashboard-metrics";
import { comparisonMonths } from "@/lib/monthly-trend";

const select = "mt-1 block h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100";

function Sample({ count, agentTotal = false }: { count: number; agentTotal?: boolean }) {
  return <span className="text-xs text-slate-500">{agentTotal ? "Agent: " : ""}{count} scored {count === 1 ? "call" : "calls"}
    {count < 5 && <>{" "}<span className="ml-1 rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">Low sample</span></>}</span>;
}

export default function AIMInsights({ rows, loading, error, onBack, onAgent }: {
  rows: ScoreRow[]; loading: boolean; error: string; onBack: () => void;
  onAgent: (agent: string, period: Period) => void;
}) {
  const [month, setMonth] = useState("");
  const [week, setWeek] = useState("all");
  const [callType, setCallType] = useState<CallTypeFilter>("All");
  const [section, setSection] = useState(SECTION_ORDER[0]);
  const [transcript, setTranscript] = useState<{ call: string; agent: string } | null>(null);

  useEffect(() => { setMonth(comparisonMonths(new Date()).current); }, []);
  const weeks = useMemo(() => monthWeeks(month), [month]);
  const period = useMemo(() => weeks.find((item) => item.start === week)
    ?? (weeks.length ? { start: weeks[0].start, end: weeks[weeks.length - 1].end } : null), [weeks, week]);
  const rankings = useMemo(() => period ? aimRankings(rows, period, callType, section) : null,
    [rows, period, callType, section]);

  return (
    <main className="min-h-screen bg-paper pb-16 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-forest text-white shadow-sm">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-4 py-4 sm:px-8">
          <div className="flex items-center gap-3"><span className="rounded-xl bg-leaf p-2 text-forest"><Trophy size={19} aria-hidden="true" /></span>
            <div><p className="font-display text-sm font-semibold">Call Intelligence</p><p className="text-xs text-emerald-100">AIM Insights</p></div>
          </div>
          <button type="button" onClick={onBack} className="inline-flex items-center gap-2 rounded-lg border border-white/30 px-3 py-2 text-sm hover:bg-white/10">
            <ArrowLeft size={16} /> Back to dashboard
          </button>
        </div>
      </header>
      <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8">
        <div className="mb-6">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-emerald-700"><BarChart3 size={14} /> Performance insights</p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-forest">AIM Insights</h1>
          <p className="mt-2 text-sm text-slate-600">Explore top calls and agent performance by section.</p>
        </div>
        <section aria-label="AIM Insights filters" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-semibold text-slate-600">Month
              <input type="month" value={month} onChange={(event) => { setMonth(event.target.value); setWeek("all"); }} className={select} />
            </label>
            <label className="text-xs font-semibold text-slate-600">Week
              <select value={week} onChange={(event) => setWeek(event.target.value)} className={select} disabled={!month}>
                <option value="all">Entire month</option>
                {weeks.map((item, index) => <option key={item.start} value={item.start}>Week {index + 1}: {item.start} to {item.end}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-600">Call type
              <select value={callType} onChange={(event) => setCallType(event.target.value === "Sales" || event.target.value === "Care" ? event.target.value : "All")} className={select}>
                <option value="All">All call types</option><option value="Sales">Sales</option><option value="Care">Care</option>
              </select>
            </label>
          </div>
          {period && <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500"><CalendarDays size={14} aria-hidden="true" /> {period.start} to {period.end} · Weeks run Monday–Sunday within the selected month.</p>}
        </section>
        <p className="mt-4 text-xs leading-relaxed text-slate-500">Uses the dashboard&apos;s scoring rules: calls with more than five scored items, overall score out of 180, and average section score out of the section maximum. Low sample means fewer than five scored calls.</p>
        {!period && <p className="mt-4 text-sm text-slate-600">Select a valid month to view rankings.</p>}
        {loading ? <p role="status" className="mt-6 text-sm text-slate-600">Loading call scores...</p>
          : error ? <p role="alert" className="mt-6 text-sm text-rose-700">Could not load call scores: {error}</p>
            : rankings && period && (
              <>
                <p className="mt-4 text-sm text-slate-600">{rankings.callCount.toLocaleString()} scored {rankings.callCount === 1 ? "call" : "calls"} in this range.</p>
                <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h2 className="font-display text-lg font-semibold text-forest">Top 5 overall calls</h2>
                    <p className="mt-1 text-xs text-slate-500">Highest individual call scores · select a call to view its transcript.</p>
                    {rankings.topCalls.length ? <ol className="mt-4 divide-y divide-slate-100">
                      {rankings.topCalls.map((call, index) => <li key={call.callKey} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="flex min-w-0 items-start gap-3">
                          <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-paper text-xs font-bold text-forest">{index + 1}</span>
                          <div>
                            <button type="button" onClick={() => setTranscript({ call: call.call, agent: call.agent })}
                              className="text-left text-sm font-semibold text-emerald-700 hover:underline" aria-label={`View transcript for call ${call.call} for ${call.agent}`}>{call.call}</button>
                            <p className="mt-0.5"><button type="button" onClick={() => onAgent(call.agent, period)}
                              aria-label={`View dashboard for ${call.agent}`} className="text-left text-sm text-emerald-700 hover:underline">{call.agent}</button></p>
                            <p className="text-xs text-slate-500">{call.date} · {call.callType}</p>
                            <Sample count={call.agentCallCount} agentTotal />
                          </div>
                        </div>
                        <div className="text-right tabular-nums"><p className="font-display text-lg font-semibold text-forest">{call.percentage.toFixed(1)}%</p>
                          <p className="text-xs text-slate-500">{call.totalScore.toFixed(1)} / 180</p></div>
                      </li>)}
                    </ol> : <p className="mt-5 text-sm text-slate-500">No scored calls in this range.</p>}
                  </section>
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div><h2 className="font-display text-lg font-semibold text-forest">Top 5 agents by section</h2>
                        <p className="mt-1 text-xs text-slate-500">Average section score per scored call.</p></div>
                      <label className="text-xs font-semibold text-slate-600">Section
                        <select value={section} onChange={(event) => setSection(event.target.value)} className={`${select} min-w-48`}>
                          {SECTION_ORDER.map((item) => <option key={item} value={item}>{item}</option>)}
                        </select>
                      </label>
                    </div>
                    {rankings.sectionAgents.length ? <ol className="mt-4 divide-y divide-slate-100">
                      {rankings.sectionAgents.map((item, index) => <li key={item.agent} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="flex min-w-0 items-start gap-3">
                          <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-paper text-xs font-bold text-forest">{index + 1}</span>
                          <div>
                            <button type="button" onClick={() => onAgent(item.agent, period)} className="text-left text-sm font-semibold text-emerald-700 hover:underline"
                              aria-label={`View dashboard for ${item.agent}`}>{item.agent}</button>
                            <p><Sample count={item.callCount} /></p>
                          </div>
                        </div>
                        <div className="text-right tabular-nums"><p className="font-display text-lg font-semibold text-forest">{item.percentage.toFixed(1)}%</p>
                          <p className="text-xs text-slate-500">{item.rawScore.toFixed(1)} / {item.maxScore}</p></div>
                      </li>)}
                    </ol> : <p className="mt-5 text-sm text-slate-500">No scored calls for this section in this range.</p>}
                    {callType !== "All" && <p className="mt-4 text-xs text-slate-500">The agent dashboard includes both call types.</p>}
                  </section>
                </div>
              </>
            )}
      </div>
      {transcript && <CallTranscript callId={transcript.call} agent={transcript.agent} onClose={() => setTranscript(null)} />}
    </main>
  );
}
