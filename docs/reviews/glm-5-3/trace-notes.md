# Trace Notes & Reasoning — RIMORA v1.4 Review (GLM-5.3)

This documents *how* the findings in [`findings.md`](./findings.md) were derived: the severity rubric, the flow-by-flow walkthrough of the diagram, and the cross-cutting checks applied at the end. The purpose is reviewability — a reader should be able to verify each finding against the original Mermaid source without trusting my conclusions.

## Severity rubric

| Severity | Definition |
|---|---|
| 🔴 Critical | The state machine, as drawn, produces an incorrect or undefined outcome on a path a normal run can reach. No additional assumptions needed. |
| 🟠 Moderate | Behavior is defined but wrong/unsafe under realistic conditions, or a governance mechanism exists elsewhere in the design and is conspicuously absent here. |
| 🟡 Minor | Dangling/missing wiring, ambiguity resolvable by one annotation, naming/readability, or a POC-vs-prod scale concern. |

Rule of thumb applied throughout: **a missing edge to a governance record is Moderate if the event is a deviation (waiver, rollback, revision) and Minor if the event is routine.**

## Walkthrough 1 — Happy path (delivery)

Traced: `PH01_Intake → PH02_Charter → Sup1 → Gate1_HITL → (APPROVE) DocSeal1 → PH03_In → PH03_Lead → {5 reviewers} → PH03_Agg → Sup2 → Gate2_HITL → (APPROVE) DocSeal2 → PH04_In → RedGate → RepoExp → Coder → TamperGuard → SecVerify → ReflectEval → CmdPolicy → ExecSandbox → DocSealShell → QaLead → {FuncQA, NonFuncQA} → QaPolicy → QaEval → (PASS) Sup3 → Gate3_HITL → (APPROVE) DocSeal3 → OpsIn`.

Observations from this pass:

- The happy path is **clean and fully gated**: every phase transition crosses either a seal or a HITL gate. This is the design's core strength — no finding disputes it.
- **PH03 fan-in has no join policy** → GLM-10.
- **The happy path itself never reaches PH08**: closure requires going through the ops workflow (`ChangeEval APPROVE Closure → DocSealOps → PH08_Closure`). That's intentional (ops-owned closure), but it means non-ops exits (REJECT/CANCEL) skip archiving → GLM-16.
- `RedGate`'s "Waived" branch silently enters the main loop → GLM-06.

## Walkthrough 2 — Failure & retry loops

Enumerated every cycle in the graph and checked each for a breaker:

| Cycle | Breaker? | Escalation |
|---|---|---|
| `Coder ⇄ ReflectEval/CodeBreaker` | ✅ CodeBreaker (1-2 → Coder, 3 → Sup, 4+ → Hold) | yes |
| `QaLead ⇄ QaBreaker` | ✅ QaBreaker (1-2 / 3+) | yes |
| `DefectClassify ⇄ DefectBreaker` | ✅ DefectBreaker (1-2 / 3+) | yes |
| `TuningBreaker ⇄ LiveOps` | ✅ TuningBreaker (1-2 / 3 / 4+) | yes |
| `OntologyEvo ⇄ OntBreaker` | ✅ OntBreaker (1-2 / 3+) | yes |
| `ShellGate REVISE → Coder` | — (human decision, single hop back) | n/a |
| **`Gate1 REVISE → PH02_Charter`** | ❌ none | none |
| **`Gate2 REVISE → PH03_Lead`** | ❌ none | none |

The two unguarded cycles are human/agent revision loops with real token cost and no budget enforcement node anywhere (the "Test Budget" from PH02 is set but never read) → GLM-07, GLM-27.

Also from this pass: the breaker→T0b edges all *write* counters, but no edge ever resets them, and no node defines the counting scope → GLM-09.

## Walkthrough 3 — Defect routing (S3 ⇄ everything)

Traced every edge into and out of `DefectClassify`:

- Inbound: `RedGate (Missing/False Green)`, `QaEval (Ontology Defect)`, `QaEval (Code/SLA/Design Defect)`, `Gate3_Eval (REVISE/Defects)`.
- Outbound: `code → DefectBreaker → PH04_In`, `ontology → OntologyEvo`, `design → PH03_Lead`, `contract → Gate2_HITL`, `3+ → HoldRisk`.

