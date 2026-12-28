# Findings — RIMORA v1.4 Review (MiniMax M4)

Each finding cites the exact nodes/edges in the diagram that constitute the evidence, states the reasoning, and proposes a fix. Severity rubric and the walkthroughs that produced these findings are in [`trace-notes.md`](./trace-notes.md).

Notation: `A --> B` is a normal edge, `A ==> B` a thick edge, `A -.-> B` a dotted edge, as used in the source diagram. "Inbound edges to X" means every edge whose arrowhead terminates at X.

---

## 🔴 Blocking

### MM-01 — Ops plane and ontology loop bypass the Model Gateway

**Evidence:**

- The only LLM fan-in is:
  `Coder & RepoExp & Sup1 & Sup2 & Sup3 & SupShell & SupChange & QaLead & FuncQA & NonFuncQA & IncTriage & PH03_Lead & TddSpec & OntBind & ArchRev & SecThreat & CompRev & PH01_Intake & PH02_Charter -.->|"LLM call"| ModelGw`
- Absent from that list, though they are agentic or classification nodes: `LiveOps` (PH06-S4OPS), `Monitor` (PH07-S4MON), `OntologyEvo`, `EvalFeed`, `EventClass`, `DefectClassify`, `DefectBreaker`, `IncDetect`, `RollbackEval`, `TuningBreaker`, `CRBreaker`, `PIR`, `ExecRollback`.
- `OntologyEvo -.->|"manual + ont spans"| OtelSdk` — it emits spans but has no gateway edge.
- `N1` (D8): "Prompt/response content NEVER leaves Model Gateway … No PII. No IP."
- `ModelGw` is the sole owner of PII redaction, the surrogate token vault, token accounting, cost attribution, routing/fallback, cache, and prompt compression.

**Reasoning:** D8 is a *structural* claim — it holds only if every model call physically transits `ModelGw`. The ops workflow is the longest-running and most autonomous part of the system (it runs unattended, classifies live telemetry, triages incidents, and proposes ontology deltas), and none of its agents are wired through the gateway. Three consequences:

1. **D8 is false for S5.** Prompts and responses from `LiveOps`, `Monitor`, `EventClass`, and `OntologyEvo` may contain production data, customer identifiers, or incident text, and none of it passes redaction or the surrogate vault.
2. **Cost attribution under-reports exactly the spend that runs longest.** `CostDash` and `CostProc` see only delivery-side tokens, so the `CRBreaker` budget guard (`max_cr_per_release`, `max_cr_per_30d`) and any charter budget are computed on a partial picture.
3. **The privacy guarantee becomes unenforceable rather than merely incomplete.** There is no chokepoint where a policy could reject an un-gatewayed call, because the gateway is not on the path.

**Fix:** make the gateway the only egress for model calls, and enforce it rather than documenting it. Concretely: route `LiveOps`, `Monitor`, `EventClass`, `OntologyEvo`, `EvalFeed`, `DefectClassify`, `DefectBreaker`, `IncDetect`, `RollbackEval`, `TuningBreaker`, `CRBreaker`, and `PIR` through `ModelGw`; give the agents no direct provider credentials (egress allowlist at the network/sandbox layer); and add a reconciliation check — gateway-side call count vs. `gen_ai` span count per `thread_id` — that raises an alert on divergence. If `OntologyEvo` and the classifiers are deliberately deterministic, say so on the node so the omission reads as a decision rather than a gap.

---

### MM-02 — `HoldRemediate --"Re-Eval"--> Gate3_HITL` is a governance bypass

**Evidence:**

- `Gate1_Eval ==>|"HOLD"| HoldRisk` (and the same from `Gate2_Eval`, `Gate3_Eval`, `ShellEval`, `EmergEval`, `TuningBreaker`, `CR_HoldOut`, `QaBreaker`, `DefectBreaker`, `OntBreaker`).
- `HoldRisk --> HoldRemediate`.
- `HoldRemediate` has exactly three exits: `-->|"Re-Seal Tests (tests_only)"| Gate2_HITL`, `-->|"Re-Seal Ont (ontology)"| OntologyEvo`, `-->|"Re-Eval"| Gate3_HITL`.
- The only route back to Gate 1 is `HoldRisk ==>|"Escalate"| Gate1_HITL`, which bypasses `HoldRemediate` entirely.

**Reasoning:** `HoldRisk` is a single global sink that receives holds from *every* gate, but `HoldRemediate`'s exits are not parameterised by where the hold came from. A Gate 1 HOLD — an unapproved charter, i.e. feasibility or investment never signed off — can be remediated and re-enter at `Gate3_HITL`, the release gate. Gate 3 approves a cutover; it does not and cannot retroactively approve a charter. So the path

`Gate1_Eval --HOLD--> HoldRisk --> HoldRemediate --"Re-Eval"--> Gate3_HITL --> Gate3_Eval --APPROVE--> DocSeal3`

