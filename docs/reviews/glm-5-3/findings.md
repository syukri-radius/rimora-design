# Findings — RIMORA v1.4 Review (GLM-5.3)

Each finding cites the exact edges/nodes in the diagram that constitute the evidence, then states the reasoning and a proposed fix. Severity rubric is in [`trace-notes.md`](./trace-notes.md).

---

## 🔴 Critical

### GLM-01 — Every hotfix/CR re-starts the Ops workflow

**Evidence:**

- `DocSeal3 ==>|"start ops workflow"| OpsIn` — unconditional.
- `HotfixOut -->|"re-enter PH04"| PH04_In` → … → `QaLead` → `Sup3 → Gate3 → DocSeal3 → OpsIn`.
- `CR_LowOut --> PH04_In` — same full delivery pipeline traversal.

**Reasoning:** a hotfix or low-risk CR re-enters PH04, then flows through the *entire* delivery pipeline to Gate 3 and `DocSeal3`, which unconditionally starts a new ops workflow. While the original incident/change ops thread is still running (it only exits via `ChangeGate` closure), a second ops workflow for the same release now exists. Consequences: duplicate SLO monitoring, duplicate `EventClass` classification of the same signals, double-counted breaker/budget state, and two concurrent supervisors in the S5 context.

**Fix:** make ops start idempotent per release ("ops already running for release X" guard in `OpsIn`), or add hotfix/CR exit paths that re-join the *existing* ops thread (e.g., `DocSealShell → SupChange (existing thread)`) instead of re-entering the delivery pipeline end-to-end.

### GLM-02 — `HoldRisk` is a delivery-only sink receiving ops holds

**Evidence:**

Ops-side holds:
- `TuningBreaker ==>|"4+: Hold"| HoldRisk`
- `EmergEval ==>|"HOLD"| HoldRisk`
- `CR_HoldOut --> HoldRisk` (from both `ChangeEval HOLD` and `CRBreaker Cap`)

`HoldRisk`'s only exits:
- `HoldRemediate` → `Gate2_HITL` | `OntologyEvo` | `Gate3_HITL`
- `HoldRisk ==>|"Escalate"| Gate1_HITL`
- `HoldRisk ==>|"CANCEL"| ClosedCancelled`

**Reasoning:** all four hold exits are delivery-side gates (or cancellation). An ops hold — e.g., a tuning loop that tripped its breaker 4 times — has no path back into `LiveOps / IncTriage / SupChange`. Its only "recoveries" are re-entering delivery gates (semantically wrong: nothing about the hold concerns design/test contracts) or cancelling the project. Operationally this forces every ops stall to either masquerade as a delivery revision or kill the release.

**Fix:** split HoldRisk per workflow (delivery-hold vs. ops-hold) with workflow-local recovery edges, or add ops-side remediation exits (`HoldRisk → SupChange` / `HoldRisk → LiveOps` under policy).

### GLM-03 — Hotfix repro test contradicts the sealed suite; waiver scope undefined

**Evidence:**

- `PH04_In`: "Mount Tests & Ont Slice **Read-Only**".
- `TamperGuard`: "Test & Ont Hash **Unchanged** & No Tamper?" with `==>|"Test/Ont Tamper Detected"| MutationPolicy`.
- `MutationPolicy`: "Block Test/Ont Edits".
- `HotfixOut -->|"re-enter PH04 … With Repro Test ID"| PH04_In`.
- `EmergNorm`: "seal_status = **WAIVED**".
- Same pattern: `DefectBreaker -->|"1-2 (Pin Failing Test)"| PH04_In`.

**Reasoning:** both the hotfix path and the defect-retry path require *adding or pinning a failing test*, i.e., a test-suite edit. But PH04 mounts the Gate-2-sealed suite read-only, and the tamper guard treats any test hash change as tampering routed to `MutationPolicy` (deny) and the coding breaker. `WAIVED` is set by `EmergNorm` but the diagram never defines its scope: does the waiver bypass the *emergency gate*, or does it *unseal the test suite* for named additions? Who approves the added repro test, and under which hash is it tracked until PIR backfill?

**Fix:** define an explicit hotfix/test-addition transition in the seal lifecycle: a `WAIVED` scope limited to named test IDs, approved via `EmergGate`, recorded in the ApprovalLedger, converted to a proper re-seal through `PIR → Backfill test link → SealIngest`.

### GLM-04 — No ontology version pinning for in-flight builds

**Evidence:**

