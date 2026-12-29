use axum::{extract::Query, http::StatusCode, response::IntoResponse, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

#[derive(Debug, Clone, Serialize)]
pub struct SiloBreakerStatus {
    pub tenant_id: String,
    pub silo_id: String,
    pub state: String,
    pub failure_count: u32,
    pub half_open_successes: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub degraded_flag: Option<String>,
}

static BREAKERS: OnceLock<Mutex<HashMap<String, SiloBreakerStatus>>> = OnceLock::new();
static ACL_EPOCHS: OnceLock<Mutex<HashMap<String, u64>>> = OnceLock::new();

fn breakers() -> &'static Mutex<HashMap<String, SiloBreakerStatus>> {
    BREAKERS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn epochs() -> &'static Mutex<HashMap<String, u64>> {
    ACL_EPOCHS.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Debug, Deserialize)]
pub struct BreakerQuery {
    pub tenant_id: Option<String>,
    pub silo_id: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct BreakerUpdate {
    pub tenant_id: Option<String>,
    pub silo_id: Option<String>,
    pub action: Option<String>,
    pub ok: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct AclInvalidateReq {
    pub tenant_id: Option<String>,
    pub silo_id: Option<String>,
    pub principal_group: Option<String>,
}

pub async fn get_breaker(Query(q): Query<BreakerQuery>) -> impl IntoResponse {
    let tid = q.tenant_id.unwrap_or_else(|| "default".to_string());
    let sid = q.silo_id.unwrap_or_else(|| "erp_silo".to_string());
    let k = format!("{}::{}", tid, sid);
    let mut map = breakers().lock().unwrap();
    let entry = map.entry(k).or_insert_with(|| SiloBreakerStatus {
        tenant_id: tid,
        silo_id: sid,
        state: "CLOSED".to_string(),
        failure_count: 0,
        half_open_successes: 0,
        degraded_flag: None,
    });
    (StatusCode::OK, Json(serde_json::json!({ "data": entry.clone() })))
}

pub async fn post_breaker(Json(body): Json<BreakerUpdate>) -> impl IntoResponse {
    let tid = body.tenant_id.unwrap_or_else(|| "default".to_string());
    let sid = body.silo_id.unwrap_or_else(|| "erp_silo".to_string());
    let k = format!("{}::{}", tid, sid);
    let mut map = breakers().lock().unwrap();
    let b = map.entry(k).or_insert_with(|| SiloBreakerStatus {
        tenant_id: tid,
        silo_id: sid,
        state: "CLOSED".to_string(),
        failure_count: 0,
        half_open_successes: 0,
        degraded_flag: None,
    });

    if body.action.as_deref() == Some("half_open") {
        if b.state == "OPEN" {
            b.state = "HALF_OPEN".to_string();
            b.half_open_successes = 0;
        }
    } else if body.ok.unwrap_or(true) {
        if b.state == "HALF_OPEN" {
            b.half_open_successes += 1;
            if b.half_open_successes >= 2 {
                b.state = "CLOSED".to_string();
                b.failure_count = 0;
                b.half_open_successes = 0;
                b.degraded_flag = None;
            }
        } else {
            b.state = "CLOSED".to_string();
            b.failure_count = 0;
            b.degraded_flag = None;
        }
    } else {
        b.failure_count += 1;
        if b.state == "HALF_OPEN" || b.failure_count >= 5 {
            b.state = "OPEN".to_string();
            b.half_open_successes = 0;
            b.degraded_flag = Some("DEGRADED_SOR_UNAVAILABLE".to_string());
        }
    }

    (StatusCode::OK, Json(serde_json::json!({ "data": b.clone() })))
}

pub async fn invalidate_acl(Json(body): Json<AclInvalidateReq>) -> impl IntoResponse {
    let tid = body.tenant_id.unwrap_or_else(|| "default".to_string());
    let sid = body.silo_id.unwrap_or_else(|| "erp_silo".to_string());
    let grp = body.principal_group.unwrap_or_else(|| "default".to_string());
    let k = format!("{}::{}::{}", tid, sid, grp);
    let mut map = epochs().lock().unwrap();
    let next = *map.get(&k).unwrap_or(&1) + 1;
    map.insert(k, next);
    (
        StatusCode::OK,
        Json(serde_json::json!({
            "data": {
                "tenant_id": tid,
                "silo_id": sid,
                "principal_group": grp,
                "acl_epoch": next
            }
        })),
    )
}

pub fn routes() -> Router {
    Router::new()
        .route("/api/v1/silos/breaker", get(get_breaker).post(post_breaker))
        .route("/api/v1/rag/acl/invalidate", post(invalidate_acl))
}