reaches a sealed release with no Gate 1 approval and no Gate 2 contract seal for the current design. That is the one invariant the whole design exists to protect, and it is reachable in two hops.

**Fix:** `HoldRisk` must carry `origin_gate` (and `origin_workflow`), and remediation must re-enter **that** gate or a stricter one — never a downstream gate. Add the missing `HoldRemediate --> Gate1_HITL` exit for charter-scope holds, and delete or constrain `"Re-Eval" → Gate3_HITL` to holds whose origin is Gate 3. Additionally, note that `HoldRemediate --"Re-Seal Ont"--> OntologyEvo` is an authoring loop entered directly, without the design phase that would normally produce the delta.

---

### MM-03 — `ApprovalLedger` is write-only

**Evidence:**

- Every ledger edge is inbound: `Gate1_Eval -.->|"approval record"| ApprovalLedger`, and identically for `Gate2_Eval`, `Gate3_Eval`, `ShellEval`, `EmergEval`, `ChangeEval`.
- `ApprovalLedger` has **zero** outbound edges anywhere in the diagram.
- The gate chain is `Gate*_HITL --> Gate*_Norm --> Gate*_Eval`, with `Gate*_Norm` described as "Normalize + Policy-as-Code / Validate GateNState" and `Gate*_Eval` as a bare router.
- Ledger schema: `gate_id, thread_id, checkpoint_id, approver, role, decision, artifact_hashes, ont_version, sig`.

**Reasoning:** the schema is correct — `checkpoint_id` binds the approval to a specific interrupt, `artifact_hashes` binds it to specific artifacts, `sig` and `role` bind it to an authority. But nothing consumes any of it. `Gate*_Norm` validates *state*, not the *ledger entry*, and `Gate*_Eval` routes on a decision value that arrives from the interrupt payload. Two failure modes follow:

1. A buggy, mis-sequenced, or compromised router can emit `APPROVE` with no corresponding signed ledger entry, and no node would notice.
2. Re-entry after a hold or a resume can route on a stale decision from a *previous* checkpoint, because no node checks that the decision it is routing on belongs to the checkpoint it is resuming.

The ledger is currently an audit log, not a control. An audit log nobody reads cannot fail a release.

**Fix:** add `ApprovalLedger --verify(gate_id, checkpoint_id, sig, role, artifact_hashes, ont_version)--> Gate*_Norm` for all six gates (including `ShellGate` and `EmergGate`), and make `Gate*_Eval` fail closed — no matching verified entry means no route, plus an escalation. Extend the schema with `supersedes`, `revoked_at`, and `reentry` (`resume(checkpoint_id)` vs `new_thread`) so that a revoked or superseded approval cannot be replayed. Also decide and document the system of record between `ApprovalLedger` (W1) and `T0b` (W4), which both hold governance state.

---

### MM-04 — Three re-entry edges inject tests into a read-only sealed suite

**Evidence:**

- `PH04_In`: "PH04 Entry — Mount Tests & Ont Slice **Read-Only**".
- `TamperGuard`: "Test & Ont Hash **Unchanged** & No Tamper?" → `==>|"Test/Ont Tamper Detected"| MutationPolicy` → `-->|"Denied / Protected Edit"| CodeBreaker`.
- `DocSeal2`: "Lock `test_suite_sha256` & `ont_v`, `seal_status = SEALED`".
- Inbound edges to `PH04_In`, all four of them:
  - `DocSeal2 --> PH04_In` (the legitimate one)
  - `DefectBreaker -->|"1-2 (Pin Failing Test)"| PH04_In`
  - `HotfixOut -->|"re-enter PH04"| PH04_In`, where `HotfixOut` is labelled "Route → PH04 **With Repro Test ID**"
  - `CR_LowOut --> PH04_In`

**Reasoning:** three of the four ways into PH04 require *adding or pinning a test* — the defect-retry path pins a failing test, the hotfix path carries a repro test ID, and a low-risk CR may legitimately need new coverage. But the suite is mounted read-only and hash-guarded against the Gate 2 seal. So each of these paths forces one of two bad outcomes: `TamperGuard` fires and the legitimate work is denied and counted as a coding retry, or the seal is silently violated and Gate 3's hash parity later fails with no defined recovery. Neither is intended; the diagram simply never says how a test gets added after Gate 2.

This is the same defect surfacing in three places, which is the signature of a missing lifecycle state rather than three separate bugs.

**Fix:** introduce a ledgered `test_overlay`: named test IDs, reason, approver, and its own hash, approved at the gate appropriate to the origin (Gate 2 for a defect, `EmergGate` for a hotfix, `ChangeGate` for a CR). `PH04_In` mounts `sealed_suite + approved_overlay` read-only, and `TamperGuard` checks both hashes. `PIR` then converts the overlay into a proper re-seal (`PIR -->|"Backfill test link"| SealIngest` already exists and should carry this). Define the seal state machine explicitly: `SEALED → STALE → RESEALED / WAIVED(scoped)`, with `WAIVED` scoped to named test IDs rather than being a global flag.

