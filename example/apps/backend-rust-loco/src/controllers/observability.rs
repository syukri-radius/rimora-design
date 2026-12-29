use axum::{extract::Query, http::StatusCode, response::IntoResponse, routing::{get, post}, Json, Router};
use serde::Deserialize;
use crate::infrastructure::observability::{ingest_otlp_traces, query_traces, OtlpTraceRequest};

#[derive(Debug, Deserialize)]
pub struct TraceQuery {
    pub thread_id: Option<String>,
    pub trace_id: Option<String>,
    pub limit: Option<usize>,
}

pub async fn ingest_traces(Json(payload): Json<OtlpTraceRequest>) -> impl IntoResponse {
    match ingest_otlp_traces(payload) {
        Ok(res) => (StatusCode::OK, Json(serde_json::to_value(res).unwrap())).into_response(),
        Err(e) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "INVALID_OTLP_PAYLOAD", "message": e })),
        )
            .into_response(),
    }
}

pub async fn get_traces(Query(q): Query<TraceQuery>) -> impl IntoResponse {
    match query_traces(q.thread_id.as_deref(), q.trace_id.as_deref(), q.limit.unwrap_or(100)) {
        Ok(data) => (StatusCode::OK, Json(serde_json::json!({ "data": data }))).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": "SPAN_QUERY_FAILED", "message": e })),
        )
            .into_response(),
    }
}

pub fn routes() -> Router {
    Router::new()
        .route("/api/otel/v1/traces", post(ingest_traces))
        .route("/api/v1/observability/traces", get(get_traces))
}
