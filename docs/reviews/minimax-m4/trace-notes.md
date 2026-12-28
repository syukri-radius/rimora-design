# Trace Notes — RIMORA v1.4 Review (MiniMax M4)

Reviewer reasoning behind the findings in [`findings.md`](./findings.md). This document records *how* the findings were derived, including the checks that came back clean, so the review can be audited or re-run against a future version.

---

## Severity rubric

| Severity | Meaning |
|---|---|
| 🔴 Blocking | A reachable path violates a stated invariant of the design (an approval can be skipped, a seal can be violated, a privacy guarantee is structurally false), or the primary lifecycle of a workflow cannot complete. Fix before implementation. |
| 🟠 Significant | The design's stated control is declared but not enforced, or a required capability is missing from the topology. The system will run, but the control will not hold under adversarial or concurrent conditions. |
| 🟡 Minor | Ambiguity, hygiene, ownership, or naming. Costs time and causes misimplementation, but does not break an invariant. |

Two heuristics were applied throughout:

1. **Reachability over intent.** A control that exists as a node but has no path that can enforce it counts as absent (MM-03, MM-09, MM-12).
2. **Cross-boundary first.** Every edge that crosses a swimlane, a workflow, or a plane boundary was traced in both directions, because that is where this design's defects cluster.

---

## Walkthrough 1 — Happy path (delivery)

`PH01_Intake → PH02_Charter → Sup1 → Gate1_HITL → Gate1_Norm → Gate1_Eval → DocSeal1 → PH03_In → PH03_Lead → {TddSpec, OntBind, ArchRev, SecThreat, CompRev} → PH03_Agg → Sup2 → Gate2_HITL → Gate2_Norm → Gate2_Eval → DocSeal2 → PH04_In → RedGate → RepoExp → Coder → TamperGuard → SecVerify → ReflectEval → CmdPolicy → ExecSandbox → DocSealShell → QaLead → {FuncQA, NonFuncQA} → QaPolicy → QaEval → Sup3 → Gate3_HITL → Gate3_Norm → Gate3_Eval → DocSeal3 → OpsIn`

**Observations:**

- The spine is coherent: seal → build → verify → seal → release. Gate ordering is correct and there is no shortcut from intake to coding. ✔
- `PH03_Agg` is a five-way fan-in with no barrier, timeout, or dissent rule. A blocking security review has no representation — it can only be averaged into an aggregate. (Covered by prior reviews; noted here as a confirmed gap, not re-filed.)
- `SecVerify` and `ExecSandbox` both produce a green. Which one seals is unstated → **MM-11**.
- The shell gate sits *after* green, so the authoritative sandbox run happens after an unsandboxed verifier has already declared success → **MM-11**.
- No deployment step exists between `DocSeal3` and `OpsIn` → **MM-06**.

## Walkthrough 2 — Failure, retry, and tamper

`ReflectEval --"Fail"--> CodeBreaker → {1-2: Coder, 3: SupShell, 4+: EscHold}`; `TamperGuard --"Tamper"--> MutationPolicy --"Denied"--> CodeBreaker`

**Observations:**

- Every retry loop has a breaker, and every breaker has a hold escalation. ✔
- `SupShell` receives both `CodeBreaker --"3: Sup"` and `CmdPolicy --"Needs Approval"`. Escalation and authorisation are conflated, and a routine build failure therefore stalls on a human interrupt → **MM-14**.
- Tampering increments a coding counter and returns control to the same `Coder`. No evidence record, no seal invalidation, no first-occurrence escalation, and no legitimate path for an approved contract change → **MM-14**.
- Breaker counters have no scope or reset, and live in `T0b` shared by both workflows → **MM-14**.
- `RedGate --"Missing / False Green"--> DefectClassify` has no matching category (`DefectClassify` offers `code | ontology | design | contract`), and the only plausible exit (`contract`) routes to a human interrupt for a routine harness problem. Confirmed gap (also reported by prior reviews).

## Walkthrough 3 — Defect routing

