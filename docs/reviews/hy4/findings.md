# Findings Register — RIMORA v1.4 (Hy4)

Reviewer: Hy4 · Date: 2026-12-28
Method: independent edge trace + synthesis over the 10 pre-existing reviews in `docs/reviews/`. See [`trace-notes.md`](./trace-notes.md) for derivation.

**Severity scale**

| Severity | Definition |
|---|---|
| 🔴 P0 | The state machine, as drawn, produces an incorrect or undefined outcome on a path a normal run can reach. No additional assumptions needed. |
| 🟠 P1 | A security/governance boundary exists elsewhere in the design and is provably bypassable on some path. |
| 🟡 P2 | Dangling wiring, ambiguity resolvable by one annotation, naming/readability, POC-vs-prod concern, or an item underweighted by the existing corpus. |

**Consensus column:** `unanimous` = present in ≥6 independent prior reviews; `near-unanimous` = 4–5; `minority` = 1–3; `novel` = not stated explicitly in any prior review.

**Cross-reference prefixes:** `GLM-*` [glm-5-3](../glm-5-3/), `DSF-*` [deepseek-v4-1-flash-1214](../deepseek-v4-1-flash-1214/), `RIM-*` [qwen4-max](../qwen4-max/), `G4A-*` [gemini-4-argon](../gemini-4-argon/), `C*/L*/A*/O*/D*` [claude-haiku-55](../claude-haiku-55/), unnumbered = [sonet-56](../sonet-56/), [kimi](../kimi/), [muse](../muse/), [moonshot](../moonshot/), [nemotron-35-super-vl-free](../nemotron-35-super-vl-free/).

---

## 🔴 P0 — Runtime correctness

