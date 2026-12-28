use utoipa::OpenApi;
use crate::controllers::{rag, stream, threads, workflows};
use crate::domain::entities::*;

#[derive(OpenApi)]
#[openapi(
    info(
        title = "RIMORA v1.4 SDLC Assistant API (Rust + Loco + Rig + sqlite-vec + SSE)",
        version = "1.4.0",
        description = "Clean Architecture JSON & SSE API Contract with sqlite-vec (vec0) KNN search and Ontology Slice Axum Middleware."
    ),
    paths(
        workflows::list_workflows,
        workflows::save_workflow,
        threads::start_thread,
        threads::approve_gate,
        stream::stream_thread,
        rag::index_chunk,
        rag::search_rag
    ),
    components(schemas(
        Workflow, WorkflowNode, WorkflowEdge, Position, NodeData, NodeKind,
        SdlcThread, ThreadStatus, GateDecision, RagChunk, RagSearchHit,
        SseEventType, SseThreadEvent,
        workflows::SaveWorkflowRequest,
        threads::StartThreadRequest,
        threads::ApproveGateRequest,
        rag::IndexChunkRequest,
        rag::SearchRagRequest
    ))
)]
pub struct ApiDoc;