`QaEval → {Harness/Flake → QaBreaker, Ontology Defect → DefectClassify, Code/SLA/Design → DefectClassify, PASS → Sup3}`; `DefectClassify → {code → DefectBreaker, ontology → OntologyEvo, design → PH03_Lead, contract → Gate2_HITL}`

**Observations:**

- `DefectBreaker --"1-2 (Pin Failing Test)"--> PH04_In` requires adding a test to a read-only sealed suite → **MM-04**.
- `QaLead`'s flake quarantine changes the effective verification set without changing the sealed hash, so `Gate3_Norm`'s parity check is undefined. Confirmed gap (prior reviews).
- `QaEval` pre-labels and `DefectClassify` re-classifies, with no precedence rule. Confirmed gap (prior reviews).
- A `design` defect from Gate 3 re-enters `PH03_Lead` and traverses the full pipeline back to Gate 3 with no scoped re-entry and no revision breaker. Confirmed gap (prior reviews).

## Walkthrough 4 — Ops workflow and cross-workflow coupling

`DocSeal3 ==> OpsIn → LiveOps → Monitor → EventClass → {Outage/Sec → IncDetect, Emergency → EmergGate, Tuning → TuningBreaker, CR/Closure → SupChange}`

**Observations:**

- Ops holds (`TuningBreaker 4+`, `EmergEval HOLD`, `CR_HoldOut`) terminate in the delivery `HoldRisk`, whose exits are all delivery gates or cancellation. No ops-local recovery → **MM-05**.
- Hotfix and low-risk CR re-enter `PH04_In`, traverse the full delivery tail, and hit `DocSeal3 ==> OpsIn` — spawning a second concurrent ops workflow for a release that already has one → **MM-05**.
- `ExecRollback` writes no ledger or seal record and does not supersede the rolled-back release → **MM-06**.
- `EmergNorm` sets `seal_status = WAIVED` with no scope and no `WAIVED → RESEALED` transition anywhere → **MM-04**, **MM-12**.
- `PIR` is labelled mandatory, but `ChangeEval --"APPROVE Closure"--> DocSealOps --> PH08` never checks the queue → **MM-12**.
- **Ops agents are absent from the `ModelGw` fan-in.** `LiveOps`, `Monitor`, `EventClass`, `OntologyEvo`, `EvalFeed` make or may make model calls with no redaction, no cost attribution, and no D8 coverage → **MM-01**.

## Walkthrough 5 — Seal and hash lifecycle

`DocSeal* → T0b (seal hash)` and `DocSeal* ==> SealIngest → {T1, T2, T3, T4}`; `HoldRemediate ==>|"STALE hash check"| SealIngest`

**Observations:**

- `DocSeal2` locks `test_suite_sha256` + `ont_v`; `Gate3_Norm` checks hash match and ont parity. The intent is right. ✔
- No `ont_v` is pinned at `PH04_In`, while `Monitor → OntologyEvo → Gate2` can advance the registry concurrently → **MM-07**.
- Three re-entry edges require test additions against a sealed, read-only suite → **MM-04**.
- `seal_status` has no state machine: `SEALED` and `WAIVED` appear, `STALE` is only implied by a `HoldRemediate` edge label, `RESEALED` does not exist → **MM-04**, **MM-12**.
- No idempotency key or supersede semantics on seal emission; no transaction boundary across `SealIngest`'s four tier writes → **MM-21**.
- `SealIngest` is simultaneously the RAG write path and the seal invalidator, so a RAG indexing failure and a governance state change fail together. Confirmed gap (prior reviews).

## Walkthrough 6 — Ontology and RAG planes

`OntBind -.-> OntRegistry`; `CtxBroker <--> SliceCompiler <--> OntRegistry`; `CtxBroker → {GraphQuery → T3, HybridRerank → T2}`; `T4 -.-> HybridRerank`; `SealIngest → {T1, T2, T3, T4}`

**Observations:**

