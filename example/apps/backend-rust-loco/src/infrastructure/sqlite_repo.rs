use async_trait::async_trait;
use rusqlite::{ffi::sqlite3_auto_extension, params, params_from_iter, Connection};
use sqlite_vec::sqlite3_vec_init;
use std::sync::{Arc, Mutex};
use zerocopy::IntoBytes;

use crate::domain::entities::{
    ApprovalRecord, RagChunk, RagSearchHit, SdlcThread, ThreadStatus, Workflow,
};
use crate::domain::repositories::{
    DomainError, ThreadRepository, VectorRagRepository, WorkflowRepository,
};

pub const EMBEDDING_DIM: usize = 64;

#[derive(Clone)]
pub struct SqliteStore {
    conn: Arc<Mutex<Connection>>,
}

impl SqliteStore {
    pub fn init(db_path: &str) -> Result<Self, DomainError> {
        // Statically register sqlite-vec C extension before opening connection
        unsafe {
            sqlite3_auto_extension(Some(std::mem::transmute(sqlite3_vec_init as *const ())));
        }

        let default_path = "../../shared/data/rimora.sqlite";
        let env_path = std::env::var("RIMORA_DB_PATH").ok().filter(|s| !s.is_empty());
        let clean_path = env_path.as_deref().unwrap_or_else(|| {
            db_path
                .trim_start_matches("sqlite://")
                .split('?')
                .next()
                .filter(|s| !s.is_empty())
                .unwrap_or(default_path)
        });
        if let Some(parent) = std::path::Path::new(clean_path).parent() {
            if !parent.as_os_str().is_empty() {
                let _ = std::fs::create_dir_all(parent);
            }
        }

        let conn = Connection::open(clean_path).map_err(|e| DomainError::Infra(e.to_string()))?;
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA busy_timeout = 5000;

            CREATE TABLE IF NOT EXISTS workflows (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                version TEXT NOT NULL,
                nodes_json TEXT NOT NULL,
                edges_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sdlc_threads (
                id TEXT PRIMARY KEY,
                workflow_id TEXT NOT NULL,
                current_node_id TEXT NOT NULL,
                status_json TEXT NOT NULL,
                intent TEXT NOT NULL,
                artifacts_json TEXT NOT NULL,
                ontology_version TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS approval_ledger (
                id TEXT PRIMARY KEY,
                thread_id TEXT NOT NULL,
                gate_node_id TEXT NOT NULL,
                approver TEXT NOT NULL,
                decision TEXT NOT NULL,
                comment TEXT NOT NULL,
                artifact_sha256 TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS rag_chunks (
                rowid INTEGER PRIMARY KEY AUTOINCREMENT,
                chunk_id TEXT UNIQUE NOT NULL,
                phase TEXT NOT NULL,
                ontology_noun TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE VIRTUAL TABLE IF NOT EXISTS vec_rag_chunks USING vec0(
                chunk_rowid INTEGER PRIMARY KEY,
                embedding float[64]
            );
            "#,
        )
        .map_err(|e| DomainError::Infra(format!("SQLite + vec0 init failed: {e}")))?;

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }
}

#[async_trait]
impl WorkflowRepository for SqliteStore {
    async fn save(&self, w: &Workflow) -> Result<Workflow, DomainError> {
        let nodes_json = serde_json::to_string(&w.nodes).map_err(|e| DomainError::Infra(e.to_string()))?;
        let edges_json = serde_json::to_string(&w.edges).map_err(|e| DomainError::Infra(e.to_string()))?;
        let guard = self.conn.lock().map_err(|e| DomainError::Infra(e.to_string()))?;

        guard
            .execute(
                r#"
                INSERT INTO workflows (id, name, version, nodes_json, edges_json, created_at)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    version = excluded.version,
                    nodes_json = excluded.nodes_json,
                    edges_json = excluded.edges_json
                "#,
                params![w.id, w.name, w.version, nodes_json, edges_json, w.created_at],
            )
            .map_err(|e| DomainError::Infra(e.to_string()))?;

        Ok(w.clone())
    }

    async fn find_by_id(&self, id: &str) -> Result<Option<Workflow>, DomainError> {
        let guard = self.conn.lock().map_err(|e| DomainError::Infra(e.to_string()))?;
        let mut stmt = guard
            .prepare("SELECT id, name, version, nodes_json, edges_json, created_at FROM workflows WHERE id = ?1")
            .map_err(|e| DomainError::Infra(e.to_string()))?;

        let mut rows = stmt.query(params![id]).map_err(|e| DomainError::Infra(e.to_string()))?;
        let Some(row) = rows.next().map_err(|e| DomainError::Infra(e.to_string()))? else {
            return Ok(None);
        };

        let nodes_str: String = row.get(3).unwrap_or_default();
        let edges_str: String = row.get(4).unwrap_or_default();
        Ok(Some(Workflow {
            id: row.get(0).unwrap_or_default(),
            name: row.get(1).unwrap_or_default(),
            version: row.get(2).unwrap_or_default(),
            nodes: serde_json::from_str(&nodes_str).unwrap_or_default(),
            edges: serde_json::from_str(&edges_str).unwrap_or_default(),
            created_at: row.get(5).unwrap_or_default(),
        }))
    }

    async fn list_all(&self) -> Result<Vec<Workflow>, DomainError> {
        let guard = self.conn.lock().map_err(|e| DomainError::Infra(e.to_string()))?;
        let mut stmt = guard
            .prepare("SELECT id, name, version, nodes_json, edges_json, created_at FROM workflows ORDER BY created_at DESC")
            .map_err(|e| DomainError::Infra(e.to_string()))?;

        let mapped = stmt
            .query_map([], |row| {
                let n: String = row.get(3)?;
                let e: String = row.get(4)?;
                Ok(Workflow {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    version: row.get(2)?,
                    nodes: serde_json::from_str(&n).unwrap_or_default(),
                    edges: serde_json::from_str(&e).unwrap_or_default(),
                    created_at: row.get(5)?,
                })
            })
            .map_err(|e| DomainError::Infra(e.to_string()))?;

        let mut out = Vec::new();
        for item in mapped {
            out.push(item.map_err(|e| DomainError::Infra(e.to_string()))?);
        }
        Ok(out)
    }
}

#[async_trait]
impl ThreadRepository for SqliteStore {
    async fn save(&self, t: &SdlcThread) -> Result<SdlcThread, DomainError> {
        let status_json = serde_json::to_string(&t.status).map_err(|e| DomainError::Infra(e.to_string()))?;
        let artifacts_json = serde_json::to_string(&t.artifacts).map_err(|e| DomainError::Infra(e.to_string()))?;
        let guard = self.conn.lock().map_err(|e| DomainError::Infra(e.to_string()))?;

        guard
            .execute(
                r#"
                INSERT INTO sdlc_threads (id, workflow_id, current_node_id, status_json, intent, artifacts_json, ontology_version, updated_at)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                ON CONFLICT(id) DO UPDATE SET
                    current_node_id = excluded.current_node_id,
                    status_json = excluded.status_json,
                    artifacts_json = excluded.artifacts_json,
                    updated_at = excluded.updated_at
                "#,
                params![
                    t.id,
                    t.workflow_id,
                    t.current_node_id,
                    status_json,
                    t.intent,
                    artifacts_json,
                    t.ontology_version,
                    t.updated_at
                ],
            )
            .map_err(|e| DomainError::Infra(e.to_string()))?;

        Ok(t.clone())
    }

    async fn find_by_id(&self, id: &str) -> Result<Option<SdlcThread>, DomainError> {
        let guard = self.conn.lock().map_err(|e| DomainError::Infra(e.to_string()))?;
        let mut stmt = guard
            .prepare("SELECT id, workflow_id, current_node_id, status_json, intent, artifacts_json, ontology_version, updated_at FROM sdlc_threads WHERE id = ?1")
            .map_err(|e| DomainError::Infra(e.to_string()))?;

        let mut rows = stmt.query(params![id]).map_err(|e| DomainError::Infra(e.to_string()))?;
        let Some(r) = rows.next().map_err(|e| DomainError::Infra(e.to_string()))? else {
            return Ok(None);
        };

        let st: String = r.get(3).unwrap_or_default();
        let art: String = r.get(5).unwrap_or_default();
        Ok(Some(SdlcThread {
            id: r.get(0).unwrap_or_default(),
            workflow_id: r.get(1).unwrap_or_default(),
            current_node_id: r.get(2).unwrap_or_default(),
            status: serde_json::from_str(&st).unwrap_or(ThreadStatus::Running),
            intent: r.get(4).unwrap_or_default(),
            artifacts: serde_json::from_str(&art).unwrap_or_default(),
            ontology_version: r.get(6).unwrap_or_default(),
            updated_at: r.get(7).unwrap_or_default(),
        }))
    }

    async fn record_approval(&self, rec: &ApprovalRecord) -> Result<(), DomainError> {
        let decision = serde_json::to_string(&rec.decision).unwrap_or_else(|_| "\"APPROVE\"".into());
        let guard = self.conn.lock().map_err(|e| DomainError::Infra(e.to_string()))?;
        guard
            .execute(
                r#"
                INSERT INTO approval_ledger (id, thread_id, gate_node_id, approver, decision, comment, artifact_sha256, created_at)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                "#,
                params![
                    rec.id,
                    rec.thread_id,
                    rec.gate_node_id,
                    rec.approver,
                    decision,
                    rec.comment,
                    rec.artifact_sha256,
                    rec.created_at
                ],
            )
            .map_err(|e| DomainError::Infra(e.to_string()))?;
        Ok(())
    }
}

#[async_trait]
impl VectorRagRepository for SqliteStore {
    async fn upsert_chunk(&self, chunk: &RagChunk, embedding: &[f32]) -> Result<RagChunk, DomainError> {
        let mut guard = self.conn.lock().map_err(|e| DomainError::Infra(e.to_string()))?;
        let tx = guard.transaction().map_err(|e| DomainError::Infra(e.to_string()))?;

        tx.execute(
            "INSERT INTO rag_chunks (chunk_id, phase, ontology_noun, content, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![chunk.chunk_id, chunk.phase, chunk.ontology_noun, chunk.content, chunk.created_at],
        )
        .map_err(|e| DomainError::Infra(e.to_string()))?;

        let rowid = tx.last_insert_rowid();
        tx.execute(
            "INSERT INTO vec_rag_chunks (chunk_rowid, embedding) VALUES (?1, ?2)",
            params![rowid, embedding.as_bytes()],
        )
        .map_err(|e| DomainError::Infra(format!("vec0 insert error: {e}")))?;

        tx.commit().map_err(|e| DomainError::Infra(e.to_string()))?;
        Ok(chunk.clone())
    }

    async fn search_scoped_slice(
        &self,
        query_embedding: &[f32],
        phase: &str,
        ontology_slice: &[String],
        top_k: usize,
    ) -> Result<Vec<RagSearchHit>, DomainError> {
        let guard = self.conn.lock().map_err(|e| DomainError::Infra(e.to_string()))?;
        let placeholders = std::iter::repeat("?")
            .take(ontology_slice.len())
            .collect::<Vec<_>>()
            .join(", ");

        let sql = format!(
            r#"
            SELECT c.chunk_id, c.phase, c.ontology_noun, c.content, v.distance
            FROM vec_rag_chunks v
            JOIN rag_chunks c ON c.rowid = v.chunk_rowid
            WHERE v.embedding MATCH ?
              AND k = ?
              AND c.phase = ?
              AND c.ontology_noun IN ({placeholders})
            ORDER BY v.distance ASC
            "#
        );

        let mut dyn_params: Vec<rusqlite::types::Value> = Vec::with_capacity(3 + ontology_slice.len());
        dyn_params.push(rusqlite::types::Value::Blob(query_embedding.as_bytes().to_vec()));
        dyn_params.push(rusqlite::types::Value::Integer((top_k.max(4) * 4) as i64));
        dyn_params.push(rusqlite::types::Value::Text(phase.to_string()));
        for noun in ontology_slice {
            dyn_params.push(rusqlite::types::Value::Text(noun.clone()));
        }

        let mut stmt = guard.prepare(&sql).map_err(|e| DomainError::Infra(e.to_string()))?;
        let mapped = stmt
            .query_map(params_from_iter(dyn_params), |r| {
                Ok(RagSearchHit {
                    chunk_id: r.get(0)?,
                    phase: r.get(1)?,
                    ontology_noun: r.get(2)?,
                    content: r.get(3)?,
                    distance: r.get(4)?,
                })
            })
            .map_err(|e| DomainError::Infra(format!("vec0 KNN search error: {e}")))?;

        let mut hits = Vec::new();
        for item in mapped.take(top_k) {
            hits.push(item.map_err(|e| DomainError::Infra(e.to_string()))?);
        }
        Ok(hits)
    }
}
