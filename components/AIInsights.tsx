"use client";

import { FormEvent, type ReactNode, useState } from "react";
import {
  ArrowLeft, BarChart3, CalendarDays, CheckCircle2, Clock3, FileText,
  Info, Leaf, LockKeyhole, RefreshCw, Search, Sparkles,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { groupInsightReasons, groupInsightTopics, type TopicGroup } from "@/lib/insight-topics";

type Count = { label: string; count: number };
type Overview = {
  eligible: number;
  tagged: number;
  undated: number;
  suggested: number;
  topics: Count[];
  sentiments: Count[];
  outcomes: Count[];
  satisfaction: Count[];
  cancellation: Count[];
  followups: Count[];
  escalations: Count[];
  reasons: Count[];
  reason_count: number;
  daily: { date: string; count: number }[];
};
type Props = { secret: string; setSecret: (value: string) => void; onBack: () => void };
type Icon = typeof FileText;

const card = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6";
const input = "h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-100";

function label(value: string) {
  return value === "not_analyzed" ? "Not analyzed for this field" : value.replace(/_/g, " ");
}

function percent(count: number, total: number) {
  return total > 0 ? (count / total * 100).toFixed(1) : "0.0";
}

function color(value: string) {
  switch (value) {
    case "positive": case "very_satisfied": case "satisfied": case "resolved": case "not_expressed": case "no":
      return "bg-emerald-600";
    case "negative": case "very_dissatisfied": case "dissatisfied": case "unresolved": case "expressed":
      return "bg-rose-500";
    case "mixed": case "yes":
      return "bg-amber-500";
    default:
      return "bg-slate-400";
  }
}

function KpiCard({ title, value, note, icon: Icon, progress }: {
  title: string; value: string; note: string; icon: Icon; progress?: number;
}) {
  return (
    <article className={card}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{title}</p>
        <span className="rounded-xl bg-paper p-2 text-forest"><Icon size={18} aria-hidden="true" /></span>
      </div>
      <p className="mt-4 font-display text-3xl font-semibold tracking-tight text-forest tabular-nums">{value}</p>
      {progress !== undefined && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar"
          aria-label="Transcripts tagged" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <div className="h-full rounded-full bg-leaf" style={{ width: `${progress}%` }} />
        </div>
      )}
      <p className="mt-2 text-xs leading-relaxed text-slate-500">{note}</p>
    </article>
  );
}

function SearchBox({ value, onChange, label: accessibleLabel }: {
  value: string; onChange: (value: string) => void; label: string;
}) {
  return (
    <label className="relative block w-full sm:w-56">
      <span className="sr-only">{accessibleLabel}</span>
      <Search className="pointer-events-none absolute left-3 top-3 text-slate-400" size={16} aria-hidden="true" />
      <input type="search" value={value} onChange={(event) => onChange(event.target.value)}
        placeholder={accessibleLabel} className={`${input} w-full pl-9`} />
    </label>
  );
}

