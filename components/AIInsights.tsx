"use client";

import { FormEvent, useState } from "react";
import { ArrowLeft, Leaf, LockKeyhole, RefreshCw, Sparkles } from "lucide-react";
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
  competitors: Count[];
  daily: { date: string; count: number }[];
};

type Props = {
  secret: string;
  setSecret: (value: string) => void;
  onBack: () => void;
};

function label(value: string) {
  return value === "not_analyzed" ? "Not analyzed for this field" : value.replace(/_/g, " ");
}

function Breakdown({ title, data, description, denominator }: { title: string; data: (Count | TopicGroup)[]; description: string; denominator?: number }) {
  const total = denominator ?? data.reduce((sum, item) => sum + item.count, 0);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="font-display text-base font-semibold text-slate-900">{title}</h2>
      <p className="mt-1 text-xs text-slate-500">{description}</p>
      {total === 0 ? <p className="mt-5 text-sm text-slate-500">No tagged calls in this range.</p> : (
        <ul className="mt-5 space-y-3">
          {data.map((item) => (
            <li key={item.label}>
              {"variants" in item && item.variants.length > 0 ? (
                <details className="group">
                  <summary className="cursor-pointer rounded text-sm text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700">
                    <span className="ml-1 inline-flex w-[calc(100%-1.5rem)] items-center justify-between gap-3 align-top">
                      <span>{item.label}</span>
                      <span className="shrink-0 font-mono text-xs text-slate-600">{item.count.toLocaleString()} · {(item.count / total * 100).toFixed(1)}%</span>
                    </span>
                  </summary>
                  <ul aria-label={`${item.label} additional details`} className="mt-3 space-y-2 border-l-2 border-emerald-100 pl-4">
                    {item.variants.map((variant) => (
                      <li key={variant.label} className="flex items-center justify-between gap-3 text-xs text-slate-600">
                        <span className="capitalize">{label(variant.label)}</span>
                        <span className="shrink-0 font-mono">
                          {variant.count.toLocaleString()} · {(variant.count / item.count * 100).toFixed(1)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : (
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="capitalize text-slate-700">{label(item.label)}</span>
                  <span className="font-mono text-xs text-slate-600">{item.count.toLocaleString()} · {(item.count / total * 100).toFixed(1)}%</span>
                </div>
              )}
              <div className="mt-1.5 h-2 rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-emerald-600" style={{ width: `${item.count / total * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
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

  return (
    <main className="min-h-screen bg-[#f4f7fa] pb-12 text-slate-900">
      <header className="border-b border-white/10 bg-[#0d211b] text-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-xl bg-lime-300 text-[#173d32]"><Leaf size={19} /></span>
            <div><p className="text-sm font-semibold">Balance of Nature</p><p className="text-xs text-emerald-100/65">Call QC Console</p></div>
          </div>
          <button type="button" onClick={onBack} className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-3 py-2 text-sm hover:bg-white/10">
            <ArrowLeft size={16} /> Back to dashboard
          </button>
        </div>
      </header>
      <div className="mx-auto flex max-w-[1440px] flex-col gap-6 px-5 py-8 sm:px-8 lg:flex-row">
        <nav aria-label="Dashboard navigation" className="shrink-0 lg:w-44">
          <button type="button" onClick={onBack} className="block rounded-lg px-4 py-2 text-left text-sm text-slate-600 hover:bg-white">Dashboard</button>
          <span aria-current="page" className="mt-1 block rounded-lg bg-emerald-900 px-4 py-2 text-sm font-semibold text-white">AI Insights</span>
        </nav>
        <div className="min-w-0 flex-1">
          <div className="mb-6">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-emerald-700"><Sparkles size={14} /> Transcript intelligence</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">AI Insights</h1>
            <p className="mt-2 text-sm text-slate-600">Explore suggested call topics, sentiment and outcomes from tagged transcripts.</p>
          </div>
          <form onSubmit={load} className="mb-6 flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <label className="text-xs font-semibold text-slate-600">Admin secret
              <input type="password" autoComplete="off" maxLength={4096} value={secret}
                onChange={(event) => { setSecret(event.target.value); setOverview(null); setError(""); }}
                className="mt-1 block h-10 w-48 rounded-lg border border-slate-300 px-3 text-sm" />
            </label>
            <label className="text-xs font-semibold text-slate-600">From
              <input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)}
                className="mt-1 block h-10 rounded-lg border border-slate-300 px-3 text-sm" />
            </label>
            <label className="text-xs font-semibold text-slate-600">Through
              <input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)}
                className="mt-1 block h-10 rounded-lg border border-slate-300 px-3 text-sm" />
            </label>
            <button type="submit" disabled={!secret.trim() || loading}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-900 px-4 text-sm font-semibold text-white disabled:opacity-50">
              <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> {loading ? "Loading" : "Load insights"}
            </button>
          </form>
          {error && <p role="alert" className="mb-6 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}
          {!overview && !loading && !error && (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500">
              <LockKeyhole className="mx-auto mb-3 text-emerald-700" size={24} />
              Enter the admin secret and select Load insights. Leave dates blank to include all calls.
            </div>
          )}
          {overview && (
            <>
              <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                AI-generated suggestions, not verified facts. Satisfaction is inferred, not a customer survey. Topics are not yet standardized.
                Results reflect only tagged transcripts; dates use the transcript&apos;s call date. Applied range: {appliedRange}.
              </div>
              <div className="mb-5 grid gap-4 sm:grid-cols-3">
                {[
                  ["Eligible transcripts", overview.eligible.toLocaleString()],
                  ["Tagged", `${overview.tagged.toLocaleString()} (${overview.eligible ? (overview.tagged / overview.eligible * 100).toFixed(1) : "0.0"}%)`],
                  ["Awaiting tags", (overview.eligible - overview.tagged).toLocaleString()],
                ].map(([title, value]) => (
                  <div key={title} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>
                    <p className="mt-2 text-2xl font-semibold text-emerald-900">{value}</p>
                  </div>
                ))}
              </div>
              <p className="mb-5 text-xs text-slate-500">
                {overview.suggested.toLocaleString()} tags are unreviewed. {appliedRange === "All dates" ? `${overview.undated.toLocaleString()} eligible transcripts have no call date and are excluded by date filters.` : "Transcripts without a call date are excluded from this date range."}
                Older tags do not contain the new satisfaction and cancellation fields.
              </p>
              <div className="grid gap-4 lg:grid-cols-2">
                <Breakdown title="Top call topics" data={groupInsightTopics(overview.topics).slice(0, 15)}
                  description="Top 15 suggested topic groups; subcategory percentages are of their parent group." />
                <Breakdown title="AI sentiment" data={overview.sentiments} description="Estimated sentiment for tagged calls." />
                <Breakdown title="Issue status" data={overview.outcomes} description="Suggested resolution status; unknown is not resolved." />
                <Breakdown title="AI-estimated satisfaction" data={overview.satisfaction} description="Not actual CSAT. Older tags are shown as not analyzed." />
                <Breakdown title="Expressed cancellation intent" data={overview.cancellation} description="Explicit statements only; this is not a churn prediction." />
                <Breakdown title="Follow-up requested" data={overview.followups} description="AI-suggested requests; not analyzed and unknown are not no." />
                <Breakdown title="Escalation requested" data={overview.escalations} description="AI-suggested requests; not analyzed and unknown are not no." />
                <Breakdown title="Reasons for dissatisfaction" data={groupInsightReasons(overview.reasons).slice(0, 15)}
                  denominator={overview.reason_count}
                  description="Top suggested reason groups; percentages are of calls with a recorded reason. A call may appear in multiple groups." />
                <Breakdown title="Competitor mentions" data={overview.competitors} description="Top suggested mentions; percentages are of these displayed mentions, not calls." />
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="font-display text-base font-semibold">Tagged calls over time</h2>
                  <p className="mt-1 text-xs text-slate-500">By transcript call date; excludes undated calls.</p>
                  {overview.daily.length ? (
                    <div className="mt-5 h-64" aria-label="Bar chart of tagged calls by date">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={overview.daily}><CartesianGrid strokeDasharray="3 3" vertical={false} />
                          <XAxis dataKey="date" tick={{ fontSize: 10 }} minTickGap={30} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                          <Tooltip /><Bar dataKey="count" fill="#047857" name="Tagged calls" />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : <p className="mt-5 text-sm text-slate-500">No dated tagged calls in this range.</p>}
                </section>
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
