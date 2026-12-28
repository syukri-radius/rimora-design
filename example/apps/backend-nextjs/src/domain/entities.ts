export type SwimlanePhase = "S1" | "S2" | "S3" | "S4" | "S5";
export type NodeKind = "intake" | "design_tdd" | "hitl_gate" | "tdd_coder" | "qa_verify";
export type DeliveryIntentMode = "NEW" | "ENHANCEMENT" | "BUG_FIX";
export type SealStatus = "SEALED" | "STALE" | "RESEALED" | "WAIVED";
export type ThreadStatus =
  | "RUNNING"
  | "WAITING_APPROVAL"
  | "HOLD_DELIVERY"
  | "HOLD_OPS"
  | "COMPLETED"
  | "REJECTED"
  | "CANCELLED";
export type GateDecision = "APPROVE" | "HOLD" | "REJECT";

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

/**
 * DEC-01: Canonical manifest bound to every HITL approval via request_hash.
 */
export interface GateRequestManifest {
  gate_id: string;
  thread_id: string;
  ontology_version: string;
  policy_version: string;
  artifact_sha256: string;
  request_hash: string;
  created_at: string;
}

/**
 * DEC-06: Structured hold record persisted in governance state (T0b).
 */
export interface HoldRecord {
  origin_gate: string;
  origin_workflow: "DELIVERY" | "OPS";
  reason_code: string;
  invalidation_set: string[];
  allowed_resume_targets: string[];
  retry_budget: number;
  sla_due: string;
  opened_at: string;
}

/**
 * DEC-07: Idempotent cross-workflow event emitted on Gate 3 seal.
 */
export interface ReleaseSealedEvent {
  event_type: "release_sealed";
  idempotency_key: string;
  release_id: string;
  seal_hash: string;
  parent_run_id: string;
  ontology_version: string;
  emitted_at: string;
}

/**
 * DEC-10: ApprovalLedger entry with signature/role/request_hash verification fields.
 */
export interface ApprovalRecord {
  id: string;
  thread_id: string;
  gate_node_id: string;
  approver: string;
  role?: string;
  decision: GateDecision;
  comment: string;
  request_hash?: string;
  artifact_sha256: string;
  ont_version?: string;
  policy_version?: string;
  supersedes?: string | null;
  revoked_at?: string | null;
  reentry?: string | null;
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
