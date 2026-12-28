"use client";
import React from "react";
import { BackendTarget } from "../domain/models";

interface Props {
  backend: BackendTarget;
  onChange: (next: BackendTarget) => void;
  swaggerUrl: string;
}

export function BackendSelector({ backend, onChange, swaggerUrl }: Props) {
  return (
    <div className="flex items-center gap-3">
      <select
        value={backend}
        onChange={(e) => onChange(e.target.value as BackendTarget)}
        className="bg-slate-800 border border-slate-700 rounded px-3 py-1.5 text-sm text-slate-100"
      >
        <option value="nextjs-langgraph">Backend A: Next.js + LangGraph + DeepAgents + sqlite-vec (:3001)</option>
        <option value="rust-loco-rig">Backend B: Rust + Loco + Rig + sqlite-vec (:5150)</option>
      </select>
      <a
        href={swaggerUrl}
        target="_blank"
        rel="noreferrer"
        className="px-3 py-1.5 text-xs font-medium rounded bg-indigo-600 hover:bg-indigo-500 text-white"
      >
        Open Swagger UI
      </a>
    </div>
  );
}
