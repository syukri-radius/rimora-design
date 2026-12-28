# Trace Notes & Reasoning — RIMORA v1.4 Review (Hy4)

This documents *how* [`review.md`](./review.md) and [`findings.md`](./findings.md) were derived, so a reader can verify each claim against the original Mermaid source without trusting my conclusions. Unlike most folders in `docs/reviews/`, this review includes an explicit **synthesis pass** over the pre-existing reviews — the method and its rationale are described in the last section.

## Method (four passes)

1. **Independent manual trace** of every lifecycle flow and every backbone wiring line, treating the diagram as a state machine (preconditions at entry, evidence produced at exit), before reading any other review.
2. **Mechanical edge parse** with PowerShell: strip edge labels, split on `-->`/`==>`/`-.->`/`<-->`, expand `A & B --> C` fan-ins, then compute in-/out-degree per node for both the lifecycle edge set and the backbone edge set. Purpose: verify structural claims (sinks, orphans, bypass paths) that are easy to assert wrongly by eye on a ~200-edge diagram.
3. **Corpus synthesis**: read the 10 existing review folders, map their findings onto the independent trace, and record convergence counts. Purpose: rank by consensus and surface underweighted items.
4. **Root-cause grouping**: collapse findings into four missing specifications rather than a flat list of edge fixes.

## Mechanical parse results

### Lifecycle edge set

```
TOTAL EDGES: 128   NODES: 87
```

**Zero out-degree (terminal/dangling):**
```
ApprovalLedger
ClosedCancelled
ClosedDone
OntologyEvo        <-- only within the lifecycle set; backbone gives it 2 more
```

**Zero in-degree:** `PH01_Intake` (the intended entry) plus seven `-.` artifacts. The `-.` strings are parser noise from chained dotted edges (`Gate1_Eval -.->|"approval record"| ...`), not real nodes — confirmed by inspection and excluded from conclusions.

### Backbone edge set

```
BACKBONE EDGES: 82
```

```
=== OntologyEvo outgoing ===
  -> Gate2_HITL
  -> OntBreaker
=== OntologyEvo incoming ===
  <- Monitor
  <- PIR
  <- OntBreaker
=== ApprovalLedger incoming (backbone) ===   (empty)
=== McpGw incoming ===
  <- Coder, ExecSandbox, FuncQA, NonFuncQA, Monitor, ActionValidator
=== OntRegistry incoming ===
  <- OntBind, SliceCompiler
```

These four readouts directly produced the review's two anchoring facts and two P2 findings:

| Readout | Consequence |
|---|---|
| `ApprovalLedger` has no readers anywhere | HY-10 (signature is decorative), HY-11 (ledger-read wiring) |
| `ApprovalLedger` has 0 outbound edges | HY-10 |
| `OntologyEvo` has 2 unconditional outgoing edges | HY-12 (LangGraph activates both) |
| `OntRegistry` has no edge from `OntologyEvo` or `DocSeal2` | HY-13 (no promotion path) |
| `McpGw` has 5 direct agent ingresses + 1 from `ActionValidator` | HY-06 (provable bypass) |

