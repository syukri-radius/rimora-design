# ADR-0001: Artifact-Centric Deterministic State Machine with LLM Workers

- **Status:** Accepted
- **Date:** 2026-12-28
- **Decision Refs:** `DEC-01`, `DEC-02`, `DEC-05`, `DEC-06`, `DEC-07`, `DEC-10` (`docs/final-review/RIMORA-v1.5-Final-Review.md`)

## Context
Peer reviews of RIMORA v1.4 found that treating multi-agent orchestration as an unbounded supervisor swarm produced five P0 defects: unconditional Ops restarts on hotfix/CR, a global `HoldRisk` sink losing origin context, failing code reaching shell approval, contradictory read-only sealed suites, and unpinned ontology versions mid-build.

## Decision
Model RIMORA as an **artifact-centric deterministic StateGraph with LLM workers**:
1. Every HITL approval binds to a canonical `GateRequestManifest` SHA-256 `request_hash` (`DEC-01`).
2. Seals follow an explicit lifecycle state machine: `SEALED → STALE → RESEALED | WAIVED` (`DEC-02`).
3. Holds are structured records (`HOLD_DELIVERY`, `HOLD_OPS`) carrying `origin_gate`, `origin_workflow`, `reason_code`, `invalidation_set`, `allowed_resume_targets`, `retry_budget`, and `sla_due` (`DEC-06`).
4. Cross-workflow transitions (`release_sealed`) are idempotent events guarded by `OpsStartGuard` (`DEC-07`).

## Consequences
- Positive: Reproducible approvals, bounded retries, clean hotfix/CR re-entry, auditable `ApprovalLedger`.
- Trade-off: Slightly more state metadata persisted in `artifacts_json` and v1.5 governance tables (`seal_lifecycle`, `hold_records`, `release_events`).