- `OntologyEvo → Gate2_HITL` couples a long-running ops loop to a delivery gate; when no delivery thread is active there is no Gate 2 to interrupt. Confirmed gap (prior reviews).
- `OntBreaker` counts proposals, not accepted deltas, and loops back into `OntologyEvo` with no eval set or candidate isolation. Confirmed gap (prior reviews).
- `CtxBroker`'s classifier lists `ontology` and `both`; neither is wired, and there is no fusion node → **MM-10**.
- `CtxBroker <--> SliceCompiler <--> OntRegistry` are bidirectional, implying writes to the canonical registry outside the `OntologyEvo → Gate2` path → **MM-10**.
- Nothing ingests repository code or ADRs into `T2`; `SealIngest` is the only writer and handles seals, drafts, waivers, and PIR links → **MM-08**.
- `T4 -.->|"cold fallback"| HybridRerank` returns tombstoned and superseded content into live retrieval with no seal-status filter; `PH03_Agg -.->|"Draft tags"| SealIngest` also indexes unsealed drafts → **MM-08**.
- `T1` is a per-thread working set evicted "on thread end", but the ops thread is long-running and `SealIngest → T1` writes into it from other threads. Confirmed gap (prior reviews).
- `T3` and `T4` show no tenant scoping, while `T2` does; recursive CTEs over `T3` need a tenant predicate at every level. Confirmed gap (prior reviews).

## Walkthrough 7 — Observability plane (D1–D8)

`agents -.-> ModelGw → OtelSdk → GenAiProc → CostProc → SqliteSpanStore → {TraceAdapter, CostDash, EvalFeed}`; `BffOtlpRoute → SqliteSpanStore`

**Observations:**

- The processor chain order is sensible, and the D8 attribute list is metadata-only by construction. ✔
- The D8 guarantee is void for the ops plane, which is not wired to `ModelGw` at all → **MM-01**.
- `BffOtlpRoute` has no producers and no authn; if agents run out-of-process they cannot use the BFF SDK provider, so this route is load-bearing but empty → **MM-17**.
- `T0a` has zero edges, so no node/attempt/interrupt/checkpoint spans exist, and no correlation convention links traces to approvals or seals → **MM-18**.
- `EvalFeed`'s five outbound edges reach `PolicyEng`, `OntologyEvo`, and three breakers with no gate, contradicting its own "human-approved" label → **MM-09**. Its "Replay" name also conflicts with D8 → **MM-09**.
- `GenAiProc` dual-writes OpenInference and GenAI conventions with no dedupe key, risking token double-count in `CostProc`. Confirmed gap (prior reviews).
- The pricing table, build signing keys, and span retention are unowned → **MM-20**.

## Walkthrough 8 — Governance and hold recovery

`Gate*_HITL → Gate*_Norm → Gate*_Eval → {APPROVE, REVISE, HOLD, REJECT}`; `HoldRisk → HoldRemediate → {Gate2_HITL, OntologyEvo, Gate3_HITL}`

**Observations:**

- `Gate1_Eval --HOLD--> HoldRisk --> HoldRemediate --"Re-Eval"--> Gate3_HITL` reaches the release gate from an unapproved charter, and `HoldRemediate` has no Gate 1 exit → **MM-02**.
- Every ledger edge is inbound; no node verifies a signed, role-authorized, hash-bound entry before routing → **MM-03**.
- `Gate2_Eval --"HOLD / REJECT"--> HoldRisk` conflates hold with rejection, and `Gate1_Eval --REJECT--> ClosedCancelled` bypasses `PH08_Closure`, so cancelled work is never archived. Confirmed gap (prior reviews).
- No node maps roles to gates or forbids self-approval → **MM-13**.
- Holds have no owner, SLA, or expiry, and nothing in `T0b` tracks hold age. Confirmed gap (prior reviews).
- No runtime budget stop exists; `ModelGw` measures cost but cannot halt a runaway node → **MM-13**.
- HITL re-entry semantics (`resume(checkpoint_id)` vs. new thread) are unspecified on every re-entry edge. Confirmed gap (prior reviews).

---

## Cross-cutting checks applied

