"use client";

import { useEffect, useId, useMemo, useState } from "react";
import {
  ArrowDownRight, ArrowLeft, ArrowUpRight, Award, CalendarDays, ChevronDown,
  ChevronRight, Filter, Info, Medal, PhoneCall, Trophy, Users,
} from "lucide-react";
import {
  Area, AreaChart, Bar, BarChart, PolarAngleAxis, RadialBar,
  RadialBarChart, ResponsiveContainer, Tooltip,
} from "recharts";
import CallTranscript from "@/components/CallTranscript";
import { aimRankings, monthWeeks, previousPeriod, type CallTypeFilter, type Period } from "@/lib/aim-insights";
import { SECTION_ORDER, type ScoreRow } from "@/lib/dashboard-metrics";
import { comparisonMonths } from "@/lib/monthly-trend";

const card = "overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-colors hover:border-forest/30";
const control = "h-10 w-full appearance-none rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-8 text-sm text-slate-700 shadow-sm outline-none transition focus:border-forest/40 focus:ring-2 focus:ring-leaf/20 disabled:opacity-50";
const number = new Intl.NumberFormat("en-US");
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const displayDate = (date: string) => shortDate.format(new Date(`${date}T00:00:00Z`));
const clamp = (value: number) => Math.max(0, Math.min(100, value));

