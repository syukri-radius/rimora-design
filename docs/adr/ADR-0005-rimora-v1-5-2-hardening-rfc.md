# ADR-0005: RIMORA v1.5.2 Hardening RFC — Long-Memory Compaction, ACL Invalidation & Per-Silo Breakers

- **Status:** Proposed (Hardening RFC for `RIMORA-v1.5.2-Final-Workflow`)
- **Date:** 2026-12-29
- **Supersedes / Extends:** `ADR-0002` (Dual-backend storage), `ADR-0004` (Ontology slices & seals), `DEC-01`..`DEC-20`, `W1`..`W5`, `D1`..`D8`
- **Target Runtimes:** TypeScript (`Next.js` + `LangChain.js` / `LangGraph.js` / `DeepAgents`) and Rust (`loco-rs` + `rig-core` 0.47.2 + `RimoraGraph` FSM) under a single OpenAPI 3.1 + RFC 8785 JCS contract.

---

## 1. Context & Problem Statement

The `RIMORA-v1.5.2-Final-Workflow` blueprint establishes strong SDLC governance, cryptographic seals, and zero-payload observability (`D8`). However, reviewing the repository manifest and example artifacts (`openapi.v1.json`, `migrate.sql`, `verify-parity.mjs`) reveals four hardening gaps when scaling to **>10 enterprise siloed applications** (ERP, CRM, billing, ITSM, HRIS, ECM/SharePoint, VCS) with dual-backend parity:

1. **Unbounded Long-Memory Growth & Staleness:** `T1` working sets and `T2` chunk stores lack deterministic compaction, episodic-to-semantic consolidation, and bi-temporal validity (`valid_from`, `valid_to`, `source_watermark`), causing context bloat and silent contradictions across silos.
2. **ACL Cache Drift & Cross-Silo Leakage:** Source-system permission revocations (RBAC/ABAC groups, OBO tokens, tenant/company scopes) are not tied to an explicit invalidation generation or pre-fusion verification gate.
3. **Silo Fan-Out & Cascading Failure:** Global or un-isolated breakers (`T0b`) allow a single slow, rate-limited, or auth-failing enterprise app to degrade `CtxBroker` p95 latency or stall unrelated SDLC runs.
4. **Contract & Corpus Drift:** Reference contracts (`openapi.v1.json` at `1.4.0`), `migrate.sql` (`v1.5` defaults without `tenant_id` on all tables), parity tests, and duplicate/zero-byte review artifacts can diverge silently.

---

## 2. Decision

Adopt a **five-part hardening architecture** for RIMORA v1.5.2:

1. **Declarative Silo Registry & Tiered Storage Split:** Maintain a `silo_registry` catalog (`cdc_indexed`, `federated_mcp`, `sql_readonly`) with per-silo SLAs and SoR authority weights. Use SQLite WAL only for local/parity runs; standardize on PostgreSQL (`pgvector` + BM25/FTS + RLS) for >10-silo production scale.
2. **Hierarchical Memory Compaction & Bi-Temporal Retention:** Enforce deterministic `T1` compaction/offloading, episodic-to-semantic consolidation into `T2`/`T3`, and explicit `T4` tombstones with bi-temporal bounds.
3. **Generation-Stamped ACL Invalidation & OBO Verification:** Attach an `acl_epoch` / `principal_hash` to indexed artifacts, subscribe to identity/group revocation events, and re-verify OBO claims before `Fusion` emits citations.
4. **Per-Silo Circuit Breakers & Graceful Degradation:** Isolate each silo behind a state-machine breaker (`CLOSED` → `OPEN` → `HALF_OPEN`) with fan-out caps, per-silo timeouts, and explicit degraded-mode provenance flags (`PARTIAL_SILO_COVERAGE`).
5. **Executable Parity & Corpus Hygiene Gates:** Require `tenant_id` scoping, RFC 8785 JCS hash checks, `SseThreadEvent` schema validation, and single-source-of-truth review/fixture hygiene in CI.

---

## 3. Detailed Design

### 3.1 >10-Silo Long-Memory Compaction (`T1` → `T2`/`T3` → `T4`)

- **Working Set (`T1`) Compaction Triggers:**
  - Compact when thread context reaches **75% of phase token budget** OR **>32 turns** without a sealed milestone.
  - Offload large tool/silo outputs (>4 KB) to content-addressed blobs/VFS pointers; retain a 3-line summary + `(silo_id, seal_id, watermark)` citation in active state.
  - **Protected Invariants:** Never compact away active `HoldDelivery`/`HoldOps` records, unverified `request_hash` manifests, or `MutationPolicy` incident evidence.
- **Episodic-to-Semantic Consolidation:**
  - Background workers (`Next.js` queue / `loco-rs` worker) distill resolved `PH07` incidents, `PIR` backfills, and repeated multi-silo lookups into versioned `T2`/`T3` summaries tagged with `memory_tier = "consolidated"` and `source_watermark`.
