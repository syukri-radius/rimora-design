# RIMORA v1.4 Multi-Agent Workflow — Design Review

| | |
|---|---|
| **Reviewer** | DeepSeek V4.1 Flash 1214 (`opencode-go/deepseek-v4.1-flash`) |
| **Date** | 2026-12-28 |
| **Artifact reviewed** | `RIMORA-v1.4-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF` Mermaid flowchart (provided in conversation) |
| **Method** | Independent manual trace of every node and edge; state-machine reasoning over gates, seals, breakers, HITL resume paths, and delivery/ops workflow boundaries. Not derived from the other reviews in this directory. |
| **Scope** | Control-flow correctness, HITL and seal lifecycle, TDD loop integrity, tool/action governance, ontology and RAG planes, tiered memory, OTel observability and D8 privacy boundary, diagram maintainability. |
| **Not verified** | No implementation code or runtime was available. Performance, concurrency, and latency statements are design-level reasoning, not benchmarks. |

---

## Verdict

**Strong governance architecture with several control-flow correctness bugs.**

The design is unusually strong on governance primitives: HITL gates, a hash-sealed test/ontology contract, policy-as-code, typed ontology actions, breaker counters, tiered memory, and explicit privacy constraints on OTel spans. Those are the right foundational pieces.

The main risk is **not missing components; it is the state machine**. Several paths can deadlock, loop without a budget, bypass a control, or lose provenance. Those should be fixed before adding more planes:

1. **PH04 cannot run tests in the loop as drawn.** The only runner (`ExecSandbox`) is downstream of `ReflectEval --> Green`, yet `RedGate` and `ReflectEval` require test results first.
2. **Pinning a regression test contradicts the sealed test hash.** `DefectBreaker --> PH04_In` adds a failing test, while `PH04_In` mounts tests read-only and `TamperGuard` requires the test hash to be unchanged.
3. **`HoldRisk` is a global sink that loses origin,** so holds from Gate 3, QA, CR, tuning, or emergency flows are sent to the wrong recovery gates or bypass closure.
4. **Breaker accounting is incomplete and counters have no reset rules.** Only code defects reach `DefectBreaker`; design, ontology, and contract defects — and Gate 1/2 `REVISE` loops — are unbounded.
5. **Live Ops and delivery are two workflows writing the same release.** Hotfix and CR paths jump into `PH04_In`, `DocSeal3` restarts the ops workflow, and the main path has no explicit route to `PH08`.
6. **Emergency hotfix, rollback, and low-risk CR do not close the loop.** PIR is optional on the hotfix path, waivers can remain open through closure, and rollback is neither ledgered nor invalidated in the retrieval plane.

Full detail, reasoning, and concrete fixes are in [`findings.md`](./findings.md).

---

## Core strengths to preserve

- **Sealed contracts with hash parity** from design (`DocSeal2`) through build (`TamperGuard`) and release (`Gate3_Norm`), with the test suite and ontology version as the contract of record.
- **Explicit HITL gates** (`Gate1/2/3`, `ShellGate`, `EmergencyGate`, `ChangeGate`) backed by an `ApprovalLedger` carrying artifact hashes and `ont_version`.
- **Separation of tamper protection from shell policy** (`MutationPolicy` vs `CmdPolicy`) as distinct controls.
- **Typed action layer** (`ActionValidator` + `SliceCompiler` + `Ontology Registry`) instead of free-form tool access.
- **Tiered memory boundary** (`T0a` execution checkpointer, `T0b` governance state, `T1` working set, `T2` tenant index, `T3` lineage/ontology, `T4` archive/tombstones).
- **Privacy-conscious observability intent** (D8: prompt/response content never leaves `ModelGw`; spans carry hashes, usage, cost, and IDs only).
- **Separate long-running Ops workflow** as a concept — the right call, even though the delivery/ops boundary needs to be made explicit.
- **Pragmatic POC-to-prod path** (SQLite -> PostgreSQL + RLS).

---

