# RIMORA v1.4 Multi-Agent Workflow — Architectural Review

| Field | Details |
| :--- | :--- |
| **Reviewer** | Gemini 4 Argon (`opencode-go/gemini-4-argon`) |
| **Date** | 2026-12-27 |
| **Artifact Reviewed** | `RIMORA-v1.4-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF` (Mermaid `flowchart TD`, ~105 nodes / ~170 edges) |
| **Review Scope** | LangGraph state-machine topology, cryptographic TDD seal lifecycle, Enterprise Ontology action plane, tiered Hybrid/GraphRAG & SQLite runtime characteristics, OTel BFF observability & D8 privacy boundary, and diagram maintainability |

---

## Executive Assessment

`RIMORA v1.4` is an unusually thoughtful enterprise SDLC and Live-Ops Multi-Agent architecture. It brings together **LangGraph-style stateful orchestration**, **cryptographically sealed TDD contracts**, **Palantir-style Enterprise Ontology (Nouns, Links, Verbs, Typed Actions)**, **Tiered Hybrid + Lineage GraphRAG**, and **Zero-PII OpenTelemetry BFF observability** into a unified governance model.

The foundational thesis—*preventing coding-agent reward hacking by sealing test and ontology hashes upstream (`DocSeal2`) and enforcing read-only mounts, `RedGate`, `TamperGuard`, and `MutationPolicy` downstream*—is sound and production-worthy. However, if compiled directly into a LangGraph `StateGraph`, several **routing mismatches, seal-hash contradictions on hotfix/remediation loops, and SQLite concurrency bottlenecks** will surface at runtime.

### Maturity Scorecard

| Dimension | Score | Primary Action Item for v1.5 |
| :--- | :---: | :--- |
| **TDD Integrity & Anti-Tamper** | **9.5 / 10** | Close the `QaLead` flake-quarantine loophole at `Gate3_Norm` via explicit `T0b` flake waivers (`G4A-10`). |
| **Enterprise Ontology Integration** | **9.0 / 10** | Sequence `OntBind` *before* `TddSpec` and Security/Compliance reviews in `PH03` (`G4A-05`). |
| **Graph Routing & Recovery Loops** | **7.0 / 10** | Fix `CodeBreaker` → `SupShell` misrouting (`G4A-04`), `HoldRemediate`/`DefectClassify` authoring bypasses (`G4A-02`, `G4A-03`), and `Hotfix` seal hash mismatch (`G4A-01`). |
| **Proportional Governance (Cost/Speed)** | **7.5 / 10** | Route `delivery_intent.mode` (`BUG_FIX`) and `HOTFIX` through proportional fast-tracks instead of full PMO/GRC ceremonies (`G4A-09`). |
| **Observability, Privacy & Storage** | **9.0 / 10** | Split SQLite physical DBs (`gov.db`, `rag.db`, `obs.db`) to prevent `SQLITE_BUSY` (`G4A-07`) and add a break-glass redacted vault keyed by `prompt_hash` (`G4A-08`). |

---

## Core Architectural Strengths (Keep in v1.5)

1. **Cryptographic TDD Anti-Reward-Hacking (`DocSeal2` → `RedGate` → `TamperGuard` → `MutationPolicy`)**
   - Locking `test_suite_sha256` and `ont_v` at Gate 2, verifying a Red baseline *before* coding (`RedGate`), and separating `MutationPolicy` (file/AST protection) from `CmdPolicy` (shell execution policy) directly mitigates the #1 failure mode of autonomous coding agents: weakening or deleting tests to turn a suite green.
2. **Execution vs. Governance State Separation (`T0a` vs. `T0b`)**
   - Decoupling LangGraph's execution checkpointer (`T0a`) from Governance State (`T0b`: breaker counters, seal hashes, ontology versions, budget ledgers) ensures that checkpoint rewinds or thread replays cannot accidentally reset circuit breakers or spend caps.
3. **Normalized HITL Resume Pattern (`Supervisor` → `interrupt()` → `Norm + Policy-as-Code` → `Router` → `ApprovalLedger`)**
   - Passing every human `interrupt()` resume payload through a deterministic `Normalize + Policy-as-Code` validation node before routing prevents malformed UI payloads and enforces RBAC post-interrupt.