- **Bi-Temporal Validity & Tombstones (`T4`):**
  - Every `T2`/`T3` record carries `valid_from`, `valid_to`, `ingested_at`, `source_watermark`, and `sor_authority_weight`.
  - Expired or superseded records are excluded from default retrieval; `SealIngest` reconcilers replay missed `T0b` invalidations idempotently.

### 3.2 ACL Invalidation & Zero-Leakage Retrieval

- **ACL Epoch Stamp (`acl_epoch`):**
  - Every `T2` chunk/embedding stores `tenant_id`, `silo_id`, `acl_principals_hash`, and `acl_epoch`.
  - `CtxBroker` pre-filters `T2` queries using the caller's resolved principal set and minimum required `acl_epoch`.
- **Event-Driven & TTL Invalidation:**
  - Identity/IAM group-change webhooks or connector ACL deltas bump `acl_epoch` for affected `(tenant_id, silo_id, principal_group)` scopes.
  - A **fail-closed TTL** (e.g., 5 minutes for high-sensitivity ERP/HR silos) forces re-validation if the revocation stream lags or disconnects.
- **Federated (`McpGw`) & `Fusion` Re-Check:**
  - Zero-copy MCP and read-only SQL adapters exchange short-lived **On-Behalf-Of (OBO)** tokens per silo; no shared service-account cache may bypass user/role scopes.
  - `ConflictGuard` strips any candidate whose provenance cannot be re-verified against the current `acl_epoch` or active `seal_lifecycle` state (`SEALED` / `RESEALED` / valid `WAIVED`).

### 3.3 Per-Silo Circuit Breakers & Routing Controls

- **Breaker State Machine (Keyed by `(tenant_id, silo_id)`):**
  - `CLOSED`: Normal execution within per-silo concurrency semaphore and timeout budget (default `1500ms` for interactive `CtxBroker` fan-out).
  - `OPEN`: Trips on consecutive timeouts, `429`/`5xx`, or auth failures (e.g., 5 failures in 60s or >50% error rate over 20 calls). Fast-fails immediately without burning agent turns.
  - `HALF_OPEN`: Probes with bounded canary requests (e.g., 2 calls); closes only after consecutive successes, otherwise re-opens with exponential backoff + jitter.
- **Routing & Degradation Contract:**
  - `QueryDecomp` uses `OntRegistry` `SoR` mappings to prune irrelevant silos first and enforces a **fan-out cap** (e.g., top 3–4 silos per sub-query).
  - If an **authoritative SoR silo** is `OPEN`, `ConflictGuard` marks the response `DEGRADED_SOR_UNAVAILABLE` rather than silently promoting a lower-authority wiki/cache result as authoritative.
  - Breaker transitions emit zero-payload `L3`/`L2` OTel spans (`silo.id`, `silo.breaker_state`, `silo.timeout_hit`, `silo.conflict_count`) to `D5`.

### 3.4 Dual-Backend Parity & Schema Hardening

- **Database & Tenancy:** Add `tenant_id` (and composite indexes) to all `migrate.sql` tables (`workflows`, `sdlc_threads`, `approval_ledger`, `rag_chunks`, `seal_lifecycle`, `hold_records`, `release_events`), plus `t0a_checkpoints`, `breaker_counters`, and `silo_registry`.
- **Canonical Hashing & Contract Tests:** Standardize on **RFC 8785 JCS** before SHA-256 for `request_hash` and `gate_seal_sha256`; upgrade `verify-parity.mjs` to assert `SseThreadEvent` schemas, error envelopes, and `POST /api/otel/v1/traces` parity.
- **Repository Hygiene:** Keep one canonical `docs/final-review/` bundle, archive `v1.4` specs, remove `0`-byte review files, and replace committed SQLite `-wal`/`-shm` sidecars with deterministic SQL seeds.

---

## 4. Consequences & Trade-Offs

- **Positive:** Prevents memory/context blowups across >10 silos, closes stale-permission windows, isolates noisy/down enterprise apps from SDLC gates, and makes TS vs. Rust parity auditable.
- **Negative / Costs:** Higher connector maintenance (CDC + ACL sync + OBO token plumbing), added `Fusion` latency from cross-encoder reranking and epoch checks, and dual-engine DDL effort (SQLite WAL parity vs. PostgreSQL RLS).

---

## 5. Verification & Rollout Gates (`PH05` / CI)

1. **Compaction & Bi-Temporal Tests:** Assert `T1` stays under budget across 100-turn runs while preserving `HoldDelivery` and seal provenance; assert expired/tombstoned `T4` records never leak into default `CtxBroker` results.
2. **ACL Invalidation Chaos Tests:** Simulate group revocation and OBO token expiry; assert zero cross-tenant or post-revocation chunks survive `Fusion`.
3. **Per-Silo Breaker & Degradation Tests:** Inject 500s/latency on 2 simulated silos; assert `OPEN` fast-fail, bounded `HALF_OPEN` recovery, and explicit `DEGRADED_SOR_UNAVAILABLE` reporting.
4. **Dual-Backend Parity Gate:** Run `verify-parity.mjs` against both `ts-nextjs` and `rs-loco` with identical JCS hash vectors and `ontology_version` assertions.