---

### MM-05 — Ops workflow lifecycle is broken in both directions

**Evidence:**

*Ops holds landing in a delivery sink:*

- `TuningBreaker ==>|"4+: Hold"| HoldRisk`
- `EmergEval ==>|"HOLD"| HoldRisk`
- `CR_HoldOut --> HoldRisk`
- `HoldRisk`'s only exits: `HoldRemediate` (→ Gate 2 / `OntologyEvo` / Gate 3), `==>|"Escalate"| Gate1_HITL`, `==>|"CANCEL"| ClosedCancelled`. There is no edge back to `LiveOps`, `IncTriage`, `SupChange`, or `EventClass`.

*Ops restarts per release:*

- `DocSeal3 ==>|"start ops workflow"| OpsIn` — unconditional, no guard.
- `HotfixOut --> PH04_In` → … → `DocSealShell --> QaLead` → PH05 → `Sup3 --> Gate3_HITL` → `DocSeal3 ==> OpsIn`.
- `CR_LowOut --> PH04_In` — same full traversal.

**Reasoning:** two distinct lifecycle bugs, both from the delivery⇄ops boundary.

1. **An ops hold can only recover as a delivery revision or a cancellation.** A tuning loop that trips its breaker four times has nothing to do with design or test contracts, yet its only exits are Gate 2, ontology evolution, Gate 3, Gate 1, or project cancellation. Operationally, every ops stall is forced to masquerade as a design change or kill the release.
2. **A hotfix or CR spawns a second concurrent ops workflow for a release that already has one.** The original ops thread only ends at `ChangeGate` closure, so after a hotfix the system has two `LiveOps` loops, two `Monitor` streams, two `EventClass` classifiers classifying the same signals, and two S5 supervisors — with breaker counters in shared `T0b` double-counting. There is no idempotency guard on `OpsIn` and no join back into the existing thread.

**Fix:** split `HoldRisk` into `HoldDelivery` and `HoldOps`, each with workflow-local recovery (`HoldOps → SupChange` / `LiveOps` / `IncTriage`). Make ops start idempotent per `release_id` (`OpsStartGuard`). Add a `PostBuildRouter` so that hotfix and low-risk-CR builds rejoin the *existing* ops thread via `SupChange` instead of traversing the delivery pipeline to `DocSeal3`.

---

### MM-06 — No deployment node, and rollback leaves no record

**Evidence:**

- `Gate3_HITL`: "Gate 3: Release / **Cutover**"; `DocSeal3`: "Gate 3 Seal — **Unlock Ops Workflow**".
- `DocSeal3 ==>|"start ops workflow"| OpsIn --> LiveOps --> Monitor`. There is no node between the seal and live operations that performs a deployment.
- `RollbackEval ==>|"Rollback"| ExecRollback --> PIR`; `T4 -.->|"prior ont snapshot"| ExecRollback`.
- `ExecRollback` has no edge to `ApprovalLedger`, `SealIngest`, or `T0b`.
- `RollbackEval ==>|"Hotfix"| EmergGate` — the rollback/hotfix choice is made by a bare router with no stated evidence requirement.

**Reasoning:** Gate 3 approves a cutover that no node in the diagram performs. There is no rollout, canary, progressive promotion, or post-deploy verification step, and therefore no defined path from a failed deploy to `RollbackEval` — the rollback machinery exists but has no trigger for the most common reason to use it. Meanwhile `ExecRollback` is a production mutation that restores a prior ontology snapshot from the cold archive and writes *nothing*: no ledger entry, no seal supersede, no lineage edge. After a rollback, the rolled-back release's seal is still recorded as current in `T0b` and its lineage is still the newest in `T3`, so the graph's own record of what is running is wrong.

A second-order coupling: rollback reads the prior ontology snapshot from `T4`, which is also the tombstone/superseded tier. Availability of the rollback path depends on cold-archive retention policy.

**Fix:** add `ReleaseExec` (canary → verify → promote) between `DocSeal3` and `OpsIn`, with a failure exit to `RollbackEval`. Add `RollbackRecord → ApprovalLedger + SealIngest(supersede)` so the rolled-back seal is tombstoned and the rollback itself is auditable. Require triage evidence before `RollbackEval` chooses hotfix over rollback, and pin the rollback snapshot at seal time rather than resolving it from `T4` at rollback time.

---

## 🟠 Significant

### MM-07 — Ontology version is not pinned for in-flight builds

**Evidence:**

- `PH04_In` records no `ont_v`; `DocSeal2` locks `ont_v` but nothing binds a *running* build to it.
- `Monitor -.->|"gap signals"| OntologyEvo` and `PIR -.->|"ont delta"| OntologyEvo` — both live in the ops workflow, concurrent with any in-flight delivery.
- `OntologyEvo -->|"candidate eval"| Gate2_HITL` — a new `ont_v` can be approved mid-delivery.
- `Gate3_Norm`: "Normalize + Check Hash Match / **Ont Parity** & Crit Defects == 0".
- `ExecRollback` *does* pin a prior ont snapshot from `T4` — which makes the absence of forward pinning stand out.