Observations:

- QaEval pre-classifies and DefectClassify re-classifies — two labels for the same defect with no precedence rule → GLM-11.
- `DefectBreaker "1-2 (Pin Failing Test)" → PH04_In`: pinning a failing test is a **test-suite edit**, but PH04 mounts tests read-only and TamperGuard/MutationPolicy deny exactly that → GLM-03.
- `contract → Gate2_HITL` re-enters a HITL gate mid-flow; the ledger schema has both `thread_id` and `checkpoint_id` but the diagram never picks a re-entry model → GLM-13.

## Walkthrough 4 — Ops workflow (S5) and cross-workflow coupling

Traced: `OpsIn → LiveOps → Monitor → EventClass` and all five EventClass exits, then each to termination:

1. **Outage/Sec** → `IncDetect → IncTriage → RollbackEval → {ExecRollback → PIR, EmergGate}`.
2. **Emergency** → `EmergGate → EmergNorm → EmergEval → {HotfixOut → PH04_In, HOLD → HoldRisk}`.
3. **Tuning** → `TuningBreaker → {LiveOps, SupChange, HoldRisk}`.
4. **CR/Closure** → `SupChange → ChangeGate → ChangeEval → {CR_LowOut → PH04_In, CR_HighOut → PH02_Charter, DEFER → LiveOps, HOLD → CR_HoldOut → HoldRisk, APPROVE Closure → DocSealOps → PH08 → ClosedDone}`.

This is where the critical findings cluster, and the reasoning is worth spelling out:

- **GLM-01**: exits 1 (hotfix) and 4 (low-risk CR) re-enter PH04, and the *only* way out of PH04 is through the full pipeline to `DocSeal3`, whose edge to `OpsIn` is unconditional. Therefore any hotfix/CR spawns a second concurrent ops workflow while the first is still live. The design clearly *intends* S5 to be a single long-running workflow ("SEPARATE LONG-RUNNING WORKFLOW" in the title), so this is a contradiction between intent and topology.
- **GLM-02**: every hold-producing node in S5 (`TuningBreaker 4+`, `EmergEval HOLD`, `CR_HoldOut`) routes to the shared `HoldRisk`, whose exits are exclusively S1–S3 gates. So the ops workflow can *enter* the shared hold state but can never *leave it back into ops*. The shared-sink pattern is fine for delivery (all delivery holds legitimately re-enter delivery gates); it breaks for ops.
- **GLM-04**: while ops runs, `Monitor` and `PIR` feed `OntologyEvo`, whose candidates go to `Gate2` — meaning the ontology registry can advance *while a delivery instance is mid-flight against the previously sealed `ont_v`*. The rollback path's explicit use of a "Prior Ont Snapshot" (T4) proves the design values version pinning — it just never pins in-flight reads.
- `HotfixOut -.->|"Verify Telemetry"| PIR` is a nice touch (hotfixes must be telemetry-verified), and `PIR → Backfill CR → SupChange` closes the governance loop — these are strengths.

## Walkthrough 5 — Seal & hash lifecycle

Collected every producer/consumer of seals and hashes:

- **Producers**: `DocSeal1/2/3/Shell/Ops` (→ T0b seal hash, → SealIngest), `EmergNorm` (waiver record → SealIngest), `PIR` (backfill test link → SealIngest), `HoldRemediate` (STALE hash check → SealIngest).
- **Consumers**: `Gate2_Norm` (Validate SHA + Ont), `TamperGuard` (hash unchanged), `Gate3_Norm` (hash match + ont parity), `HoldRemediate` (STALE check), `ExecRollback` (prior snapshot from T4).

Reasoning applied: for every artifact mutation, is there a defined hash-preserving or hash-transitioning path?

| Mutation | Defined path? | Finding |
|---|---|---|
| Hotfix adds repro test | ❌ (read-only mount + tamper guard) | GLM-03 |
| Defect retry pins failing test | ❌ (same) | GLM-03 |
| QA quarantines a flake | ❌ (parity check vs. altered effective suite) | GLM-05 |
| Ontology advances mid-build | ❌ (no in-flight pin) | GLM-04 |
| Ontology-only approved delta | ⚠️ (re-enters full delivery: PH04) | GLM-08 |
| Rollback to prior snapshot | ✅ (T4 snapshot) | — |
| Emergency waiver | ⚠️ (record exists; scope undefined) | GLM-03 |
| Red-baseline waiver | ❌ (no record at all) | GLM-06 |