| Check | Result |
|---|---|
| Can any path reach PH04 without a Gate 2 seal? | Only via the three re-entry edges, all of which bypass the seal contract → MM-04 |
| Can any path reach a sealed release without Gate 1 and Gate 2 approval? | Yes, via `HoldRemediate --"Re-Eval"--> Gate3_HITL` → MM-02 |
| Does any node verify an approval before acting on it? | No — ledger is write-only → MM-03 |
| Does every retry loop have a breaker? | Yes, except the Gate 1/Gate 2 REVISE loops and node-level infrastructure retries → MM-14, MM-19 |
| Is every breaker counter scoped and resettable? | No → MM-14 |
| Is the sealed artifact set immutable for the duration of a build? | No — three re-entry edges require test additions → MM-04 |
| Is the ontology version stable for the duration of a build? | No — not pinned, and ops can advance it → MM-07 |
| Is there exactly one execution chokepoint? | No — `ActionValidator` and `CmdPolicy`/`ExecSandbox`, plus direct `McpGw` edges → MM-15 |
| Is there exactly one authoritative test runner? | No — `SecVerify` and `ExecSandbox` → MM-11 |
| Does every model call transit the gateway? | No — the entire ops plane and the ontology loop bypass it → MM-01 |
| Is every declared "mandatory" or "human-approved" control enforced by a node? | No — PIR backfill (MM-12), `EvalFeed` proposals (MM-09), charter test budget (MM-13) |
| Does the retrieval read path filter by seal status? | No — drafts are indexed and tombstones are reachable via cold fallback → MM-08 |
| Is every store's writer identified? | `T2` has one writer (`SealIngest`) but no code/ADR ingestion; `T4` mixes archive with tombstones → MM-08 |
| Does every external endpoint have authn? | `BffOtlpRoute` does not → MM-17 |
| Does every state mutation have an audit record? | `ExecRollback` does not → MM-06 |
| Are cross-workflow edges idempotent? | `DocSeal3 ==> OpsIn` is not → MM-05 |
| Is there a defined failure path for a node exception? | No → MM-19 |

---

## Verified as sound

Recorded so a future reviewer does not re-derive them:

- **Gate ordering.** No path reaches coding without `DocSeal2`, and no path reaches a release seal without `Gate3_HITL` — except the MM-02 bypass.
- **Ledger schema.** `gate_id, thread_id, checkpoint_id, approver, role, decision, artifact_hashes, ont_version, sig` is the right field set; only the read path is missing.
- **Breaker coverage.** Six breakers cover the coding, QA, defect, CR, tuning, and ontology-drift loops, each with a hold escalation.
- **RAG write path.** Single-writer (`SealIngest`) with explicit supersede/tombstone semantics and a bulk shadow-db swap — the read path is the weak half, not the write path.
- **Rollback target.** `ExecRollback` restores both the sealed release and the prior ontology snapshot, which is the correct pairing; the missing piece is the record, not the mechanism.
- **D8 attribute set.** Usage, model, cost, prompt/response hashes, ontology version, and tenant/workflow/agent/phase IDs — no content, no PII, no IP. The set is right; the coverage is not (MM-01).
- **OTel processor order.** `OtelSdk → GenAiProc → CostProc → SqliteSpanStore` is a sensible pipeline, and append-only triggers on the span table are the right instinct.
- **Ontology evolution is human-gated** at `Gate2_HITL` rather than self-applying — the correct default, even though the coupling to a delivery gate is awkward.

---

## Relationship to other reviews in this repo

Eight prior reviews of v1.4 exist under `docs/reviews/`. This review was traced independently and the findings were written before those documents were read; the overlap table in [`README.md`](./README.md) reports which findings were independently reproduced and which appear to be new (MM-01, MM-08, MM-09, MM-10, MM-12, and the separation-of-duties half of MM-13).

Where a defect was already reported elsewhere, this document records it as a *confirmed* gap in the walkthroughs rather than re-filing it as a new finding, so the finding count reflects contribution rather than volume.