**Reasoning:** PH04 and PH05 read their slice through `CtxBroker <--> SliceCompiler <--> OntRegistry`. If the registry advances while a build is in flight, the build either silently switches versions (violating the Gate 2 seal) or continues on stale data with no STALE signal. `Gate3_Norm`'s parity check then compares against a moving target, and its only defined failure exit is `Gate3_Eval --"REVISE / Defects"--> DefectClassify`, which for an ontology defect routes to `OntologyEvo` → Gate 2 → full re-design → PH04 → PH05 → Gate 3. A version-skew problem becomes a full pipeline restart.

**Fix:** `PH04_In` and `PH05` entry write `ont_version` into `T0b`; a registry advance marks all pinned in-flight work STALE and forces an explicit re-pin or re-seal decision. `Gate3_Norm` verifies parity against the *pinned* version, not the current one. Add a Gate 2 `APPROVE (ont-only)` fast path so a semantic-only delta re-seals `ont_v` and notifies pinned builds without re-entering PH04.

---

### MM-08 — Nothing ingests code or ADRs; the cold fallback resurrects tombstones

**Evidence:**

*Read path:*

- `RepoExp & Coder -.->|"Scoped module & test ID"| CtxBroker`
- `PH03_Lead & TddSpec & OntBind -.->|"ADRs, NFRs, Ont, PIRs"| CtxBroker`
- `CtxBroker -->|"semantic query (W5)"| HybridRerank <-->|"tenant index"| T2`

*Write path — the only writer to `T2`:*

- `SealIngest -->|"Index & supersede"| T2` (plus `PH03_Agg -.->|"Draft tags"| SealIngest` and `PIR ==>|"Backfill test link"| SealIngest`)

*Cold fallback:*

- `T4` is "Cold Archive & **Tombstones** — Superseded Seals, Ont vN-1 & CI".
- `T4 -.->|"cold fallback"| HybridRerank`

**Reasoning:** two read-path defects.

1. **The retrieval store is never populated with the things agents retrieve most.** Nothing indexes the repository, source modules, ADRs, SDDs, or NFRs into `T2`. The only writer is `SealIngest`, which handles seals, draft tags, waiver records, and PIR links. So `RepoExp` and `Coder` query a semantic index for "scoped module & test ID" that contains no code, and `PH03_Lead` retrieves ADRs that were never ingested. Either the retrieval plane is aspirational, or an ingestion node is missing from the diagram.
2. **Tombstoned content re-enters live retrieval.** `T4` holds superseded seals and tombstones, and `HybridRerank` falls back to it. A superseded seal or a tombstoned requirement can therefore be returned to an agent as evidence, with nothing marking it as superseded. Compounding this, `PH03_Agg -.->|"Draft tags"| SealIngest` indexes *unsealed drafts*, so `CtxBroker`'s RBAC pre-filter is the only thing standing between an agent and unapproved content — and RBAC is not a seal-status filter.

**Fix:** add an explicit ingestion node for repository code and design artifacts (with chunking, ownership, and re-index-on-commit), and state which tier it writes to. Add a seal-status predicate to the read path: sealed-only by default, drafts and tombstones excluded unless explicitly requested with a reason. Keep `T4` out of the default retrieval path; if cold fallback is retained, return results flagged `superseded` and never count them as evidence for a gate.

---

### MM-09 — `EvalFeed` mutates governance with no gate

**Evidence:**

- `EvalFeed`: "EvalReview & Replay Feed — reads aggregates → proposes policy / ont delta / breaker changes → **human-approved**".
- Its five outbound edges: `-.->|"proposed policy change"| PolicyEng`, `-.->|"ont gap candidate"| OntologyEvo`, `-.->|"threshold tuning"| CodeBreaker`, `-.->|"threshold tuning"| QaBreaker`, `-.->|"budget recalibration"| CRBreaker`.
- No gate, interrupt, or ledger node appears on any of those five paths.

**Reasoning:** the node label asserts human approval, but the topology does not implement it. As drawn, an aggregate-driven feed can rewrite policy-as-code, propose ontology deltas, and retune three breaker thresholds — including the CR budget guard — without passing through `ChangeGate`, `Gate2_HITL`, or `ApprovalLedger`. Since breakers are the only thing bounding every retry loop in the system, an ungated path that raises their thresholds is a way to disable the loop bounds. It also inverts the design's own pattern: every other route into `PolicyEng` comes from a `*_Norm` policy node.

A related tension: "Replay" in the node name conflicts with D8, which forbids prompt/response content from leaving the gateway. Only metadata replay is possible by construction, so the name over-promises.

