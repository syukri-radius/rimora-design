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
pub enum ThreadStatus {
    Running,
    WaitingApproval,
    Completed,
    Rejected,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum GateDecision {
    Approve,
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
