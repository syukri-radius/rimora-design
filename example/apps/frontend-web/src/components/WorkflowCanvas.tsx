"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  Connection,
  Edge,
  Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { BackendTarget, RagMatchDto, SdlcNodeData, SseThreadEventDto, ThreadStateDto } from "../domain/models";
import { SdlcApiClient } from "../application/sdlcClient";
import { BackendSelector } from "./BackendSelector";
import { HitlGateModal } from "./HitlGateModal";
import { LiveStreamConsole } from "./LiveStreamConsole";

const INITIAL_NODES: Node<SdlcNodeData>[] = [
  {
    id: "ph01_intake",
    position: { x: 50, y: 140 },
    data: { label: "PH01: Intake & Charter", phase: "S1", kind: "intake", ontologySlice: ["Intent", "SLA"] },
  },
  {
    id: "ph03_design",
    position: { x: 300, y: 140 },
    data: { label: "PH03: Design & TDD Spec", phase: "S2", kind: "design_tdd", ontologySlice: ["RTM", "TestSuite"] },
  },
  {
    id: "gate2_hitl",
    position: { x: 560, y: 140 },
    data: { label: "Gate 2: HITL Contract Seal", phase: "S3", kind: "hitl_gate", ontologySlice: ["ApprovalLedger"] },
  },
  {
    id: "ph04_coder",
    position: { x: 820, y: 140 },
    data: { label: "PH04: DeepAgent / Rig Coder", phase: "S4", kind: "tdd_coder", ontologySlice: ["RTM", "TestSuite", "CodeArtifact"] },
  },
  {
    id: "ph05_qa",
    position: { x: 1090, y: 140 },
    data: { label: "PH05: Independent TDD QA", phase: "S3", kind: "qa_verify", ontologySlice: ["TestSuite", "QAReport"] },
  },
];

const INITIAL_EDGES: Edge[] = [
  { id: "e1-2", source: "ph01_intake", target: "ph03_design", animated: true },
  { id: "e2-3", source: "ph03_design", target: "gate2_hitl", animated: true },
  { id: "e3-4", source: "gate2_hitl", target: "ph04_coder", label: "APPROVE" },
  { id: "e4-5", source: "ph04_coder", target: "ph05_qa", animated: true },
];

