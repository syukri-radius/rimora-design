use axum::{extract::State, http::StatusCode, response::Response, routing::get, Json, Router};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use utoipa::ToSchema;

use crate::application::use_cases::SdlcOrchestrationUseCases;
use crate::controllers::errors::map_domain_error;
use crate::domain::entities::{Workflow, WorkflowEdge, WorkflowNode};

#[derive(Debug, Deserialize, ToSchema)]
pub struct SaveWorkflowRequest {
    pub id: Option<String>,
    pub name: String,
    pub version: String,
    pub nodes: Vec<WorkflowNode>,
    pub edges: Vec<WorkflowEdge>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ApiEnvelope<T: ToSchema> {
    pub data: T,
}

#[utoipa::path(
    get,
    path = "/api/v1/workflows",
    responses((status = 200, description = "List saved workflows", body = ApiEnvelope<Vec<Workflow>>))
)]
pub async fn list_workflows(
    State(uc): State<Arc<SdlcOrchestrationUseCases>>,
) -> Result<Json<ApiEnvelope<Vec<Workflow>>>, Response> {
    let data = uc.list_workflows().await.map_err(map_domain_error)?;
    Ok(Json(ApiEnvelope { data }))
}

#[utoipa::path(
    post,
    path = "/api/v1/workflows",
    request_body = SaveWorkflowRequest,
    responses(
        (status = 201, description = "Saved workflow", body = ApiEnvelope<Workflow>),
        (status = 422, description = "Ontology Slice Violation")
    )
)]
pub async fn save_workflow(
    State(uc): State<Arc<SdlcOrchestrationUseCases>>,
    Json(req): Json<SaveWorkflowRequest>,
) -> Result<(StatusCode, Json<ApiEnvelope<Workflow>>), Response> {
    let data = uc
        .save_workflow(req.id, req.name, req.version, req.nodes, req.edges)
        .await
        .map_err(map_domain_error)?;
    Ok((StatusCode::CREATED, Json(ApiEnvelope { data })))
}

pub fn routes(uc: Arc<SdlcOrchestrationUseCases>) -> Router {
    Router::new()
        .route("/api/v1/workflows", get(list_workflows).post(save_workflow))
        .with_state(uc)
}