### HY-01 — Every hotfix/CR restarts the Ops workflow
**Consensus:** unanimous (RIM-01, GLM-01, DSF-05, G4A-06, sonet-56, Kimi #3, muse)

**Evidence**
```
DocSeal3 ==>|"start ops workflow"| OpsIn
HotfixOut -->|"re-enter PH04"| PH04_In
CRBreaker -->|"OK"| CR_LowOut --> PH04_In
```

**Reasoning.** S5 is explicitly a *"SEPARATE LONG-RUNNING WORKFLOW"*. Exits from the ops workflow (hotfix, low-risk CR) re-enter PH04, whose only exit path is the full pipeline back to `DocSeal3`, whose edge to `OpsIn` is unconditional. Since an ops instance already produced the incident, each such release spawns a second concurrent ops workflow — duplicate monitors, event classifiers and tuning loops, all writing `T0b` breaker counters and ontology gap signals. This is a contradiction between stated intent and topology.

**Fix.** `DocSeal3` emits a `release_sealed` event `(release_id, seal_hash)` instead of a graph transition. `OpsIn` is idempotent: start if no live ops thread for the release/product, else `update_state` / signal the existing thread to refresh its sealed-release pointer. Model all S5 ⇄ S1/S4 crossings as durable commands with `parent_release_id`, `change_request_id`, `incident_id`, and idempotency keys (Kimi #3). Draw two edges: `DocSeal3 ==>|"start (if absent)"| OpsIn` and `DocSeal3 -.->|"release_sealed event"| LiveOps`.

**Acceptance.** Two hotfixes on one release produce exactly one ops thread; all `T0b` counters for that release have one writer.

---

### HY-02 — `HoldRisk` is a global sink that loses origin
**Consensus:** unanimous (RIM-02, GLM-02, DSF-03, G4A-02, sonet-56 #2, Kimi #2, muse #3a, nemotron)

**Evidence.** Ten producers — `Gate1_Eval HOLD`, `Gate2_Eval HOLD/REJECT`, `Gate3_Eval HOLD/REJECT`, `EscHold`, `QaBreaker 3+`, `DefectBreaker 3+`, `TuningBreaker 4+`, `EmergEval HOLD`, `CR_HoldOut`, `OntBreaker 3+` — feed one node in S3. Exits:
```
HoldRisk --> HoldRemediate
HoldRemediate -->|"Re-Seal Tests (tests_only)"| Gate2_HITL
HoldRemediate -->|"Re-Seal Ont (ontology)"| OntologyEvo
HoldRemediate -->|"Re-Eval"| Gate3_HITL
HoldRisk ==>|"Escalate"| Gate1_HITL
HoldRisk ==>|"CANCEL"| ClosedCancelled
```

**Reasoning.** Four distinct failures:
1. **Ops holds cannot recover into ops.** `TuningBreaker 4+`, `CR_HoldOut`, `EmergEval HOLD` land in a sink whose exits target only S1–S3 gates and `OntologyEvo`. No `→ SupChange / LiveOps` exit exists, so the ops workflow can enter the shared hold state but never leave it back into ops. Escalating to Gate 1 re-runs the entire charter/design lifecycle.
2. **`ReSealScope` label/edge mismatch.** `design` and `full` are declared but have no edges.
3. **Code holds are a dead end.** `CodeBreaker 4+ → EscHold → HoldRisk` has no "resume PH04 with pinned failing tests" exit.
4. **Unbounded escalation + ungoverned cancel.** `HoldRisk → Gate1_HITL → HOLD → HoldRisk` ping-pongs with no breaker or time-box. `CANCEL → ClosedCancelled` has no `interrupt()` and no ledger record; also skips `PH08` archiving (GLM-16).
5. **`HoldRemediate → Gate3_HITL`** is reachable from a Gate 1 or PH04 hold *before QA has run*, so a release decision can rest on pre-remediation evidence (C5, sonet-56 #2).

**Fix.** Make Hold a **state**, not a node:
```
Hold { origin_run_id, origin_node, reason_code, failed_request_hash,
       invalidation_set, remediation_owner, allowed_resume_targets,
       retry_budget, created_at }
```
Scope per workflow (`delivery_hold` / `ops_hold`, or `hold_context` in `T0b` keyed by tenant/release/thread). Route remediation by **impact**: code-only → PH04 → QA → Gate 3; harness/flake → PH05 with controlled quarantine; contract → `TddSpec` → Gate 2 re-seal; design → PH03; ontology → candidate flow; charter → PH02/Gate 1; ops → `SupChange`. Add the missing `design`/`full` edges, a breaker/time-box on escalation, an ops exit, a code-resume exit, and a `CancelGate{{interrupt() → ApprovalLedger}}`. Route `Re-Eval` through PH05 before Gate 3.

**Acceptance.** For every hold-producing node, there is a legal same-workflow resume target; cancel requires a signed ledger entry; no hold can cycle through Gate 1 indefinitely.

---

### HY-03 — `CodeBreaker (3)` escalates into a shell approval that can ship failing code
**Consensus:** unanimous (G4A-04, sonet-56 #1, C2, L1, DSF-04, RIM-08, Kimi #6, muse #4)

**Evidence**
```
MutationPolicy -->|"Denied / Protected Edit"| CodeBreaker
ReflectEval -->|"Fail (Assertion/Diff)"| CodeBreaker
CodeBreaker ==>|"3: Sup"| SupShell
SupShell --> ShellGate ==> ShellNorm --> ShellEval -->|"APPROVE"| ExecSandbox
ExecSandbox --> DocSealShell --> QaLead
```

**Reasoning.** `CodeBreaker` trips when unit tests fail assertions **or** when the Coder attempts illegal edits to sealed tests/ontology. `SupShell` is "Supervisor: Build/Shell Policy", whose sole downstream is `ShellGate` — designed to authorize privileged shell commands *after* `ReflectEval -->|"Green"| CmdPolicy`. A human APPROVE therefore executes the sandbox, seals a build artifact, and hands off to QA despite Red or tampered state. Second-order problems: tamper detection (a security event) enters the 1–2 `Coder` retry budget (C2, Kimi #6); `MutationPolicy` has only a deny branch (C3); `QaEval` pre-labels and `DefectClassify` re-labels the same defect with no precedence rule (GLM-11).

**Fix.** Separate coding escalation from shell approval. `CodeBreaker ==>|"3: Diagnostics/Architect"| DefectClassify` (G4A-04) or a dedicated escalation gate with `RETRY_WITH_GUIDANCE | HOLD | ABORT` (sonet-56 #1). Never into `SupShell`/`ShellGate`. Route tamper detection to Hold with an audit record, out of the retry counter. Add `MutationPolicy -->|"contract change request"| DefectClassify` so declared change proposals go to contract authority while surreptitious edits go to the breaker (RIM-08). Remove `ShellEval -->|"REVISE"| Coder` (loses shell context; return to `SupShell` with `shell_request_id` — muse #4).

**Acceptance.** No path exists from a failing `ReflectEval` or a `TamperGuard` mismatch to `DocSealShell`.

---

### HY-04 — Sealed read-only suite contradicts five legitimate paths; PH04 cannot run tests as drawn
**Consensus:** unanimous (GLM-03/05/06, DSF-01/02/14, RIM-03/05/06/07, G4A-01/10, C4/C5, sonet-56 #3/#5, Kimi #4/#6, Qwen `seal-lifecycle.md`)

**Evidence**
```
PH04_In(["PH04 Entry — Mount Tests & Ont Slice Read-Only"])
TamperGuard{"Test & Ont Hash Unchanged & No Tamper?"}
DocSeal2["Gate 2 Seal — Lock test_suite_sha256 & ont_v"]
EmergNorm["Normalize + Fast-Track — seal_status = WAIVED"]
HotfixOut(["Route → PH04 With Repro Test ID"]) --> |"re-enter PH04"| PH04_In
DefectBreaker -->|"1-2 (Pin Failing Test)"| PH04_In
CR_LowOut --> PH04_In
RedGate -->|"Red Confirmed / Waived"| RepoExp
QaLead["PH05-S3QAL: QA Lead — RTM & Flake Quarantine"]
SecVerify["Verify + TDD Suite — Unit | Lint | SAST | Red→Green"]
ReflectEval -->|"Green"| CmdPolicy --> ExecSandbox
```

**Reasoning.** The TDD contract is immutable by construction, but five normal paths require changing it:

| Mutation | Conflict |
|---|---|
| Hotfix adds repro test | `WAIVED` waives the *gate*, not the suite; `TamperGuard` sees a new test file → hash mismatch → `MutationPolicy` → `CodeBreaker` |
| `DefectBreaker` pins failing test | Direct contradiction of read-only mount + tamper guard |
| `CR_LowOut` changes behavior | No test-contract update before PH04; bypasses Gate 2 |
| `QaLead` quarantines a flake | Content-hash unchanged but tests skipped → Gate 3 "hash match" passes while coverage silently drops; or tests removed → tamper alarm on a legitimate QA action |
| `RedGate` waived | No actor, approval, or ledger record — an agent could self-waive the red baseline |

Additionally **the TDD loop cannot execute as drawn** (DSF-01): the only runner `ExecSandbox` is downstream of `ReflectEval -->|"Green"|`, yet `RedGate`, `SecVerify` ("Red→Green") and `ReflectEval` all require test results first. `SecVerify` either runs code outside the sandbox (bypassing `CmdPolicy`) or tests run twice with no authoritative result (RIM-07). `EmergEval APPROVE → HotfixOut → PH04` also has no explicit PH05 fast-track, so a waived seal may reach production without independent verification (C4, G4A-01).

**Fix — one seal lifecycle spec, not five patches.**
- `SEALED → STALE → RESEALED / WAIVED(scoped, expiring)` state machine in `T0b`, with `parent_seal_id`, `seal_version`, `reason` (Qwen `seal-lifecycle.md`, GLM-03, RIM-15).
- Governed **contract amendment** before any `PH04_In` re-entry: `TddSpec` authors the repro/acceptance test → suite re-hash → `DocSeal_Delta` / `SEALED_FASTTRACK` with `waiver_ref`; `EmergNorm` records a waiver scoped to named test IDs with TTL and `mandatory_regression_test_id` (Qwen D1, G4A-01, muse #3b).
- Pin `(suite_sha256, ont_v, slice_hash)` at `PH04_In` into `T0b`; `TamperGuard` compares against pinned, never the live registry.
- Quarantine as **ledger-recorded metadata**: `quarantine_list_hash`, entries with test ID, variance evidence, approver, expiry; `Gate3_Norm` verifies `suite_hash + quarantine_list_hash`, caps (e.g. ≤2%), forbids quarantining CRITICAL/security/invariant tests (RIM-05, G4A-10).
- `ExecSandbox` is the **single authoritative execution environment**; `SecVerify` static-only (lint, SAST, diff review) or inside it; its signed test report feeds `ReflectEval`.
- `delivery_mode == HOTFIX` policy branch in PH05: targeted regression + SAST + repro immediately, mutation/load deferred to mandatory PIR backfill (G4A-01).
- Red-baseline waiver requires `interrupt()` + `waiver_ref` in `ApprovalLedger` → `SealIngest` (RIM-06 / Qwen D6).

**Acceptance.** Every artifact mutation has a defined hash-preserving or hash-transitioning path; no path enters `PH04_In` without a sealed contract or an explicitly scoped, approved, expiring waiver; tamper cannot produce a release seal.

---

### HY-05 — No ontology version pinning; evolution can restart delivery mid-flight
**Consensus:** near-unanimous (GLM-04/08, RIM-04, DSF-16, G4A-06, L4, sonet-56 #4, muse, Kimi, nemotron)

**Evidence**
```
DocSeal2 --> PH04_In
OntologyEvo -->|"candidate eval"| Gate2_HITL
Monitor -.->|"gap signals"| OntologyEvo
PIR -.->|"ont delta"| OntologyEvo
HoldRemediate -->|"Re-Seal Ont (ontology)"| OntologyEvo
DefectClassify -->|"ontology"| OntologyEvo
CtxBroker <-->|"scoped slice"| SliceCompiler <--> OntRegistry
Gate3_Norm["Normalize + Check Hash Match / Ont Parity & Crit Defects == 0"]
```

**Reasoning.** `Monitor` and `PIR` are continuous ops-workflow feeds, so `OntologyEvo → Gate2_HITL` can re-seal `ont_v` **while PH04 runs** against a read-only slice. Two undefined semantics: (1) which version `TamperGuard`/`Gate3_Norm` compare against — the pinned entry version or the latest registry; (2) `DocSeal2 → PH04_In` is the *only* exit from Gate 2 seal, so an ontology-only re-seal restarts the entire coding loop, discarding green work unaffected by the delta (GLM-08, RIM-04). `SliceCompiler` can produce a different slice than the one the thread's tests were sealed against, violating the read-only pinning assumption at `PH04_In` (DSF-16). The rollback path's explicit "Prior Ont Snapshot" (T4) proves the design values version pinning — it just never pins in-flight reads (GLM-04 trace-notes).

**Fix.** Pin at entry; emit STALE on registry advance; on re-seal compute `slice_hash` intersection and re-enter PH04 scoped to affected work items only, otherwise notify and continue. Key resume-vs-restart on `ReSealScope`: `tests_only`/`ontology` → scoped resume; `design`/`full` → restart (RIM-04). Add `Gate2_Eval "APPROVE (ont-only)"` fast path that re-seals `ont_v` and notifies pinned builds without re-entering PH04 (GLM-08). Make Evo asynchronous so delivery continues on `vN` while `vN+1` is proposed out-of-band (muse). Debounce `Monitor` gap signals (RIM-19 / Qwen F3), isolate candidates from the live registry (DSF-16), and define a golden-query competency suite for parent-vs-candidate eval (RIM-20).

---

## 🟠 P1 — Security boundaries with provable bypasses

### HY-06 — `McpGw` is reachable directly, bypassing `ActionValidator`
**Consensus:** unanimous (DSF-07, RIM-07, sonet-56, muse #4d, Kimi #6)
**Evidence.** `Coder & ExecSandbox & FuncQA & NonFuncQA & Monitor -.-> McpGw` coexists with `ActionValidator -->|"allowed"| McpGw` and `Coder & ExecSandbox & FuncQA -.->|"typed action req"| ActionValidator`.
**Fix.** Single mediated ingress: `Agent → typed action → precondition/schema validation → RBAC/ABAC + phase policy → approval if required → McpGw → sandbox → signed normalized result`. `SupSvc.can(context, action)` + per-phase `McpGw` allowlists enforced in code, not prompts (muse #4d). Treat retrieval and tool output as untrusted input (Kimi #6).

### HY-07 — Shell can do what typed actions forbid
**Consensus:** minority (RIM-07, Kimi #6, muse #4e)
**Evidence.** `CmdPolicy["Shell Policy-as-Code — Allowlist via PolicyEng"] -->|"Allowlisted"| ExecSandbox`, with no stated exclusion of action-governed operations.
**Fix.** `PolicyEng` invariant: shell allowlist denies any operation class governed by typed actions (SoR writes, ontology mutations, ledger writes). Enforce read-only mount at FS level, not prompt level — `TamperGuard` is detective, not preventive (muse #4e). Bind shell approvals to exact command/argv, cwd, image digest, env/secret refs, network profile, resource limits (Kimi #6).

### HY-08 — Sandbox bypassed for the most frequent execution
**Consensus:** unanimous (DSF-01, RIM-07, G4A-01, sonet-56 #5, muse #3a, Kimi #6)
**Covered in HY-04.** `SecVerify` runs unit/lint/SAST before `CmdPolicy`; all untrusted code and test execution must occur inside `ExecSandbox`. `ExecSandbox` needs explicit build-failure and policy-denial routes; `DocSealShell` follows verified success only (Kimi #6, sonet-56). Add sandbox timeouts (muse #4).

### HY-09 — `EvalFeed` can self-modify its own guardrails
**Consensus:** unanimous (C1, RIM-21, DSF-11, sonet-56, muse #4, Kimi #7, qwen F4)
**Evidence.** `EvalFeed -.->|"threshold tuning"| CodeBreaker / QaBreaker / CRBreaker`, `EvalFeed -.->|"proposed policy change"| PolicyEng`, `EvalFeed -.->|"ont gap candidate"| OntologyEvo`, `EvalFeed -.->|"budget recalibration"| CRBreaker` — label says "→ human-approved" but no `interrupt()` or approval edge exists anywhere.
**Fix.** Route every EvalFeed output through a versioned policy change gate (`PolicyVersion{{interrupt() → ApprovalLedger}}` with `policy_version`, `effective-from`, `rollback`) — Qwen F4, C1. Emit `policy_version` as a span attribute. Make EvalFeed **proposal-only** (Kimi #7).

### HY-10 — Approval signature is decorative; ledger is a pure sink
**Consensus:** minority (GLM-18, DSF-12, A3, Kimi #1, muse #3c, qwen `diagram-issues` A5/D5)
**Evidence (mechanical parse).** `ApprovalLedger` has zero outbound edges and zero read edges across both the lifecycle and backbone edge sets. `Gate*_Eval -.->|"approval record"| ApprovalLedger` are the only connections. `T0a` has zero edges despite `checkpoint_id` coming from it (GLM-15, RIM-09).
**Fix.** `*_Norm` nodes gain `verify sig + decision` read edges from the ledger (GLM-18). Approval binds to a canonical `GateRequest.request_hash` covering tenant/run/gate/state_version/checkpoint/source_commit/charter/design/test_suite/ont_version/slice_hash/policy_version/build_digest/qa_report/environment (Kimi #1). Verify approver identity and role **at resume**, not only request time (A3). Idempotent on `(gate_id, checkpoint_id)`; duplicate resumes cannot append duplicate approvals or repeat deployment side effects. Use transactions + outbox + idempotency keys for cross-store effects; make `SealIngest` commit `T0b` seal hash first, then index/lineage, with a reconciler replaying missing tier updates (RIM-11, muse #3c).

### HY-11 — D8 is narrower than the system; several governance wires dangle
**Consensus:** unanimous on privacy (DSF-09/10/11, RIM-12, G4A-08, C*/O*, Kimi #7, sonet-56, moonshot); unanimous on dangling wires (GLM-14/15/16/17, RIM-09, G4A-06)

**Privacy evidence.** `N1` mandates content never leaves `ModelGw`, spans carry hashes/usage/cost/IDs only. But `T0a` LangGraph checkpoints, GenAI semconv defaults (`gen_ai.prompt` / `completion` events), RAG draft tags, exception/log attributes, and `AgentPrism TraceViewer` can all carry content. `prompt_hash` as plain SHA-256 is brute-forceable for templated/low-entropy prompts (O1). The surrogate token vault can re-identify PII with no encryption/RBAC/retention shown (RIM-12, O4). "EvalReview & **Replay** Feed" overpromises under D8 — replay needs content (GLM-12, DSF-11, G4A-08).
**Fix.** Restate as "never written to span, log, or analytics stores" (Kimi #7 — the gateway must still send content to an approved model endpoint). Use HMAC with per-tenant key for prompt/response hashes (O1). Encrypt + TTL + break-glass RBAC on a **separately stored** vault (O4, G4A-08). Keep spans zero-payload; draw replay as an **in-gateway capability** (RIM-12) or rename `EvalFeed → TraceReplay` (GLM-12). Harden `POST /api/otel/v1/traces` with auth, rate limits, payload-size limits (O2); in prod use an OTel Collector rather than Next.js BFF as telemetry backbone (Kimi #7, muse #4). Fix `prompt_hash` pre-/post-redaction ordering (GLM-23) and GenAI dual-write token double-count (GLM-22, O3).

**Dangling wires.**
| Wire | Fix |
|---|---|
| `BffOtlpRoute` no inbound | Export OTLP from the Python/LangGraph agent runtime (`ExecSandbox`, `Monitor`) to the BFF route (GLM-14, RIM-09, G4A-06) |
| `T0a` zero edges | `Gate*_HITL -.-> T0a` interrupt/resume linkage (GLM-15, G4A-06) |
| `ExecRollback` no record | `RollbackRecord` → `ApprovalLedger` + `SealIngest` + OTel span + `T0b` update; tombstone the failed release's artifacts and slices (GLM-17, DSF-06, qwen A5, RIM-09) |
| `PH08` unreachable for cancel | Route `Gate1 REJECT` and both holds' CANCEL through `PH08_Closure` with `closure_reason`; `PH08_Closure ==> T4` archive edge (GLM-16, qwen C6) |
| Ont snapshot to T4 | `OntRegistry -.->|"supersede vN-1"| T4`; rollback currently reads T4 while snapshots land in T3 (RIM-09, qwen A3) |
| Artifact store / VCS | Add explicit backbone dependency with its own access policy (RIM-09) |

---

## 🟡 P2 — Underweighted by the existing corpus

### HY-12 — `OntologyEvo` has two unconditional outgoing edges (LangGraph runs both)
**Consensus:** minority (sonet-56 #4 only; implied by moonshot's `OntProof` fix)
**Evidence**
```
OntologyEvo -->|"candidate eval"| Gate2_HITL
OntologyEvo --> OntBreaker
OntBreaker -->|"1-2"| OntologyEvo
OntBreaker ==>|"3+"| HoldRisk
```
**Reasoning.** In LangGraph, a node with two unconditional outgoing edges (or returning both branch targets) activates **both**. So every candidate simultaneously goes to a human approval gate *and* into a breaker loop that feeds back into `OntologyEvo` — plus the cycle `OntologyEvo → OntBreaker → OntologyEvo` has no exit condition other than the 3+ hold. This is a concrete LangGraph semantic violation, not mere ambiguity, and deserves P0-adjacent attention.
**Fix.** Add a conditional routing function: `candidate_eval_pass ? Gate2_HITL : OntBreaker`. Moonshot's `OntProof` node on the promotion path (DAG acyclicity + invariant proof, proof-fail → OntBreaker) is a good concrete implementation.

### HY-13 — No ontology promotion edge exists at all
**Consensus:** novel (DSF-16 and muse come closest with candidate isolation; no review states the missing edge)
**Evidence (mechanical parse).** `OntRegistry`'s only incoming edges: `OntBind -.->|"propose nouns/links/verbs"| OntRegistry` and `SliceCompiler <--> OntRegistry`. Outgoing: `OntRegistry -.->|"persist vN snapshot"| T3`. `OntologyEvo` has no edge to `OntRegistry`. `Gate2_Eval -->|"APPROVE"| DocSeal2` seals `ont_v` in `T0b` but nothing writes the approved version into the registry.
**Reasoning.** The "Self-Evolving Ontology Loop" is a proposal loop with **no publish path** — the most consequential missing edge in the platform plane. Conversely, `OntBind` proposes directly to the live registry, so draft types can become visible to `SliceCompiler` before approval (DSF-16). The design has the opposite of the intended isolation.
**Fix.** Separate candidate registry/namespace; `OntBind` and `OntologyEvo` write candidates only; add `DocSeal2 -->|"publish approved vN+1"| OntRegistry` (signed, after Gate 2 approval); `SliceCompiler` reads the live registry only. Add `ont_version` bump → evict T1 slices (muse).

### HY-14 — `CRBreaker` guards only the low-risk branch
**Consensus:** minority (muse #4 only)
**Evidence.** `ChangeEval -->|"High-Risk CR"| CR_HighOut --> PH02_Charter` bypasses `CRBreaker["CR Budget Guard — max_cr_per_release, max_cr_per_30d"]` entirely, which sits only on `ChangeEval -->|"Low-Risk CR"| CRBreaker`.
**Reasoning.** A real control hole, not polish: high-risk CRs are precisely where a CR budget matters most, yet only cheap low-risk changes are capped.
**Fix.** Move `CRBreaker` **before** the `ChangeEval` router (or apply it to `SupChange` entry). Also add `defer_count` to `T0b` for `ChangeEval DEFER → LiveOps`, which forms an unbounded loop `LiveOps → Monitor → EventClass → SupChange → DEFER → LiveOps` (muse #4).

### HY-15 — Deployment/cutover doesn't exist
**Consensus:** minority (Kimi #5, sonet-56, nemotron)
**Evidence.** `DocSeal3 ==>|"start ops workflow"| OpsIn` — Gate 3 approval moves directly to live operations with no deploy, smoke test, artifact-digest verification, canary, or auto-rollback node. `ExecSandbox` has only a success edge.
**Reasoning.** Gate 3 approves a *decision*, not a *deployment*. There is no node that verifies the tested artifact digest is the one deployed.
**Fix.** Insert `DocSeal3 → ReleaseExecutor` (change window, migration checks, backup/rollback readiness, signed artifact verification, canary) `→ PostDeployVerification` (smoke, SLO/security, ontology/action compatibility, deployment attestation) `→ OpsIn`. Failures route to verified rollback or remediation. Add `ExecSandbox` build-failure/policy-denial routes. Gate 3 should also validate accepted-risk exceptions, quarantine limits, migration readiness, artifact provenance, environment identity, and approval expiry (Kimi #5).

### HY-16 — `delivery_intent.mode` is dead state
**Consensus:** minority (DSF-20, G4A-09)
**Evidence.** `PH01_Intake[["... delivery_intent.mode: NEW | ENHANCEMENT | BUG_FIX"]]` — captured but never read by any downstream router or policy. All three modes traverse `PH02_Charter → Gate1_HITL → full PH03 (5 reviewers) → Gate2_HITL`.
**Reasoning.** A 5-line non-emergency `BUG_FIX` runs 8+ LLM supervisor/review nodes and two executive HITL gates: reviewer fatigue, latency, and unnecessary token spend. This is the largest available cost/latency win in the design.
**Fix.** Policy-driven Intent Mode Router after `PH01_Intake`, validated by `PolicyEng`: `NEW` = full lifecycle; `ENHANCEMENT` (within existing charter budget & `ont_vN`) = skip PH02/Gate 1, delta contract + Gate 2; `BUG_FIX` (zero ontology/schema delta, within SLA budget) = `PH01 → TddSpec` (failing repro test + tech-lead seal) `→ PH04`. Record the policy decision in `ApprovalLedger` (DSF-20).

### HY-17 — Missing `REJECT` / timeout handling on gates
**Consensus:** minority (C6, sonet-56, muse #3a, qwen `diagram-issues` B-row)
**Evidence.** Only `Gate1_Eval` has a `REJECT` edge. `ShellEval`, `EmergEval`, `ChangeEval` have no REJECT. No `interrupt()` node has a timeout, reminder, or escalation path.
**Reasoning.** `interrupt()` without a timeout = stuck thread forever + checkpointer bloat (muse #3a), and `HoldRisk` can become permanent. `EmergEval ==>|"HOLD"| HoldRisk` parks a **live incident** rather than defaulting to rollback + paging on-call (sonet-56). `HotfixOut -.->|"Verify Telemetry"| PIR` can verify telemetry before the hotfix has even deployed (sonet-56, Kimi #4).
**Fix.** Timeout + reminder + escalation per gate, with a defined action on expiry (timeout → Hold). Handle every decision on every router. Emergency HOLD → rollback + page. Trigger PIR from a deployment/rollback event, not in parallel with hotfix dispatch. Define HITL re-entry as `resume(checkpoint_id)` vs `new_thread(supersedes/gate_id)` and add a `reentry` field to the ledger (GLM-13).

### HY-18 — SQLite write-lock contention is a POC blocker, not a scale note
**Consensus:** minority (G4A-07, muse #5, RIM-11)
**Evidence.** `T0a`, `T0b`, `ApprovalLedger`, `T2` (FTS5 + sqlite-vec), `T3`, `SealIngest` ("shadow-db swap on bulk"), `SqliteSpanStore` (`POST /api/otel/v1/traces` + span processors) — six logical writers. SQLite allows one writer per DB file even in WAL. During PH03/PH05 parallelism, OTel span batches land exactly when LangGraph commits checkpoints, breaker increments, and seal ingest updates.
**Fix.** G4A-07's three physical files: `governance_state.db` (T0a/T0b/ApprovalLedger/OntRegistry metadata — WAL, `synchronous=FULL`), `rag_index.db` (T2/T3/T4 — read-mostly, safe shadow swap), `observability_spans.db` (WAL, `synchronous=NORMAL`, buffered 250ms/100-span async flush). Related: `sqlite-vec` exact scan OOMs at ~100k chunks (GLM-25 / muse #5 — define PG+pgvector+RLS prod path now); recursive CTEs need depth caps + visited-set + `tenant_id` in every CTE (RIM-16, muse #4); `T1` "evict on thread end" never fires for the long-running ops thread (GLM-20, RIM-17).

---

## Cross-cutting: the four missing specs

HY-01, HY-02, HY-04, HY-05, HY-10 and most of HY-11 share one root cause: **the diagram treats two workflows (delivery + ops) and a shared ontology/RAG plane as one connected graph without defining their interaction contracts** (event vs. direct edge, idempotent start, version pinning, scoped holds, approval invalidation). Kimi's framing is the right correction:

> Treat RIMORA as an **artifact-centric, deterministic state machine with LLM workers**, rather than a supervisor-centric agent swarm.

Writing these four specs resolves ~70% of the P0/P1 mass in one design pass:

| Spec | Resolves |
|---|---|
| Artifact manifest / `GateRequest.request_hash` + invalidation graph | HY-04, HY-05, HY-10 |
| Seal lifecycle state machine (`SEALED → STALE → RESEALED / WAIVED`) | HY-04, HY-05, HY-10, HY-13 |
| Hold / resume record with legal resume targets | HY-02, HY-03, HY-17 |
| Cross-workflow durable event contract (idempotency keys, parent/child run IDs) | HY-01, HY-02, HY-15 |

## Invariants the state machine should make testable

- No entry to `PH04_In` without a sealed test/ontology contract or an explicitly scoped, approved, expiring waiver.
- No seal is created without a matching ledger record; no approval is resumed against a changed `request_hash`.
- No `Gate3` approval when test/ontology hashes mismatch, ontology parity fails, or quarantine caps are exceeded.
- A breaker cap cannot be bypassed; every loop has a finite budget and a reset rule tied to a seal version or explicit human action.
- A rollback or hotfix cannot reach closure while PIR, waiver, regression test, or re-seal obligations remain open.
- Every state mutation emits a ledger/event record and a trace link.
- Prompt/response content never appears outside `ModelGw`/approved model endpoint, including checkpoints, span attributes, events, exceptions, or replay views.
- Cross-tenant retrieval is denied through caches, archives, lineage, and telemetry.