function MetricCard({ title, data, description, denominator, filter, searchLabel, segmented = false, controls }: {
  title: string; data: (Count | TopicGroup)[]; description: string; denominator?: number;
  filter?: (item: Count | TopicGroup) => boolean; searchLabel?: string; segmented?: boolean; controls?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const total = denominator ?? data.reduce((sum, item) => sum + item.count, 0);
  const shown = data.filter((item) => (!filter || filter(item))
    && (!query.trim() || label(item.label).toLowerCase().includes(query.trim().toLowerCase())
      || ("variants" in item && item.variants.some((variant) => label(variant.label).toLowerCase().includes(query.trim().toLowerCase())))));
  return (
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-900">{title}</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">{description}</p>
        </div>
        {searchLabel && <SearchBox value={query} onChange={setQuery} label={searchLabel} />}
      </div>
      {controls}
      {segmented && total > 0 && (
        <div className="mt-5 flex h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
          {data.map((item) => (
            <div key={item.label} className={color(item.label)} style={{ width: `${item.count / total * 100}%` }}
              title={`${label(item.label)}: ${item.count.toLocaleString()} (${percent(item.count, total)}%)`} />
          ))}
        </div>
      )}
      {total === 0 ? <p className="mt-5 text-sm text-slate-500">No tagged calls in this range.</p>
        : shown.length === 0 ? <p className="mt-5 text-sm text-slate-500">No matching results.</p> : (
          <ul className="mt-5 space-y-4">
            {shown.map((item) => (
              <li key={item.label}>
                {"variants" in item && item.variants.length > 0 ? (
                  <details>
                    <summary className="cursor-pointer rounded text-sm text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700">
                      <span className="ml-1 inline-flex w-[calc(100%-1.5rem)] items-center justify-between gap-3 align-top">
                        <span>{item.label}</span>
                        <span className="shrink-0 text-xs font-medium text-slate-600 tabular-nums">{item.count.toLocaleString()} · {percent(item.count, total)}%</span>
                      </span>
                    </summary>
                    <ul aria-label={`${item.label} additional details`} className="mt-3 space-y-2 border-l-2 border-emerald-100 pl-4">
                      {item.variants.map((variant) => (
                        <li key={variant.label} className="flex justify-between gap-3 text-xs text-slate-600">
                          <span>{label(variant.label)}</span>
                          <span className="shrink-0 tabular-nums">{variant.count.toLocaleString()} · {percent(variant.count, item.count)}%</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="capitalize text-slate-700">{label(item.label)}</span>
                    <span className="shrink-0 text-xs font-medium text-slate-600 tabular-nums">{item.count.toLocaleString()} · {percent(item.count, total)}%</span>
                  </div>
                )}
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className={`h-full rounded-full ${segmented ? color(item.label) : "bg-emerald-600"}`}
                    style={{ width: `${item.count / total * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}

const reasonThemes = {
  All: null,
  Surplus: /\b(?:surplus|excess|too much|too many|backlog|stockpile)\b/i,
  Pricing: /\b(?:cost|price|pricing|afford|financial|expensive)\w*\b/i,
  Billing: /\b(?:billing|billed|charges?|payments?)\b/i,
  Product: /\b(?:product|health|medical|taste|flavor|benefit|capsules?)\b/i,
  Service: /\b(?:service|agent|representative|cancell?ing|cancellation|shipments?|deliver(?:y|ies)|hold|delay)\b/i,
} as const;
type ReasonTheme = keyof typeof reasonThemes;

function DissatisfactionList({ reasons, denominator }: { reasons: TopicGroup[]; denominator: number }) {
  const [theme, setTheme] = useState<ReasonTheme>("All");
  return (
      <MetricCard title="Reasons for dissatisfaction" data={reasons} denominator={denominator}
        description="Top suggested reason groups; percentages are of calls with a recorded reason. A call may appear in multiple groups."
        searchLabel="Search displayed reasons"
        filter={(item) => !reasonThemes[theme] || reasonThemes[theme].test(item.label)}
        controls={<div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter reasons by theme">
        {(Object.keys(reasonThemes) as ReasonTheme[]).map((item) => (
          <button key={item} type="button" aria-pressed={theme === item} onClick={() => setTheme(item)}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700 ${theme === item ? "border-forest bg-forest text-white" : "border-slate-200 bg-white text-slate-600 hover:border-forest hover:text-forest"}`}>
            {item}
          </button>
        ))}
      </div>} />
  );
}

export default function AIInsights({ secret, setSecret, onBack }: Props) {
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [appliedRange, setAppliedRange] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!secret.trim() || loading) return;
    setLoading(true);
    setError("");
    setOverview(null);
    try {
      const response = await fetch("/api/ai-insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret, startDate, endDate }),
        cache: "no-store",
      });
      const result = await response.json() as Overview & { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not load AI Insights.");
      setOverview(result);
      setAppliedRange(startDate || endDate ? `${startDate || "Earliest"} to ${endDate || "latest"}` : "All dates");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load AI Insights.");
    } finally {
      setLoading(false);
    }
  }

  const topics = overview ? groupInsightTopics(overview.topics).slice(0, 15) : [];
  const reasons = overview ? groupInsightReasons(overview.reasons).slice(0, 15) : [];
  const resolved = overview?.outcomes.find((item) => item.label === "resolved")?.count ?? 0;
  const taggedPercent = overview ? Number(percent(overview.tagged, overview.eligible)) : 0;

  return (
    <main className="min-h-screen bg-paper pb-16 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-forest text-white shadow-sm">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="flex items-center gap-3">
              <span className="rounded-xl bg-leaf p-2 text-forest"><Leaf size={19} aria-hidden="true" /></span>
              <div><p className="font-display text-sm font-semibold">Call Intelligence</p><p className="text-xs text-emerald-100">AI Insights</p></div>
              {overview && <span className="ml-2 hidden items-center gap-1 rounded-full bg-white/10 px-3 py-1 text-xs sm:inline-flex"><CalendarDays size={13} />{appliedRange}</span>}
              {overview && <span className="hidden rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900 sm:inline">{overview.suggested.toLocaleString()} unreviewed</span>}
            </div>
            <button type="button" onClick={onBack} className="inline-flex items-center gap-2 rounded-lg border border-white/30 px-3 py-2 text-sm hover:bg-white/10">
              <ArrowLeft size={16} /> Back to dashboard
            </button>
          </div>
          {overview && (
            <nav aria-label="Insights sections" className="-mb-px flex gap-5 overflow-x-auto text-xs font-semibold text-emerald-100">
              {[
                ["Overview", "#overview"], ["Topics & Sentiment", "#topics"], ["Resolution & Risk", "#resolution"], ["Trends", "#trends"],
              ].map(([text, href]) => <a key={href} href={href} className="shrink-0 border-b-2 border-transparent pb-3 pt-1 hover:border-leaf hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">{text}</a>)}
            </nav>
          )}
        </div>
      </header>
      <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8">
        <div className="mb-6">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-emerald-700"><Sparkles size={14} /> Transcript intelligence</p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-forest">AI Insights</h1>
          <p className="mt-2 text-sm text-slate-600">Explore suggested call topics, sentiment and outcomes from tagged transcripts.</p>
          {overview && <p className="mt-2 text-xs text-slate-600 sm:hidden">{appliedRange} · {overview.suggested.toLocaleString()} unreviewed</p>}
        </div>
        <form onSubmit={load} className="mb-6 flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <label className="text-xs font-semibold text-slate-600">Admin secret
            <input type="password" autoComplete="off" maxLength={4096} value={secret}
              onChange={(event) => { setSecret(event.target.value); setOverview(null); setError(""); }}
              className={`${input} mt-1 block w-48`} />
          </label>
          <label className="text-xs font-semibold text-slate-600">From
            <input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className={`${input} mt-1 block`} />
          </label>
          <label className="text-xs font-semibold text-slate-600">Through
            <input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className={`${input} mt-1 block`} />
          </label>
          <button type="submit" disabled={!secret.trim() || loading}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-forest px-4 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-50">
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> {loading ? "Loading" : "Load insights"}
          </button>
        </form>
        {error && <p role="alert" className="mb-6 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}
        {!overview && !loading && !error && (
          <div className={`${card} p-8 text-center text-slate-500`}>
            <LockKeyhole className="mx-auto mb-3 text-emerald-700" size={24} />
            Enter the admin secret and select Load insights. Leave dates blank to include all calls.
          </div>
        )}
        {overview && (
          <>
            <details className="mb-5 rounded-xl border border-amber-200 bg-amber-50 text-amber-950">
              <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm font-semibold">
                <Info size={16} aria-hidden="true" /> Data coverage & methodology
              </summary>
              <div className="space-y-2 px-4 pb-4 text-xs leading-relaxed">
                <p>AI-generated suggestions, not verified facts. Satisfaction is inferred, not a customer survey. Topics are not yet standardized. Results reflect only tagged transcripts; dates use the transcript&apos;s call date. Applied range: {appliedRange}.</p>
                <p>{overview.suggested.toLocaleString()} tags are unreviewed. {appliedRange === "All dates" ? `${overview.undated.toLocaleString()} eligible transcripts have no call date and are excluded by date filters.` : "Transcripts without a call date are excluded from this date range."} Older tags do not contain the new satisfaction and cancellation fields.</p>
              </div>
            </details>
            <section id="overview" className="scroll-mt-32">
              <div className="mb-3 flex items-end justify-between"><div><p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">Coverage</p><h2 className="mt-1 font-display text-xl font-semibold text-forest">Overview</h2></div></div>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <KpiCard title="Eligible transcripts" value={overview.eligible.toLocaleString()} note="Eligible calls in the applied date range" icon={FileText} />
                <KpiCard title="Tagged" value={overview.tagged.toLocaleString()} note={`${percent(overview.tagged, overview.eligible)}% of eligible calls`} icon={Sparkles} progress={taggedPercent} />
                <KpiCard title="Awaiting tags" value={(overview.eligible - overview.tagged).toLocaleString()} note="Eligible transcripts without analysis" icon={Clock3} />
                <KpiCard title="AI-estimated resolution" value={overview.tagged ? `${percent(resolved, overview.tagged)}%` : "—"} note={`${resolved.toLocaleString()} of ${overview.tagged.toLocaleString()} tagged calls marked resolved; includes unknowns in total`} icon={CheckCircle2} />
              </div>
            </section>
            <section id="topics" className="mt-9 scroll-mt-32">
              <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">Conversation signals</p>
              <h2 className="mb-4 mt-1 font-display text-xl font-semibold text-forest">Topics & sentiment</h2>
              <div className="grid items-start gap-4 lg:grid-cols-2">
                <MetricCard title="Top call topics" data={topics} searchLabel="Search displayed topics"
                  description="Top 15 suggested topic groups; percentages are of displayed groups. Subcategory percentages are of their parent group." />
                <div className="grid gap-4">
                  <MetricCard title="AI sentiment" data={overview.sentiments} segmented description="Estimated sentiment for tagged calls." />
                  <MetricCard title="AI-estimated satisfaction" data={overview.satisfaction} segmented description="Not actual CSAT. Older tags are shown as not analyzed." />
                </div>
              </div>
            </section>
            <section id="resolution" className="mt-9 scroll-mt-32">
              <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">Outcomes & intent</p>
              <h2 className="mb-4 mt-1 font-display text-xl font-semibold text-forest">Resolution & risk</h2>
              <div className="grid items-start gap-4 lg:grid-cols-2">
                <MetricCard title="Issue status" data={overview.outcomes} segmented description="Suggested resolution status; unknown is not resolved." />
                <MetricCard title="Expressed cancellation intent" data={overview.cancellation} segmented description="Explicit statements only; this is not a churn prediction." />
                <MetricCard title="Follow-up requested" data={overview.followups} segmented description="AI-suggested requests; not analyzed and unknown are not no." />
                <MetricCard title="Escalation requested" data={overview.escalations} segmented description="AI-suggested requests; not analyzed and unknown are not no." />
                <div className="lg:col-span-2"><DissatisfactionList reasons={reasons} denominator={overview.reason_count} /></div>
              </div>
            </section>
            <section id="trends" className="mt-9 scroll-mt-32">
              <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">Activity</p>
              <h2 className="mb-4 mt-1 font-display text-xl font-semibold text-forest">Trends</h2>
              <div className={card}>
                <div className="flex items-center gap-2"><BarChart3 size={18} className="text-emerald-700" /><h3 className="font-display text-base font-semibold">Tagged calls over time</h3></div>
                <p className="mt-1 text-xs text-slate-500">By transcript call date; excludes undated calls.</p>
                {overview.daily.length ? (
                  <div className="mt-5 h-64 overflow-hidden" aria-label="Bar chart of tagged calls by date">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={overview.daily}><CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="date" tick={{ fontSize: 10 }} minTickGap={30} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip /><Bar dataKey="count" fill="currentColor" className="text-emerald-700" name="Tagged calls" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : <p className="mt-5 text-sm text-slate-500">No dated tagged calls in this range.</p>}
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
