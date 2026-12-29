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

-- ============================================================================
-- D4/D5/D8: Zero-Payload Observability Plane (SqliteSpanStore + ContentVault)
-- ============================================================================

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

CREATE TABLE IF NOT EXISTS content_vault (
    vault_id TEXT PRIMARY KEY,
    span_id TEXT NOT NULL,
    hmac_digest TEXT NOT NULL,
    encrypted_payload TEXT NOT NULL,
    ttl_expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pricing_table (
    model_id TEXT NOT NULL,
    version TEXT NOT NULL,
    input_cost_per_1k REAL NOT NULL,
    output_cost_per_1k REAL NOT NULL,
    effective_from TEXT NOT NULL,
    PRIMARY KEY (model_id, version)
);

CREATE INDEX IF NOT EXISTS idx_otel_trace ON otel_spans(trace_id);
CREATE INDEX IF NOT EXISTS idx_otel_thread ON otel_spans(thread_id);
CREATE INDEX IF NOT EXISTS idx_otel_tenant ON otel_spans(tenant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_vault_span ON content_vault(span_id);

-- ============================================================================
-- ADR-0005: Per-Silo Breakers, ACL Epoch Invalidation & Bi-Temporal Retention
-- ============================================================================

CREATE TABLE IF NOT EXISTS silo_registry (
    tenant_id TEXT NOT NULL DEFAULT 'default',
    silo_id TEXT NOT NULL,
    connector_type TEXT NOT NULL,
    sor_authority_weight REAL NOT NULL DEFAULT 1.0,
    timeout_ms INTEGER NOT NULL DEFAULT 1500,
    PRIMARY KEY (tenant_id, silo_id)
);

CREATE TABLE IF NOT EXISTS breaker_counters (
    tenant_id TEXT NOT NULL DEFAULT 'default',
    silo_id TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'CLOSED',
    failure_count INTEGER NOT NULL DEFAULT 0,
    half_open_successes INTEGER NOT NULL DEFAULT 0,
    last_failure_at TEXT,
    next_retry_at TEXT,
    PRIMARY KEY (tenant_id, silo_id)
);

CREATE TABLE IF NOT EXISTS acl_epochs (
    tenant_id TEXT NOT NULL DEFAULT 'default',
    silo_id TEXT NOT NULL,
    principal_group TEXT NOT NULL,
    acl_epoch INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (tenant_id, silo_id, principal_group)
);