export default function WorkflowCanvas() {
  const [backend, setBackend] = useState<BackendTarget>("nextjs-langgraph");
  const [nodes, setNodes, onNodesChange] = useNodesState(INITIAL_NODES);
  const [edges, setEdges, onEdgesChange] = useEdgesState(INITIAL_EDGES);
  const [intent, setIntent] = useState("Implement OAuth2 PKCE login with sealed TDD acceptance suite");
  const [ragQuery, setRagQuery] = useState("OAuth2 PKCE token latency SLA and test contract");
  const [ragMatches, setRagMatches] = useState<RagMatchDto[]>([]);
  const [thread, setThread] = useState<ThreadStateDto | null>(null);
  const [sseEvents, setSseEvents] = useState<SseThreadEventDto[]>([]);
  const [tokenBuffer, setTokenBuffer] = useState("");
  const [sseConnected, setSseConnected] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const unsubRef = useRef<(() => void) | null>(null);
  const client = new SdlcApiClient(backend);

  const highlightActiveNode = useCallback(
    (activeId: string) => {
      setNodes((nds) =>
        nds.map((n) => ({
          ...n,
          style: {
            border: n.id === activeId ? "2px solid #22d3ee" : "1px solid #334155",
            background: n.id === activeId ? "#082f49" : "#0f172a",
            color: "#f8fafc",
            borderRadius: 8,
            padding: 10,
          },
        }))
      );
    },
    [setNodes]
  );

  const attachSseStream = useCallback(
    (threadId: string) => {
      if (unsubRef.current) {
        unsubRef.current();
      }
      setSseEvents([]);
      setTokenBuffer("");
      setSseConnected(true);

      unsubRef.current = client.subscribeThreadStream(
        threadId,
        (evt) => {
          setSseEvents((prev) => [...prev, evt]);
          if (evt.node_id) {
            highlightActiveNode(evt.node_id);
          }
          if (evt.event_type === "node_start") {
            setTokenBuffer("");
          } else if (evt.event_type === "token_delta") {
            setTokenBuffer((prev) => prev + evt.delta);
          } else if (evt.event_type === "thread_complete") {
            setSseConnected(false);
          }
        },
        () => setSseConnected(false)
      );
    },
    [client, highlightActiveNode]
  );

  useEffect(() => {
    return () => {
      if (unsubRef.current) unsubRef.current();
    };
  }, []);

  const onConnect = useCallback(
    (params: Connection) => setEdges((eds) => addEdge({ ...params, animated: true }, eds)),
    [setEdges]
  );

  const handleRun = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const saved = await client.saveWorkflow({
        name: "RIMORA-v1.4-SDLC-Flow",
        version: "1.4.0",
        nodes: nodes.map((n) => ({ id: n.id, position: n.position, data: n.data })),
        edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, label: String(e.label ?? "") })),
      });
      const started = await client.startThread(saved.id, intent);
      setThread(started);
      highlightActiveNode(started.current_node_id);
      attachSseStream(started.id);
    } catch (err: any) {
      setErrorMsg(err.message ?? "Execution failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSeedAndSearchVec = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await client.indexKnowledgeChunk("S2", "RTM", "ADR-014: OAuth2 PKCE requires S256 code_challenge and 150ms p99 token exchange SLA.");
      await client.indexKnowledgeChunk("S2", "TestSuite", "TEST-PKCE-001: Verify code_verifier mismatch returns HTTP 401 with sealed SHA-256 fixture.");
      const hits = await client.searchKnowledge("S2", ["RTM", "TestSuite"], ragQuery, 3);
      setRagMatches(hits);
    } catch (err: any) {
      setErrorMsg(err.message ?? "sqlite-vec search failed");
    } finally {
      setBusy(false);
    }
  };

  const handleDecision = async (decision: "APPROVE" | "REJECT") => {
    if (!thread) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await client.approveGate(thread.id, decision, "arch.lead@rimora.io", "Contract SHA-256 & Ontology Slice verified");
      setThread(updated);
      highlightActiveNode(updated.current_node_id);
    } catch (err: any) {
      setErrorMsg(err.message ?? "Approval failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col h-screen bg-slate-950 text-slate-100">
      <header className="flex items-center justify-between px-6 py-3 border-b border-slate-800 bg-slate-900">
        <div>
          <h1 className="text-lg font-semibold">RIMORA v1.4 — Enterprise Multi-Agent SDLC Studio</h1>
          <p className="text-xs text-slate-400">
            Clean Architecture • @xyflow/react • sqlite-vec (vec0) • Ontology Middleware • Live SSE
          </p>
        </div>
        <BackendSelector backend={backend} onChange={setBackend} swaggerUrl={client.swaggerUrl} />
      </header>

      <div className="flex items-center gap-3 px-6 py-3 border-b border-slate-800 bg-slate-900/50">
        <input
          value={intent}
          onChange={(e) => setIntent(e.target.value)}
          className="flex-1 bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-sm"
          placeholder="Enter SDLC delivery intent..."
        />
        <button
          onClick={handleRun}
          disabled={busy}
          className="px-4 py-1.5 text-sm font-medium rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50"
        >
          {busy ? "Executing..." : "Compile & Run StateGraph"}
        </button>
      </div>

      {errorMsg && (
        <div className="px-6 py-2 bg-rose-950/80 border-b border-rose-700 text-rose-200 text-xs font-mono">
          Middleware / API Error: {errorMsg}
        </div>
      )}

      <div className="flex flex-1 overflow-hidden">
        <div className="flex-1 h-full">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            fitView
            fitViewOptions={{ padding: 0.12, minZoom: 0.1, maxZoom: 1 }}
          >
            <Background />
            <Controls />
            <MiniMap />
          </ReactFlow>
        </div>

        <aside className="w-96 border-l border-slate-800 bg-slate-900 p-4 overflow-y-auto space-y-5">
          <LiveStreamConsole connected={sseConnected} events={sseEvents} tokenBuffer={tokenBuffer} />

          <section className="space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-teal-400">
              sqlite-vec (vec0) + Ontology Slice Test
            </h2>
            <input
              value={ragQuery}
              onChange={(e) => setRagQuery(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs"
            />
            <button
              onClick={handleSeedAndSearchVec}
              disabled={busy}
              className="w-full py-1.5 text-xs font-medium rounded bg-teal-700 hover:bg-teal-600"
            >
              Seed &amp; Query sqlite-vec (Slice: S2 [RTM, TestSuite])
            </button>
            {ragMatches.map((m) => (
              <div key={m.chunk_id} className="p-2 rounded bg-slate-950 border border-slate-800 text-[11px] space-y-0.5">
                <div className="flex justify-between text-teal-300 font-mono">
                  <span>{m.phase} • {m.ontology_noun}</span>
                  <span>dist={m.distance.toFixed(4)}</span>
                </div>
                <div className="text-slate-300">{m.content}</div>
              </div>
            ))}
          </section>

          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Execution &amp; HITL Console
            </h2>
            {!thread ? (
              <p className="text-xs text-slate-500">No active thread. Click &quot;Compile &amp; Run StateGraph&quot;.</p>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded bg-slate-800 space-y-1">
                  <div><span className="text-slate-400">Thread ID:</span> {thread.id}</div>
                  <div><span className="text-slate-400">Status:</span> <strong className="text-cyan-400">{thread.status}</strong></div>
                  <div><span className="text-slate-400">Active Node:</span> {thread.current_node_id}</div>
                  <div><span className="text-slate-400">Ontology:</span> {thread.ontology_version}</div>
                </div>

                {thread.status === "WAITING_APPROVAL" && (
                  <HitlGateModal busy={busy} onDecision={handleDecision} />
                )}

                <div className="space-y-2">
                  <div className="font-semibold text-slate-300">Generated SDLC Artifacts</div>
                  {Object.entries(thread.artifacts).map(([k, v]) => (
                    <div key={k} className="p-2.5 rounded bg-slate-950 border border-slate-800">
                      <div className="font-mono text-cyan-400 mb-1">{k}</div>
                      <pre className="whitespace-pre-wrap text-slate-300 font-mono text-[11px]">{v}</pre>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
