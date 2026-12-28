"use client";
import React from "react";

interface Props {
  busy: boolean;
  onDecision: (decision: "APPROVE" | "REJECT") => void;
}

export function HitlGateModal({ busy, onDecision }: Props) {
  return (
    <div className="p-3 rounded border border-amber-500/50 bg-amber-950/30 space-y-2">
      <div className="font-semibold text-amber-300">HITL Interrupt — Approval Required</div>
      <p className="text-slate-300 text-xs">
        Gate paused execution before PH04 TDD coding. Verify sealed contract hash &amp; Ontology Slice parity.
      </p>
      <div className="flex gap-2">
        <button
          onClick={() => onDecision("APPROVE")}
          disabled={busy}
          className="flex-1 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 font-medium text-xs"
        >
          Approve &amp; Seal
        </button>
        <button
          onClick={() => onDecision("REJECT")}
          disabled={busy}
          className="flex-1 py-1.5 rounded bg-rose-700 hover:bg-rose-600 font-medium text-xs"
        >
          Reject
        </button>
      </div>
    </div>
  );
}
