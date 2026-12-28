# Rimora v1.4 Multi-Agent Workflow Review

**Reviewer:** nemotron-35-super-vl-free  
**Target:** `RIMORA-v1.4-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF`  
**Status:** Design review (pre-implementation)  
**Date:** 2026-12-27

## Executive Summary

Rimora v1.4 is an ambitious, enterprise-grade multi-agent software delivery lifecycle. It combines LangGraph-style stateful orchestration, OpenTelemetry-native observability in a Next.js BFF, a self-evolving ontology plane, tiered RAG/memory storage, and strict TDD-enforced delivery gates.

The design is strongest on **governance, auditability, and TDD enforcement**. The three hard gates with HITL interrupts, sealed test SHA-256, tamper guards, and breaker patterns show serious thought about preventing agent drift and maintaining compliance.

The primary risks are **operational complexity, undefined state schemas, ambiguous breaker scoping, a missing normal closure path, and no agent error/timeout handling**. These should be resolved before implementation begins.

---

## Strengths

| Area | Observation |
|------|-------------|
| **Governance gates** | Three formal gates (Feasibility/Investment, Design/Test Contract, Release/Cutover), each with `interrupt()` HITL and records to `ApprovalLedger`. Clean separation of decision vs execution. |
| **TDD enforcement** | `RedGate` red-baseline verification, `TamperGuard` test/ontology hash integrity, sealed `test_suite_sha256` at Gate 2, and the mutation/shell policy split. Genuinely rigorous. |
| **Delivery vs Ops separation** | S1–S4 (project delivery) is cleanly separated from S5 (live ops / change), with `DocSeal3` as the hand-off point. |
| **Ontology + RAG backbone** | Ontology Plane (registry, action validator, slice compiler, evolution loop) plus tiered memory (T0a–T4) and RAG plane with GraphRAG lineage (Req → Test → Commit → Ont → PIR). |
| **Observability** | OTel-native BFF with Model Gateway, local SLM PII redaction, surrogate token vault, cost attribution, and a replay/eval feed. The "no PII/IP in spans" rule (D8) is well-placed. |
| **Breaker pattern** | 1-2 retry → 3 supervisor → 4+ hold across Code, QA, Defect, CR, Tuning, and Ontology breakers. Prevents infinite agent loops. |
| **Audit trail** | `ApprovalLedger` captures gate_id, thread_id, checkpoint_id, approver, role, decision, artifact_hashes, ont_version, signature. |

---

## Critical Review Points

### 1. Missing normal closure path (High)
`PH08_Closure` → `ClosedDone` is only reachable via `ChangeEval` → `APPROVE Closure`. A project that ships successfully and never needs a change request has no path to closure.

**Recommendation:** Add `DocSeal3` → `PH08_Closure` for normal project completion, separate from the change/CR path.

### 2. Breaker counter scope ambiguous (High)
All breakers (`CodeBreaker`, `QaBreaker`, `DefectBreaker`, `CRBreaker`, `TuningBreaker`, `OntBreaker`) increment counters into `T0b` (Governance State). It is unclear whether counters are per-thread/workflow instance or global. Global counters would let one agent's failures throttle unrelated work.

**Recommendation:** Scope counters by `thread_id` + `gate_id` (or `phase_id`) in `T0b`.

### 3. `TamperGuard` → `MutationPolicy` → `CodeBreaker` semantics unclear (Medium)
If `TamperGuard` detects test/ontology tamper, it routes to `MutationPolicy` → `CodeBreaker`. It is not defined whether:
- Tamper increments the breaker counter
- Tamper is an automatic hold/escalation (hard stop) vs. retryable
- There is an override path

**Recommendation:** Define tamper as a distinct violation class with explicit handling (e.g., automatic `HoldRisk` escalation with audit record).

### 4. `CodeBreaker` "3: Sup" routes to `SupShell` (Medium)
`CodeBreaker` escalates code-quality/test failures to `SupShell` ("Supervisor: Build/Shell Policy"). Shell/build policy is not the right supervisor for code-quality failures.

**Recommendation:** Route code-quality escalations to a code/quality supervisor (e.g., `Sup2` or `Sup3`). Keep `SupShell` strictly for shell/command approvals.

### 5. Emergency waiver abuse risk (Medium)
`EmergNorm` fast-tracks with `seal_status = WAIVED`. Without limits (max waivers per release, mandatory PIR, retroactive Gate review), this becomes a backdoor around Gates 2 and 3.

**Recommendation:** Add a waiver budget breaker and require `PIR` + post-hoc Gate review for every waived seal.

### 6. S5 topology undefined (Medium)
S5 is labeled a "SEPARATE LONG-RUNNING WORKFLOW" but is triggered inline from `DocSeal3`. It is unclear whether S5 is:
- A separate LangGraph instance/graph
- A separate thread in the same graph
- A different service entirely