**Fix:** route all five proposals through `ChangeGate` (or a dedicated `PolicyChangeGate`) with an `ApprovalLedger` entry, and make the proposal an artifact with a diff and a rationale rather than a dotted edge. Rename to `TraceReplay & Policy Proposal Feed` and state that content-level replay is out of scope by D8. Add a floor so a proposal cannot raise a breaker threshold above a policy maximum.

---

### MM-10 — The retrieval classifier over-promises, and registry edges are bidirectional

**Evidence:**

- `CtxBroker`: "Context Broker — RBAC Pre-Filter + Budget — query classifier: `lineage | semantic | ontology | both`".
- Its retrieval edges: `CtxBroker -->|"lineage query (W5)"| GraphQuery`, `CtxBroker -->|"semantic query (W5)"| HybridRerank`, `CtxBroker <-->|"scoped slice"| SliceCompiler`.
- There is no `ontology` query edge and no fusion/merge node for `both`; `RRF` appears only inside `HybridRerank`.
- `CtxBroker <-->|"scoped slice"| SliceCompiler` and `SliceCompiler <--> OntRegistry` are both bidirectional.

**Reasoning:** the classifier enumerates four cases and wires two. An `ontology` query has no target, and a `both` query has no fusion step — RRF is a reranker inside one retriever, not a cross-source merge, so a lineage result and a semantic result cannot be reconciled or de-duplicated. Implementers will either silently drop the unwired cases or invent a merge that the diagram does not sanction.

The bidirectional edges are a separate problem. `OntRegistry` is the canonical, versioned, SHA-256'd semantic layer, and `DocSeal2` seals `ont_v` against it. A `<-->` from `SliceCompiler` to `OntRegistry` implies the compiler can write the registry — i.e. mutate canonical types outside the `OntologyEvo → Gate2` approval path. The same applies to `CtxBroker <--> SliceCompiler`: a broker should consume a slice, not produce one.

