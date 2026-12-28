-- RIMORA v1.5 Idempotent SQLite Schema Migration
-- Compatible with both Backend A (rimora_ts.sqlite) and Backend B (rimora_rust.sqlite).

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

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
    workflow_id TEXT NOT NULL REFERENCES workflows(id),
    current_node_id TEXT NOT NULL,
    status TEXT NOT NULL,
    intent TEXT NOT NULL,
    artifacts_json TEXT NOT NULL,
    ontology_version TEXT NOT NULL DEFAULT 'ont-v1.5.0',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS approval_ledger (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL REFERENCES sdlc_threads(id),
    gate_node_id TEXT NOT NULL,
    approver TEXT NOT NULL,
    role TEXT DEFAULT 'APPROVER',
    decision TEXT NOT NULL,
    comment TEXT NOT NULL,
    request_hash TEXT,
    artifact_sha256 TEXT NOT NULL,
    ont_version TEXT DEFAULT 'ont-v1.5.0',
    policy_version TEXT DEFAULT 'pol-v1.5.0',
    supersedes TEXT,
    revoked_at TEXT,
    reentry TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rag_chunks (
    rowid INTEGER PRIMARY KEY AUTOINCREMENT,
    chunk_id TEXT NOT NULL UNIQUE,
    phase TEXT NOT NULL,
    ontology_noun TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
);

-- v1.5 Governance Tables (DEC-02, DEC-06, DEC-07)
CREATE TABLE IF NOT EXISTS seal_lifecycle (
    seal_id TEXT PRIMARY KEY,
    release_id TEXT NOT NULL,
    gate_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('SEALED', 'STALE', 'RESEALED', 'WAIVED')),
    artifact_sha256 TEXT NOT NULL,
    ont_version TEXT NOT NULL DEFAULT 'ont-v1.5.0',
    parent_seal_id TEXT,
    reason TEXT,
    expires_at TEXT,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hold_records (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL REFERENCES sdlc_threads(id),
    origin_gate TEXT NOT NULL,
    origin_workflow TEXT NOT NULL CHECK (origin_workflow IN ('DELIVERY', 'OPS')),
    reason_code TEXT NOT NULL,
    invalidation_set_json TEXT NOT NULL DEFAULT '[]',
    allowed_resume_targets_json TEXT NOT NULL DEFAULT '[]',
    retry_budget INTEGER NOT NULL DEFAULT 3,
    sla_due TEXT NOT NULL,
    opened_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS release_events (
    idempotency_key TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    release_id TEXT NOT NULL,
    seal_hash TEXT NOT NULL,
    parent_run_id TEXT NOT NULL,
    ontology_version TEXT NOT NULL,
    emitted_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_threads_workflow ON sdlc_threads(workflow_id);
CREATE INDEX IF NOT EXISTS idx_ledger_thread ON approval_ledger(thread_id);
CREATE INDEX IF NOT EXISTS idx_seal_release ON seal_lifecycle(release_id);
CREATE INDEX IF NOT EXISTS idx_hold_thread ON hold_records(thread_id);
