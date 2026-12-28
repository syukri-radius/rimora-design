# Findings Register — RIMORA v1.4 Design Review

Reviewer: Qwen4 Max · Date: 2026-12-27
Method: every node and edge of the Mermaid flowchart was traced; findings below cite the exact edges/nodes involved and include the reasoning chain that produced them.

Severity scale:
- 🔴 **Critical** — correctness bug in the state machine; will misbehave at runtime as drawn.
- 🟠 **Moderate** — gap or ambiguity that will force ad-hoc decisions during implementation; risk of governance/integrity holes.
- 🟡 **Minor** — polish, consistency, or hardening item.

---

## 🔴 Critical

### RIM-01 — Every hotfix/CR re-starts the Ops workflow

**Affected edges**

```
DocSeal3 ==>|"start ops workflow"| OpsIn
HotfixOut -->|"re-enter PH04"| PH04_In
CRBreaker -->|"OK"| CR_LowOut --> PH04_In
```

**Problem.** S5 is explicitly declared a *"SEPARATE LONG-RUNNING WORKFLOW"*. The only exit from Gate 3 approval is `DocSeal3 ==> OpsIn ("start ops workflow")`. But hotfixes (`HotfixOut → PH04_In`) and low-risk CRs (`CR_LowOut → PH04_In`) re-enter the delivery loop, which flows PH04 → PH05 → Gate 3 → `DocSeal3` → `OpsIn` **again**.

**Reasoning / impact.** Tracing the cycle: incident → EmergGate → HotfixOut → PH04 → DocSealShell → QaLead → … → Gate3_Eval APPROVE → DocSeal3 → OpsIn. Since an ops workflow instance is already live (it produced the incident), each hotfix release spawns a *second* ops instance. Same for every low-risk CR. Over a release's life this accumulates duplicate monitors, duplicate event classifiers, and duplicate tuning loops — all writing breaker counters and gap signals.

**Recommended fix.** Make ops start idempotent and event-driven:
- `DocSeal3` emits a `release_sealed` event (with release ID + seal hash) rather than directly starting a workflow.
- `OpsIn` fires only if no live ops thread exists for the release/product; otherwise the event is delivered to the existing ops thread (e.g., LangGraph `update_state` / signal) to refresh its sealed-release pointer.
- Model this as two edges: `DocSeal3 ==>|"start (if absent)"| OpsIn` and `DocSeal3 -.->|"release_sealed event"| LiveOps`.

---

### RIM-02 — HoldRisk is a global sink with delivery-only recovery paths

**Affected nodes/edges**

```
Gate1_Eval ==>|"HOLD"| HoldRisk
Gate2_Eval ==>|"HOLD / REJECT"| HoldRisk
Gate3_Eval ==>|"HOLD / REJECT"| HoldRisk
EscHold ==> HoldRisk
QaBreaker ==>|"3+"| HoldRisk
DefectBreaker ==>|"3+"| HoldRisk
TuningBreaker ==>|"4+: Hold"| HoldRisk
EmergEval ==>|"HOLD"| HoldRisk
CR_HoldOut --> HoldRisk
OntBreaker ==>|"3+"| HoldRisk

HoldRemediate -->|"Re-Seal Tests (tests_only)"| Gate2_HITL
HoldRemediate -->|"Re-Seal Ont (ontology)"| OntologyEvo
HoldRemediate -->|"Re-Eval"| Gate3_HITL
HoldRisk ==>|"Escalate"| Gate1_HITL
HoldRisk ==>|"CANCEL"| ClosedCancelled
```

**Problem.** Ten producers across three swimlanes feed one `HoldRisk` node in S3, whose only recovery exits target *delivery* gates (Gate 2 / Gate 3 / Gate 1) or ontology evolution. Four distinct sub-issues:

