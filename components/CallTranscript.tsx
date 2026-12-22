"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

type Transcript = { call_id: string; call_date: string | null; transcript_text: string };

export default function CallTranscript({ callId, agent, onClose }: {
  callId: string; agent: string; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Transcript | null>(null);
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
    setResult(null);
    setError("");
    fetch("/api/call-transcript", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callId, agent }),
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      const data = await response.json() as Transcript & { error?: string };
      if (!response.ok) throw new Error(data.error || "Could not load the transcript.");
      setResult(data);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load the transcript.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [callId, agent, attempt]);

  return (
    <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); onClose(); }}
      aria-labelledby="call-transcript-title"
      className="m-auto max-h-[90vh] w-[min(94vw,52rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/50">
      <div className="flex max-h-[90vh] flex-col">
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Agent call transcript</p>
            <h2 id="call-transcript-title" className="mt-1 font-display text-lg font-semibold text-forest">{callId}</h2>
            <p className="mt-1 text-xs text-slate-500">Score record for {agent} · matched by call ID</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close transcript" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"><X size={20} /></button>
        </header>
        <div className="overflow-y-auto px-5 py-4">
          {loading && <p role="status" className="text-sm text-slate-600">Loading transcript...</p>}
          {error && <div><p role="alert" className="text-sm text-rose-700">{error}</p>
            <button type="button" onClick={() => setAttempt((value) => value + 1)} className="mt-3 rounded-lg border border-slate-200 px-3 py-2 text-sm text-forest">Try again</button></div>}
          {result && (
            <article>
              <p className="text-xs text-slate-500">{result.call_date || "Date unavailable"}</p>
              <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">{result.transcript_text}</p>
            </article>
          )}
        </div>
      </div>
    </dialog>
  );
}
