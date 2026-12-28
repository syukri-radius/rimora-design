use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::Response,
    routing::post,
    Json, Router,
};
use serde::Deserialize;
use std::sync::Arc;
use utoipa::ToSchema;

use crate::application::use_cases::SdlcOrchestrationUseCases;
use crate::controllers::{errors::map_domain_error, workflows::ApiEnvelope};
use crate::domain::entities::{GateDecision, SdlcThread};

#[derive(Debug, Deserialize, ToSchema)]
pub struct StartThreadRequest {
    pub workflow_id: String,
    pub intent: String,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ApproveGateRequest {
    pub decision: GateDecision,
    pub approver: String,
    pub comment: String,
}

#[utoipa::path(
    post,
    path = "/api/v1/threads",
    request_body = StartThreadRequest,
    responses((status = 201, description = "Started SDLC thread", body = ApiEnvelope<SdlcThread>))
)]
pub async fn start_thread(
    State(uc): State<Arc<SdlcOrchestrationUseCases>>,
    Json(req): Json<StartThreadRequest>,
) -> Result<(StatusCode, Json<ApiEnvelope<SdlcThread>>), Response> {
    let data = uc
        .start_thread(&req.workflow_id, req.intent)
        .await
        .map_err(map_domain_error)?;
    Ok((StatusCode::CREATED, Json(ApiEnvelope { data })))
}

#[utoipa::path(
    post,
    path = "/api/v1/threads/{id}/approve",
    params(("id" = String, Path, description = "Thread ID")),
    request_body = ApproveGateRequest,
    responses((status = 200, description = "Resumed or rejected HITL thread", body = ApiEnvelope<SdlcThread>))
)]
pub async fn approve_gate(
    Path(id): Path<String>,
    State(uc): State<Arc<SdlcOrchestrationUseCases>>,
    Json(req): Json<ApproveGateRequest>,
) -> Result<Json<ApiEnvelope<SdlcThread>>, Response> {
    let data = uc
        .decide_hitl_gate(&id, req.decision, req.approver, req.comment)
        .await
        .map_err(map_domain_error)?;
    Ok(Json(ApiEnvelope { data }))
}

pub fn routes(uc: Arc<SdlcOrchestrationUseCases>) -> Router {
    Router::new()
        .route("/api/v1/threads", post(start_thread))
        .route("/api/v1/threads/{id}/approve", post(approve_gate))
        .with_state(uc)
}
