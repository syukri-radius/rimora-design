use axum::{
    extract::Request,
    http::{HeaderValue, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;

use crate::domain::ontology::{OntologySlicePolicy, ONTOLOGY_VERSION};

/**
 * Axum/Loco Layer Middleware:
 * Enforces Enterprise Ontology Slice rules on incoming HTTP headers
 * (X-Rimora-Phase + X-Rimora-Ontology-Slice) and stamps X-Rimora-Ontology-Version
 * on every outgoing response.
 */
pub async fn ontology_slice_guard(req: Request, next: Next) -> Response {
    let phase_hdr = req
        .headers()
        .get("x-rimora-phase")
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);

    let slice_hdr = req
        .headers()
        .get("x-rimora-ontology-slice")
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);

    if let (Some(phase), Some(raw_slice)) = (phase_hdr, slice_hdr) {
        let slice: Vec<String> = raw_slice
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .collect();

        if let Err(err) = OntologySlicePolicy::validate_slice(&phase, &slice) {
            return (
                StatusCode::UNPROCESSABLE_ENTITY,
                Json(json!({
                    "error": err.to_string(),
                    "code": "ONTOLOGY_SLICE_FORBIDDEN",
                    "ontology_version": ONTOLOGY_VERSION
                })),
            )
                .into_response();
        }
    }

    let mut response = next.run(req).await;
    response.headers_mut().insert(
        "x-rimora-ontology-version",
        HeaderValue::from_static(ONTOLOGY_VERSION),
    );
    response
}
