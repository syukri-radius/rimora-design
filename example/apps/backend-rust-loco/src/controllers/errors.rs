use axum::{http::StatusCode, response::{IntoResponse, Response}, Json};
use serde_json::json;
use crate::domain::ontology::ONTOLOGY_VERSION;
use crate::domain::repositories::DomainError;

pub fn map_domain_error(err: DomainError) -> Response {
    match err {
        DomainError::OntologyViolation(msg) => (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({
                "error": msg,
                "code": "ONTOLOGY_SLICE_FORBIDDEN",
                "ontology_version": ONTOLOGY_VERSION
            })),
        )
            .into_response(),
        DomainError::NotFound(msg) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": msg })),
        )
            .into_response(),
        _ => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}
