# RIMORA v1.4 Multi-Agent Workflow — Design Review

| | |
|---|---|
| **Reviewer** | Qwen4 Max (OpenCode agent) |
| **Date** | 2026-12-27 |
| **Artifact reviewed** | `RIMORA-v1.4-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF` Mermaid flowchart (provided in conversation; no source file in repo at review time) |
| **Method** | Manual trace of every node and edge in the diagram; state-machine reasoning over gates, seals, breakers, and cross-workflow flows |
| **Scope** | Workflow topology, governance gates, seal/hash lifecycle, TDD loop integrity, ontology plane, RAG/memory tiers, OTel observability plane |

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
- **Privacy-conscious observability**: GenAI semconv, cost attribution, and the D8 rule that prompt/response content never leaves the Model Gateway.
- **Pragmatic POC → prod path** (SQLite → PG + RLS).

Most findings are about **cross-workflow coupling, seal lifecycle gaps, and dangling wires** — not the core concept.

## Findings summary

| Severity | Count | IDs |
|---|---|---|
| 🔴 Critical | 5 | RIM-01 … RIM-05 |
| 🟠 Moderate | 7 | RIM-06 … RIM-12 |
| 🟡 Minor | 9 | RIM-13 … RIM-21 |

### Critical (correctness bugs in the state machine)

| ID | Title |
|---|---|
| RIM-01 | Every hotfix/CR re-starts the Ops workflow (`DocSeal3 ==> OpsIn` is unconditional) |
| RIM-02 | `HoldRisk` is a global sink with delivery-only recovery paths; ops holds cannot recover into ops |
| RIM-03 | Hotfix repro test contradicts the read-only sealed suite; waiver mechanics undefined |
| RIM-04 | No ontology version pinning for in-flight builds; Gate 2 re-seal restarts coding instead of resuming |
| RIM-05 | Flake quarantine vs. suite-hash parity is unresolved |

### Moderate

RIM-06 red-baseline waiver has no governance record · RIM-07 dual execution paths / sandbox boundary ambiguity · RIM-08 tamper vs. legitimate contract change conflation · RIM-09 dangling/missing wires (OTLP ingest, T0a, ont→T4, PH08 archive, rollback record, artifact store) · RIM-10 breaker counter scope/reset semantics · RIM-11 SealIngest cross-store consistency · RIM-12 D8 privacy rule vs. EvalFeed replay tension.

### Minor

RIM-13 swimlane/context ID mismatches · RIM-14 PH03 fan-out join/timeout semantics · RIM-15 Gate 2 re-entry bypasses seal state machine · RIM-16 recursive CTE cycle safety · RIM-17 T1 eviction never fires for long-running ops threads · RIM-18 no token-spend circuit breaker · RIM-19 ops noise can spam ontology evolution · RIM-20 ontology candidate eval needs a golden-query suite · RIM-21 policy/threshold changes need versioning + ledger.

## Recommended priority order

1. **Fix ops-workflow re-entry semantics (RIM-01) and hold routing (RIM-02)** — correctness bugs.
2. **Define the seal lifecycle state machine** (`SEALED → STALE → RESEALED / WAIVED`, version pinning, quarantine metadata) — resolves RIM-03/04/05 and RIM-15 in one coherent spec. See [`seal-lifecycle.md`](./seal-lifecycle.md).
3. **Wire the dangling edges (RIM-09) and specify breaker counter scope/reset (RIM-10).**
4. Fold the remaining hardening items into the W1–W5 work packages.

## Documents in this review

| File | Contents |
|---|---|
| [`findings.md`](./findings.md) | Full findings register: each finding with severity, affected nodes/edges (quoted from the diagram), problem, reasoning/impact, and recommended fix |
| [`seal-lifecycle.md`](./seal-lifecycle.md) | Proposed seal lifecycle state machine spec addressing RIM-03/04/05/15 |
| [`diagram-issues.md`](./diagram-issues.md) | Edge-level corrections table for the Mermaid source: missing/dangling edges and suggested rewiring |
| [`rimora-v1.5.mmd`](./rimora-v1.5.mmd) | **RIMORA-v1.5** — full revised Mermaid diagram incorporating all review suggestions (RIM-01…RIM-21); change summary in the file header maps each change to its finding |

## v1.5 proposal at a glance

`rimora-v1.5.mmd` keeps the v1.4 swimlane/backbone structure and applies:

- **Event-driven ops start** — `DocSeal3` emits `release_sealed`; `OpsRouter` starts the ops workflow only if no live thread exists, else refreshes its sealed pointer (RIM-01).
- **Scoped holds** — `HoldDelivery` / `HoldOps` replace the global `HoldRisk`; full `ReSealScope` exits incl. resume-coding; `HoldBreaker` time-boxes escalation; `CancelGate` (HITL) governs cancel/re-charter (RIM-02).
- **Seal lifecycle** — `MarkStale` on every Gate 2 re-entry; `SealScope` resume-vs-restart router; builds pin suite/ont/quarantine hashes at entry; `FastAmend` makes emergency waivers compatible with TamperGuard; governed flake quarantine with its own hash verified at Gate 3 (RIM-03/04/05/15).
- **Execution integrity** — static-only `SecVerify`, `ExecSandbox` as sole executor, `RedWaiver` HITL gate, contract-proposal exit from `MutationPolicy` (RIM-06/07/08).
- **Wired backbone** — `AgentRuntime → BffOtlpRoute`, gates → `T0a`, ont supersession → `T4`, PH08 archive, rollback ledger record, `ArtifactStore/VCS` (RIM-09).
- **Governed feedback & budgets** — scoped/resettable breaker counters, versioned `PolicyVersion` changes, in-gateway replay, ModelGw spend cap, `GapDebounce`, sealed `GoldenSuite` for ontology candidates (RIM-10/12/18/19/20/21).