## Findings summary

| Severity | Count | IDs |
|---|---:|---|
| Critical | 6 | DSF-01 .. DSF-06 |
| Important | 11 | DSF-07 .. DSF-17 |
| Clarity / Minor | 3 | DSF-18 .. DSF-20 |

### Critical — control-flow correctness

| ID | Summary |
|---|---|
| DSF-01 | PH04 has no runnable Red->Green test loop before “Green” |
| DSF-02 | Pinned regression test conflicts with the sealed test hash and read-only test mount |
| DSF-03 | Global `HoldRisk` loses origin; `REJECT`/`HOLD` semantics inconsistent; recovery paths incomplete |
| DSF-04 | Breaker/attempt accounting incomplete; reset rules undefined; supervisor escalation conflated with `ShellGate`; tampering treated as retryable |
| DSF-05 | Delivery and Ops are two writers to one release; ops workflow restarts per seal; main path has no closure route |
| DSF-06 | Emergency hotfix, rollback, low-risk CR, and autonomous tuning are not closed governed loops |

### Important — platform, security, data, observability

| ID | Summary |
|---|---|
| DSF-07 | `McpGw` is reachable directly, bypassing `ActionValidator` |
| DSF-08 | Draft artifacts can be indexed before seal; seal publish is non-atomic and lacks version pinning |
| DSF-09 | D8 is narrower than the system: `T0a` and default GenAI semconv can carry prompt/response content |
| DSF-10 | OTLP ingest bypasses processors; append-only triggers are not tamper-evident; retention and trace-to-ledger links missing |
| DSF-11 | “EvalReview & Replay” conflicts with D8 |
| DSF-12 | `ApprovalLedger` vs `T0b` system-of-record is ambiguous; tenancy not explicit on all governance stores |
| DSF-13 | “Consolidated Supervisor Service, 5 isolated contexts” is context isolation, not privilege isolation |
| DSF-14 | QA execution/evidence independence and flake quarantine vs suite-hash parity |
| DSF-15 | Model gateway cache/fallback behaviour needs tenancy, pinning, and governance |
| DSF-16 | `OntologyEvo` needs candidate isolation, eval set, and version pinning for in-flight threads |
| DSF-17 | GraphRAG recursive CTEs need cycle/size guards; `sqlite-vec` scan limits; `T1` eviction for long-lived ops threads |

### Clarity / Minor

| ID | Summary |
|---|---|
| DSF-18 | Edge/arrow semantics and styling are inconsistent and have no legend |
| DSF-19 | One diagram carries too many concerns; split into three views |
| DSF-20 | `delivery_intent.mode` is captured at PH01 but not used to route or scale governance |

---

## Recommended priority order

1. **Fix PH04 test execution and test-contract amendment (DSF-01, DSF-02).** Without this the TDD loop cannot run and the anti-tamper control contradicts regression pinning.
2. **Replace `HoldRisk` with a provenance-preserving HoldRecord and explicit resume targets (DSF-03), and unify breaker budgets (DSF-04).** These two fixes remove most dead-end and unbounded-loop paths.
3. **Make the release an explicit aggregate with one writer, and close the emergency/rollback/PIR loop (DSF-05, DSF-06).** This defines who may change seals and when a release may close.
4. **Enforce a single tool ingress and fix seal/retrieval consistency (DSF-07, DSF-08, DSF-16).** Security boundaries that must hold before any agent touches real tools or data.
5. **Fix the privacy/observability boundary (DSF-09 .. DSF-11, DSF-15)** and tenancy / SoD / supervisor isolation (DSF-12 .. DSF-14).
6. **Harden retrieval and runtime details (DSF-17), then split and clarify the diagram (DSF-18 .. DSF-20).**

---

## Reasoning approach

The findings come from tracing the graph as a state machine rather than reading it as a component inventory:

