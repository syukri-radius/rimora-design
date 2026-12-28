# Edge-Level Corrections for the Mermaid Source

Companion to `findings.md`. Each row cites the current diagram text and proposes a concrete edit. Grouped by finding ID. These are suggestions for the design owner — nothing here has been applied to a source file (the diagram was provided inline in conversation).

## A. Missing / dangling edges (RIM-09)

| # | Current state | Proposed addition |
|---|---|---|
| A1 | `BffOtlpRoute` has only an outbound edge (`--> SqliteSpanStore`) | Add the agent-runtime export path, e.g. `AgentRuntime["LangGraph Agent Runtime (Python)<br/>OTel SDK + OTLP exporter"]:::otelNode` and `AgentRuntime -.->|"OTLP/HTTP"| BffOtlpRoute`. Without it, only BFF-local spans reach the store. |
| A2 | `T0a` checkpointer: zero edges | `Gate1_HITL & Gate2_HITL & Gate3_HITL & ShellGate & EmergGate & ChangeGate -.->|"interrupt / checkpoint_id"| T0a` |
| A3 | Ont snapshots persist to T3 only; rollback reads T4 | `OntRegistry -.->|"supersede vN-1"| T4` (or route demotion through SealIngest with an explicit ont-supersede edge) |
| A4 | `PH08_Closure` has no storage edge | `PH08_Closure ==>|"RTM + evidence archive"| T4` |
| A5 | `ExecRollback` has no governance record | `ExecRollback -.->|"rollback record (auto-approval policy)"| ApprovalLedger` |
| A6 | Artifact store / VCS absent | Add backbone node `ArtifactStore["Artifact Store / VCS<br/>code, tests, SDD/ADR, suites<br/>content-addressed + ACL"]:::infraNode`; wire `TddSpec -->|"author suite"| ArtifactStore`, `Coder -->|"typed write"| ArtifactStore`, `PH04_In -.->|"mount sealed suite"| ArtifactStore`, `SealIngest -.->|"hash source"| ArtifactStore` |

## B. Ops workflow re-entry (RIM-01)

| # | Current edge | Proposed change |
|---|---|---|
| B1 | `DocSeal3 ==>|"start ops workflow"| OpsIn` | Replace with event semantics: `DocSeal3 ==>|"release_sealed event"| OpsRouter{"Ops thread exists?"}`; `OpsRouter -->|"no"| OpsIn`; `OpsRouter -->|"yes: update sealed pointer"| LiveOps` |
| B2 | `HotfixOut -->|"re-enter PH04"| PH04_In` | Keep, but annotate that the returning flow terminates at the existing ops thread (via B1), not a new `OpsIn` |

## C. Hold routing (RIM-02)

| # | Current state | Proposed change |
|---|---|---|
| C1 | Single `HoldRisk` sink for S1/S3/S4/S5 | Split into `HoldDelivery` (S1/S3/S4 producers) and `HoldOps` (TuningBreaker 4+, EmergEval HOLD, CR_HoldOut), or add `hold_context` namespacing in T0b and keep one node with scoped exits |
| C2 | `HoldRemediate` exits: tests_only / ontology / re-eval only | Add `HoldRemediate -->|"Re-Seal Design (design)"| PH03_Lead` and `HoldRemediate -->|"Re-Seal Full (full)"| Gate2_HITL` to match the advertised `ReSealScope` |
| C3 | No ops recovery exit | Add `HoldRemediate -->|"Ops remediation"| SupChange` (from HoldOps if split per C1) |
| C4 | Code holds dead-end | Add `HoldRemediate -->|"Resume coding (pin failing tests, reset breaker)"| PH04_In` |
| C5 | `HoldRisk ==>|"Escalate"| Gate1_HITL` cycle unbroken | Add `HoldBreaker{"Hold Escalation Guard<br/>time-box / max escalations"}` between HoldRisk and Gate1_HITL; overflow → human notification + terminal review, not silent loop |
| C6 | `HoldRisk ==>|"CANCEL"| ClosedCancelled` ungoverned | Route through an interrupt: `HoldRisk ==>|"cancel request"| CancelGate{{"Cancel Gate<br/>interrupt() → ApprovalLedger"}} ==> ClosedCancelled` |

## D. Seal lifecycle wiring (RIM-03/04/05/15, see seal-lifecycle.md)