**Parser limitations (stated so results aren't over-trusted):** labels were stripped with a regex on `|"..."|`; `&` fan-ins were expanded only on the left-hand side; `<-->` was treated as bidirectional; the OTEL observability wiring block was not parsed mechanically (traced manually). None of these limitations affect the five readouts above, all of which were also confirmed by eye against the source diagram.

## Walkthrough 1 — Happy path (delivery)

`PH01_Intake → PH02_Charter → Sup1 → Gate1_HITL → (APPROVE) DocSeal1 → PH03_In → PH03_Lead → {TddSpec, OntBind, ArchRev, SecThreat, CompRev} → PH03_Agg → Sup2 → Gate2_HITL → (APPROVE) DocSeal2 → PH04_In → RedGate → RepoExp → Coder → TamperGuard → SecVerify → ReflectEval → (Green) CmdPolicy → ExecSandbox → DocSealShell → QaLead → {FuncQA, NonFuncQA} → QaPolicy → QaEval → (PASS) Sup3 → Gate3_HITL → (APPROVE) DocSeal3 → OpsIn`.

- The happy path is **clean and fully gated**: every phase transition crosses either a seal or a HITL gate. This is the design's core strength and no finding disputes it. Confirmed by all 10 prior reviews (e.g. GLM README "Strengths worth preserving", DSF "Core strengths", Kimi "What is especially strong").
- **PH04 test execution is circular** (DSF-01, RIM-07, sonet-56 #5): `SecVerify` claims `Unit | Lint | SAST | Red→Green` and `ReflectEval` decides "All Sealed Tests Green?", but the only runner `ExecSandbox` is downstream of `ReflectEval (Green)`. → HY-04 / HY-08.
- **PH03 fan-out has no join/timeout policy** (GLM-10, RIM-14, G4A-05): `TddSpec` and `OntBind` author concurrently, so schemas can drift; `SecThreat`/`CompRev` review only the SDD rather than the bound ontology slice and test suite. G4A-05's 2-stage pipeline (3A `OntBind → TddSpec`, 3B assurance fan-out) is the right fix. Not promoted to a P0 here because it produces rejection/rework rather than incorrect release.
- `delivery_intent.mode` is captured at the entry and never read → HY-16.
- The happy path never reaches `PH08` (closure is ops-owned) — intentional, but means non-ops exits skip archiving → HY-11.

## Walkthrough 2 — Failure & retry loops

Every cycle enumerated and checked for a bounded budget, a counter incremented on *every* retry path, and a reset condition:

| Cycle | Breaker? | Reset defined? |
|---|---|---|
| `Coder ⇄ ReflectEval/CodeBreaker` | ✅ 1-2 Coder / 3 Sup / 4+ Hold | ❌ |
| `QaLead ⇄ QaBreaker` | ✅ 1-2 / 3+ | ❌ |
| `DefectClassify ⇄ DefectBreaker` | ⚠️ only `code` category reaches it | ❌ |
| `TuningBreaker ⇄ LiveOps` | ✅ 1-2 / 3 Sup / 4+ | ❌ |
| `OntologyEvo ⇄ OntBreaker` | ✅ 1-2 / 3+ (but both edges unconditional) | ❌ |
| `ShellGate REVISE → Coder` | — (human decision) | n/a |
| **`Gate1 REVISE → PH02_Charter`** | ❌ | n/a |
| **`Gate2 REVISE → PH03_Lead`** | ❌ | n/a |
| **`ChangeEval DEFER → LiveOps`** | ❌ | n/a |
| **`HoldRisk → Gate1_HITL → HOLD → HoldRisk`** | ❌ | n/a |

Observations:
- `DefectBreaker`'s **label** claims all four routes (`code→PH04 | ont→Evo | design→PH03 | contract→Gate2 | 3+→Hold`) but `DefectClassify` routes `ontology`, `design`, `contract` *around* it → category-scoped counters never increment → unbounded token-burning loops (G4A-03, DSF-04, sonet-56, nemotron). Fix: `DefectClassify → DefectBreaker` for all categories; `contract` → `TddSpec`, not straight to Gate 2.
- The two unguarded `REVISE` loops plus the "Test Budget" from PH02, which is set but never read (GLM-07, RIM-18/GLM-27) → add `RevBreaker1/2`, `BudgetGuard`, and a runtime kill-switch at `ModelGw`.
- Breaker `→ T0b` edges all *write* counters; no edge resets them and no node defines scope → HY-04/05 indirectly, GLM-09, RIM-10, muse #6. Define key `(tenant, release, breaker_id, scope_key)`, reset on green/seal, thresholds as versioned policy in `PolicyEng`.
- `CodeBreaker 3 → SupShell` is the wrong supervisor for a code-quality question (L1) and worse, reuses the shell approval gate → HY-03.

## Walkthrough 3 — Defect routing and the sealed-suite contradiction

Inbound to `DefectClassify`: `RedGate (Missing/False Green)`, `QaEval (Ontology Defect)`, `QaEval (Code/SLA/Design Defect)`, `Gate3_Eval (REVISE/Defects)`.

Applied the check **"for every artifact mutation, is there a defined hash-preserving or hash-transitioning path?"**:

| Mutation | Path defined? | Finding |
|---|---|---|
| Hotfix adds repro test | ❌ read-only mount + tamper guard | HY-04 (GLM-03, RIM-03) |
| Defect retry pins failing test | ❌ same | HY-04 (DSF-02, GLM-03) |
| QA quarantines a flake | ❌ parity vs. altered effective suite | HY-04 (GLM-05, RIM-05, G4A-10) |
| Ontology advances mid-build | ❌ no in-flight pin | HY-05 (GLM-04) |
| Ontology-only approved delta | ⚠️ re-enters full delivery | HY-05 (GLM-08) |
| Red-baseline waiver | ❌ no record at all | HY-04 (GLM-06, RIM-06) |
| Emergency waiver | ⚠️ record exists; scope undefined | HY-04 (Kimi #4) |
| Rollback to prior snapshot | ✅ T4 snapshot | — |

Conclusion: one written seal lifecycle state machine resolves six of these coherently — hence priority 1 in the README ahead of individual edge fixes. This is also the single point of strongest agreement in the whole corpus (Qwen wrote a dedicated `seal-lifecycle.md`).

Also noted: `RedGate (Missing / False Green)` has no matching defect category (`code | ontology | design | contract`) and no owning node (L2, D4). Add `tdd_baseline` with a named owner.

## Walkthrough 4 — Ops workflow (S5) and cross-workflow coupling

Traced `OpsIn → LiveOps → Monitor → EventClass` and all five EventClass exits to termination:

1. **Outage/Sec** → `IncDetect → IncTriage → RollbackEval → {ExecRollback → PIR, EmergGate}`
2. **Emergency** → `EmergGate → EmergNorm → EmergEval → {HotfixOut → PH04_In, HOLD → HoldRisk}`
3. **Tuning** → `TuningBreaker → {LiveOps, SupChange, HoldRisk}`
4. **CR/Closure** → `SupChange → ChangeGate → ChangeEval → {CR_LowOut → PH04_In, CR_HighOut → PH02_Charter, DEFER → LiveOps, HOLD → CR_HoldOut → HoldRisk, APPROVE Closure → DocSealOps → PH08 → ClosedDone}`

This is where P0s cluster:

- **HY-01**: exits 1 (hotfix) and 4 (low-risk CR) re-enter PH04; the only way out of PH04 is the full pipeline to `DocSeal3`, whose edge to `OpsIn` is unconditional. Contradicts the "SEPARATE LONG-RUNNING WORKFLOW" label.
- **HY-02**: every hold-producing node in S5 routes to the shared `HoldRisk` whose exits are exclusively S1–S3. Ops can enter the hold but cannot leave it back into ops.
- **HY-05**: `Monitor` and `PIR` feed `OntologyEvo → Gate2` continuously, so the registry can advance while a delivery instance is mid-flight against the previously sealed `ont_v`.
- **HY-14**: `CRBreaker` sits only on the Low-Risk branch; `CR_HighOut → PH02_Charter` bypasses both `max_cr_per_release` and `max_cr_per_30d`.
- `EventClass ==>|"Outage / Sec"| IncDetect` merges security incidents into the outage rollback path (GLM-26) — no sec-IR sub-path at `IncTriage`.
- `EmergGate` is reachable *before* triage/repro (`EventClass ==>|"Emergency"|` directly), while `HotfixOut` promises a `Repro Test ID` produced by `IncTriage` — so the emergency branch can bypass the node that creates its own precondition (GLM-24, qwen D4).
- Strengths worth preserving: `HotfixOut -.->|"Verify Telemetry"| PIR` and `PIR →|"Backfill CR"| SupChange` close the governance loop; `CRBudgetGuard`, `ChangeGate`, and `DocSealOps` are the right primitives.

## Walkthrough 5 — Seal & hash lifecycle

**Producers:** `DocSeal1/2/3/Shell/Ops` (→ T0b seal hash, → SealIngest), `EmergNorm` (waiver → SealIngest), `PH03_Agg` (draft tags → SealIngest), `PIR` (backfill test link → SealIngest), `HoldRemediate` (STALE hash check → SealIngest).
**Consumers:** `Gate2_Norm` (SHA + Ont), `TamperGuard` (hash unchanged), `Gate3_Norm` (hash match + ont parity), `ExecRollback` (prior snapshot from T4).

**Consistency check applied:** five writers to governed state (`T0a` checkpoints, `T0b` governance state, `ApprovalLedger`, `SealIngest` fan-out to T1–T4, `SqliteSpanStore`) with no cross-store transaction, commit order, or reconciler. A crash between `DocSeal2 → T0b` and `SealIngest → T2` leaves a seal recorded in only one place (DSF-12, RIM-11, muse #3c, A3). → HY-10 / HY-18. The `ApprovalLedger` (audit record) vs `T0b` (mutable state) system-of-record question is unresolved; if `T0b` is authoritative, the ledger's `sig` is decorative (DSF-12).

Seal ingest also writes sealed evidence to `T1` ("evict on thread end") — sealed audit basis must outlive the thread (A1). And `T4 -.->|"cold fallback"| HybridRerank` can silently reintroduce archived content into normal answers (Kimi #7).

## Walkthrough 6 — Ontology plane

`ActionValidator → PolicyEng` (RBAC) and `ActionValidator → McpGw` (allowed) is a clean authz chain. `CtxBroker ↔ SliceCompiler ↔ OntRegistry` gives scoped role-aware reads. The evolution loop is human-gated — good.

Gaps found, in order of consequence:
1. **No promotion edge** (HY-13, novel): nothing writes an approved version into `OntRegistry`.
2. **Two unconditional out-edges from `OntologyEvo`** (HY-12, sonet-56): LangGraph runs both.
3. **Candidate isolation inverted**: `OntBind` proposes directly to the live registry; `OntologyEvo` has no candidate store (DSF-16, Kimi).
4. No golden-query / competency-question eval corpus for parent-vs-candidate evaluation (RIM-20, moonshot, muse #4). Moonshot's `OntProof` (DAG acyclicity + invariant proof) is a good addition.
5. `Monitor -.->|"gap signals"| OntologyEvo` is continuous with no dedupe/throttle → Gate 2 spam (RIM-19, DSF-16, qwen F3).
6. `OntRegistry -.->|"persist vN snapshot"| T3` but `ExecRollback` reads `T4` — the demotion path is undrawn (RIM-09, qwen A3).
7. Rollback of an ontology snapshot is a **schema** rollback, not a **data** rollback; typed actions may already have mutated SoR data, requiring compensating actions (RIM-09, Kimi).

## Walkthrough 7 — Observability plane (D1–D8)

`ModelGw` (PII redaction → token accounting → cost attribution → routing/fallback/cache → compression) `→ OtelSdk → GenAiProc → CostProc → SqliteSpanStore → {TraceAdapter, CostDash, EvalFeed}` is a coherent privacy-preserving pipeline.

Checks applied:
- **Can content leak?** Only `rimora.prompt_hash`/`response_hash` cross the boundary — but `T0a`, GenAI semconv default events, RAG draft tags, exception attributes, and `TraceViewer` are outside the D8 scope as written → HY-11 (DSF-09, sonet-56 privacy claim, Kimi #7).
- **Can cost double-count?** `GenAiSpanProcessor` dual-writes OpenInference → GenAI, both carrying `usage.*` into `CostProc` → GLM-22 / O3.
- **Is every sink fed?** `BffOtlpRoute` has no producers → HY-11 (GLM-14, RIM-09).
- **Does anything consume the output in the loop?** `EvalFeed` proposes policy/ontology/breaker/budget changes labelled "human-approved" with no gate → HY-09 (C1, RIM-21). Nothing halts a run on **spend** → GLM-27 / RIM-18.
- **Does the name match the capability?** "EvalReview & **Replay** Feed" needs content under D8 → GLM-12, DSF-11, G4A-08. GLM's rename to `TraceReplay` (metadata-only) is the cleanest fix; Kimi/Qwen prefer an in-gateway encrypted redacted content vault with break-glass RBAC.
- **Hash robustness:** unkeyed SHA-256 of templated prompts is dictionary-attackable → O1 (HMAC per tenant).

## Cross-cutting checks (applied to all planes)

1. Every sink has a producer? → HY-11 (BffOtlpRoute, T0a)
2. Every hold has a same-workflow exit? → HY-02
3. Every loop has a breaker with defined reset? → HY-04/05 (breaker scope), HY-17
4. Every deviation has a ledger record? → HY-10 (rollback, red-waiver, cancel, quarantine)
5. Every re-entry into a gate defines resume-vs-new-thread? → GLM-13, Kimi #3
6. Every artifact mutation has a hash-transition path? → HY-04, HY-05
7. Concurrent workflows can't duplicate each other? → HY-01
8. Every approval is signature-verified at resume? → HY-10 (ledger is a pure sink)
9. Every claimed invariant has exactly one enforcement point? → HY-06, HY-07, HY-08
10. Every declared state field is read somewhere? → HY-16 (`delivery_intent.mode`), HY-13 (`ont_v` never published)

## Corpus synthesis: method and rationale

**Why synthesize rather than add an 11th independent findings list.** Ten reviews already exist and collectively contain ~150 findings, with heavy overlap. Another independent list would add little information; a *consensus ranking* plus *underweighted items* plus *shared root cause* adds decision value. The `Method` field in [`README.md`](./README.md) states this explicitly so the review is not mistaken for an independent trace.

**Reviews read:** glm-5-3 (27 findings), deepseek-v4-1-flash-1214 (20), qwen4-max (21 + `seal-lifecycle.md` + `diagram-issues.md`), gemini-4-argon (11), claude-haiku-55 (C/L/A/O/D series), sonet-56, kimi, muse, moonshot, nemotron-35-super-vl-free.

**Convergence map** (used to set the `Consensus` column in `findings.md`):

| Issue | Folders raising it | Consensus |
|---|---|---|
| Ops workflow restart (HY-01) | glm, deepseek, qwen, gemini, sonet, kimi, muse | unanimous |
| Global HoldRisk (HY-02) | glm, deepseek, qwen, gemini, sonet, kimi, muse, nemotron | unanimous |
| Code escalation → ShellGate (HY-03) | gemini, sonet, claude, deepseek, qwen, kimi, muse | unanimous |
| Hotfix/sealed-suite contradiction (HY-04) | glm, deepseek, qwen, gemini, claude, sonet, kimi | unanimous |
| Ontology pinning (HY-05) | glm, qwen, deepseek, gemini, claude, sonet, muse, kimi, nemotron | near-unanimous |
| McpGw bypass (HY-06) | deepseek, qwen, sonet, muse, kimi | unanimous |
| EvalFeed self-modification (HY-09) | claude, qwen, deepseek, sonet, muse, kimi, qwen-issues | unanimous |
| ApprovalLedger unread (HY-10) | glm, deepseek, claude, kimi, muse, qwen-issues | minority |
| D8 narrower than system (HY-11) | deepseek, qwen, gemini, claude, kimi, sonet, moonshot | unanimous |
| OntologyEvo double out-edge (HY-12) | sonet (implied by moonshot OntProof) | minority |
| Ontology promotion edge missing (HY-13) | — (DSF-16 / muse adjacent) | novel |
| CRBreaker low-risk-only (HY-14) | muse | minority |
| Deployment phase (HY-15) | kimi, sonet, nemotron | minority |
| Intent mode dead state (HY-16) | deepseek, gemini | minority |
| Gate REJECT/timeout (HY-17) | claude, sonet, muse, qwen-issues | minority |
| SQLite write contention (HY-18) | gemini, muse, qwen | minority |

**Interpretation.** The `unanimous` cluster is the highest-confidence change list for v1.5 — these are almost certainly real properties of the diagram, not reviewer biases, since the reviews were produced by different models with different rubrics. The `minority`/`novel` cluster is where this review adds the most information; HY-13 in particular is a structural fact verifiable by the edge parse (no incoming write edge to `OntRegistry`), not a matter of opinion.

**Also worth noting:** several folders already ship a proposed v1.5 `.mmd` (glm-5-3, gemini-4-argon, moonshot, qwen4-max, claude-haiku-55, muse, sonet-56, glm). They converge on the same remedy shape — a `SealSM`/`OntProof`/`BreakerGuard`/`HoldDelivery`+`HoldOps`/`PostBuildRouter` split. That convergence is a good starting point for the user's own v1.5, and is why the recommended sequence here starts with *specs* rather than a new diagram.