1. **Ops holds cannot recover into ops.** An ops tuning hold (`TuningBreaker 4+`), CR hold, or emergency-gate hold lands in HoldRisk and can only "recover" by re-entering delivery gates — or escalating to Gate 1, which re-runs the entire charter/design lifecycle (`Gate1_Eval APPROVE → DocSeal1 → PH03`). There is no `HoldRemediate → SupChange/LiveOps` exit.
2. **ReSealScope label/edge mismatch.** `HoldRemediate` advertises `ReSealScope: tests_only | ontology | design | full`, but only `tests_only`, `ontology`, and a generic re-eval edge exist. `design` and `full` are unmodeled.
3. **Code holds are a dead end.** `CodeBreaker 4+ → EscHold → HoldRisk` has no "resume PH04 with pinned failing tests" exit; the only way forward is a full contract re-seal, which is disproportionate for an exhausted coding loop.
4. **Unbroken escalation cycle + ungoverned cancel.** `HoldRisk → Gate1_HITL → HOLD → HoldRisk` can ping-pong forever — no breaker or time-box on the escalation loop itself. And `HoldRisk → CANCEL → ClosedCancelled` is a direct edge with no HITL/ledger record; cancellation of an in-flight release should be an approved, signed decision.

**Recommended fix.**
- Scope holds per workflow: `delivery_hold` vs `ops_hold` (or a `hold_context` field in T0b keyed by `tenant/release/thread`).
- Give `HoldRemediate` an ops exit (`→ SupChange`) and a code-resume exit (`→ PH04_In`, pinned failing tests, breaker counters reset per RIM-10).
- Add the missing `design` (`→ PH03_Lead`) and `full` (`→ Gate2_HITL` after full re-authoring) edges.
- Put a breaker/time-box on hold escalation, and route CANCEL through an `interrupt()` with an ApprovalLedger record.

---

### RIM-03 — Hotfix repro test contradicts the read-only sealed suite

**Affected nodes/edges**

```
PH04_In(["PH04 Entry — Mount Tests & Ont Slice Read-Only"])
TamperGuard{"Test & Ont Hash Unchanged & No Tamper?"}
EmergNorm["Normalize + Fast-Track — seal_status = WAIVED"]
HotfixOut(["Route → PH04 With Repro Test ID"])
HotfixOut -->|"re-enter PH04"| PH04_In
```

**Problem.** PH04 mounts the sealed test suite **read-only**, and `TamperGuard` fails on any suite-hash change. A hotfix enters with a *new* repro test ID — which by definition changes `test_suite_sha256`. `EmergNorm` sets `seal_status = WAIVED`, but that waives the *gate*; the mechanics of amending the sealed suite under waiver are unspecified.

**Reasoning / impact.** As drawn, every hotfix either (a) trips TamperGuard immediately (new test file → hash mismatch → MutationPolicy → CodeBreaker), or (b) runs without its repro test, defeating the purpose of the hotfix and the later "Mandatory Regression" backfill in PIR. The waiver flag exists but nothing consumes it: no edge shows TamperGuard or PH04_In honoring `seal_status = WAIVED`.

**Recommended fix.** Define an explicit fast-track contract amendment (see `seal-lifecycle.md`):
1. Emergency approval records a waiver in ApprovalLedger scoped to a specific amendment.
2. The repro test is added through a governed amendment action: suite re-hash → new seal version (`SEALED_FASTTRACK` or `SEALED` with `waiver_ref`).
3. PH04 pins the **new** hash at entry; TamperGuard compares against the pinned value, so the hotfix builds cleanly and the PIR backfill becomes a formality (regression test already in the suite).

---

### RIM-04 — No ontology version pinning for in-flight builds; re-seal restarts instead of resuming

**Affected nodes/edges**

```
DocSeal2["Gate 2 Seal — Lock test_suite_sha256 & ont_v, seal_status = SEALED"]
DocSeal2 --> PH04_In
OntologyEvo -->|"candidate eval"| Gate2_HITL
Monitor -.->|"gap signals"| OntologyEvo
PIR -.->|"ont delta"| OntologyEvo
TamperGuard{"Test & Ont Hash Unchanged & No Tamper?"}
```