State sharing (`T0b`, `ApprovalLedger`) across the boundary needs clarification.

**Recommendation:** Define S5 as either a distinct LangGraph graph with cross-thread state references, or a subgraph invoked from the main graph.

### 7. No agent error / timeout handling (Medium)
Nodes like `RepoExp`, `Coder`, `ExecSandbox`, `IncTriage` assume success. There are no paths for agent timeout, tool failure, sandbox escape, or LLM unavailability.

**Recommendation:** Add error/retry nodes or an exception supervisor that routes failures to `HoldRisk` or a human triage queue.

### 8. Mode-specific flows not differentiated (Medium)
`PH01_Intake` accepts `NEW | ENHANCEMENT | BUG_FIX`, but the diagram shows one uniform path. A `BUG_FIX` likely should skip Gate 1 (feasibility/investment) or fast-track through Gate 2.

**Recommendation:** Add mode-based routing at `Gate1_Eval` or `PH02_Charter`.

### 9. Ontology evolution loop risk (Medium)
`OntologyEvo` → `Gate2_HITL` ("candidate eval") means every ontology candidate must pass the design gate. Continuous ontology evolution during design could create an infinite loop between `PH03`, `OntologyEvo`, and `Gate2`.

**Recommendation:** Add a max-iteration cap or a separate fast-track path for non-breaking ontology deltas.

### 10. Human bottleneck — six HITL interrupt points (Medium)
Gates 1, 2, 3, ShellGate, EmergGate, and ChangeGate all use `interrupt()`. Without SLA-based auto-escalation or time-based auto-approval, throughput will stall.

**Recommendation:** Add HITL SLA/timeout escalation to `SupSvc` or a dedicated gate-service.

### 11. Undefined state schemas (Medium)
`Gate1State`, `Gate2State`, `Gate3State`, `T0b`, and `ApprovalLedger` entries are referenced but not schema-defined. Formal types are needed before implementation.

**Recommendation:** Define state contracts (e.g., Pydantic/Zod or Rust structs) for each gate state and ledger entry.

### 12. `PH05` QA join logic implicit (Low)
`QaLead` fans out to `FuncQA` and `NonFuncQA`, both write to `QaPolicy`, but the diagram does not show whether `QaPolicy` waits for both or proceeds on first completion.

**Recommendation:** Add a join/barrier node or clarify fan-in semantics.

### 13. `RedGate` "False Green" routing semantically off (Low)
A false green test result is a test-integrity issue, not a code/ontology/design/contract defect. Routing it to `DefectClassifier` is incorrect.

**Recommendation:** Route "Missing / False Green" to a dedicated integrity violation path (e.g., `CodeBreaker` counter or direct `HoldRisk`).

---

## Recommended Implementation Sequence

1. **Define state schemas** for `Gate1State`–`Gate3State`, `T0b`, and `ApprovalLedger`.
2. **Add missing closure path** (`DocSeal3` → `PH08`).
3. **Clarify breaker scoping** (per `thread_id` + `gate_id`).
4. **Decide S5 topology** (same LangGraph thread vs. separate graph/instance).
5. **Add error/timeout handling** and HITL SLA escalation.
6. **Formalize `BUG_FIX` vs. `NEW` vs. `ENHANCEMENT` routing shortcuts.**
7. **Document the Coder action path**: typed actions → `ActionValidator` → `PolicyEng` → `McpGw`.
8. **Prototype one gate end-to-end** (e.g., Gate 2 Design/Test Contract) before building all five swimlanes.

---

## Technology Mapping Notes

| Component | Suggested Implementation |
|-----------|-------------------------|
| LangGraph state graphs | Python (LangGraph + LangChain) for agent orchestration; Rust (Rig) for performance-critical agents |
| Next.js BFF | App Router, Route Handlers for API gates, Server Actions for HITL approvals, OTel SDK instrumentation |
| Policy-as-Code | SQLite POC → PostgreSQL + RLS production; OPA or Rego for `Authorizer.can()` |
| Ontology Plane | Rust (Rig or Loco) for typed action validation and slice compilation |
| RAG / Vector | sqlite-vec (T2), hybrid BM25 + RRF reranking |
| OTel | OpenTelemetry SDK in Next.js BFF, SqliteSpanStore, GenAI semconv + `rimora.*` / `ont.*` attributes |
| ApprovalLedger | Append-only ledger table with cryptographic signatures |

---

## Open Questions for the Team

1. Is S5 (Live Ops) a separate LangGraph deployment or a subgraph of the main delivery graph?
2. Are breaker counters global or per `thread_id`/`gate_id`?
3. What is the SLA for HITL gate responses before auto-escalation?
4. Does `BUG_FIX` intake skip Gate 1?
5. What is the maximum number of ontology evolution iterations before forced hold?
6. Which Rust framework (Loco vs Rig) owns which backbone services?
