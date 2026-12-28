# RIMORA v1.4 Multi-Agent Workflow — Design Review (GLM-5.3)

| | |
|---|---|
| **Reviewer** | GLM-5.3 (OpenCode agent, provider `opencode-go`) |
| **Date** | 2026-12-28 |
| **Artifact reviewed** | `RIMORA-v1.4-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF` Mermaid flowchart (provided in conversation; no source `.mmd` in repo at review time) |
| **Method** | Independent manual trace of every node and edge; state-machine reasoning over gates, seals, breakers, HITL re-entry, and cross-workflow (delivery ⇄ ops) flows. See [`trace-notes.md`](./trace-notes.md). Not derived from the other reviews in this repo. |
| **Scope** | Workflow topology, governance gates, seal/hash lifecycle, TDD loop integrity, ontology plane, RAG/memory tiers, OTel observability plane, Mermaid syntax |

## Documents in this folder

| File | Contents |
|---|---|
| [`README.md`](./README.md) | This file — verdict, findings index, priority order |
| [`findings.md`](./findings.md) | All 27 findings with severity, edge-level evidence from the diagram, and proposed fixes |
| [`trace-notes.md`](./trace-notes.md) | Reviewer reasoning: the flow-by-flow walkthrough used to derive the findings, plus a severity rubric |
| [`RIMORA-v1.5-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF.mmd`](./RIMORA-v1.5-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF.mmd) | Proposed v1.5 topology implementing this review's recommendations (see change map below) |

### v1.5 diagram change map

| Change in the `.mmd` | Resolves |
|---|---|
| `OpsStartGuard` (idempotent ops start per release) + `PostBuildRouter` (hotfix/cr_low builds rejoin the *existing* ops thread via `SupChange` instead of traversing the full pipeline to `DocSeal3`) | GLM-01 |
| `HoldRisk` split into `HoldDelivery` + `HoldOps`, each with workflow-local recovery exits (`HoldOps → SupChange / LiveOps`; both escalate to Gate 1 or cancel via PH08) | GLM-02 |
| `SealSM` subgraph — explicit `SEALED → STALE → RESEALED / WAIVED(scoped)` state machine; `EmergNorm` waives *named test IDs* recorded in the ledger and PIR converts `WAIVED → RESEALED`; PH04 mounts an approved test-addition overlay; `TamperGuard` checks against SealSM state | GLM-03, GLM-06 |
| `PH04_In` pins `ont_v` + suite SHA into T0b; `OntRegistry` advance emits a STALE signal to pinned builds; `Gate3_Norm` checks parity against the pinned version | GLM-04 |
| Quarantine travels as a `quarantine_ledger` with every seal; `Gate2` seals the hash over the non-quarantined set; `Gate3_Norm` verifies against it | GLM-05 |
| `RevBreaker1/2` on the Gate 1/2 REVISE loops; `BudgetGuard` node (test + token budget from the charter, runtime kill-switch at the Model Gateway) | GLM-07, GLM-27 |
| `Gate2_Eval` "APPROVE (ont-only)" fast path that re-seals `ont_v` and notifies pinned in-flight builds without re-entering PH04 | GLM-08 |
| T0b documents counter scope + reset-on-seal (`DocSeal3` resets delivery-scoped counters); all breakers inc "scoped" | GLM-09 |
| `PH03_Agg` annotated as an all-must-complete join barrier with per-reviewer timeout → partial escalation | GLM-10 |
| `QaEval` defect exits collapse to a single unclassified edge into `DefectClassify` (single classification authority) | GLM-11 |
| `EvalFeed` renamed `TraceReplay` — metadata-only replay, D8-compliant by construction | GLM-12 |
| HITL re-entry edges labeled `resume(checkpoint_id)` vs `new_thread(supersedes/gate_id)`; ledger schema gains a `reentry` field | GLM-13 |
| `ExecSandbox`/`Monitor` export OTLP into `BffOtlpRoute` (external producers); `T0a` annotated as graph-owned | GLM-14, GLM-15 |
| `Gate1 REJECT` and both holds' CANCEL route through `PH08_Closure` with a `closure_reason`; PH08 tag updated | GLM-16 |
| `RollbackRecord` node → ApprovalLedger + SealIngest | GLM-17 |
| All `*_Norm` nodes gain `verify sig + decision` read edges from the ApprovalLedger | GLM-18 |
| Spec annotations: authority-context ID note, T1 TTL eviction, depth-limited CTEs, GenAI dual-write dedupe key, post-redaction `prompt_hash`, triage-evidenced emergency classification, prod ANN path, sec-IR sub-path at `IncTriage` | GLM-19 … GLM-26 |

