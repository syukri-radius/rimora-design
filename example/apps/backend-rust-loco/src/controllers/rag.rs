use axum::{extract::State, http::StatusCode, response::Response, routing::post, Json, Router};
use serde::Deserialize;
use std::sync::Arc;
use utoipa::ToSchema;

use crate::application::use_cases::SdlcOrchestrationUseCases;
use crate::controllers::{errors::map_domain_error, workflows::ApiEnvelope};
use crate::domain::entities::{RagChunk, RagSearchHit};

#[derive(Debug, Deserialize, ToSchema)]
pub struct IndexChunkRequest {
    pub phase: String,
    pub ontology_noun: String,
    pub content: String,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct SearchRagRequest {
    pub query: String,
    pub phase: String,
    pub ontology_slice: Vec<String>,
    pub top_k: Option<usize>,
}

#[utoipa::path(
    post,
    path = "/api/v1/rag/chunks",
    request_body = IndexChunkRequest,
    responses(
        (status = 201, description = "Indexed chunk into sqlite-vec vec0", body = ApiEnvelope<RagChunk>),
        (status = 422, description = "Ontology Slice Violation")
    )
)]
pub async fn index_chunk(
    State(uc): State<Arc<SdlcOrchestrationUseCases>>,
    Json(req): Json<IndexChunkRequest>,
) -> Result<(StatusCode, Json<ApiEnvelope<RagChunk>>), Response> {
    let data = uc
        .index_ontology_chunk(req.phase, req.ontology_noun, req.content)
        .await
        .map_err(map_domain_error)?;
    Ok((StatusCode::CREATED, Json(ApiEnvelope { data })))
}

#[utoipa::path(
    post,
    path = "/api/v1/rag/search",
    request_body = SearchRagRequest,
    responses(
        (status = 200, description = "Scoped KNN vector matches", body = ApiEnvelope<Vec<RagSearchHit>>),
        (status = 422, description = "Ontology Slice Violation")
    )
)]
pub async fn search_rag(
    State(uc): State<Arc<SdlcOrchestrationUseCases>>,
    Json(req): Json<SearchRagRequest>,
) -> Result<Json<ApiEnvelope<Vec<RagSearchHit>>>, Response> {
    let data = uc
        .search_ontology_slice(&req.query, &req.phase, &req.ontology_slice, req.top_k.unwrap_or(3))
        .await
        .map_err(map_domain_error)?;
    Ok(Json(ApiEnvelope { data }))
}

pub fn routes(uc: Arc<SdlcOrchestrationUseCases>) -> Router {
    Router::new()
        .route("/api/v1/rag/chunks", post(index_chunk))
        .route("/api/v1/rag/search", post(search_rag))
        .with_state(uc)
}
