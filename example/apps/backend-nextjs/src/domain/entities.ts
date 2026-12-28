export type SwimlanePhase = "S1" | "S2" | "S3" | "S4" | "S5";
export type NodeKind = "intake" | "design_tdd" | "hitl_gate" | "tdd_coder" | "qa_verify";
export type ThreadStatus = "RUNNING" | "WAITING_APPROVAL" | "COMPLETED" | "REJECTED";
export type GateDecision = "APPROVE" | "REJECT";

export interface WorkflowNode {
  id: string;
  position: { x: number; y: number };
  data: {
    label: string;
    phase: SwimlanePhase;
    kind: NodeKind;
    ontologySlice: string[];
  };
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
}

export interface Workflow {
  id: string;
  name: string;
  version: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  created_at: string;
}

export interface SdlcThread {
  id: string;
  workflow_id: string;
  current_node_id: string;
  status: ThreadStatus;
  intent: string;
  artifacts: Record<string, string>;
  ontology_version: string;
  updated_at: string;
}

export interface ApprovalRecord {
  id: string;
  thread_id: string;
  gate_node_id: string;
  approver: string;
  decision: GateDecision;
  comment: string;
  artifact_sha256: string;
  created_at: string;
}

export interface RagChunk {
  chunk_id: string;
  phase: SwimlanePhase;
  ontology_noun: string;
  content: string;
  created_at: string;
}

export interface RagSearchHit {
  chunk_id: string;
  phase: SwimlanePhase;
  ontology_noun: string;
  content: string;
  distance: number;
}
