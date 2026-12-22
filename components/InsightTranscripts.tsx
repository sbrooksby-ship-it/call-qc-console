"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, X } from "lucide-react";

export type InsightMetric = "topics" | "reasons" | "sentiments" | "satisfaction" | "outcomes" | "cancellation" | "followups" | "escalations";
export type InsightSelection = { metric: InsightMetric; category: string; detail?: string; title: string };
type Transcript = {
  id: string;
  call_id: string | null;
  agent_name: string | null;
  call_date: string | null;
  intent: string;
  sentiment: string;
  summary: string[];
  transcript_text: string | null;
};
type Result = { total: number; items: Transcript[] };

export default function InsightTranscripts({ selection, secret, startDate, endDate, onClose }: {
  selection: InsightSelection; secret: string; startDate: string; endDate: string; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [offset, setOffset] = useState(0);
  const [transcriptId, setTranscriptId] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setResult(null);
    fetch("/api/ai-insights/transcripts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, startDate, endDate, metric: selection.metric, category: selection.category,
        detail: selection.detail, offset, transcriptId }),
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      const data = await response.json() as Result & { error?: string };
      if (!response.ok) throw new Error(data.error || "Could not load transcripts.");
      setResult(data);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load transcripts.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [secret, startDate, endDate, selection, offset, transcriptId]);

  const transcript = transcriptId ? result?.items[0] : null;
  const range = startDate || endDate ? `${startDate || "Earliest"} to ${endDate || "latest"}` : "All dates";
  return (
    <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); onClose(); }}
      aria-labelledby="insight-transcript-title"
      className="m-auto max-h-[90vh] w-[min(94vw,52rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/50">
      <div className="flex max-h-[90vh] flex-col">
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">AI-suggested calls · {range}</p>
            <h2 id="insight-transcript-title" className="mt-1 font-display text-lg font-semibold text-forest">{selection.title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close transcript list" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"><X size={20} /></button>
        </header>
        <div className="overflow-y-auto px-5 py-4">
          {transcriptId && <button type="button" onClick={() => setTranscriptId(null)} className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-emerald-700 hover:underline"><ArrowLeft size={15} /> Back to calls</button>}
          {loading && <p role="status" className="text-sm text-slate-600">Loading calls...</p>}
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          {result && !transcriptId && (
            <>
              <p className="mb-3 text-sm text-slate-600">{result.total.toLocaleString()} matching calls. AI labels and summaries are suggestions; verify them against the transcript.</p>
              {result.items.length === 0 ? <p className="text-sm text-slate-600">No calls on this page.</p> : (
                <ul className="space-y-3">
                  {result.items.map((item) => (
                    <li key={item.id} className="rounded-xl border border-slate-200 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-slate-800">{item.call_id || `Transcript ${item.id}`}</p>
                          <p className="mt-1 text-xs text-slate-500">{item.call_date || "Date unavailable"}{item.agent_name ? ` · ${item.agent_name}` : ""} · {item.sentiment} sentiment</p>
                        </div>
                        <button type="button" onClick={() => setTranscriptId(item.id)} className="rounded-lg border border-forest px-3 py-2 text-xs font-semibold text-forest hover:bg-paper">View transcript</button>
                      </div>
                      <p className="mt-2 text-xs text-slate-600">Suggested topic: {item.intent}</p>
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-sm text-slate-600">{item.summary.map((bullet, index) => <li key={index}>{bullet}</li>)}</ul>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-4 flex items-center justify-between gap-3 text-sm">
                <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 25))} className="rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-40">Previous</button>
                <span className="text-slate-500">{result.items.length ? `${offset + 1}–${offset + result.items.length} of ${result.total}` : `${result.total} total calls`}</span>
                <button type="button" disabled={offset + 25 >= result.total} onClick={() => setOffset(offset + 25)} className="rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-40">Next</button>
              </div>
            </>
          )}
          {transcript && (
            <article>
              <h3 className="font-semibold text-slate-800">{transcript.call_id || `Transcript ${transcript.id}`}</h3>
              <p className="mt-1 text-xs text-slate-500">{transcript.call_date || "Date unavailable"}{transcript.agent_name ? ` · ${transcript.agent_name}` : ""}</p>
              <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">{transcript.transcript_text}</p>
            </article>
          )}
        </div>
      </div>
    </dialog>
  );
}
