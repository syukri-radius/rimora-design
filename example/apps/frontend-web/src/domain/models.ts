export type BackendTarget = "nextjs-langgraph" | "rust-loco-rig";

export type SdlcNodeKind = "intake" | "design_tdd" | "hitl_gate" | "tdd_coder" | "qa_verify";

export interface SdlcNodeData extends Record<string, unknown> {
  label: string;
  phase: "S1" | "S2" | "S3" | "S4" | "S5";
  kind: SdlcNodeKind;
  ontologySlice: string[];
}

export interface WorkflowGraphDto {
  id: string;
  name: string;
  version: string;
  nodes: Array<{
    id: string;
    type?: string;
    position: { x: number; y: number };
    data: SdlcNodeData;
  }>;
  edges: Array<{
    id: string;
    source: string;
    target: string;
    label?: string;
  }>;
}

export type ThreadStatus = "RUNNING" | "WAITING_APPROVAL" | "COMPLETED" | "REJECTED";

export interface RagMatchDto {
  chunk_id: string;
  phase: string;
  ontology_noun: string;
  content: string;
  distance: number;
}

export interface ThreadStateDto {
  id: string;
  workflow_id: string;
  current_node_id: string;
  status: ThreadStatus;
  intent: string;
  artifacts: Record<string, string>;
  ontology_version: string;
  updated_at: string;
}


export type SseEventType =
  | "snapshot"
  | "node_start"
  | "rag_slice"
  | "token_delta"
  | "hitl_interrupt"
  | "node_complete"
  | "thread_complete";

export interface SseThreadEventDto {
  event_type: SseEventType;
  thread_id: string;
  node_id: string;
  phase: string;
  status: ThreadStatus;
  delta: string;
  ontology_version: string;
  timestamp: string;
}
