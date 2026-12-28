# RIMORA-v1.5 Change Map (Hy4 Review)

Maps the proposed topology in [`RIMORA-v1.5-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF.mmd`](./RIMORA-v1.5-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF.mmd) back to the [findings register](./findings.md) and to the exact v1.4 edges it replaces. Companion split views live in [`v1.5-views/`](./v1.5-views/).

**Validation:** all five `.mmd` files were parsed with Mermaid 11 (`mermaid.parse` → `flowchart-v2`), and a reference check confirmed every edge endpoint is a declared node (no silently auto-created nodes from typo'd IDs).

---

## 1. The four missing specs (root cause of most P0/P1 mass)

| New v1.5 artifact | Replaces / adds | Resolves |
|---|---|---|
| `GateRequest` manifest with `request_hash = SHA256(canonical(...))` bound to `ApprovalLedger` | v1.4 had `artifact_hashes`, `ont_version`, `sig` but no canonical request identity | HY-04, HY-05, HY-10 |
| `SealSM` subgraph: `SEALED → STALE → RESEALED / WAIVED(scoped, expiring)` with `parent_seal_id`, `seal_version`, `quarantine_list_hash` | v1.4 had only `seal_status = SEALED` / `= WAIVED` strings | HY-04, HY-05, HY-10, HY-13 |
| `HoldDelivery` / `HoldOps` as **states in T0b** with `held_from`, `allowed_resume_targets`, `invalidation_set`, `retry_budget` | v1.4 `HoldRisk` single node, 10 producers, no origin | HY-02, HY-03, HY-17 |
| `ReleaseEventDispatcher` + `OpsStartGuard` + `PostBuildRouter` + `ChangeRequested` events with idempotency keys | v1.4 `DocSeal3 ==>|"start ops workflow"| OpsIn` unconditional | HY-01, HY-02, HY-15 |

---

## 2. Change-by-change

### P0 — runtime correctness

| # | v1.4 edge / node | v1.5 change | Resolves |
|---|---|---|---|
| 1 | `DocSeal3 ==> OpsIn` unconditional | `DocSeal3 ==> ReleaseEventDispatcher → PostBuildRouter`; child builds `update_state` on the **live** ops thread via `SupChange`; first release goes `OpsStartGuard → ReleaseExecutor → PostDeployVerification → OpsIn`; `OpsStartGuard` is idempotent | HY-01 |
| 2 | `HotfixOut --> PH04_In`, `CR_LowOut --> PH04_In`, `CR_HighOut --> PH02_Charter` as ordinary graph edges | Durable `ChangeRequested` events creating **new delivery runs** with `parent_release_id`, `incident_id`, `repro_test_id`; never resumes an old completed thread | HY-01 |
| 3 | `HoldRisk` (1 node, 10 producers) | Split `HoldDelivery` / `HoldOps`; `Remediation Router (by impact)` covers `code / harness / contract / design / ontology / charter / ops` — all 4 `ReSealScope` values now have edges, plus an ops exit and a code-resume exit | HY-02 |
| 4 | `HoldRisk ==> CANCEL → ClosedCancelled` (no HITL) | `CancelGate{{interrupt() → ApprovalLedger}} ==> PH08_Closure`; `Gate1_Eval REJECT → PH08_Closure`; `HoldEscBreaker` time-boxes escalation | HY-02, HY-11, HY-17 |
| 5 | `HoldRemediate -->|"Re-Eval"| Gate3_HITL` | `Re-Eval` routes through `QaLead` (PH05) first | HY-02 |
| 6 | `CodeBreaker ==>|"3: Sup"| SupShell` → `ShellGate APPROVE → ExecSandbox → DocSealShell` | `CodeBreaker ==>|"3: Escalate"| CodeEscGate{{RETRY_WITH_GUIDANCE \| HOLD \| ABORT}}`, never into `SupShell` | HY-03 |
| 7 | `TamperGuard ==> MutationPolicy → CodeBreaker → Coder` (tamper = retry) | `TamperGuard ==> MutationPolicy → IntegrityIncident ==> HoldDelivery` — hard stop, audit, out of the retry budget | HY-03 |
| 8 | `Coder → TamperGuard` and `SecVerify` running tests outside the sandbox | Reordered: `Coder → CmdPolicy` (policy **before**) `→ ExecSandbox` (single execution env, all dynamic checks inside) `→ TamperGuard` (hash recheck **after**) `→ ReflectEval` (signed report) | HY-04, HY-08 |
| 9 | `HotfixOut` with new Repro Test ID vs read-only sealed suite | `ContractAmend` (governed amendment: `TddSpec` delta → re-hash → `DocSeal_Delta` with `waiver_ref`, `scope`, `ttl`, `parent_seal_id`) is now the **only** re-entry to `PH04_In` for changes | HY-04 |
| 10 | `DefectBreaker -->|"1-2 (Pin Failing Test)"| PH04_In` | Routes to `ContractAmend` so the pinned test becomes a sealed delta, not a tamper event | HY-04 |
| 11 | `QaLead` flake quarantine silently changes the effective suite | `FlakeQuarantineProposal` is metadata only (`quarantine_list_hash` → T0b, cap ≤2%, no CRITICAL/security/invariant), sign-off at `Sup3`, verified by `Gate3_Norm`; never mutates suite content | HY-04 |
| 12 | `RedGate -->|"Red Confirmed / Waived"| RepoExp` | Split: `Red Confirmed → RepoExp`; `Waiver requested → RedWaiverGate{{interrupt → ApprovalLedger}} → RepoExp` | HY-04, HY-17 |
| 13 | `EmergNorm seal_status = WAIVED` | `artifact SEALED` + `assurance PROVISIONAL` + `waiver{scope, reason, deferred, ttl}`; `PIR ==>|"WAIVED → RESEALED"| SealStates`; `DocSealOps` blocked if open PIR/waiver | HY-04 |
| 14 | `PH04_In` mounts tests read-only (no pin) | `PH04_In` executes `PinBuildContext: suite_sha256, ont_v, slice_hash → T0b`; `TamperGuard` compares pinned values; `OntPublish` emits STALE to pinned builds | HY-05 |
| 15 | `OntologyEvo → Gate2_HITL → DocSeal2 → PH04_In` (ops signal restarts coding) | Evo is **async**; `Gate2_Eval "APPROVE (ont-only)" → OntPublish` re-seals `ont_v` and notifies pinned builds without re-entering PH04 | HY-05 |
| 16 | `PH03_Lead` 5-way parallel fan-out | 2-stage pipeline: `OntBind → TddSpec` (tests authored **against** bound slice) then assurance fan-out; `PH03_Agg` is an all-must-complete join with per-branch timeout | G4A-05, GLM-10 |

### P1 — security boundaries

| # | v1.4 edge / node | v1.5 change | Resolves |
|---|---|---|---|
| 17 | `Coder & ExecSandbox & FuncQA & NonFuncQA & Monitor -.-> McpGw` (direct bypass) | Removed. Single ingress: `Agents -.->|"typed action req"| ActionValidator → McpGw`; `McpGw -.->|"sandboxed result"| ExecSandbox` | HY-06 |
| 18 | `CmdPolicy` unconstrained | Annotated `denies action-governed ops`; `PolicyEng` declares `shell ↔ typed-action separation`; `ShellEval APPROVE` binds exact argv + image | HY-07, HY-09 |
| 19 | `EvalFeed -.-> CodeBreaker / QaBreaker / CRBreaker / PolicyEng` direct | `TraceReplay -.->|"ALL proposals"| PolicyVersionGate{{interrupt → ApprovalLedger}}` with `policy_version`, `effective-from`, `rollback`; `policy_version` is a span attribute | HY-09 |
| 20 | `ApprovalLedger` = pure sink (0 readers) | Every `*_Norm` gains `verify sig + decision` read edge from the ledger; `GateRequest -.->|"bind"| ApprovalLedger`; `T0a` wired to all HITL gates via `checkpoint_id` | HY-10, HY-11 |
| 21 | `T0a` zero edges | `Gate1_HITL & Gate2_HITL & ... -.->|"checkpoint_id"| T0a` | HY-11 |
| 22 | `BffOtlpRoute` no inbound | `ExecSandbox & Monitor -.->|"OTLP export"| BffOtlpRoute`; route hardened with auth + rate limit + payload cap | HY-11 |
| 23 | `ExecRollback → PIR` with no record | `ExecRollback → RollbackVerified → RollbackRecord → PIR`; `RollbackRecord ⇒ SealIngest` tombstones the bad release; `PostDeployVerification` failure → `ExecRollback` | HY-11, HY-15 |
| 24 | `PH08` unreachable for cancel/reject | `Gate1_Eval REJECT`, `CancelGate`, and `DocSealOps` all reach `PH08_Closure`; `PH08_Closure ==> T4` | HY-11 |
| 25 | D8 "content NEVER leaves Model Gateway" | Restated as "never written to span, log, analytics, checkpoint, or replay stores"; per-tenant **HMAC** hashes; `ContentVault` as a **separate** encrypted store with TTL + break-glass RBAC; `GenAiProc` canonical schema + dedupe key; `EvalFeed → TraceReplay` (metadata-only) | HY-11 |
| 26 | `SealIngest` fan-out with no commit order | `T0b` seal hash **first**, then tiers, idempotent on `seal_id + sha256`, `reconciler replay` edge back to T0b | HY-10, HY-18 |

### P2 — underweighted items

| # | v1.4 edge / node | v1.5 change | Resolves |
|---|---|---|---|
| 27 | `OntologyEvo --> Gate2_HITL` **and** `OntologyEvo --> OntBreaker` (both unconditional) | `OntologyEvo → OntCandidate → OntProof`; **one** conditional router: `candidate_eval_pass → Gate2_HITL`, `proof fail / eval fail → OntBreaker` | HY-12 |
| 28 | No edge into `OntRegistry` from Evo or Gate 2 | `OntPublish -->|"PUBLISH (the missing edge)"| OntRegistry`; `OntRegistry -.->|"supersede vN-1"| T4`; `OntBind` and `OntologyEvo` write to isolated `OntCandidate` only | HY-13 |
| 29 | `CRBreaker` only on `Low-Risk CR` branch | `CRBudgetGuard` moved **before** `ChangeGate`/`ChangeEval`, so High-Risk CR and DEFER are also capped; `defer_count` recorded | HY-14 |
| 30 | `DocSeal3 → OpsIn` with no deploy | `ReleaseExecutor → PostDeployVerification → OpsIn`, with `RollbackVerified`; `ExecSandbox` gained build-failure / policy-denial route | HY-15 |
| 31 | `delivery_intent.mode` captured, never read | `IntentRouter` with `NEW` full lifecycle, `ENHANCEMENT` delta contract (skips PH02/Gate 1), `BUG_FIX` repro-first to `TddSpec` | HY-16 |
| 32 | Only `Gate1_Eval` had `REJECT`; no timeouts | `ShellEval`, `EmergEval`, `ChangeEval` gained `REJECT`; every HITL labeled `timeout → HoldDelivery`; `HoldEscBreaker` time-box; `EmergEval REJECT/HOLD → Page → ExecRollback` | HY-17 |
| 33 | One SQLite file implied for six writers | `PolicyEng` note: 3 files; `SqliteSpanStore` buffered async writer; `T1` TTL compaction; `GraphQuery` depth-limited CTE + visited-set + `tenant_id` | HY-18 |
| 34 | `DefectBreaker` label vs edges mismatch | `DefectClassify → DefectBreaker` for **all** categories; category-scoped counters; `tdd_baseline` category added; `contract` now routes to `ContractAmend` (authoring) before Gate 2 | G4A-03, L2 |
| 35 | `Gate1/2 REVISE` unbounded; `budget_ledger` never read | `RevBreaker1/2`; `BudgetGuard` with runtime kill-switch at `ModelGw`; `DocSeal3 ⇒ reset delivery-scoped counters` | GLM-07/09/27, RIM-10/18 |
| 36 | `Monitor -.->|"gap signals"| OntologyEvo` raw | `GapDebounce` (signature + window) inserted | HY-05, RIM-19 |
| 37 | `EventClass ==>|"Outage / Sec"| IncDetect` | `Security → SecIR` (contain/forensics, no auto-rollback) → `IncTriage`; outage keeps `IncDetect` | GLM-26 |
| 38 | `EventClass ==>|"Emergency"| EmergGate` before triage | `EmergGate` annotated `triage-evidenced only`; `RollbackEval ==>|"Hotfix (after repro)"| EmergGate` | GLM-24 |
| 39 | `HotfixOut -.->|"Verify Telemetry"| PIR` before deploy | `HotfixOut -.->|"deployment event"| PIR` | sonet-56, Kimi #4 |

---

## 3. What was deliberately kept from v1.4

- The `interrupt() → Normalize → deterministic Router → Seal` gate pattern on all six gates.
- `test_suite_sha256` + `ont_v` as the contract of record, now with `slice_hash` and `quarantine_list_hash`.
- Independent PH05 QA with RTM mapping and defense-in-depth `Crit Defects == 0` at Gate 3.
- `MutationPolicy` vs `CmdPolicy` as **distinct** controls.
- Defect taxonomy routing to the correct authority.
- Breakers on every retry cycle, now with defined counter scope `(tenant, release, breaker_id, scope_key)` and reset-on-seal.
- `CtxBroker → GraphQuery (T3) | HybridRerank (T2)` read split; `SealIngest → T1–T4` write split with supersede/tombstone.
- Tiered memory T0a–T4, `ApprovalLedger` field set (extended), OTel D1–D8 pipeline, cost dashboards.
- POC → prod path: SQLite → PG+RLS, BFF → OTel Collector, exact scan → ANN.

---

## 4. View split (implements review recommendation #5)

| View | File | Scope |
|---|---|---|
| 1 | [`v1.5-views/01-delivery.mmd`](./v1.5-views/01-delivery.mmd) | S1–S4 control plane: intent routing, 2-stage PH03, gate/seal loop, PH04 single-execution loop, PH05, holds |
| 2 | [`v1.5-views/02-ops.mmd`](./v1.5-views/02-ops.mmd) | S5 ops loop, release executor, incident/rollback/hotfix, CR budget, cross-workflow events |
| 3 | [`v1.5-views/03-platform.mmd`](./v1.5-views/03-platform.mmd) | `GateRequest`, ledger, `SealSM`, ontology plane, RAG plane, T0a–T4 |
| 4 | [`v1.5-views/04-observability.mmd`](./v1.5-views/04-observability.mmd) | D8 boundary, OTel pipeline, `PolicyVersionGate`, prod/SQLite partition notes |

The unified `.mmd` remains the canonical single-file view for anyone who wants v1.4 ↔ v1.5 in one place; it uses a **legend note** (`N2`) with `[LLM] [MCP] [RAG] [SEAL] [EVT]` badges rather than drawing all 60+ dashed cross-cutting wires in full detail — the detail lives in views 3 and 4.

---

## 5. Still open after v1.5 (spec work, not topology)

These need written schemas/policies rather than further diagram nodes:

1. `GateRequest` canonical serialization order and the exact invalidation graph (which hash change invalidates which approval/seal).
2. `SealSM` transition table (`from, event, guard, to`) and waiver expiry enforcement point.
3. T0b DDL: breaker counters, hold records, pinned build contexts, quarantine entries.
4. `Hold.allowed_resume_targets` legality matrix (origin node → permitted resume nodes).
5. Cross-workflow event schemas, idempotency key derivation, and outbox/reconciler behavior.
6. `OntProof` golden-query corpus content and scoring criteria (who scores: deterministic harness vs. LLM judge vs. human).
7. `PolicyVersionGate` approval quorum and separation-of-duties rules for loosening a breaker threshold.