1. **Trace each phase from entry to exit.** For each node, identify the precondition that must hold before entry and what evidence is produced on exit. This surfaced DSF-01 (tests cannot execute before “Green”) and DSF-02 (pinned test requires a different test contract).
2. **Check every loop for three properties:** a bounded retry budget, a counter that is incremented on every retry path, and a defined reset condition. This produced DSF-04 (only code defects counted, no reset, Gate `REVISE` loops unbounded) and DSF-03 (hold recovery paths do not match the origin of the hold).
3. **Follow every writer of governed state.** Seals, test/ontology hashes, the approval ledger, and retrieval indexes must have a single owner or an explicit consistency protocol. This surfaced DSF-05 (two workflows reaching `PH04_In` and `DocSeal3` spawning ops) and DSF-08 (draft indexing and non-atomic seal publish).
4. **Test each security boundary for bypass.** Enumerate all edges crossing the boundary and see whether any route avoids the control. This produced DSF-07 (`McpGw` direct edges) and DSF-09/DSF-10 (content can leave via checkpointer or OTel defaults).
5. **Check that closure paths cover every way a release can be changed.** Hotfix, rollback, CR, tuning, and waiver all need a governed path back to a sealed, verified baseline before closure. This produced DSF-06.
6. **Check that every claim in a node label is supported by an edge or state field.** For example, “PIR & Backfill Queue (Mandatory ...)” is only dotted from `HotfixOut`, and `delivery_intent.mode` is captured but never read.

### Invariants used

These are the invariants the state machine should make testable:

- No entry to `PH04_In` without either a sealed test/ontology contract or an explicitly scoped, approved, expiring waiver.
- No seal is created without a matching ledger record.
- No `Gate3` approval when test/ontology hashes mismatch or ontology parity fails.
- A breaker cap cannot be bypassed, and every loop has a finite budget and a reset rule tied to a seal version or explicit human action.
- A rollback or hotfix cannot reach closure while its PIR, waiver, regression tests, or re-seal obligations remain open.
- Every state mutation emits a ledger/event record and a trace link.
- Prompt/response content never appears outside `ModelGw`, including in `T0a`, span attributes, events, exceptions, or replay views.

---

## Documents in this review

| File | Contents |
|---|---|
| [`README.md`](./README.md) | Verdict, strengths, findings register, priority order, and reasoning approach (this file) |
| [`findings.md`](./findings.md) | Full findings register: severity, affected nodes/edges, reasoning and impact, recommended fix, and acceptance criteria for each finding |
| [`RIMORA-v1.5.mmd`](./RIMORA-v1.5.mmd) | Proposed RIMORA v1.5 workflow diagram integrating DSF-01 through DSF-20. The file header contains a change map from each finding to the visual fix. Syntax-checked with `@mermaid-js/mermaid-cli` 12.2.0. |

### Notes on `RIMORA-v1.5.mmd`

- It is a **consolidated comparison view** based on the v1.4 diagram. As noted in DSF-19, production documentation should split it into three linked views: Lifecycle & Gates, Platform & Data, and Observability.
- Key control-flow additions: `TestRunner` (sealed-test auto-execution), `TestAmendment` + `ReSealScope` + `SealResume` (sealed contract versioning and resume), `HoldRouter` + `HoldStore` + `HoldRemediate` (origin-aware holds), `AttemptBudget` + `SupervisorReview` (bounded loops and separated escalation), `ReleaseAgg` + `GovLog` (single-writer release and system-of-record ledger), `CmdInbox` + `ChangeRouter` (idempotent ops-to-delivery commands), `ContractDeltaCheck`, `TuningPolicy`, and `SecurityHold`.
- Key boundary additions: `ActionValidator` as sole ingress to `McpGw`, `DraftQuarantine` + sealed-only `SealIngest`, isolated `OntCandidate` with `GoldenEval`, queued OTLP ingest through the processor chain, and an expanded D8/T0a content policy note.
- Mermaid caveat discovered during validation: a comment line containing only `%%` immediately followed by another comment line breaks the mermaid-cli parser, so this file avoids empty `%%` comment lines.
