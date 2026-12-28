"use client";
import React from "react";
import { SseThreadEventDto } from "../domain/models";

interface Props {
  connected: boolean;
  events: SseThreadEventDto[];
  tokenBuffer: string;
}

export function LiveStreamConsole({ connected, events, tokenBuffer }: Props) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
          SSE Real-Time Telemetry Stream
        </h2>
        <span
          className={`text-[10px] px-2 py-0.5 rounded font-mono ${
            connected ? "bg-emerald-950 text-emerald-300 border border-emerald-700" : "bg-slate-800 text-slate-400"
          }`}
        >
          {connected ? "SSE LIVE" : "IDLE"}
        </span>
      </div>

      {tokenBuffer && (
        <div className="p-2 rounded bg-slate-950 border border-cyan-900/60 font-mono text-[11px] text-cyan-200 whitespace-pre-wrap">
          {tokenBuffer}
        </div>
      )}

      <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
        {events.length === 0 ? (
          <p className="text-[11px] text-slate-500">Awaiting SSE frames from /api/v1/threads/&#123;id&#125;/stream...</p>
        ) : (
          events
            .filter((e) => e.event_type !== "token_delta")
            .slice(-15)
            .map((evt, idx) => (
              <div
                key={`${evt.timestamp}-${idx}`}
                className="p-1.5 rounded bg-slate-950 border border-slate-800 text-[10px] font-mono flex flex-col gap-0.5"
              >
                <div className="flex justify-between text-slate-400">
                  <span className="text-amber-300">{evt.event_type}</span>
                  <span>{evt.phase} • {evt.node_id}</span>
                </div>
                <div className="text-slate-200">{evt.delta}</div>
              </div>
            ))
        )}
      </div>
    </section>
  );
}
