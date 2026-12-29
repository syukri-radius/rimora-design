use chrono::Utc;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashSet;
use std::path::PathBuf;

fn db_path() -> PathBuf {
    std::env::var("RIMORA_DB_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("../../shared/data/rimora.sqlite"))
}

fn open_conn() -> Result<Connection, String> {
    let path = db_path();
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let conn = Connection::open(&path).map_err(|e| e.to_string())?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA busy_timeout = 5000;
         CREATE TABLE IF NOT EXISTS otel_spans (
           span_id TEXT PRIMARY KEY,
           trace_id TEXT NOT NULL,
           parent_span_id TEXT,
           name TEXT NOT NULL,
           kind TEXT NOT NULL DEFAULT 'INTERNAL',
           start_time_ns INTEGER NOT NULL,
           end_time_ns INTEGER NOT NULL,
           status_code TEXT NOT NULL DEFAULT 'UNSET',
           attributes_json TEXT NOT NULL DEFAULT '{}',
           tenant_id TEXT NOT NULL DEFAULT 'default',
           thread_id TEXT,
           checkpoint_id TEXT,
           seal_id TEXT,
           ont_version TEXT,
           backend_runtime TEXT NOT NULL,
           cost_usd REAL NOT NULL DEFAULT 0.0,
           created_at TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_otel_trace ON otel_spans(trace_id);
         CREATE INDEX IF NOT EXISTS idx_otel_thread ON otel_spans(thread_id);",
    )
    .map_err(|e| e.to_string())?;
    Ok(conn)
}

pub fn sanitize_span_attributes(raw: &Map<String, Value>) -> Map<String, Value> {
    let forbidden: HashSet<&str> = [
        "gen_ai.prompt",
        "gen_ai.completion",
        "gen_ai.content",
        "silo.raw_row",
        "input",
        "output",
        "messages",
        "prompt",
        "completion",
        "raw_payload",
    ]
    .into_iter()
    .collect();

    let mut clean = Map::new();
    clean.insert("rimora.backend_runtime".to_string(), Value::String("rs-loco".to_string()));

    for (k, v) in raw {
        let lower = k.to_lowercase();
        if forbidden.contains(lower.as_str())
            || lower.ends_with(".prompt")
            || lower.ends_with(".completion")
        {
            continue;
        }
        clean.insert(k.clone(), v.clone());
    }
    clean
}

pub fn compute_cost_usd(model_id: Option<&str>, input_tokens: i64, output_tokens: i64) -> f64 {
    let (in_rate, out_rate) = match model_id {
        Some("gpt-4o") => (0.0025, 0.01),
        Some("gpt-4o-mini") => (0.00015, 0.0006),
        Some("claude-3-5-sonnet") => (0.003, 0.015),
        _ => (0.001, 0.002),
    };
    let cost = (input_tokens as f64 / 1000.0) * in_rate + (output_tokens as f64 / 1000.0) * out_rate;
    (cost * 1_000_000.0).round() / 1_000_000.0
}

#[derive(Debug, Deserialize)]
pub struct OtlpAnyValue {
    #[serde(rename = "stringValue")]
    pub string_value: Option<String>,
    #[serde(rename = "intValue")]
    pub int_value: Option<Value>,
    #[serde(rename = "doubleValue")]
    pub double_value: Option<f64>,
    #[serde(rename = "boolValue")]
    pub bool_value: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct OtlpKeyValue {
    pub key: String,
    pub value: Option<OtlpAnyValue>,
}

#[derive(Debug, Deserialize)]
pub struct OtlpSpanStatus {
    pub code: Option<Value>,
}

#[derive(Debug, Deserialize)]
pub struct OtlpSpan {
    #[serde(rename = "traceId")]
    pub trace_id: String,
    #[serde(rename = "spanId")]
    pub span_id: String,
    #[serde(rename = "parentSpanId")]
    pub parent_span_id: Option<String>,
    pub name: String,
    pub kind: Option<Value>,
    #[serde(rename = "startTimeUnixNano")]
    pub start_time_unix_nano: Option<Value>,
    #[serde(rename = "endTimeUnixNano")]
    pub end_time_unix_nano: Option<Value>,
    pub status: Option<OtlpSpanStatus>,
    pub attributes: Option<Vec<OtlpKeyValue>>,
}

#[derive(Debug, Deserialize)]
pub struct OtlpScopeSpans {
    pub spans: Option<Vec<OtlpSpan>>,
}

#[derive(Debug, Deserialize)]
pub struct OtlpResource {
    pub attributes: Option<Vec<OtlpKeyValue>>,
}

#[derive(Debug, Deserialize)]
pub struct OtlpResourceSpans {
    pub resource: Option<OtlpResource>,
    #[serde(rename = "scopeSpans")]
    pub scope_spans: Option<Vec<OtlpScopeSpans>>,
}

#[derive(Debug, Deserialize)]
pub struct OtlpTraceRequest {
    #[serde(rename = "resourceSpans")]
    pub resource_spans: Option<Vec<OtlpResourceSpans>>,
}

#[derive(Debug, Serialize)]
pub struct IngestResult {
    pub status: String,
    pub backend_runtime: String,
    pub accepted: usize,
    pub rejected: usize,
}

fn kv_to_map(kvs: Option<&Vec<OtlpKeyValue>>) -> Map<String, Value> {
    let mut map = Map::new();
    if let Some(list) = kvs {
        for kv in list {
            if let Some(v) = &kv.value {
                if let Some(s) = &v.string_value {
                    map.insert(kv.key.clone(), Value::String(s.clone()));
                } else if let Some(i) = &v.int_value {
                    map.insert(kv.key.clone(), i.clone());
                } else if let Some(d) = v.double_value {
                    if let Some(num) = serde_json::Number::from_f64(d) {
                        map.insert(kv.key.clone(), Value::Number(num));
                    }
                } else if let Some(b) = v.bool_value {
                    map.insert(kv.key.clone(), Value::Bool(b));
                }
            }
        }
    }
    map
}

fn val_to_i64(v: Option<&Value>, default: i64) -> i64 {
    match v {
        Some(Value::Number(n)) => n.as_i64().unwrap_or(default),
        Some(Value::String(s)) => s.parse::<i64>().unwrap_or(default),
        _ => default,
    }
}

pub fn ingest_otlp_traces(req: OtlpTraceRequest) -> Result<IngestResult, String> {
    let mut conn = open_conn()?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();
    let now_ns = Utc::now().timestamp_nanos_opt().unwrap_or(0);
    let mut accepted = 0usize;
    let mut rejected = 0usize;

    for rs in req.resource_spans.unwrap_or_default() {
        let res_attrs = kv_to_map(rs.resource.as_ref().and_then(|r| r.attributes.as_ref()));
        for ss in rs.scope_spans.unwrap_or_default() {
            for span in ss.spans.unwrap_or_default() {
                if span.trace_id.is_empty() || span.span_id.is_empty() || span.name.is_empty() {
                    rejected += 1;
                    continue;
                }
                let mut raw = res_attrs.clone();
                for (k, v) in kv_to_map(span.attributes.as_ref()) {
                    raw.insert(k, v);
                }
                let mut clean = sanitize_span_attributes(&raw);
                let in_tok = clean.get("gen_ai.usage.input_tokens").and_then(|v| v.as_i64()).unwrap_or(0);
                let out_tok = clean.get("gen_ai.usage.output_tokens").and_then(|v| v.as_i64()).unwrap_or(0);
                let model = clean.get("gen_ai.request.model").and_then(|v| v.as_str()).map(|s| s.to_string());
                let cost_usd = compute_cost_usd(model.as_deref(), in_tok, out_tok);
                if let Some(num) = serde_json::Number::from_f64(cost_usd) {
                    clean.insert("rimora.cost_usd".to_string(), Value::Number(num));
                }

                let start_ns = val_to_i64(span.start_time_unix_nano.as_ref(), now_ns);
                let end_ns = val_to_i64(span.end_time_unix_nano.as_ref(), now_ns);
                let tenant_id = clean.get("tenant_id").and_then(|v| v.as_str()).unwrap_or("default").to_string();
                let thread_id = clean.get("thread_id").and_then(|v| v.as_str()).map(|s| s.to_string());
                let checkpoint_id = clean.get("checkpoint_id").and_then(|v| v.as_str()).map(|s| s.to_string());
                let seal_id = clean.get("seal_id").and_then(|v| v.as_str()).map(|s| s.to_string());
                let ont_version = clean.get("ont.version").and_then(|v| v.as_str()).map(|s| s.to_string());
                let attrs_json = serde_json::to_string(&clean).unwrap_or_else(|_| "{}".to_string());

                tx.execute(
                    "INSERT OR REPLACE INTO otel_spans (
                        span_id, trace_id, parent_span_id, name, kind,
                        start_time_ns, end_time_ns, status_code, attributes_json,
                        tenant_id, thread_id, checkpoint_id, seal_id, ont_version,
                        backend_runtime, cost_usd, created_at
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 'rs-loco', ?15, ?16)",
                    params![
                        span.span_id,
                        span.trace_id,
                        span.parent_span_id,
                        span.name,
                        span.kind.map(|k| k.to_string()).unwrap_or_else(|| "INTERNAL".to_string()),
                        start_ns,
                        end_ns,
                        span.status.and_then(|s| s.code).map(|c| c.to_string()).unwrap_or_else(|| "UNSET".to_string()),
                        attrs_json,
                        tenant_id,
                        thread_id,
                        checkpoint_id,
                        seal_id,
                        ont_version,
                        cost_usd,
                        now
                    ],
                )
                .map_err(|e| e.to_string())?;
                accepted += 1;
            }
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(IngestResult {
        status: "ok".to_string(),
        backend_runtime: "rs-loco".to_string(),
        accepted,
        rejected,
    })
}

pub fn query_traces(thread_id: Option<&str>, trace_id: Option<&str>, limit: usize) -> Result<Vec<Value>, String> {
    let conn = open_conn()?;
    let lim = limit.min(500) as i64;
    let mut stmt = if trace_id.is_some() {
        conn.prepare("SELECT span_id, trace_id, parent_span_id, name, kind, start_time_ns, end_time_ns, status_code, attributes_json, tenant_id, thread_id, checkpoint_id, seal_id, ont_version, backend_runtime, cost_usd, created_at FROM otel_spans WHERE trace_id = ?1 ORDER BY start_time_ns ASC LIMIT ?2")
    } else if thread_id.is_some() {
        conn.prepare("SELECT span_id, trace_id, parent_span_id, name, kind, start_time_ns, end_time_ns, status_code, attributes_json, tenant_id, thread_id, checkpoint_id, seal_id, ont_version, backend_runtime, cost_usd, created_at FROM otel_spans WHERE thread_id = ?1 ORDER BY start_time_ns ASC LIMIT ?2")
    } else {
        conn.prepare("SELECT span_id, trace_id, parent_span_id, name, kind, start_time_ns, end_time_ns, status_code, attributes_json, tenant_id, thread_id, checkpoint_id, seal_id, ont_version, backend_runtime, cost_usd, created_at FROM otel_spans ORDER BY start_time_ns DESC LIMIT ?1")
    }.map_err(|e| e.to_string())?;

    let row_mapper = |row: &rusqlite::Row<'_>| -> rusqlite::Result<Value> {
        Ok(serde_json::json!({
            "span_id": row.get::<_, String>(0)?,
            "trace_id": row.get::<_, String>(1)?,
            "parent_span_id": row.get::<_, Option<String>>(2)?,
            "name": row.get::<_, String>(3)?,
            "kind": row.get::<_, String>(4)?,
            "start_time_ns": row.get::<_, i64>(5)?,
            "end_time_ns": row.get::<_, i64>(6)?,
            "status_code": row.get::<_, String>(7)?,
            "attributes_json": row.get::<_, String>(8)?,
            "tenant_id": row.get::<_, String>(9)?,
            "thread_id": row.get::<_, Option<String>>(10)?,
            "checkpoint_id": row.get::<_, Option<String>>(11)?,
            "seal_id": row.get::<_, Option<String>>(12)?,
            "ont_version": row.get::<_, Option<String>>(13)?,
            "backend_runtime": row.get::<_, String>(14)?,
            "cost_usd": row.get::<_, f64>(15)?,
            "created_at": row.get::<_, String>(16)?,
        }))
    };

    let mut out = Vec::new();
    if let Some(tid) = trace_id {
        let rows = stmt.query_map(params![tid, lim], row_mapper).map_err(|e| e.to_string())?;
        for r in rows { out.push(r.map_err(|e| e.to_string())?); }
    } else if let Some(thid) = thread_id {
        let rows = stmt.query_map(params![thid, lim], row_mapper).map_err(|e| e.to_string())?;
        for r in rows { out.push(r.map_err(|e| e.to_string())?); }
    } else {
        let rows = stmt.query_map(params![lim], row_mapper).map_err(|e| e.to_string())?;
        for r in rows { out.push(r.map_err(|e| e.to_string())?); }
    }
    Ok(out)
}