**Problem.** `OntologyEvo → Gate2_HITL` can re-seal `ont_v` **while PH04 is running** against a read-only ontology slice (fed by ops gap signals and PIR deltas, which are continuous). Two unspecified semantics:

1. **Which version does TamperGuard compare against** — the version sealed at PH04 entry, or the latest registry version? Without explicit pinning, a mid-flight ontology re-seal invalidates every in-flight build.
2. **Restart vs. resume.** `DocSeal2 → PH04_In` is the *only* exit from Gate 2 seal. An ontology-only re-seal (`ReSealScope: ontology`) therefore restarts the entire coding loop from Red baseline, discarding green work that is unaffected by the ontology delta.

**Recommended fix.**
- Pin at entry: `build.suite_sha256` and `build.ont_v` are captured in `PH04_In` from the seal; TamperGuard compares against the pinned values, never the live registry.
- On re-seal, compute impact: if the ont delta touches types/edges in the build's slice (`slice_hash` intersection), mark affected work items STALE and re-enter PH04 scoped to them; otherwise notify and continue.
- Key resume-vs-restart on `ReSealScope`: `tests_only`/`ontology` → scoped resume; `design`/`full` → restart.

---

### RIM-05 — Flake quarantine vs. suite-hash parity is unresolved

**Affected nodes/edges**

```
QaLead["PH05-S3QAL: QA Lead — RTM & Flake Quarantine"]
QaEval -->|"Harness / Flake Issue"| QaBreaker
QaBreaker -->|"1-2"| QaLead
Gate3_Norm["Normalize + Check Hash Match, Ont Parity & Crit Defects == 0"]
TamperGuard{"Test & Ont Hash Unchanged & No Tamper?"}
```

**Problem.** QaLead owns flake quarantine, but Gate 3 verifies suite-hash match and TamperGuard verifies suite integrity. Quarantining a sealed test changes the *effective* suite without changing its content hash — or, if quarantine is implemented by removing/editing tests, it changes the hash and trips the tamper guard.

**Reasoning / impact.** Either implementation silently weakens the seal: (a) content-hash unchanged but tests skipped → Gate 3 "hash match" passes while coverage silently dropped; (b) tests removed → tamper alarm on a legitimate QA action. Neither is governed: no ledger record, no cap, no visibility at Gate 3.

**Recommended fix.** Model quarantine as governed metadata, not content mutation:
- Suite hash covers **content only**.
- Quarantine is a ledger-recorded exclusion list with its own hash: `quarantine_list_hash`, entries carry test ID, reason, evidence (flake runs), approver, expiry.
- Gate 3 verifies `suite_hash + quarantine_list_hash` and enforces a policy cap (e.g., zero quarantined critical-path tests; quarantine expiry forces re-triage).
- TamperGuard ignores the quarantine list (it is not suite content) but reports it in evidence.

---

## 🟠 Moderate

### RIM-06 — Red baseline waiver has no governance record

**Affected edge**

```
RedGate -->|"Red Confirmed / Waived"| RepoExp
```

**Problem.** The Red gate can be *waived*, but no actor, approval, or ledger record is modeled. This is the one TDD-integrity escape hatch in the delivery path with no `interrupt() → ApprovalLedger` wiring — inconsistent with the otherwise rigorous waiver discipline (`EmergNorm` records `seal_status = WAIVED` and emits a waiver record to SealIngest).

**Impact.** An agent (or bug) could self-waive the red baseline, letting false-green builds through — exactly the failure mode the Red gate exists to prevent ("Missing / False Green" is explicitly a defect route).

**Recommended fix.** Waiver requires an `interrupt()` (reuse ShellGate-style pattern or a dedicated mini-gate), records `waiver_ref` in ApprovalLedger with scope + expiry, and the waiver record flows to SealIngest like EmergNorm's.

---

### RIM-07 — Two execution paths; sandbox boundary ambiguous

**Affected edges**