| # | Current edge | Proposed change |
|---|---|---|
| D1 | `EmergEval -->|"APPROVE"| HotfixOut` | Insert amendment step: `EmergEval -->|"APPROVE"| FastAmend["Governed Suite Amendment<br/>add repro test → re-hash → new seal version (waiver_ref)"]:::docNode --> HotfixOut`; `FastAmend -.-> ApprovalLedger`; `FastAmend ==> SealIngest` |
| D2 | `PH04_In` mounts tests read-only, no pinning shown | Annotate `PH04_In`: "Pin suite_sha256 + ont_v + quarantine_list_hash from effective seal"; TamperGuard compares against pinned values |
| D3 | `DocSeal2 --> PH04_In` (only exit; always restart) | Add scope-aware routing: `DocSeal2 --> SealScope{"ReSealScope impact?"}` with `"full/design restart" → PH04_In` and `"scoped resume (tests_only/ontology)" → PH04_Resume(["Resume affected work items"])` inside PH04_Sub |
| D4 | `DefectClassify -->|"contract"| Gate2_HITL` | Insert stale transition: `DefectClassify -->|"contract"| MarkStale["Mark Seal STALE (scope)"]:::policyNode --> Gate2_HITL`; same for any other Gate 2 re-entry |
| D5 | `QaLead` flake quarantine ungoverned | Add `QaLead -.->|"quarantine entry (approver, evidence, expiry)"| ApprovalLedger` and `QaLead -->|"quarantine_list_hash"| T0b`; annotate `Gate3_Norm` to verify both hashes + caps |
| D6 | `RedGate -->|"Red Confirmed / Waived"| RepoExp` | Split: `"Red Confirmed" → RepoExp`; `"Waiver requested" → RedWaiver{{"Red Waiver Gate<br/>interrupt() → ApprovalLedger"}} --> RepoExp` with waiver record → SealIngest |

## E. Execution & policy boundaries (RIM-07/08)

| # | Current edge | Proposed change |
|---|---|---|
| E1 | `TamperGuard -->|"Pass"| SecVerify --> ReflectEval` then `ReflectEval -->|"Green"| CmdPolicy --> ExecSandbox` | Make ExecSandbox authoritative: annotate `SecVerify` as static-only (lint/SAST/diff) or route its dynamic checks through ExecSandbox; `ReflectEval` consumes the signed sandbox report |
| E2 | `MutationPolicy -->|"Denied / Protected Edit"| CodeBreaker` (only exit) | Add `MutationPolicy -->|"declared contract change proposal"| DefectClassify` so legitimate objections use the contract route, not coding-breaker budget |
| E3 | Shell vs typed-action overlap | Add policy invariant note: shell allowlist denies operation classes governed by ActionValidator (SoR writes, ont mutations, ledger writes) |

## F. Breakers, budget, feedback (RIM-10/18/19/21)

| # | Current state | Proposed change |
|---|---|---|
| F1 | Breaker counters: scope/reset undefined | Annotate T0b: `breaker_counters keyed (tenant, release, breaker_id, scope_key); reset on green/seal`; thresholds move to PolicyEng as versioned policy |
| F2 | No cost circuit breaker | `ModelGw -.->|"spend check"| T0b` and `ModelGw ==>|"budget cap exceeded"| HoldRisk` (or HoldDelivery per C1) |
| F3 | `Monitor -.->|"gap signals"| OntologyEvo` raw | Insert `GapDebounce["Gap Dedup/Debounce<br/>signature + window"]:::ontNode` between Monitor and OntologyEvo |
| F4 | `EvalFeed -.-> CodeBreaker/QaBreaker/CRBreaker/PolicyEng` direct | Route via `PolicyVersion["Versioned Policy Change<br/>interrupt() → ApprovalLedger<br/>policy_version + effective-from + rollback"]:::policyNode`; emit `policy_version` span attr |
| F5 | EvalFeed "Replay" vs D8 | Annotate replay as in-gateway: `EvalFeed -.->|"replay request (trace IDs)"| ModelGw`; only scores/redacted outputs return |

## G. Cosmetic / consistency (RIM-13/14/16/17)

| # | Current text | Proposed change |
|---|---|---|
| G1 | `PH06-S4OPS`, `PH07-S4MON` inside swimlane 5 | Rename to `PH06-S5OPS`, `PH07-S5MON` (or document prefix = supervisor context) |
| G2 | `Sup2 (context: S2)` drawn in swimlane 3 | Move to S2 or annotate the context/swimlane distinction |
| G3 | PH03 five-way fan-out into `PH03_Agg` | Annotate aggregator: all-complete barrier, per-branch timeout → Hold/escalation; name `Gate3State`, `ShellState`, `OpsState` alongside Gate1State/Gate2State |
| G4 | `GraphQuery` recursive CTEs | Annotate depth cap + visited-set (lineage graph is cyclic via PIR backfill) |
| G5 | `T1 … evict on thread end` | Add TTL/compaction for long-running ops threads |
