use utoipa::OpenApi;
use crate::controllers::{rag, stream, threads, workflows};
use crate::domain::entities::*;

#[derive(OpenApi)]
#[openapi(
    info(
        title = "RIMORA v1.5 SDLC Assistant API (Rust + Loco + Rig + sqlite-vec + SSE)",
        version = "1.5.0",
        description = "Clean Architecture JSON & SSE API Contract with OpenCode Go AI API model routing, sqlite-vec (vec0) KNN search, Ontology Slice Axum Middleware, and v1.5 governance (GateRequest, SealLifecycle, HoldRecord, release_sealed)."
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
        SdlcThread, ThreadStatus, GateDecision, DeliveryIntentMode, SealStatus,
        GateRequestManifest, HoldRecord, ReleaseSealedEvent,
        RagChunk, RagSearchHit,
        SseEventType, SseThreadEvent,
        workflows::SaveWorkflowRequest,
        threads::StartThreadRequest,
        threads::ApproveGateRequest,
        rag::IndexChunkRequest,
        rag::SearchRagRequest
    ))
)]
pub struct ApiDoc;