## Verdict

**Unusually mature design.** The core governance loop is sound:

> Gate 2 seal (test suite SHA-256 + ontology version) → PH04 tamper-guarded Red-Green-Refactor → PH05 independent QA → Gate 3 hash/ontology parity → sealed release → separate long-running Ops workflow.

Strengths worth preserving:

- **Sealed contracts with hash parity** across design → build → QA → release.
- **HITL gates backed by an ApprovalLedger** with `gate_id, thread_id, checkpoint_id, approver, role, decision, artifact_hashes, ont_version, sig`.
- **Loop breakers on every retry cycle** (coding, QA, defect, CR, tuning, ontology drift), with counters persisted in governance state (T0b).
- **Defect taxonomy routing** (`code | ontology | design | contract`) to the correct authority.
- **Ontology as a first-class plane**: typed actions with preconditions/RBAC/refusal codes, per-phase/role slice compilation, human-approved self-evolution.
- **Tiered memory with lineage GraphRAG** (Req → Test → Commit → Ont → PIR) and seal-driven ingestion/supersession.
- **Privacy-conscious observability** (D8: prompt/response content never leaves the Model Gateway) and a pragmatic POC → prod path (SQLite → PG + RLS).

Most findings are about **cross-workflow coupling, the seal lifecycle's edge cases, and dangling wires** — not the core concept. The five critical findings share one root cause: the delivery workflow and the ops workflow are *drawn* as separate, but their recovery paths cross freely, and the seal lifecycle was never specified for the cases those crossings create.

## Findings summary

| Severity | Count | IDs |
|---|---|---|
| 🔴 Critical | 5 | GLM-01 … GLM-05 |
| 🟠 Moderate | 8 | GLM-06 … GLM-13 |
| 🟡 Minor | 14 | GLM-14 … GLM-27 |

### Critical (correctness bugs in the state machine)

| ID | Title |
|---|---|
| GLM-01 | Every hotfix/CR re-starts the Ops workflow (`DocSeal3 ==> OpsIn` is unconditional) |
| GLM-02 | `HoldRisk` is a global sink with delivery-only recovery paths; ops holds cannot recover into ops |
| GLM-03 | Hotfix repro test contradicts the read-only sealed suite; waiver (`WAIVED`) scope undefined |
| GLM-04 | No ontology version pinning for in-flight builds |
| GLM-05 | Flake quarantine vs. suite-hash parity is unresolved |

### Moderate

GLM-06 red-baseline waiver has no governance record · GLM-07 gate REVISE loops have no breakers; test budget never enforced · GLM-08 ontology-only deltas force full delivery restart · GLM-09 breaker counter scope/reset semantics undefined · GLM-10 PH03 fan-out join/timeout semantics missing · GLM-11 double defect classification (QaEval pre-labels, DefectClassify re-classifies) · GLM-12 D8 privacy rule vs. EvalFeed "Replay Feed" naming · GLM-13 HITL re-entry semantics (resume checkpoint vs. new thread) unspecified.

### Minor

GLM-14 OTLP ingest route has no inbound edges · GLM-15 T0a has zero edges · GLM-16 PH08 unreachable for cancelled/rejected projects · GLM-17 ExecRollback writes no record · GLM-18 nothing reads the ApprovalLedger · GLM-19 authority-context vs. swimlane ID conflation · GLM-20 T1 eviction never fires for ops threads · GLM-21 recursive CTE cycle safety · GLM-22 GenAI dual-write token double-count risk · GLM-23 prompt_hash pre-/post-redaction ambiguity · GLM-24 emergency approval before triage/repro · GLM-25 sqlite-vec exact-scan scale ceiling · GLM-26 security incidents share the outage rollback path · GLM-27 no runtime token-spend circuit breaker.

## Recommended priority order

1. **Fix ops-workflow re-entry (GLM-01) and hold routing (GLM-02)** — pure correctness bugs.
2. **Specify one seal lifecycle state machine** (`SEALED → STALE → RESEALED / WAIVED`, ont pinning at PH04 entry, quarantine metadata, hotfix test-addition rule) — resolves GLM-03/04/05 coherently in a single spec.
3. **Add breakers/budget enforcement to gate REVISE loops and define breaker counter reset** (GLM-07/09).
4. **Wire the dangling edges**: OTLP ingest inbound, PH08-for-cancel, rollback record, ledger reads (GLM-14/16/17/18).
5. Cleanups: single-pass defect classification (GLM-11), PH03 join semantics (GLM-10), authority-context ID naming (GLM-19), rename Replay Feed (GLM-12).
