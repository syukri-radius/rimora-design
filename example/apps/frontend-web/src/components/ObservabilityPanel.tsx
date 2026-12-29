"use client";

import React, { useEffect, useState } from "react";

interface SpanRow {
  span_id: string;
  trace_id: string;
  name: string;
  backend_runtime: string;
  cost_usd: number;
  start_time_ns: number;
  end_time_ns: number;
  thread_id?: string | null;
  attributes_json?: string;
}

export function ObservabilityPanel({ apiBase = "http://localhost:3001" }: { apiBase?: string }) {
  const [spans, setSpans] = useState<SpanRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadSpans = () => {
    fetch(`${apiBase}/api/v1/observability/traces?limit=25`)
      .then((r) => r.json())
      .then((res) => {
        setSpans(res.data ?? []);
        setError(null);
      })
      .catch((e) => setError(String(e)));
  };

  useEffect(() => {
    loadSpans();
    const id = setInterval(loadSpans, 3000);
    return () => clearInterval(id);
  }, [apiBase]);

  return (
    <div className="rounded-lg border border-slate-700 bg-slate-900 p-4 text-slate-100">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-cyan-300">
          D6/D7 Zero-Payload AI Trace &amp; Context-Building Viewer
        </h3>
        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-400">{spans.length} spans</span>
          <button
            onClick={loadSpans}
            className="rounded border border-slate-600 px-2 py-0.5 text-xs text-slate-200 hover:bg-slate-800"
          >
            Refresh
          </button>
        </div>
      </div>
      {error && <p className="text-xs text-rose-400">{error}</p>}
      <div className="max-h-64 overflow-y-auto text-xs">
        <table className="w-full text-left">
          <thead className="border-b border-slate-700 text-slate-400">
            <tr>
              <th className="py-1">Span</th>
              <th className="py-1">Runtime</th>
              <th className="py-1">Latency (ms)</th>
              <th className="py-1">Cost (USD)</th>
              <th className="py-1">Context / Attributes</th>
            </tr>
          </thead>
          <tbody>
            {spans.map((s) => (
              <tr key={s.span_id} className="border-b border-slate-800">
                <td className="py-1 font-mono">{s.name}</td>
                <td className="py-1">{s.backend_runtime}</td>
                <td className="py-1">
                  {((s.end_time_ns - s.start_time_ns) / 1_000_000).toFixed(2)}
                </td>
                <td className="py-1 font-mono">${s.cost_usd.toFixed(6)}</td>
                <td className="max-w-md truncate py-1 font-mono text-slate-400">
                  {s.attributes_json ?? "{}"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
