"use client";

import { useRef, useState } from "react";

type Props = {
  secret: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  clearSecret: () => void;
};

export default function TranscriptBackfill({ secret, busy, setBusy, clearSecret }: Props) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const stop = useRef(false);

  async function run(mode: "insights" | "embeddings") {
    if (!secret.trim() || busy) return;
    const label = mode === "insights" ? "tagging" : "indexing";
    if (!window.confirm(`Process up to 25 transcripts for ${label}? Scrubbed transcript text will be sent to Gemini and may incur charges.`)) return;
    stop.current = false;
    setRunning(true);
    setBusy(true);
    setMessage(`Starting ${label}...`);
    setError("");
    let processed = 0;
    try {
      while (processed < 25 && !stop.current) {
        const response = await fetch("/api/process-transcripts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ secret, mode }),
        });
        const result = await response.json() as { done?: boolean; processed?: number; error?: string };
        if (!response.ok) throw new Error(result.error || `Processing failed (${response.status}).`);
        if (result.done === true) {
          setMessage(`${label === "tagging" ? "Tagging" : "Indexing"} complete. Processed ${processed} transcripts in this batch.`);
          return;
        }
        if (result.done !== false || result.processed !== 1) throw new Error("Unexpected processing response; stopped safely.");
        processed += 1;
        setMessage(`${label === "tagging" ? "Tagged" : "Indexed"} ${processed} of up to 25 transcripts.`);
      }
      setMessage(`${stop.current ? "Paused" : "Batch complete"}: processed ${processed} transcripts. Run again to continue.`);
    } catch (caught) {
      setError(`${processed} transcripts completed in this batch. ${caught instanceof Error ? caught.message : "Processing failed."}`);
    } finally {
      setRunning(false);
      setBusy(false);
      clearSecret();
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => void run("insights")} disabled={busy || !secret.trim()}
        className="rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
        Tag transcripts
      </button>
      <button type="button" onClick={() => void run("embeddings")} disabled={busy || !secret.trim()}
        className="rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
        Index transcripts
      </button>
      {running && <button type="button" onClick={() => { stop.current = true; }} className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white">Pause after current call</button>}
      {message && <span role="status" className="text-xs text-emerald-100">{message}</span>}
      {error && <span role="alert" className="text-xs text-rose-200">{error}</span>}
    </div>
  );
}
