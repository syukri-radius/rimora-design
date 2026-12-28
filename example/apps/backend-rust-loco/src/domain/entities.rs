use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum NodeKind {
    Intake,
    DesignTdd,
    HitlGate,
    TddCoder,
    QaVerify,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum DeliveryIntentMode {
    New,
    Enhancement,
    BugFix,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SealStatus {
    Sealed,
    Stale,
    Resealed,
    Waived,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ThreadStatus {
    Running,
    WaitingApproval,
    HoldDelivery,
    HoldOps,
    Completed,
    Rejected,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum GateDecision {
    Approve,
    Hold,
    Reject,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Position {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct NodeData {
    pub label: String,
    pub phase: String,
    pub kind: NodeKind,
    pub ontology_slice: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct WorkflowNode {
    pub id: String,
    pub position: Position,
    pub data: NodeData,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct WorkflowEdge {
    pub id: String,
    pub source: String,
    pub target: String,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Workflow {
    pub id: String,
    pub name: String,
    pub version: String,
    pub nodes: Vec<WorkflowNode>,
    pub edges: Vec<WorkflowEdge>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SdlcThread {
    pub id: String,
    pub workflow_id: String,
    pub current_node_id: String,
    pub status: ThreadStatus,
    pub intent: String,
    pub artifacts: BTreeMap<String, String>,
    pub ontology_version: String,
    pub updated_at: String,
}

/// DEC-01: Canonical manifest bound to every HITL approval via request_hash.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct GateRequestManifest {
    pub gate_id: String,
    pub thread_id: String,
    pub ontology_version: String,
    pub policy_version: String,
    pub artifact_sha256: String,
    pub request_hash: String,
    pub created_at: String,
}

/// DEC-06: Structured hold record persisted in governance state (T0b).
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct HoldRecord {
    pub origin_gate: String,
    pub origin_workflow: String,
    pub reason_code: String,
    pub invalidation_set: Vec<String>,
    pub allowed_resume_targets: Vec<String>,
    pub retry_budget: u32,
    pub sla_due: String,
    pub opened_at: String,
}

/// DEC-07: Idempotent cross-workflow event emitted on Gate 3 seal.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct ReleaseSealedEvent {
    pub event_type: String,
    pub idempotency_key: String,
    pub release_id: String,
    pub seal_hash: String,
    pub parent_run_id: String,
    pub ontology_version: String,
    pub emitted_at: String,
}

/// DEC-10: ApprovalLedger entry with signature/role/request_hash verification fields.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApprovalRecord {
    pub id: String,
    pub thread_id: String,
    pub gate_node_id: String,
    pub approver: String,
    pub decision: GateDecision,
    pub comment: String,
    pub artifact_sha256: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct RagChunk {
    pub chunk_id: String,
    pub phase: String,
    pub ontology_noun: String,
    pub content: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct RagSearchHit {
    pub chunk_id: String,
    pub phase: String,
    pub ontology_noun: String,
    pub content: String,
    pub distance: f64,
}


#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum SseEventType {
    Snapshot,
    NodeStart,
    RagSlice,
    TokenDelta,
    HitlInterrupt,
    NodeComplete,
    ThreadComplete,
}

impl SseEventType {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Snapshot => "snapshot",
            Self::NodeStart => "node_start",
            Self::RagSlice => "rag_slice",
            Self::TokenDelta => "token_delta",
            Self::HitlInterrupt => "hitl_interrupt",
            Self::NodeComplete => "node_complete",
            Self::ThreadComplete => "thread_complete",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SseThreadEvent {
    pub event_type: SseEventType,
    pub thread_id: String,
    pub node_id: String,
    pub phase: String,
    pub status: ThreadStatus,
    pub delta: String,
    pub ontology_version: String,
    pub timestamp: String,
}