4. **Decoupled Long-Running Ops Workflow (`S5`)**
   - Separating `PH06/PH07` Live Ops from the delivery DAG (`PH01–PH05`) avoids unbounded LangGraph checkpoint growth on delivery threads.
5. **D8 Zero-Payload Observability Boundary (`ModelGw` + `OtelSdk`)**
   - Keeping raw prompts/responses inside `ModelGw` while emitting content-addressable hashes (`rimora.prompt_hash`, `rimora.response_hash`, `ont.slice_hash`), token usage, and USD cost to OTel spans satisfies strict enterprise IP and PII requirements.

---

## Findings Index

| ID | Category | Severity | Summary |
| :--- | :--- | :---: | :--- |
| **G4A-01** | State Machine / Seals | Critical | Emergency Hotfix & Low-Risk CR (`S5` → `PH04_In`) break `TamperGuard`/`Gate3_Norm` SHA-256 checks and lack a `PH05`/`Gate3` fast-track |
| **G4A-02** | State Machine / Recovery | Critical | `HoldRemediate` lacks `design`/`full` exit paths and routes `tests_only` straight to `Gate2_HITL`, skipping authoring (`TddSpec`/`PH03_Agg`) |
| **G4A-03** | State Machine / Breakers | High | `DefectBreaker` only guards the `code` branch of `DefectClassify`; `design` and `contract` loops are unbounded, and `contract` skips authoring |
| **G4A-04** | State Machine / Routing | Critical | `CodeBreaker` attempt 3 escalates failing/tampered unit tests to `SupShell` → `ShellGate` → `ExecSandbox` |
| **G4A-05** | Agent Coordination | High | `PH03` 5-way parallel fan-out runs `TddSpec`, `OntBind`, and `SecThreat`/`CompRev` blind to each other's schemas |
| **G4A-06** | Workflow Boundaries | Medium | `T0a` has zero graph edges, and `S5` ↔ `S1/S4` cross-workflow transitions mix in-graph edges with inter-graph thread spawns |
| **G4A-07** | Runtime / Storage | High | Single-SQLite write contention (`SQLITE_BUSY`) across `T0a`, `T0b`, `T2/T3` (`SealIngest`), and high-throughput `SqliteSpanStore` |
| **G4A-08** | Observability / Ops | Medium | D8 zero-payload rule blocks root-cause debugging and `EvalFeed` replay unless paired with an RBAC break-glass redacted vault |
| **G4A-09** | Governance Ergonomics | Medium | `delivery_intent.mode` (`NEW \| ENHANCEMENT \| BUG_FIX`) is captured at `PH01` but unused to prune heavy ceremonies downstream |
| **G4A-10** | TDD Integrity | High | `QaLead` "Flake Quarantine" creates an unsealed backdoor unless reconciled with `Gate3_Norm` suite-hash parity |
| **G4A-11** | Diagram Maintainability | Low | ~105 nodes and 18-way `&` backbone edges degrade Mermaid rendering; split into Control-Flow vs. Plane-Interaction views |

---

## Companion Review Documents

- **[`RIMORA-v1.5-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF.mmd`](./RIMORA-v1.5-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF.mmd)** — Full standalone Mermaid workflow diagram (`RIMORA v1.5`), preserving all v1.4 planes (Swimlanes 1–5, Shared Governance/Ontology/RAG Backbone, and OTel-Native BFF Observability) while integrating every v1.5 state-machine, seal, storage, and vault fix.
- **[`findings-and-recommendations.md`](./findings-and-recommendations.md)** — Deep-dive analysis of `G4A-01` through `G4A-11`, quoting exact nodes/edges from the v1.4 flowchart, explaining runtime failure modes, and specifying concrete fixes.
- **[`v1.5-proposed-fixes.md`](./v1.5-proposed-fixes.md)** — Actionable architectural breakdown of the v1.5 structural patches, simplified Control-Plane view, and 4-store SQLite isolation layout.