- `DocSeal2`: "Lock test_suite_sha256 & ont_v, seal_status = SEALED".
- `Monitor -.->|"gap signals"| OntologyEvo` and `PIR -.->|"ont delta"| OntologyEvo` — both live in the *ops* workflow, concurrent with any in-flight delivery.
- `OntologyEvo -->|"candidate eval"| Gate2_HITL` — a new `ont_vN` can be approved mid-delivery.
- `ExecRollback`: "Rollback to Sealed Release & **Prior Ont Snapshot**" (from T4) — rollback *does* pin a snapshot, which makes the absence of in-flight pinning stand out.
- `OntRegistry -.->|"persist vN snapshot"| T3` — snapshots exist, but nothing binds an in-flight PH04/PH05 run to one.

**Reasoning:** PH04/PH05 read the ontology slice via `CtxBroker <--> SliceCompiler <--> OntRegistry`. If the registry advances to `vN+1` mid-build, the running build either silently switches versions (violating the Gate-2 seal's `ont_v`) or keeps stale data with no defined STALE signal. Either behavior is a correctness hazard for hash parity at Gate 3 (`Gate3_Norm`: "Ont Parity").

**Fix:** PH04/PH05 entry records `ont_version` in governance state (T0b); any registry advance marks in-flight work STALE and forces an explicit re-pin or re-seal decision rather than silent continuation.

### GLM-05 — Flake quarantine vs. suite-hash parity is unresolved

**Evidence:**

- `QaLead`: "PH05-S3QAL: QA Lead — RTM & **Flake Quarantine**".
- `QaEval`: "Triage — Harness vs Ont vs Code vs **Flake**".
- `Gate3_Norm`: "Normalize + **Check Hash Match** … Crit Defects == 0".
- `DocSeal2`: "Lock test_suite_sha256".

**Reasoning:** quarantining a flaky test changes the *effective* verification set, but the sealed SHA was computed over the full suite at Gate 2. The diagram gives no rule for what "Hash Match" means when quarantine has removed tests: does the parity check compare against the original sealed hash over the full suite (quarantine then fails or trips tamper), or over a quarantine-excluded set defined at Gate 2 (metadata that doesn't exist in any node)?

**Fix:** carry quarantine metadata (quarantined test IDs, reason, approver) alongside the seal and define the Gate-3 parity check as "sealed hash over the non-quarantined set, quarantine ledger attached".

---

## 🟠 Moderate

### GLM-06 — Red-baseline waiver has no governance record
**Evidence:** `RedGate -->|"Red Confirmed / Waived"| RepoExp` — no edge to `ApprovalLedger` or any seal node.
**Reasoning:** a waived red baseline means coding starts without verified failing tests — a contract deviation. Every other deviation (shell commands, emergency fixes) has a ledger path; this one is silent.
**Fix:** route the waiver through a lightweight ledger record (or reuse `ShellGate`-style interrupt if the waiver is non-trivial).

### GLM-07 — Gate REVISE loops have no breakers; test budget never enforced
**Evidence:** `Gate1_Eval -->|"REVISE"| PH02_Charter` and `Gate2_Eval -->|"REVISE"| PH03_Lead` — both loop with no breaker node in the cycle. `PH02_Charter` sets "Scope + SLA + **Test Budget**", but no downstream node consumes or enforces a budget.
**Reasoning:** every agent retry cycle (coding, QA, defect, CR, tuning, ont drift) has a breaker with a Hold escalation; the *human/agent revision* loops at the governance gates have none. A persistent REVISE ping-pong (agent keeps producing borderline charters) burns token and calendar budget with no circuit breaker. CRBreaker shows the design already knows how to do budget guards — this is the same gap for the delivery gates.
**Fix:** attach a revision counter + budget check to Gate1/Gate2 routers (e.g., 3 revisions → HoldRisk), and wire a budget ledger check into PH04/PH05 policy gates.

### GLM-08 — Ontology-only deltas force a full delivery restart
**Evidence:** `OntologyEvo -->|"candidate eval"| Gate2_HITL`; on APPROVE, `Gate2_Eval → DocSeal2 → PH04_In`.
**Reasoning:** an ontology-only change (e.g., an ops-observed gap producing a new noun/link) is evaluated at a *delivery* gate whose APPROVE action unseals and restarts the coding phase. There is no "ontology-only, no code delta" fast path, so a semantic housekeeping change triggers a full PH04→PH05→Gate3 cycle. Conversely, Gate 2's REVISE exit routes to `PH03_Lead` (design), which is also not the right authority for a pure ont delta.
**Fix:** give `Gate2_Eval` an `APPROVE (ont-only)` exit that re-seals `ont_v` and notifies in-flight work (ties into GLM-04), without re-entering PH04.

### GLM-09 — Breaker counter scope/reset semantics undefined
**Evidence:** `CodeBreaker & QaBreaker & DefectBreaker & CRBreaker & TuningBreaker -->|"counter inc"| T0b`; `DocSeal1/2/3/Shell/Ops -->|"seal hash"| T0b`. No reset edges exist anywhere.
**Reasoning:** counters are persisted but the diagram never defines the counting window (per thread? per phase? per charter?) or what resets them (a Gate 3 seal? a new release? a closure?). Without reset semantics, a team that legitimately iterates a lot will accumulate counters across releases and trip `4+ → Hold` spuriously — or worse, counters reset implicitly per thread and the "4+" is trivially evadable by opening a new thread. CRBreaker is the only one with explicit budget windows (`max_cr_per_release`, `max_cr_per_30d`), which is the pattern the others need.
**Fix:** specify scope + reset per breaker in T0b (e.g., coding breaker scoped to `phase_instance_id`, reset on successful seal; CR budgets as already defined).

### GLM-10 — PH03 fan-out has no join semantics
**Evidence:** `PH03_Lead → {TddSpec, OntBind, ArchRev, SecThreat, CompRev}`, all five `→ PH03_Agg`.
**Reasoning:** no barrier, timeout, or partial-failure rule. If Security rejects while Ontology passes, what does `PH03_Agg` aggregate? Does one reviewer's HOLD block the others or wait? In a StateGraph this is a fan-out/fan-in barrier that needs an explicit join policy (all-must-complete, quorum, or timeout-escalate).
**Fix:** annotate `PH03_Agg` with join semantics (recommend: all-must-complete with per-reviewer timeout → partial results escalate to `Sup2`).

### GLM-11 — Double defect classification
**Evidence:** `QaEval -->|"Ontology Defect"| DefectClassify` and `QaEval -->|"Code / SLA / Design Defect"| DefectClassify`; then `DefectClassify → DefectBreaker | OntologyEvo | PH03_Lead | Gate2_HITL`.
**Reasoning:** QaEval pre-classifies, then DefectClassify classifies again. The two can disagree (QaEval says "SLA defect", DefectClassify says "ontology"), and the diagram doesn't say which label wins. It also blurs where classification *authority* lives — the router or the classifier.
**Fix:** route QaEval's defect exits directly to their destinations (or through DefectClassify only), making one node the single classification authority.

### GLM-12 — D8 privacy rule vs. EvalFeed "Replay Feed"
**Evidence:** `N1` (D8): "Prompt/response content NEVER leaves Model Gateway … No PII. No IP." vs `EvalFeed`: "EvalReview & **Replay** Feed — reads aggregates → proposes policy / ont delta / breaker changes".
**Reasoning:** under D8 the only data EvalFeed can access is span attributes (`usage.*`, model, hashes, ont version, IDs). "Replay" of an actual prompt/response is impossible by construction, so the node name overpromises and will create wrong expectations (e.g., someone requests "replay the failing prompt" and it can't exist). What *is* possible: trace replay, policy dry-runs on metadata, aggregate-driven proposals.
**Fix:** rename/scope to "Trace Replay & Policy Proposal Feed", and note explicitly that content-level replay requires a separate, D8-exempt mechanism (e.g., gateway-local redacted capture) if ever desired.

### GLM-13 — HITL re-entry semantics unspecified
**Evidence:** ApprovalLedger stores both `thread_id` and `checkpoint_id`. Re-entry consumers: `DefectClassify -->|"contract"| Gate2_HITL` and `HoldRemediate -->|"Re-Seal Tests (tests_only)"| Gate2_HITL`, plus `HoldRemediate → Gate3_HITL`, `HoldRisk ==> Gate1_HITL`.
**Reasoning:** LangGraph's `interrupt()` resume model is checkpoint-scoped, but the diagram never says whether these re-entries *resume the original Gate 2 checkpoint thread* or *open a new approval thread referencing the old one*. The two have very different audit properties: resume keeps one linear history per gate; new threads fragment the approval record and can bypass the "one decision per checkpoint" invariant the ledger schema implies.
**Fix:** specify per re-entry edge: `resume(checkpoint_id)` vs `new thread(gate_id, supersedes=...)`, and record which in the ledger row.

---

## 🟡 Minor

| ID | Evidence | Reasoning / Fix |
|---|---|---|
| GLM-14 | `BffOtlpRoute` has inbound only from nowhere; sole edge is `BffOtlpRoute --> SqliteSpanStore` | Nothing exports OTLP to `POST /api/otel/v1/traces`. Dead until external exporters (e.g., Python/TS services) are wired — add them or mark as future. |
| GLM-15 | `T0a` has zero edges | Fine if truly graph-owned (checkpointer is implicit infrastructure), but annotate it as such; it currently looks forgotten next to the fully-wired T0b–T4. |
| GLM-16 | `Gate1_Eval ==> REJECT → ClosedCancelled`; `HoldRisk ==> CANCEL → ClosedCancelled`; `PH08_Closure` only reachable from `DocSealOps` | Cancelled/rejected projects never produce RTM + Archive. Closure is inconsistent: only ops-closed projects get PH08. Route REJECT/CANCEL through PH08 with a closure-reason tag. |
| GLM-17 | `ExecRollback` has no outgoing record edges (only `T4 -.-> ExecRollback` inbound) | Rollbacks are typically the most audited event; no ledger row, no seal/tombstone. Add `ExecRollback ==> ApprovalLedger` (or SealIngest) with a rollback record. |
| GLM-18 | All gate edges to ApprovalLedger are writes (`-.-> "approval record"`); no read edges | Norm nodes ("Normalize + … Verify") should verify `sig`/decision against the ledger rather than trusting in-memory state. Add `Gate*_Norm -.-> ApprovalLedger` verify edges. |
| GLM-19 | `PH02-S2CHR` sits in swimlane 1; `PH03-S2DSN` in swimlane 2; `PH08-S1HND` in swimlane 1 | The `S#` in node IDs is the *authority context*, not the swimlane — reads as a mismatch (S1 swimlane contains an S2 node). Name swimlanes by authority ID, or drop the prefix from phase node IDs. |
| GLM-20 | `T1`: "cache of retrieved chunks & slices (evict on thread end)" | Ops threads are long-running by design (S5 is a separate workflow), so "thread end" never fires and the working set grows unbounded. Add LRU/TTL eviction or phase-scoped sessions. |
| GLM-21 | `GraphQuery`: "Recursive CTEs over T3" on `ont_types/edges` | Ontology edges can form cycles (mutual links); unbounded recursive CTEs will hang or inflate. Add `DEPTH LIMIT` / visited-set semantics. |
| GLM-22 | `GenAiProc`: "dual-write OpenInference → GenAI" feeding `CostProc` | Both semconvs carry `usage.*`; dual-write risks double-counting tokens/cost in CostProc. Specify a dedupe key (e.g., span id + convention) in the processor chain. |
| GLM-23 | `ModelGw`: "PII redaction (local SLM)" and D8 lists `rimora.prompt_hash` | Is the hash computed pre- or post-redaction? Pre-redaction hashes leak a stable PII-containing fingerprint into span stores; post-redaction hashes break exact joins with any pre-gateway content. Pick one and document it. |
| GLM-24 | `EventClass ==>|"Emergency"| EmergGate` — before `IncTriage` | Emergency hotfix approval fires before triage/repro exists (`IncTriage` is only reached via `IncDetect`). Require minimal triage evidence (or a human classifier assertion) on the emergency path. |
| GLM-25 | `T2`: "sqlite-vec exact scan" | Exact scan = brute-force KNN — fine for POC scale, but flag the ceiling; prod path should note an ANN index (PG + pgvector HNSW) in the SQLite → PG migration. |
| GLM-26 | `EventClass ==>|"Outage / Sec"| IncDetect → shared rollback/hotfix flow | Security incidents have obligations (IR, disclosure, evidence preservation) that the outage rollback path doesn't model. Consider a sec-specific sub-path or at least an IR record in the ledger. |
| GLM-27 | `EvalFeed -.->|"budget recalibration"| CRBreaker` — after the fact only | No runtime token-spend circuit breaker exists anywhere in the graph; the Model Gateway does accounting but nothing stops a runaway loop from spending. Add a spend kill-switch wired to T0b budget state (ties into GLM-07). |

---

## Mermaid syntax notes

The diagram renders cleanly: frontmatter `title`, nested subgraphs, `&`-chained multi-source edges with dotted/thick arrows, hexagon `{{…}}` HITL gates, subroutine-shape `[[…]]` subgraphs, and the trailing detached note `N1` are all valid Mermaid. Two readability nits (not bugs):

1. The `&`-chained dotted edges (up to 19 sources, e.g., the `-.-> OtelSdk` LLM-call edge) are very hard to follow visually. Consider splitting the backbone/observability planes into a companion diagram, or grouping by plane with comment banners (already partly done).
2. Edge labels containing `:` (e.g., `|"3: Sup"|`) render fine but scan like node references at a glance; `|"3 → SupShell"|` reads better.