**Fix:** either wire the `ontology` and `both` cases (an ontology retriever over `T3`'s `ont_types/edges`, plus an explicit fusion node with a dedupe key and a budget split) or delete them from the classifier label. Make `OntRegistry → SliceCompiler → CtxBroker` strictly one-directional and read-only, and state that the only writer to `OntRegistry` is the `OntologyEvo → Gate2 → DocSeal2` path.

---

### MM-11 — Two verification authorities in PH04

**Evidence:**

- `TamperGuard -->|"Pass"| SecVerify --> ReflectEval`, where `SecVerify` is "Verify + TDD Suite — Unit | Lint | SAST | Red→Green".
- `ReflectEval`: "All Sealed Tests Green?" → `-->|"Green"| CmdPolicy` → `-->|"Allowlisted"| ExecSandbox`.
- `ExecSandbox`: "Sandboxed Runner — **Signed Build + Test Report**".
- `DocSealShell`: "Build Artifact Seal — Attach Evidence IDs" ← `ExecSandbox`.

**Reasoning:** the TDD suite runs twice — once in `SecVerify`, which is the node that decides "green" and drives the coding breaker, and once in `ExecSandbox`, which produces the signed test report whose evidence IDs are attached to the build seal. The diagram never says which result is authoritative. If they disagree (a flaky test, a different environment, a different runner version), the loop can converge on `SecVerify`'s green while the sealed evidence says otherwise, and `Gate3_Norm`'s "Crit Defects == 0" and hash checks are computed over evidence from a different run than the one that gated the loop.

The ordering is also odd: the shell policy gate sits *after* the tests are green, so the sandbox that produces the authoritative artifact is reached only after an unsandboxed verifier has already declared success.

**Fix:** designate one authoritative runner. Recommended: `SecVerify` performs static checks only (lint, SAST, type checks) and `ExecSandbox` is the sole executor of the sealed suite, with `ReflectEval` reading the sandbox's signed report. If both must run for latency reasons, state the precedence and require the seal to reference the sandbox run's evidence IDs explicitly.

---

### MM-12 — "Mandatory" PIR backfill is unenforceable

**Evidence:**

- `PIR`: "PIR & Backfill Queue — **Mandatory** Regression & Ont Delta".
- `PIR -->|"Backfill CR"| SupChange`; `PIR -->|"Stabilized"| LiveOps`; `PIR ==>|"Backfill test link"| SealIngest`.
- `ChangeEval -->|"APPROVE Closure"| DocSealOps --> PH08_Closure --> ClosedDone`.
- No node on the closure path reads the PIR queue.

**Reasoning:** the queue is labelled mandatory, but nothing enforces it. A hotfix that entered under `seal_status = WAIVED` can be stabilised, routed to `SupChange`, approved for closure, and archived with its regression backfill and ontology delta still outstanding. Because the waiver is never converted back into a seal (there is no `WAIVED → RESEALED` transition anywhere), the release closes with a permanently waived test contract. The word "mandatory" is doing work that the topology does not.

**Fix:** add a closure precondition — `ChangeNorm` must verify the PIR queue is drained (or that each open item has a ledgered deferral with an owner and a due date) before `ChangeEval` can emit `APPROVE Closure`. Add the `WAIVED → RESEALED` transition, executed by `PIR` when the backfill lands.

---

### MM-13 — No runtime budget stop and no separation of duties

**Evidence:**

*Budget:*

- `PH02_Charter`: "Scope + SLA + **Test Budget**" — no downstream consumer.
- `CRBreaker`: "CR Budget Guard — `max_cr_per_release`, `max_cr_per_30d`" — the only enforced budget.
- `CtxBroker`: "RBAC Pre-Filter + **Budget**" — a retrieval budget, not a spend budget.
- `ModelGw`: "token accounting / cost attribution" — measures, does not stop.
- `CostProc` → `SqliteSpanStore` → `CostDash` — reporting only.

*Separation of duties:*

- `ApprovalLedger` has a `role` column, but no node states which roles may approve which gate.
- `SupShell` (context S4) sits between `Coder` and `ShellGate`; `CodeBreaker ==>|"3: Sup"| SupShell` also routes build failures into the same supervisor.

**Reasoning:** every loop has a breaker, so runaway *iteration* is bounded — but a single node invocation is not. An agent can spend an unbounded amount within one `Coder` or `PH03_Lead` call, and nothing in the runtime stops it; cost is only observed after the fact in a dashboard. The charter's test budget is never read by anything, so it is documentation rather than a control.

On separation of duties: the ledger records `role`, which implies an authority model that the diagram never states. Nothing prevents an authoring agent's supervisor from approving its own `ShellGate`, and nothing prevents the same role from approving Gate 2 and Gate 3 for the same release. For a design whose central claim is governed autonomy, the authority table is the missing artefact.

**Fix:** add a `BudgetGuard` that reads the charter budget and a token ledger and enforces a hard stop at `ModelGw` (per node, per phase, per thread), plus a per-gate approver-role table (with a rule that no agent may approve a gate for work it authored, and Gate 2/Gate 3 require distinct approvers). Wire `PH02_Charter`'s test budget into `PH04`/`PH05` policy gates.

---

### MM-14 — Breaker scope/reset, supervisor conflation, and tamper-as-retry

**Evidence:**

- Counters: `CodeBreaker & QaBreaker & DefectBreaker & CRBreaker & TuningBreaker -->|"counter inc"| T0b`, plus `OntBreaker -->|"counter inc"| T0b`. No reset edges exist anywhere.
- `T0b`: "Governance State (W4) — `breaker_counters`, `seal_hashes`, `ont_versions`, `budget_ledger`" — shared across both workflows.
- `CodeBreaker ==>|"3: Sup"| SupShell` and `CmdPolicy -->|"Needs Approval"| SupShell` — two different meanings, one node.
- `TamperGuard ==>|"Test/Ont Tamper Detected"| MutationPolicy -->|"Denied / Protected Edit"| CodeBreaker`.
- `CodeBreaker -->|"1-2"| Coder` — the retry target is the same agent that produced the tamper.

**Reasoning:** three related defects.

1. **Counter scope and reset are undefined.** Nothing says whether a counter is per thread, per phase instance, per release, or per defect, and nothing resets it. A long-lived ops thread accumulates tuning counts across releases and will eventually trip `4+: Hold` spuriously; conversely, opening a new thread trivially evades `4+`. `CRBreaker` is the only breaker with explicit windows, which is the pattern the rest need. Because counters live in `T0b` shared by both workflows, delivery and ops can also contaminate each other's view.
2. **`SupShell` conflates escalation with authorisation.** A third failed coding attempt and a shell command needing approval both land on the same supervisor and then on the same human interrupt. So a routine build failure stalls on a human, and a routine permission request is treated as an escalation. These should be different nodes with different authorities — one agent-level, one human-level.
3. **Tampering is treated as a retryable attempt.** A test or ontology hash change is a security event, not a failed attempt. As drawn it increments a coding counter, and after two denials the same `Coder` is invited to try again. Nothing marks the seal STALE, nothing records the attempt as evidence, and nothing escalates on a first occurrence. There is also no legitimate path for an *approved* contract change through `MutationPolicy` — every protected edit is denied.

**Fix:** define scope and reset per breaker in `T0b` (e.g. scoped to `phase_instance_id`, reset on successful seal, delivery and ops counters namespaced separately). Split `SupShell` into `SupEscalate` (agent-level, bounded) and `ShellGate` (human-level). Route `TamperGuard` failures to an evidence record plus an immediate escalation, mark the seal STALE, and add an `APPROVED_OVERLAY` exit from `MutationPolicy` for ledgered test additions (see MM-04).

---

### MM-15 — `McpGw` is reachable directly, bypassing `ActionValidator`

**Evidence:**

- `Coder & ExecSandbox & FuncQA & NonFuncQA & Monitor -.-> McpGw` — direct, unlabelled.
- `ActionValidator -->|"allowed"| McpGw`, with `ActionValidator` described as "Typed Action Validator — Preconditions, RBAC, Field Guards & Refusal Reason Codes" and `ActionValidator -.-> PolicyEng`.
- `McpGw`: "MCP Tool Gateway — Tool allowlists per phase".

**Reasoning:** the typed-action path is the design's best safety idea — preconditions, RBAC, field guards, and machine-readable refusal codes before a tool call. But five agents, including `Monitor` in the ops workflow, reach the gateway directly. The phase-scoped allowlist in `McpGw` is a coarser control than `ActionValidator` and does not enforce preconditions or field guards, so a direct edge silently downgrades the caller to the weaker policy. Two chokepoints with different rule sets will drift, and the drift will be invisible because both write spans to the same store.

There is also a second execution path — shell via `CmdPolicy → ExecSandbox` — governed by `CmdPolicy` and `PolicyEng` rather than by `ActionValidator`. So the system has two egress chokepoints for two execution modes and no single place where "what may this agent do right now" is answered.

**Fix:** make `ActionValidator` the only inbound edge to `McpGw` and delete the direct edges (or mark them explicitly as read-only telemetry paths that cannot mutate). Route shell execution through the same validator with a different action type, so preconditions, RBAC, and refusal codes apply uniformly. Emit refusal reason codes as span attributes so `CostDash`/`EvalFeed` can see denied actions.

---

## 🟡 Minor

### MM-16 — Phase IDs collide with swimlanes; `Sup2` is in the wrong lane

**Evidence:** `LiveOps["PH06-S4OPS: Live Ops & SLOs"]` and `Monitor["PH07-S4MON: Telemetry"]` sit inside `subgraph S5`, but carry an `S4` prefix — the prefix used by the coding lane (`PH04-S4EXP`, `PH04-S4BLD`, `PH04-S4SHL`). `Sup2["Supervisor: Design/TDD Briefing (context: S2)"]` is declared inside `subgraph S3`, so swimlane 2 contains no supervisor node at all.

**Reasoning:** if phase IDs are parsed anywhere (policy allowlists per phase, span attributes, breaker scoping), the `S4` prefix on ops nodes collides with the coding lane. And the supervisor placement contradicts `SupSvc`'s claim of "5 isolated invocation contexts: S1 | S2 | S3 | S4 | S5", since S2 has no supervisor in its own lane.

**Fix:** renumber ops nodes to `PH06-S5OPS` / `PH07-S5MON`, and either move `Sup2` into S2 or annotate it as S3-hosted-but-S2-scoped.

---

### MM-17 — `BffOtlpRoute` has no producers and no authn

**Evidence:** `BffOtlpRoute["BFF OTLP Ingest — POST /api/otel/v1/traces"] -->|"persistOtlpBatch"| SqliteSpanStore`. There are no inbound edges. `OtelSdk` writes to `SqliteSpanStore` through `GenAiProc → CostProc`, not through the route.

**Reasoning:** the ingest endpoint is dangling, which raises an architectural ambiguity: if everything runs in the Next.js BFF, the SDK path covers it and the route is unnecessary; if agents, the sandbox, and the ops workflow run in separate processes, they cannot use the BFF's SDK provider and must export OTLP to this route — in which case the route is load-bearing and currently has no producers, no authn/authz, and no tenant validation. As drawn, an unauthenticated endpoint can write spans into the same store that feeds cost dashboards, breaker tuning proposals, and audit views, which is a spoofing and cost-manipulation vector.

**Fix:** decide the deployment topology and either delete the route or wire the external producers (`ExecSandbox`, `Monitor`, worker processes) into it with mTLS or a signed token, tenant validation, and a per-tenant rate limit. Route ingested spans through the same processors as SDK spans so `CostProc` cannot be bypassed.

---

### MM-18 — `T0a` has zero edges; no correlation convention

**Evidence:** `T0a["T0a: LangGraph Checkpointer — thread_id, node outputs, interrupts (graph-owned)"]` has no inbound or outbound edges. `Gate*_Norm -.->|"gate spans"| OtelSdk` and the agent/platform span edges exist, but no graph-level span source does.

**Reasoning:** the checkpointer is annotated as graph-owned, which is correct, but it emits no spans. So node boundaries, attempt numbers, breaker counts, interrupt/resume events, and checkpoint writes are absent from traces — the exact events needed to explain why a breaker tripped or why a gate re-entered. There is also no stated correlation convention linking a trace to an approval (`gate_id`, `checkpoint_id`) or to a seal (`artifact_hashes`), so correlating "which run produced the artifact this approval covers" requires joining on attributes that no node is obliged to emit.

**Fix:** instrument the graph (node enter/exit, attempt index, breaker counter, interrupt/resume, checkpoint id) into `OtelSdk`, and mandate a correlation attribute set on every span: `rimora.thread_id`, `rimora.run_id`, `rimora.phase`, `rimora.gate_id`, `rimora.checkpoint_id`, `rimora.seal_id`, `ont.version`. Keep `T0a` graph-owned and explicitly outside the RAG tiers.

---

### MM-19 — No graph-level error, timeout, retry, or dead-letter path

**Evidence:** no node in the diagram represents a tool failure, model timeout, provider outage, or unhandled exception. `ModelGw` lists "routing + fallback + cache", but there is no edge for a failed fallback.

**Reasoning:** LangGraph is a state machine over fallible operations. Every node here calls a model, a tool, a sandbox, or a database. With no error path, an exception is either an unhandled graph failure (thread dies silently, `T0b` counters stale) or an implicit retry that is invisible to the breakers. Neither is acceptable in a system whose loop bounds are its main safety mechanism.

**Fix:** define per-node retry policy (max attempts, backoff, which errors are retryable), a node-level timeout, and a dead-letter path that routes unrecoverable failures to a hold with the error attached. Count retries in `T0b` so breaker thresholds include infrastructure failures rather than hiding them.

---

### MM-20 — Unowned pricing table, unowned signing keys, no span retention

**Evidence:** `CostProc["TokenCostProcessor (D4) — rimora.cost_usd from pricing table"]` — the pricing table has no node, owner, or version. `ExecSandbox["Sandboxed Runner — Signed Build + Test Report"]` — signing keys are unowned. `SqliteSpanStore` has "append-only triggers" but no retention, rotation, or size cap.

**Reasoning:** cost figures feed `CRBreaker` budget decisions and `EvalFeed` recalibration proposals, so a stale or wrong pricing table silently distorts governance decisions. Signed builds imply a key whose custody, rotation, and access policy are unstated — and `Coder` reaches the sandbox. Append-only span storage in SQLite grows without bound; at production span volume it becomes a write-lock and disk-pressure problem, and there is no archival path to `T4`.

**Fix:** version the pricing table with an owner and an effective date, and record the pricing version on the span. Name a custodian and rotation policy for build signing keys, and keep them out of the agent's reach. Define span retention (hot window, rollup to aggregates, cold archive) and a size cap with an alert.

---

### MM-21 — Seal emission has no idempotency key

**Evidence:** `DocSeal1 & DocSeal2 & DocSeal3 & DocSealShell & DocSealOps -->|"seal hash"| T0b` and `==>|"Seal + sha256"| SealIngest`. `HoldRemediate ==>|"STALE hash check"| SealIngest`.

**Reasoning:** re-sealing after a hold, a remediation, or a resumed interrupt emits a second seal for what may be identical artifacts. Without an idempotency key or supersede semantics, `T3` accumulates duplicate lineage edges and `T0b` holds multiple `seal_hashes` for one release with no ordering. `SealIngest`'s "shadow-db swap on bulk" also runs against the same SQLite file that `HybridRerank` reads, so a bulk re-index has no stated isolation from live reads.

**Fix:** key seals by `(release_id, gate_id, artifact_hashes)` and make re-emission idempotent; add explicit `supersedes` edges for genuine re-seals. Give bulk re-index a read-isolated path (snapshot or separate reader connection) and state the consistency model between `SealIngest`'s four writes (`T1`–`T4`), which currently have no transaction boundary.

---

### MM-22 — No legend; `W` and `D` identifiers undefined

**Evidence:** three edge styles are used with distinct meanings (normal `-->` for control flow, thick `==>` for holds/escalations/seals, dotted `-.->` for evidence, wiring, and proposals) with no legend. `ApprovalLedger (W1)`, `T0b: Governance State (W4)`, `GraphQuery Lineage (W5)`, and `D1`–`D8` in the observability plane are referenced but never defined; `W2` and `W3` do not appear at all.

**Reasoning:** the edge styles carry real semantics — dotted edges in particular mix "writes a record" (ledger), "reads context" (broker), and "proposes a change" (`EvalFeed`) — so a reader cannot tell a control edge from an annotation. Undefined `W` numbers suggest a workstream decomposition that the diagram references without including, and the `W2`/`W3` gap makes it unclear whether tiers or workstreams are missing.

**Fix:** add a legend, split dotted edges into distinct styles (record write vs. context read vs. proposal), and either define `W1`–`W5` in a note or drop the references.

---

### MM-23 — `delivery_intent.mode` is captured and never used

**Evidence:** `PH01_Intake`: "delivery_intent.mode: `NEW | ENHANCEMENT | BUG_FIX`". No downstream node or edge reads it.

**Reasoning:** a bug fix and a new product surface do not warrant the same governance depth, yet the graph routes both through the full charter → design → Gate 2 → TDD → Gate 3 pipeline. The mode is the natural input for scaling gate depth, test budget, breaker thresholds, required reviewers (a bug fix rarely needs `CompRev`), and CR budget. Captured-and-unused state is worse than absent state, because it implies a routing decision that never happens.

**Fix:** consume `delivery_intent.mode` at `PH02_Charter` and `Gate*_Norm` to select a governance profile (required reviewers, minimum test budget, breaker thresholds, whether `SecThreat`/`CompRev` are mandatory), and record the selected profile in `T0b` so the audit trail shows what was waived and why.