```
TamperGuard -->|"Pass"| SecVerify --> ReflectEval
SecVerify["Verify + TDD Suite — Unit | Lint | SAST | Red→Green"]
ReflectEval -->|"Green"| CmdPolicy
CmdPolicy -->|"Allowlisted"| ExecSandbox
ExecSandbox["Sandboxed Runner — Signed Build + Test Report"]
ActionValidator -->|"allowed"| McpGw
```

**Problem.** `SecVerify` runs unit tests and the Red→Green suite *before* `CmdPolicy`/`ExecSandbox`. Where does SecVerify execute? If it runs code outside the sandbox, the shell allowlist and sandbox are bypassed for the most frequent execution in the system. Tests also appear to run twice (SecVerify, then ExecSandbox's "Signed Build + Test Report") with no statement of which result is authoritative.

Separately, there are two tool paths: typed actions (`ActionValidator → McpGw`) and shell (`CmdPolicy → ExecSandbox`). Nothing prevents shell from doing what typed-action guards forbid (e.g., direct SoR writes).

**Recommended fix.**
- Make ExecSandbox the **single authoritative execution environment**: SecVerify's dynamic checks run inside it (or SecVerify is purely static: lint, SAST, diff review), and the signed test report from ExecSandbox is what ReflectEval consumes.
- Shell allowlist must deny any operation class governed by typed actions (SoR writes, ontology mutations, ledger writes). State this as a policy invariant in PolicyEng.

---

### RIM-08 — Tamper detection conflates attacks with legitimate contract changes

**Affected edges**

```
TamperGuard ==>|"Test/Ont Tamper Detected"| MutationPolicy
MutationPolicy -->|"Denied / Protected Edit"| CodeBreaker
CodeBreaker -->|"1-2"| Coder
```

**Problem.** MutationPolicy's only exit is "Denied / Protected Edit → CodeBreaker". When the Coder legitimately concludes a sealed test is wrong (a real `contract` defect — the taxonomy already has this class), the proposal is counted as a coding failure and burns breaker budget. Repeated legitimate objections push the thread to Hold via the *coding* breaker rather than the *contract* route.

**Recommended fix.** Add `MutationPolicy -->|"contract change request"| DefectClassify` (or directly `→ Gate2_HITL` via the seal state machine). Tamper *attempts* (surreptitious edits) still route to CodeBreaker; *declared* change proposals route to contract authority. Distinguish by whether the edit was attempted vs. proposed through the typed action.

---

### RIM-09 — Dangling / missing wires

| Item | Evidence | Issue & fix |
|---|---|---|
| `BffOtlpRoute` | `BffOtlpRoute -->|"persistOtlpBatch"| SqliteSpanStore` — **no inbound edge** | The OTLP ingest endpoint is drawn but nothing exports to it. If agents/backbone run in Python (LangGraph) while the OTel SDK lives in the Next.js BFF, the Python-side OTLP exporter → `POST /api/otel/v1/traces` path is unmodeled; only BFF-local spans reach the store. Add the export edge from the agent runtime. |
| `T0a` checkpointer | Declared in RagTiers, **zero edges** | Gates' ApprovalLedger records include `checkpoint_id`, which comes from T0a. Add `Gate*_HITL -.-> T0a` (interrupt/resume linkage). |
| Ont snapshot → T4 | `OntRegistry -.->|"persist vN snapshot"| T3`; `T4 -.->|"prior ont snapshot"| ExecRollback` | Snapshots land in T3, but rollback reads T4. The demotion path for superseded ont versions is undrawn (SealIngest demotes *seals*, not ont versions). Add `OntRegistry -.->|"supersede vN-1"| T4` or route through SealIngest. |
| PH08 archive | `PH08_Closure["RTM + Archive"]` — no outbound storage edge | Add `PH08_Closure ==> T4` (archive RTM, seals, evidence). |
| Rollback governance | `RollbackEval ==>|"Rollback"| ExecRollback` — no approval/ledger edge | Even if policy-pre-approved, record rollback in ApprovalLedger (auto-approval policy entry). Also define what "prior ont snapshot" rollback means for SoR data already mutated by typed actions — **schema rollback ≠ data rollback**; compensating actions may be required. |
| Artifact store / VCS | Absent from backbone | Where code, tests, SDDs, ADRs physically live is implicit. `TddSpec` *writes* a repro suite; no write path to storage is shown. Add the artifact store/VCS as an explicit backbone dependency with its own access policy. |

---

### RIM-10 — Breaker counter scope and reset semantics unspecified

**Affected edges**

```
CodeBreaker & QaBreaker & DefectBreaker & CRBreaker & TuningBreaker -->|"counter inc"| T0b
OntBreaker -->|"counter inc"| T0b
T0b["breaker_counters, seal_hashes, ont_versions, budget_ledger"]
```

**Problem.** Counters are persisted, but the diagram/spec doesn't define:
- **Scope**: per thread? per release? per defect signature? A per-release counter shared across hotfixes means unrelated defects accumulate toward Hold.
- **Reset**: nothing resets counters on success or re-seal. A long-lived release ratchets to 3+ and holds permanently.
- **Threshold consistency**: Code/Tuning use `1-2 retry | 3 Sup | 4+ Hold`; QA/Defect/Ont use `1-2 retry | 3+ Hold` (no supervisor step). May be deliberate, but should be declared policy, not accident.

**Recommended fix.** Define counter keys as `(tenant, release, breaker_id, scope_key)` where `scope_key` is defect signature or thread; reset on green/seal events; store thresholds in PolicyEng as versioned policy (EvalFeed already proposes tuning them — see RIM-21).

---

### RIM-11 — SealIngest cross-store consistency

**Affected edges**

```
DocSeal1 & DocSeal2 & DocSeal3 & DocSealShell & DocSealOps ==>|"Seal + sha256"| SealIngest
SealIngest --> T1 / T2 / T3 / T4
DocSeal* -->|"seal hash"| T0b
SealIngest["…shadow-db swap on bulk"]
```

**Problem.** One seal event writes governance hashes (T0b) plus four memory tiers. SQLite gives no cross-database transaction. A crash mid-ingest leaves T0b claiming a seal whose index/lineage updates never landed (or vice versa). The "shadow-db swap on bulk" also needs a reader-drain/WAL story — swapping a DB file under live readers is an operational hazard.

**Recommended fix.**
- Commit order: **T0b seal hash first** (source of truth), then index/lineage updates.
- Idempotent ingest keyed on seal hash; a reconciler replays missing tier updates from the seal log.
- Treat SealIngest as a single-writer outbox consumer; document the shadow-swap procedure (quiesce readers, swap, reopen) or defer bulk swaps to maintenance windows.

---

### RIM-12 — D8 privacy rule vs. EvalFeed replay tension

**Affected nodes/edges**

```
N1["D8: Prompt/response content NEVER leaves Model Gateway…"]
EvalFeed["EvalReview & Replay Feed — reads aggregates → proposes policy / ont delta / breaker changes → human-approved"]
SqliteSpanStore -->|"SQL aggregate"| EvalFeed
ModelGw["…surrogate token vault…"]
```

**Problem.** D8 forbids prompt/response content outside the Model Gateway, and spans carry only hashes/usage/cost. But EvalFeed is a *Replay* feed — replay requires content. As drawn, EvalFeed reads only aggregates from the span store, so either the name overpromises, or replay will be implemented by leaking content out of the gateway.

Additionally, the **surrogate token vault** is a sensitive store (it can re-identify PII) with no encryption/RBAC/retention policy shown in the governance plane.

**Recommended fix.**
- Draw replay as an **in-gateway capability**: EvalFeed selects trace IDs from aggregates, then requests replay *inside* ModelGw; only redacted/surrogated outputs or eval scores leave.
- Add vault governance to PolicyEng: encryption at rest, access restricted to the gateway service identity, retention/TTL, audit spans on vault access.

---

## 🟡 Minor

### RIM-13 — Swimlane / context ID mismatches

- `Sup2["Supervisor: Design/TDD Briefing (context: S2)"]` is drawn inside **swimlane 3**.
- `PH06-S4OPS` and `PH07-S4MON` carry **S4** prefixes but live in **swimlane 5**.

Cosmetic, but implementers mapping nodes to LangGraph subgraphs will mis-assign ownership. Align phase IDs with swimlanes (e.g., `PH06-S5OPS`, `PH07-S5MON`) or document that the prefix denotes the *supervisor context*, not the swimlane.

### RIM-14 — PH03 fan-out join semantics

`PH03_Lead` fans out to five parallel branches (TddSpec, OntBind, ArchRev, SecThreat, CompRev) that all feed `PH03_Agg`. Specify: all-complete barrier (LangGraph parallel join), per-branch timeout/failure handling (what if SecThreat never returns?), and whether any reviewer has veto power vs. advisory input to Gate 2. Also name state schemas consistently — `Gate1State`/`Gate2State` appear; `Gate3State`, `ShellState`, `OpsState` don't.

### RIM-15 — Gate 2 re-entry bypasses the seal state machine

`DefectClassify -->|"contract"| Gate2_HITL` re-enters Gate 2 directly, while `HoldRemediate ==>|"STALE hash check"| SealIngest` is the only path that marks seals stale. Define explicit seal states (`SEALED → STALE → RESEALED`, plus `WAIVED`) and require **every** re-entry path to transition through it — see `seal-lifecycle.md`.

### RIM-16 — GraphRAG recursive CTE cycle safety

The lineage graph is cyclic by design (PIR → CR → test → commit → ont → PIR backfill). `GraphQuery["Recursive CTEs over T3"]` needs depth caps and visited-set semantics to avoid non-terminating traversals.

### RIM-17 — T1 eviction never fires for ops threads

`T1["…evict on thread end"]` — the S5 ops workflow is long-running and never ends. Add TTL/size-based compaction for ops-thread working sets.

### RIM-18 — No token-spend circuit breaker

`budget_ledger` exists in T0b and cost attribution in D4 (`TokenCostProcessor`), but nothing halts a runaway Coder loop on **cost** (attempt-count breakers alone can be expensive at 3 retries × large contexts). Wire ModelGw → T0b budget check with a per-thread/per-release spend cap that routes to Hold.

### RIM-19 — Ops noise can spam ontology evolution

`Monitor -.->|"gap signals"| OntologyEvo` is continuous. Debounce/dedupe gap signals (same gap signature within a window → one candidate) before proposing deltas, or ops telemetry will flood Gate 2 with candidate evaluations.

### RIM-20 — Ontology candidate eval needs a golden-query suite

`OntologyEvo["…Parent-vs-Candidate Eval"]` is only meaningful with a regression corpus: golden queries/competency questions with expected answers, run against parent and candidate ontologies (TDD-for-ontology). Define this as a first-class artifact alongside the repro suite, sealed and versioned the same way.

### RIM-21 — Policy/threshold changes need versioning + ledger

`EvalFeed -.-> CodeBreaker / QaBreaker / CRBreaker / PolicyEng` are direct dotted edges labeled "human-approved", but no approval path is drawn. Route proposed changes through versioned policy in PolicyEng (`policy_version`, effective-from, rollback) with an ApprovalLedger record; emit `policy_version` as a span attribute so dashboards can correlate behavior changes with policy versions.

---

## Cross-cutting observation

Three findings (RIM-01, RIM-02, RIM-04) share one root cause: **the diagram treats two workflows (delivery + ops) and a shared ontology plane as one connected graph without defining their interaction contracts** — event vs. direct edge, idempotent start, version pinning, scoped holds. Making those contracts explicit (release events, pinned build context, per-workflow hold namespaces) resolves most of the critical mass in one design pass.