Conclusion: a single written seal lifecycle state machine (`SEALED → STALE → RESEALED / WAIVED`) with pinned `ont_version` and quarantine metadata would resolve GLM-03/04/05/06 coherently — hence it's priority 2 in the README, ahead of individual edge fixes.

## Walkthrough 6 — Backbone planes (Ontology, RAG, Memory)

- **Ontology plane**: `ActionValidator → PolicyEng` (RBAC check) and `ActionValidator → McpGw` (allowed) is a clean authz chain. `CtxBroker <--> SliceCompiler <--> OntRegistry` gives scoped, role-aware reads. The evolution loop (`Observe → Propose → Parent-vs-Candidate Eval → Gate2 approval`) is human-gated — good. Gaps: no golden-query suite mentioned for candidate eval (noted by other reviewers as well; I kept this out of findings since it's a spec-level nicety, but it would strengthen Gate-2 candidate evaluation), and `OntBreaker → T0b` shares the undefined counter semantics (GLM-09).
- **RAG read path**: `CtxBroker` classifier (lineage | semantic | ontology | both) → `GraphQuery` (recursive CTEs over T3) or `HybridRerank` (BM25 + sqlite-vec + RRF). Cycle safety on the CTEs → GLM-21. `T4 -.-> HybridRerank` cold fallback is fine.
- **RAG write path**: `SealIngest` fans out to T1–T4 with supersede/tombstone and shadow-db swap — solid invalidation design. Cross-store consistency between the four fan-out writes is unspecified, but the shadow-swap on bulk suggests awareness; I rated this below finding threshold compared to the top issues.
- **Memory tiers**: T0a unwired (GLM-15), T1 eviction never fires for ops threads (GLM-20).

## Walkthrough 7 — Observability plane (D1–D8)

- `ModelGw` (PII redaction → token accounting → cost attribution) → `OtelSdk` → `GenAiProc` → `CostProc` → `SqliteSpanStore` → {`TraceAdapter`, `CostDash`, `EvalFeed`} is a coherent, privacy-preserving pipeline.
- Checks applied:
  - Can content leak? Only `rimora.prompt_hash`/`response_hash` cross the boundary — but redaction-then-hash vs. hash-then-redaction is unstated → GLM-23.
  - Can cost double-count? Dual semconv write (OpenInference + GenAI) both carry `usage.*` into CostProc → GLM-22.
  - Is every sink fed? `BffOtlpRoute` has no producers → GLM-14.
  - Does anything consume the observability output *in the loop*? `EvalFeed` proposes changes (policy, ont, breaker thresholds, budgets) — all routed to human-approval-requiring nodes, which is correct. But nothing acts *at runtime* on spend → GLM-27; and "Replay" overpromises under D8 → GLM-12.

## Cross-cutting checks (applied to all planes)

1. **Every sink has a producer?** Caught GLM-14, GLM-15.
2. **Every hold has a same-workflow exit?** Caught GLM-02.
3. **Every loop has a breaker with defined reset?** Caught GLM-07, GLM-09.
4. **Every deviation has a ledger record?** Caught GLM-06, GLM-17.
5. **Every re-entry into a gate defines resume-vs-new-thread?** Caught GLM-13.
6. **Every artifact mutation has a hash-transition path?** Caught GLM-03, GLM-05, GLM-04, GLM-08.
7. **Concurrent workflows can't duplicate each other?** Caught GLM-01.
8. **IDs/labels consistent with structure?** Caught GLM-19, GLM-11.

## Relationship to other reviews in this repo

This review was produced independently (the other folders under `docs/reviews/` were not read for findings, only to learn the folder conventions). Where the same issues surfaced independently — ops re-entry, hold routing, hotfix-vs-seal, ontology pinning, flake quarantine — that convergence is itself signal: these are the highest-confidence problems in v1.4 and should anchor the v1.5 change list. Findings unique to this review (or notably emphasized here): the unguarded gate REVISE loops with unenforced test budget (GLM-07), the double-classification redundancy (GLM-11), prompt-hash redaction ordering (GLM-23), and the GenAI dual-write cost double-count (GLM-22).