function Sample({ count, light = false }: { count: number; light?: boolean }) {
  return <span className={`inline-flex flex-wrap items-center gap-2 text-xs ${light ? "text-emerald-100/80" : "text-slate-500"}`}>
    {number.format(count)} scored {count === 1 ? "call" : "calls"}
    {count < 5 && <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800">Low sample</span>}
  </span>;
}

function Rank({ index }: { index: number }) {
  const styles = ["bg-amber-100 text-amber-700 ring-amber-200", "bg-slate-100 text-slate-500 ring-slate-200", "bg-orange-50 text-orange-700 ring-orange-200"];
  return index < 3
    ? <span className={`pointer-events-none relative flex size-9 shrink-0 items-center justify-center rounded-full ring-1 ${styles[index]}`} aria-hidden="true">
      <Medal size={29} strokeWidth={1.3} /><span className="absolute -bottom-1 rounded-full bg-inherit px-1 text-[10px] font-bold">{index + 1}</span>
    </span>
    : <span className="pointer-events-none flex size-9 shrink-0 items-center justify-center text-sm font-semibold text-slate-500" aria-hidden="true">{index + 1}</span>;
}

function Avatar({ name, winner = false }: { name: string; winner?: boolean }) {
  const parts = name.trim().split(/\s+/);
  const initials = `${parts[0]?.[0] ?? ""}${parts.length > 1 ? parts[parts.length - 1][0] : ""}`.toUpperCase();
  return <span aria-hidden="true" className={`pointer-events-none hidden size-10 shrink-0 items-center justify-center rounded-full text-xs font-semibold sm:flex ${winner ? "bg-amber-100 text-amber-800" : "bg-paper text-forest"}`}>{initials}</span>;
}

function ScoreBar({ percentage, benchmark, light = false }: { percentage: number; benchmark?: number | null; light?: boolean }) {
  return <div className={`relative mt-2 h-1.5 rounded-full ${light ? "bg-white/15" : "bg-slate-100"}`} aria-hidden="true">
    <div className={`h-full rounded-full bg-gradient-to-r ${light ? "from-emerald-500 to-leaf" : "from-forest to-emerald-500"}`} style={{ width: `${clamp(percentage)}%` }} />
    {benchmark != null && <span className="absolute -top-1 h-3.5 border-l border-dashed border-slate-500" style={{ left: `${clamp(benchmark)}%` }} />}
  </div>;
}

function Methodology() {
  return <span className="group relative inline-flex align-middle">
    <button type="button" aria-label="Scoring rules" aria-describedby="aim-scoring-rules"
      className="rounded-full p-1 text-slate-400 outline-none transition hover:text-forest focus-visible:ring-2 focus-visible:ring-leaf">
      <Info size={15} aria-hidden="true" />
    </button>
    <span id="aim-scoring-rules" role="tooltip"
      className="invisible absolute right-0 top-full z-40 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-3 text-left text-xs font-normal leading-relaxed text-slate-600 opacity-0 shadow-lg transition group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
      Calls need more than five scored items. Overall scores are out of 180; section scores are averaged per qualifying call against the section maximum.
      Low sample means fewer than five scored calls. Team Avg is call-weighted across all agents in the selected range and call type, regardless of the minimum-call toggle.
    </span>
  </span>;
}

function Sparkline({ data, bars = false }: { data: { date: string; value: number }[]; bars?: boolean }) {
  const gradient = useId().replace(/:/g, "");
  if (!data.length) return null;
  return <div className="h-16 w-28 shrink-0 text-emerald-600 sm:w-36" role="img"
    aria-label={bars ? "Leading agent's daily average section percentage" : "Daily scored call counts"}>
    <ResponsiveContainer width="100%" height="100%">
      {bars ? <BarChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
        <Tooltip labelFormatter={(_, payload) => payload[0]?.payload.date ? displayDate(payload[0].payload.date) : ""}
          formatter={(value: number) => [`${value.toFixed(1)}%`, "Section average"]} />
        <Bar dataKey="value" fill="currentColor" radius={[3, 3, 0, 0]} maxBarSize={16} isAnimationActive={false} />
      </BarChart> : <AreaChart data={data} margin={{ top: 6, right: 2, bottom: 1, left: 2 }}>
        <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity={0.25} />
          <stop offset="100%" stopColor="currentColor" stopOpacity={0.02} />
        </linearGradient></defs>
        <Tooltip labelFormatter={(_, payload) => payload[0]?.payload.date ? displayDate(payload[0].payload.date) : ""}
          formatter={(value: number) => [number.format(value), "Scored calls"]} />
        <Area type="monotone" dataKey="value" stroke="currentColor" strokeWidth={2} fill={`url(#${gradient})`} isAnimationActive={false} />
      </AreaChart>}
    </ResponsiveContainer>
  </div>;
}

function ScoreGauge({ percentage }: { percentage: number }) {
  return <div className="relative size-28 shrink-0 text-emerald-600" aria-hidden="true">
    <ResponsiveContainer width="100%" height="100%">
      <RadialBarChart data={[{ value: clamp(percentage) }]} innerRadius="76%" outerRadius="100%" startAngle={90} endAngle={-270}>
        <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
        <RadialBar dataKey="value" fill="currentColor" background={{ className: "fill-slate-100" }} cornerRadius={12} isAnimationActive={false} />
      </RadialBarChart>
    </ResponsiveContainer>
    <span className="absolute inset-0 flex items-center justify-center font-display text-lg font-bold tabular-nums text-forest">{percentage.toFixed(1)}%</span>
  </div>;
}

export default function AIMInsights({ rows, loading, error, onBack, onAgent }: {
  rows: ScoreRow[]; loading: boolean; error: string; onBack: () => void;
  onAgent: (agent: string, period: Period) => void;
}) {
  const [month, setMonth] = useState("");
  const [week, setWeek] = useState("all");
  const [callType, setCallType] = useState<CallTypeFilter>("All");
  const [section, setSection] = useState(SECTION_ORDER[0]);
  const [minimumFive, setMinimumFive] = useState(false);
  const [transcript, setTranscript] = useState<{ call: string; agent: string } | null>(null);

  useEffect(() => { setMonth(comparisonMonths(new Date()).current); }, []);
  const weeks = useMemo(() => monthWeeks(month), [month]);
  const period = useMemo(() => weeks.find((item) => item.start === week)
    ?? (weeks.length ? { start: weeks[0].start, end: weeks[weeks.length - 1].end } : null), [weeks, week]);
  const rankings = useMemo(() => period ? aimRankings(rows, period, callType, section, minimumFive ? 5 : 0) : null,
    [rows, period, callType, section, minimumFive]);
  const prior = useMemo(() => {
    if (!period) return null;
    const range = previousPeriod(period);
    const count = aimRankings(rows, range, callType, section).callCount;
    return { ...range, count };
  }, [rows, period, callType, section]);
  const topCall = rankings?.topCalls[0];
  const topAgent = rankings?.sectionAgents[0];
  const delta = rankings && prior && prior.count > 0 ? (rankings.callCount - prior.count) / prior.count * 100 : null;
  const DeltaIcon = delta != null && delta < 0 ? ArrowDownRight : ArrowUpRight;

  return (
    <main className="min-h-screen bg-paper pb-12 text-slate-900">
      <div className="mx-auto max-w-[1600px] px-4 py-5 sm:px-8 sm:py-7">
        <button type="button" onClick={onBack} className="mb-4 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium text-slate-500 transition hover:text-forest focus-visible:outline focus-visible:outline-2 focus-visible:outline-forest">
          <ArrowLeft size={14} aria-hidden="true" /> Back to dashboard
        </button>
        <header className="relative z-20 flex flex-col justify-between gap-5 rounded-2xl border border-slate-200 bg-white/80 p-5 shadow-sm backdrop-blur xl:flex-row xl:items-center xl:gap-6 xl:p-6">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <h1 className="font-display text-2xl font-bold tracking-tight text-forest">AIM Insights</h1>
              <span className="rounded-full bg-forest/5 px-2 py-0.5 text-[10px] font-bold tracking-wide text-forest">BETA</span>
            </div>
            <p className="mt-1 flex items-center gap-1 text-sm text-slate-500">
              <span>Explore top calls and agent performance by section</span><Methodology />
            </p>
          </div>
          <div role="group" aria-label="AIM Insights filters" className="grid gap-2 sm:grid-cols-[1fr_1.3fr_1fr] xl:w-[650px] xl:shrink-0">
            <label className="relative min-w-0">
              <span className="sr-only">Month</span><CalendarDays size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-3 text-slate-400" />
              <input type="month" value={month} onChange={(event) => { setMonth(event.target.value); setWeek("all"); }}
                className={`${control} pr-2`} />
            </label>
            <label className="relative min-w-0">
              <span className="sr-only">Week</span><CalendarDays size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-3 text-slate-400" />
              <select value={week} onChange={(event) => setWeek(event.target.value)} className={control} disabled={!month}>
                <option value="all">Week: Entire month</option>
                {weeks.map((item, index) => <option key={item.start} value={item.start}>Week {index + 1}: {displayDate(item.start)}–{displayDate(item.end)}</option>)}
              </select>
              <ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute right-3 top-3 text-slate-400" />
            </label>
            <label className="relative min-w-0">
              <span className="sr-only">Call type</span><Filter size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-3 text-slate-400" />
              <select value={callType} onChange={(event) => setCallType(event.target.value === "Sales" || event.target.value === "Care" ? event.target.value : "All")} className={control}>
                <option value="All">All call types</option><option value="Sales">Sales</option><option value="Care">Care</option>
              </select>
              <ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute right-3 top-3 text-slate-400" />
            </label>
          </div>
        </header>

        {!period && <p className="mt-6 text-sm text-slate-500">Select a valid month to view rankings.</p>}
        {loading ? <p role="status" className="mt-6 text-sm text-slate-600">Loading call scores...</p>
          : error ? <p role="alert" className="mt-6 text-sm text-rose-700">Could not load call scores: {error}</p>
            : rankings && period && <>
              <div className="mt-5 grid gap-4 md:grid-cols-3">
                <article className={`${card} border-forest/20 bg-gradient-to-br from-white to-emerald-50/60 p-5 sm:p-6`}>
                  <h2 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500"><PhoneCall size={17} className="text-emerald-700" aria-hidden="true" /> Scored calls</h2>
                  <p className="mt-4 font-display text-4xl font-bold tracking-tight tabular-nums text-forest">{number.format(rankings.callCount)}</p>
                  <p className="mt-2 text-xs">
                    <span title={prior ? `Compared with ${prior.start} to ${prior.end} (${number.format(prior.count)} calls), an equally long period.` : undefined}
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-1 font-medium ${delta == null ? "bg-slate-100 text-slate-500" : delta < 0 ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800"}`}>
                      {delta != null && <DeltaIcon size={12} aria-hidden="true" />}{delta == null ? "No prior calls to compare" : `${delta > 0 ? "+" : ""}${delta.toFixed(1)}% vs previous period`}
                    </span>
                  </p>
                  <div className="mt-2 flex items-end justify-between gap-2">
                    <p className="max-w-44 text-xs leading-relaxed text-slate-500">{displayDate(period.start)}–{displayDate(period.end)}<br />{callType === "All" ? "Care & Sales" : callType}</p>
                    <Sparkline data={rankings.dailyCalls.map((item) => ({ date: item.date, value: item.count }))} />
                  </div>
                </article>
                <article className={`${card} flex flex-col justify-between p-5 sm:p-6`}>
                  <h2 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500"><Award size={17} aria-hidden="true" /> Top call score</h2>
                  <div className="mt-4 flex flex-1 items-start justify-between gap-2">
                    <div className="tabular-nums"><p className="font-display text-4xl font-bold tracking-tight text-forest">{topCall ? `${topCall.percentage.toFixed(1)}%` : "—"}</p>
                      <p className="mt-1 text-sm text-slate-500">{topCall ? `${topCall.totalScore.toFixed(1)} / 180` : "No scored calls"}</p></div>
                    {topCall && <ScoreGauge percentage={topCall.percentage} />}
                  </div>
                  <p className="text-xs text-slate-500">{topCall ? `${topCall.agent} · ${topCall.callType}` : "Choose another date range to explore."}</p>
                </article>
                <article className={`${card} flex flex-col justify-between p-5 sm:p-6`}>
                  <h2 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500"><Users size={17} aria-hidden="true" /> Top agent avg</h2>
                  <div className="mt-4">
                    <p className="font-display text-4xl font-bold tracking-tight tabular-nums text-forest">{topAgent ? `${topAgent.percentage.toFixed(1)}%` : "—"}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">{topAgent ? `${topAgent.agent} · ${section}` : minimumFive ? "No agents with at least five section calls" : "No scores for this section"}</p>
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-2">
                    {topAgent ? <Sample count={topAgent.callCount} /> : <p className="text-xs text-slate-500">Adjust the filters to explore.</p>}
                    <Sparkline data={rankings.leaderDailyScores.map((item) => ({ date: item.date, value: item.percentage }))} bars />
                  </div>
                </article>
              </div>

              <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
                <section className={card} aria-labelledby="aim-calls-title">
                  <div className="flex min-h-28 items-center justify-between gap-4 border-b border-slate-100 p-5 sm:px-6 lg:min-h-[140px] 2xl:min-h-28">
                    <div><h2 id="aim-calls-title" className="font-display text-lg font-bold tracking-tight text-forest">Top 5 overall calls</h2>
                      <p className="mt-1 text-xs text-slate-500">Highest individual call scores · select to view transcript</p></div>
                    <span className="rounded-xl border border-slate-200 p-2 text-forest"><Trophy size={18} aria-hidden="true" /></span>
                  </div>
                  {rankings.topCalls.length ? <ol className="divide-y divide-slate-100">
                    {rankings.topCalls.map((call, index) => <li key={call.callKey}
                      className={`relative flex items-center gap-3 px-4 py-5 transition-colors sm:px-6 ${index === 0 ? "min-h-36 bg-gradient-to-r from-forest via-emerald-900 to-forest text-white" : "min-h-32 hover:bg-paper/80"}`}>
                      <button type="button" onClick={() => setTranscript({ call: call.call, agent: call.agent })}
                        className="absolute inset-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-leaf"
                        aria-label={`View transcript for call ${call.call} for ${call.agent}`} />
                      <Rank index={index} />
                      {index !== 0 && <Avatar name={call.agent} />}
                      <div className="pointer-events-none relative min-w-0 flex-1">
                        <div className={index === 0 ? "" : "flex flex-wrap items-baseline gap-x-1.5"}>
                          <p className={`text-sm font-semibold ${index === 0 ? "text-white" : "text-slate-900"}`}>{call.call}</p>
                          {index !== 0 && <span className="hidden text-slate-400 sm:inline" aria-hidden="true">·</span>}
                          <button type="button" onClick={() => onAgent(call.agent, period)} aria-label={`View dashboard for ${call.agent}`}
                            className={`pointer-events-auto mt-0.5 block max-w-full rounded text-left leading-relaxed hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-leaf ${index === 0 ? "text-xs text-emerald-100" : "text-sm font-semibold text-slate-900"}`}>{call.agent}</button>
                        </div>
                        <div className={`mt-1.5 flex flex-wrap items-center gap-2 text-[11px] ${index === 0 ? "text-emerald-100/80" : "text-slate-500"}`}>
                          <span>{call.date}</span><span className={`rounded-full px-2 py-0.5 font-medium ${index === 0 ? "bg-white/10 text-white" : call.callType === "Care" ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>{call.callType}</span>
                        </div>
                        {index === 0 && <div className="mt-1.5"><Sample count={call.agentCallCount} light /></div>}
                      </div>
                      <div className="pointer-events-none relative w-24 shrink-0 text-right tabular-nums sm:w-32">
                        <p className={`font-display text-lg font-bold ${index === 0 ? "text-white" : "text-slate-900"}`}>{call.percentage.toFixed(1)}%</p>
                        <p className={`text-xs ${index === 0 ? "text-emerald-100/80" : "text-slate-500"}`}>{call.totalScore.toFixed(1)} / 180</p>
                        <ScoreBar percentage={call.percentage} light={index === 0} />
                      </div>
                      <ChevronRight size={18} aria-hidden="true" className={`pointer-events-none shrink-0 ${index === 0 ? "text-emerald-100/60" : "text-slate-400"}`} />
                    </li>)}
                  </ol> : <p className="px-6 py-12 text-center text-sm text-slate-500">No scored calls in this range.</p>}
                </section>

                <section className={card} aria-labelledby="aim-agents-title">
                  <div className="flex min-h-28 flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5 sm:px-6 lg:min-h-[140px] 2xl:min-h-28">
                    <div><h2 id="aim-agents-title" className="font-display text-lg font-bold tracking-tight text-forest">Top 5 agents by section</h2>
                      <p className="mt-1 text-xs text-slate-500">Average section score per scored call</p></div>
                    <div className="flex w-full flex-wrap items-center gap-3 2xl:w-auto">
                      <label className="relative min-w-0 flex-1 2xl:max-w-48">
                        <span className="sr-only">Section</span>
                        <select value={section} onChange={(event) => setSection(event.target.value)} className={`${control} h-9 pl-3 text-xs`}>
                          {SECTION_ORDER.map((item) => <option key={item} value={item}>{item}</option>)}
                        </select>
                        <ChevronDown size={13} aria-hidden="true" className="pointer-events-none absolute right-3 top-3 text-slate-400" />
                      </label>
                      <button type="button" role="switch" aria-checked={minimumFive} onClick={() => setMinimumFive((value) => !value)}
                        className="inline-flex shrink-0 items-center gap-2 rounded-lg py-1 text-xs font-medium text-slate-600 outline-none focus-visible:ring-2 focus-visible:ring-leaf">
                        <span aria-hidden="true" className={`flex h-5 w-9 items-center rounded-full px-0.5 transition-colors ${minimumFive ? "bg-forest" : "bg-slate-200"}`}>
                          <span className={`size-4 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none ${minimumFive ? "translate-x-4" : "translate-x-0"}`} />
                        </span> Min 5 calls
                      </button>
                    </div>
                  </div>
                  {rankings.sectionAgents.length ? <ol className="divide-y divide-slate-100">
                    {rankings.sectionAgents.map((item, index) => <li key={item.agent}>
                      <button type="button" onClick={() => onAgent(item.agent, period)} aria-label={`View dashboard for ${item.agent}`}
                        className={`flex w-full items-center gap-3 px-4 py-5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-leaf sm:px-6 ${index === 0 ? "min-h-36 bg-gradient-to-r from-amber-50 to-amber-100/40 hover:from-amber-100/70" : "min-h-32 hover:bg-paper/80"}`}>
                        <Rank index={index} /><Avatar name={item.agent} winner={index === 0} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold leading-relaxed text-slate-900">{item.agent}</p>
                          <div className="mt-1"><Sample count={item.callCount} /></div>
                        </div>
                        <div className="w-24 shrink-0 text-right tabular-nums sm:w-36">
                          <p className={`font-display text-lg font-bold ${index === 0 ? "text-amber-800" : "text-slate-900"}`}>{item.percentage.toFixed(1)}%</p>
                          <p className="text-xs text-slate-500">{item.rawScore.toFixed(1)} / {item.maxScore}</p>
                          <ScoreBar percentage={item.percentage} benchmark={rankings.teamAverage} />
                          {rankings.teamAverage != null && <p className="mt-1.5 text-[10px] text-slate-500">Team Avg: {rankings.teamAverage.toFixed(1)}%</p>}
                        </div>
                        <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-slate-400" />
                      </button>
                    </li>)}
                  </ol> : <p className="px-6 py-12 text-center text-sm text-slate-500">{minimumFive ? "No agents have at least five scored calls for this section in this range." : "No scored calls for this section in this range."}</p>}
                  {callType !== "All" && <p className="border-t border-slate-100 px-6 py-3 text-xs text-slate-500">The agent dashboard includes both call types.</p>}
                </section>
              </div>
              <p className="mt-4 text-xs text-slate-400">Showing {period.start} to {period.end} · Weeks run Monday–Sunday, clipped to the selected month.</p>
            </>}
      </div>
      {transcript && <CallTranscript callId={transcript.call} agent={transcript.agent} onClose={() => setTranscript(null)} />}
    </main>
  );
}
