# RIMORA v1.4 — Findings and Reasoning

Reviewer: DeepSeek V4.1 Flash 1214  
Date: 2026-12-28  
Artifact: `RIMORA-v1.4-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF`

Each finding lists the nodes/edges it concerns, the reasoning that led to it, the recommended fix, and an acceptance criterion that can be turned into a test or design check.

---

## Critical

### DSF-01 — PH04 has no runnable Red->Green test loop

**Affected nodes/edges**

- `RedGate --> "Red Confirmed / Waived" --> RepoExp --> Coder --> TamperGuard`
- `TamperGuard --> "Pass" --> SecVerify --> ReflectEval`
- `ReflectEval --> "Green" --> CmdPolicy --> "Allowlisted" --> ExecSandbox --> DocSealShell --> QaLead`
- `CmdPolicy --> "Needs Approval" --> SupShell --> ShellGate --> ExecSandbox`

**Reasoning**

`ReflectEval` asks whether all sealed tests are green, but the only execution node shown (`ExecSandbox`) is reached only after `ReflectEval` has already routed on “Green” and `CmdPolicy` has allowed the command. `SecVerify` is a plain node with no connection to a runner, and `RedGate` has no runner either.

So the loop as drawn is circular:

- To decide `ReflectEval`, tests must already have run.
- To run tests, the graph requires passing `ReflectEval` and the shell policy.

Either `SecVerify` is implicitly running tests (then it is an unshown, unsandboxed runner with no signed evidence path), or the execution path is missing. In either case the coder cannot get iterative failing-test feedback before final green, and the Red baseline cannot be confirmed by an actual run.

A secondary problem is that `ShellGate` is used to approve the final sandbox run even for ordinary sealed-test execution. That makes the HITL shell gate part of every successful build, not just elevated/privileged commands, and blurs the distinction the design otherwise makes between test execution and arbitrary shell.

**Recommended fix**

Define two explicit execution modes:

1. **TestRunner / BuildRunner (sandboxed, auto-allowlisted)**: executes only the sealed test suite and approved build commands inside the sandbox, returns signed evidence to `RedGate`, `SecVerify`, and `ReflectEval`. It is the normal loop executor and does not need a human shell interrupt for sealed, allowlisted test commands.
2. **ShellGate (HITL)**: only for elevated, network, dependency-install, privileged, or arbitrary commands; approval is bound to a hash of the structured argv, scope, and expiry.

Add explicit edges along the lines of:

```mermaid
RedGate -->|"Red Confirmed"| TestRunner
SecVerify <-->|"run sealed tests / lint / SAST"| TestRunner
TestRunner -->|"signed result"| ReflectEval
ReflectEval -->|"Fail"| CodeBreaker
ReflectEval -->|"Green"| CmdPolicy
CmdPolicy -->|"Sealed build allowed"| BuildRunner
BuildRunner -->|"signed artifact + report"| DocSealShell
```

`SecVerify` should not be the executor; it should consume signed evidence from the runner. If the same `ExecSandbox` is the runner, make its dual role explicit and show the edges.

**Acceptance**

- A trace from `PH04_In` to `DocSealShell` exists in which every `ReflectEval` decision has a preceding signed execution record from the sandbox.
- No HITL shell interrupt is required for a sealed, allowlist-only Red->Green iteration, unless the policy explicitly requires it.
- The same runner evidence is attached to `DocSealShell`.

---

### DSF-02 — Pinned regression test conflicts with the sealed test hash and read-only test mount

**Affected nodes/edges**

- `PH04_In(["PH04 Entry — Mount Tests & Ont Slice Read-Only"])`
- `TamperGuard{"Test & Ont Hash Unchanged & No Tamper?"}`
- `DefectBreaker --> "1-2 (Pin Failing Test)" --> PH04_In`
- `HoldRemediate --> "Re-Seal Tests (tests_only)" --> Gate2_HITL`
- `DocSeal2` locks `test_suite_sha256` and `ont_v`

**Reasoning**

`DefectBreaker` routes a code defect back to `PH04_In` with a “Pin Failing Test” step. Pinning a regression test adds or changes a test in the suite, which changes `test_suite_sha256`. But `PH04_In` mounts tests “Read-Only” and `TamperGuard` requires the test hash to be unchanged.

Only two outcomes are possible:

- The pinned test is added outside the hashed suite, in which case it is not actually protected by the seal and `TamperGuard`/`Gate3_Norm` do not verify it.
- The pinned test updates the sealed suite, in which case the build necessarily arrives at `TamperGuard` with a changed test hash and is flagged as tampering.

The same tension exists for `HoldRemediate --> tests_only --> Gate2_HITL`: a test-only re-seal changes the sealed contract, but the graph does not show how the new hash is versioned, who approves the amendment, or how PH04 resumes with the new sealed version.

**Recommended fix**

Pick one of these models and encode it:

**Option A — Amend and re-seal (preferred for contract rigor):**

- Pinned test creates a new test-contract version `vN+1` through an explicit `TestAmendment` step and a designated approval (Gate 2, or a delegated test-only seal authority).
- The new `test_suite_sha256` is written to `T0b` and `ApprovalLedger` with `parent_seal_id`, `seal_version`, and `reason`.
- `PH04_In` receives the new sealed hash and pins it for the thread.
- The re-entry edge goes through the amendment step, not directly from `DefectBreaker` to `PH04_In`.

**Option B — Separate additive suite:**

- Keep the sealed suite immutable; add a separately hashed `regression_suite_hash` that is integrity-protected and verified alongside `test_suite_sha256`.
- Both hashes travel through `TamperGuard`, `DocSealShell`, and `Gate3_Norm`.
- A defect closes only when the pinned regression test is in that protected suite.

In both options, define what happens to `tests_only` re-seal: it should produce a new seal version and a resume target. It should not silently re-enter `PH04_In` as though nothing changed.

**Acceptance**

- No edge from a defect/QA path to `PH04_In` can change tests without creating a new verified test-contract version (or adding to a protected additive suite).
- `TamperGuard` can distinguish “unauthorized test mutation” from “new approved sealed version vN+1”.
- A sealed hash is never overwritten in place; versions form a lineage.

---

### DSF-03 — Global `HoldRisk` loses origin; `REJECT`/`HOLD` semantics are inconsistent; recovery paths are incomplete

**Affected nodes/edges**

- `HoldRisk` has incoming edges from Gate 1/2/3, `EscHold`, QA breaker, `DefectBreaker`, `OntBreaker`, `CR_HoldOut`, `TuningBreaker`, `EmergEval`, and `ChangeEval`.
- `HoldRisk --> HoldRemediate`
- `HoldRemediate --> "Re-Seal Tests (tests_only)" --> Gate2_HITL`
- `HoldRemediate --> "Re-Seal Ont (ontology)" --> OntologyEvo`
- `HoldRemediate --> "Re-Eval" --> Gate3_HITL`
- `HoldRisk ==> "Escalate" --> Gate1_HITL`
- `HoldRisk ==> "CANCEL" --> ClosedCancelled`
- `Gate1_Eval ==> "HOLD" --> HoldRisk`; `Gate1_Eval ==> "REJECT" --> ClosedCancelled`
- `Gate2_Eval ==> "HOLD / REJECT" --> HoldRisk`; `Gate3_Eval ==> "HOLD / REJECT" --> HoldRisk`

**Reasoning**

`HoldRisk` is drawn as one node, so it cannot remember which phase, gate, thread, seal version, or loop produced the hold. Its exits are fixed and delivery-centric:

- **Wrong escalation:** `Escalate --> Gate1_HITL` sends a Gate 3, QA, CR, tuning, or emergency hold back to investment feasibility approval. That discards the actual reason for the hold.
- **Missing return routes:** Gate 2 holds have no route back to PH03/PH04/PH05 after remediation; Gate 1 has no remediation route except “Escalate”; coding and QA holds have no explicit return to their origin; CR and tuning holds cannot return to `ChangeGate`/`LiveOps`.
- **REJECT is not terminal:** Gate 2 and Gate 3 merge `HOLD / REJECT` into `HoldRisk`, which offers `HoldRemediate` and `Escalate`. A rejected contract or release can therefore be remediated or escalated as if it were a hold. Gate 1 treats `REJECT` as terminal, so semantics differ by gate.
- **Cancel bypasses closure:** `CANCEL --> ClosedCancelled` skips `PH08_Closure` (RTM, archive). A cancelled release or change may leave unarchived lineage and retrieval artifacts.
- **No hold state is recorded:** `HoldRisk` has no ledger/OTel edge, so hold reasons, budgets, and decisions are not auditable as a first-class state.

**Recommended fix**

Replace `HoldRisk` with a persisted **HoldRecord** plus a router:

- HoldRecord fields: `hold_id`, `tenant_id`, `thread_id`, `release_id`, `origin_gate`, `origin_phase`, `seal_version`, `artifact_hashes`, `reason_code`, `defect_class`, `budget_remaining`, `created_at`, `expires_at`, `approval_id`.
- Router reads the origin and sends the hold to the matching remediation path. Representative map:

| Origin | Primary remediation / resume target |
|---|---|
| Gate 1 | `Sup1` / `PH02_Charter` (revise charter), or terminal reject |
| Gate 2 | `PH03_Lead` / authoring, then Gate 2 re-seal |
| Gate 3 | `DefectClassify` -> remediation -> `PH05`/`Gate3` re-verification |
| PH04 coding | `PH04_In` with pinned repro test / `Coder`, or Gate 2 if contract change |
| PH05 QA | `QaLead` / `DefectClassify`, or Gate 2 for contract/ontology change |
| Ontology drift | `OntologyEvo` -> candidate eval -> Gate 2 -> PH05/Gate3 |
| CR cap / hold | `SupChange` / `ChangeGate` (budget decision, defer, cancel) |
| Tuning cap | `SupChange` / ops hold, with rollback of tuning if needed |
| Emergency hold | `SupChange` / `ChangeGate`, with incident thread preserved |

- Make `REJECT` terminal at every gate (to a `ClosedRejected` state that still records the decision; cancellation goes through `PH08` archive or a minimal closure record).
- Keep `HOLD` recoverable only with a valid HoldRecord and budget; if the budget or SLA expires, escalate to a supervisor or cancel via the governed closure path.
- Record hold creation, decisions, re-entry, and cancellation in `ApprovalLedger`/event log and emit OTel spans.
- Provide a `HoldBreaker`/SLA timer so holds cannot sit forever without escalation.

**Acceptance**

- Every hold has a stored origin and an allowed resume path that does not route through an unrelated phase.
- A `REJECT` at Gate 1, Gate 2, or Gate 3 is terminal and cannot be remediated.
- Cancellation produces an archive/closure record (or a documented minimal closure) rather than dropping lineage.

---

### DSF-04 — Breaker accounting is incomplete; reset rules undefined; escalation conflated with `ShellGate`; tampering is retryable

**Affected nodes/edges**

- `DefectClassify --> "code" --> DefectBreaker --> "1-2" --> PH04_In`
- `DefectClassify --> "ontology" --> OntologyEvo`, `"design" --> PH03_Lead`, `"contract" --> Gate2_HITL` (no breaker on these branches)
- `Gate2_Eval --> "REVISE" --> PH03_Lead` (no counter)
- `Gate1_Eval --> "REVISE" --> PH02_Charter` (no counter)
- `CodeBreaker --> "1-2" --> Coder`; `--> "3: Sup" --> SupShell --> ShellGate`; `--> "4+ / Cap" --> EscHold --> HoldRisk`
- `QaBreaker --> "1-2" --> QaLead`; `--> "3+" --> HoldRisk`
- `TamperGuard ==> "Test/Ont Tamper Detected" --> MutationPolicy --> "Denied / Protected Edit" --> CodeBreaker`
- All breaker nodes `-->|"counter inc"| T0b`

**Reasoning**

**Incomplete counting.** Only `code` defects flow through `DefectBreaker`. `ontology`, `design`, and `contract` defects bypass it, so the cycles:

- `Gate2_Eval --> REVISE --> PH03_Lead --> TddSpec/OntBind/... --> PH03_Agg --> Sup2 --> Gate2_HITL --> Gate2_Eval`
- `DefectClassify --> design --> PH03_Lead --> ... --> Gate3 ... --> DefectClassify`
- `DefectClassify --> ontology --> OntologyEvo --> Gate2_HITL --> ...`

have no visible bound. Gate 1 `REVISE` is also unbounded. Repeated design/contract failure is exactly the situation the breakers are meant to stop.

**Counter reset undefined.** The only edges are `counter inc` to `T0b`. Nothing shows what resets a counter after success, after a new seal, after a human override, or when a new thread/release begins. Without reset rules, counters either accumulate across unrelated work and trigger false holds, or reset implicitly and never fire.

**Scope undefined.** “1-2 / 3 / 4+” does not say whether the count is per thread, per gate, per defect class, per seal version, or globally. A code defect after a test-only re-seal would behave differently under each choice.

**Escalation conflated with shell approval.** `CodeBreaker --> "3: Sup" --> SupShell --> ShellGate --> ShellNorm --> ShellEval`. `SupShell` is the supervisor context for build/shell policy. Sending a failing coding loop to `ShellGate` means a supervisor must approve a shell command to continue coding. The supervisor review and the shell gate are different decisions, and mixing them makes the breakers hard to reason about and audit.

**Tampering treated as a normal failure.** `TamperGuard --> "Test/Ont Tamper Detected" --> MutationPolicy --> "Denied / Protected Edit" --> CodeBreaker --> "1-2" --> Coder`. On attempts 1–2, a detected tamper is routed back to the coder as if it were an ordinary test failure. A tamper event should be a hard security hold, not a retry opportunity. `MutationPolicy` may legitimately deny an accidental protected edit, but that should be distinguished from an adversarial tamper signal (hash mismatch, out-of-band file modification, repeated attempts).

**Recommended fix**

- Introduce one generic **AttemptBudget** service with keys `(tenant_id, thread_id, release_id, phase, gate, loop_kind, defect_class, seal_version)`.
- Every looping edge (`REVISE`, `Fail`, breakers, `QaBreaker`, flake reruns, `OntBreaker`, `CRBreaker`, `TuningBreaker`) must increment the matching counter atomically with the transition. Counter increment and transition decision should be in the same transaction/event record, not a separate dotted edge to `T0b`.
- Count **all** defect classes and gate revisions, not just code defects.
- Define reset rules explicitly: on new seal version, on explicit approved reset (recorded in ledger), on new release, and never on mere thread rewind.
- Add a distinct `SupervisorReview` node for “3: Sup” paths; keep `SupShell`/`ShellGate` only for shell-command approval.
- Tamper detection goes to a hard `SecurityHold` / incident path with ledger and OTel recording, not to `CodeBreaker`. If accidental edits are possible, have `MutationPolicy` emit a separate `protected_edit_denied` event that may be retryable with the same counter.

**Acceptance**

- Every cycle in the graph has a finite budget and an explicit counter key.
- A property test can show that no path can exceed N iterations without reaching a hold, supervisor review, or terminal state.
- Tamper events never route back to `Coder`.
- `T0b` counters can be reconstructed from the event/ledger history.

---

### DSF-05 — Delivery and Ops are two writers to one release; ops workflow restarts per seal; main path has no closure route

**Affected nodes/edges**

- `DocSeal3 ==> "start ops workflow" --> OpsIn`
- `HotfixOut --> "re-enter PH04" --> PH04_In`
- `CR_LowOut --> PH04_In`
- `CR_HighOut --> PH02_Charter`
- `ChangeEval --> "APPROVE Closure" --> DocSealOps --> PH08_Closure --> ClosedDone`
- `DocSeal1/2/3/Shell/Ops` all write seal hashes to `T0b` and all feed `SealIngest`

**Reasoning**

The diagram says S5 is a **separate long-running workflow**, but it also routes `HotfixOut` and `CR_LowOut` directly into `PH04_In`, which is part of the delivery workflow in S4. That means two independently running workflows can write the same release state:

- The delivery thread owns `DocSeal2`, `DocSealShell`, `DocSeal3`.
- The ops thread can re-enter the delivery coding loop and eventually reach `QaLead`, `Gate3`, and `DocSeal3` again.
- `DocSeal3 ==> OpsIn` is unconditional, so a hotfix or low-risk CR completing its loop will trigger `OpsIn` again, potentially spawning a second concurrent ops workflow for the same release.

There is no single stated owner of “current release version / current seal / active ops thread”, so races, duplicate workflows, and divergent state are possible. There is also no explicit concurrency key (release_id, version, ops_session_id) to make re-entry idempotent.

Separately, the main release path stops at `DocSeal3`. `PH08_Closure` is reachable only through `ChangeEval --> "APPROVE Closure" --> DocSealOps --> PH08_Closure`. So the normal lifecycle never reaches closure/archival unless an Ops change or closure event happens, and there is no closure readiness check (open holds, pending PIR, expired waivers, RTM completeness, cost/budget closeout).

**Recommended fix**

Model a **Release aggregate** as the single source of truth:

- `release_id`, `version`, `current_seal_id`, `active_ops_session_id`, `status`, `open_waivers`, `open_pirs`, `rtm_status`.
- The delivery workflow is the **only writer** of seals/contracts and release state. The ops workflow is the only writer of operational events/incidents/tuning, and emits commands rather than jumping into PH04.
- Replace `HotfixOut --> PH04_In` and `CR_LowOut --> PH04_In` with commands such as `HotfixRequested` / `ChangeRequested` delivered to an inbox consumed by the delivery workflow. The delivery workflow creates a new release version or resumes a change thread idempotently.
- Make ops start idempotent: `DocSeal3` emits `ReleaseDeployed(release_id, version)`. `OpsRouter` starts an ops workflow only if no live one exists for that release; otherwise it refreshes the sealed pointer.
- Add an explicit closure path from the release lifecycle (for example after Gate 3 and deployment verification, or on an approved operational closure) with a **ClosureReadiness** check: no open holds, no pending PIRs, no active waivers, RTM complete, archive written, credentials/sandboxes cleaned up, final cost report attached.
- Ensure `PH08` is also reachable for terminal cancellation/rejection in a documented way (archive or minimal closure record).

**Acceptance**

- Only one workflow writes `DocSeal*` for a given `release_id`.
- Replaying `ReleaseDeployed` or a hotfix request does not create duplicate ops sessions or duplicate release variants.
- Every release reaches a closure state or an explicitly recorded terminal state, with a closure readiness check.

---

### DSF-06 — Emergency hotfix, rollback, low-risk CR, and autonomous tuning are not closed governed loops

**Affected nodes/edges**

- `HotfixOut -.-> "Verify Telemetry" --> PIR` (dotted/optional) while `PIR` is described as “Mandatory Regression & Ont Delta”
- `EmergNorm --> seal_status = WAIVED`
- `PIR --> "Backfill CR" --> SupChange --> ChangeGate --> "APPROVE Closure" --> DocSealOps --> PH08`
- `ExecRollback --> PIR` (no ledger/OTel/seal invalidation edge)
- `CR_LowOut --> PH04_In` (no contract/ontology check)
- `TuningBreaker --> "1-2: apply" --> LiveOps` (no approval, seal, or audit path)
- `RollbackEval ==> "Rollback" --> ExecRollback`

**Reasoning**

**Hotfix waiver path.** `EmergNorm` sets `seal_status = WAIVED`, and `HotfixOut` enters `PH04_In` with a repro test ID. The diagram does not define:

- the scope and expiry of the waiver,
- who approved it and under what emergency policy,
- whether the hotfix still goes through Gate 3 and what `Gate3_Norm` does with a waived seal,
- how and when the waived contract is ratified back to `SEALED`.

The PIR link from `HotfixOut` is dotted, so the “mandatory” regression/ontology delta can be skipped. PIR backfill then goes to `ChangeGate` and directly to closure, with no shown return to Gate 2 re-seal or `PH05`/`Gate3` verification. A release could be closed while still operating under a waived contract and with unverified backfilled tests.

**Rollback is not audited or invalidated.** `ExecRollback` reads the prior ontology snapshot from `T4` and goes to PIR. It has no edge to `ApprovalLedger`, no OTel seal, no `SealIngest` edge to tombstone/demote the rolled-back release, and no `T0b` state update. After rollback, RAG (`T2`/`T3`) and ontology slices can still return artifacts from the failed release, and caches/threads pinned to the bad seal are not invalidated. A pre-authorized rollback policy is fine, but the event must still be recorded and propagated.

**Low-risk CR skips contract change checks.** `CR_LowOut --> PH04_In` assumes the existing sealed tests and ontology slice are sufficient. Nothing verifies that the CR does not change behavior, tests, or ontology. If it does, the CR needs a contract amendment/re-seal path before coding.

**Autonomous tuning has no governance.** `TuningBreaker --> "1-2: apply" --> LiveOps` changes live behavior without any shown audit record, bounded scope, rollback, or ledger entry. The breaker limits retries but does not make the actual application of tuning safe or reviewable.

**Recommended fix**

- **PIR mandatory** on both rollback and hotfix paths (make the edge solid and enforce a PIR state gate before closure).
- **WaiverRecord** in `T0b`/ledger: `waiver_id`, `scope` (tests/ontology/design), `reason`, `approver`, `expires_at`, `release_id`, `seal_version`, `remediation_ref`. Expired or open waivers block closure.
- **Re-baseline before closure:** hotfix backfill goes through test/ontology amendment (Gate 2 re-seal) and `PH05`/`Gate3` verification (or an explicit documented fast-track with equivalent evidence). `ChangeGate` closure must not bypass this.
- **RollbackSeal:** `ExecRollback` writes a rollback event to `ApprovalLedger` and `T0b`, emits an OTel span, and calls `SealIngest` to supersede/tombstone the bad release's artifacts and current slices. Threads pinned to the bad version detect staleness.
- **Low-risk CR guard:** add a `ContractDeltaCheck` before `PH04_In`. If tests/ontology/contract are unchanged, proceed; otherwise route to the amendment/re-seal path.
- **Tuning policy:** limit tuning to a declared parameter set and bounded ranges; record every apply as an audited change (ledger + OTel) with automatic rollback triggers and telemetry. Larger tuning goes through `SupChange`/`ChangeGate` as drawn for attempts 3+.

**Acceptance**

- No rollback/hotfix path can reach `PH08` with an open waiver, missing PIR, or unverified backfilled tests.
- Rollback produces a ledger record and causes retrieval/ontology invalidation; a post-rollback retrieval cannot return artifacts from the rolled-back release as current.
- Low-risk CR has an explicit check that the sealed contract is unchanged.
- Every tuning apply has an audit record and a rollback condition.

---

## Important

### DSF-07 — `McpGw` is reachable directly, bypassing `ActionValidator`

**Affected nodes/edges**

- `Coder & ExecSandbox & FuncQA & NonFuncQA & Monitor -.-> McpGw`
- `Coder & ExecSandbox & FuncQA -.-> "typed action req" --> ActionValidator --> "allowed" --> McpGw`
- `ActionValidator -.-> PolicyEng`

**Reasoning**

The diagram has two paths to the MCP tool gateway: one through `ActionValidator`, and a direct dotted dependency from the same agents (plus `Monitor`) to `McpGw`. A dotted edge can be read as “uses/depends on,” so it may just describe the tool transport, but as drawn it permits the gateway to be called without typed-action validation. If any agent can call `McpGw` directly, ontology preconditions, RBAC field guards, and refusal codes are optional, and the typed action layer is not a control boundary.

`McpGw` has “Tool allowlists per phase”, which is useful but weaker than per-action validation: it does not check preconditions, resource ownership, or argument semantics.

**Recommended fix**

- Make `ActionValidator` the sole ingress: all agents call `ActionValidator`, which calls `PolicyEng`, then `McpGw`. `McpGw` rejects requests that lack a validated action token (signed, short-lived, bound to tenant/thread/action/tool/args hash).
- Remove direct agent -> `McpGw` edges or relabel them as transport-only and prove `McpGw` enforces the token.
- Bind ontology verbs to specific tools/schemas so a tool cannot be invoked outside its verb contract.
- Add per-tool argument schema validation, output sanitization/size limits, idempotency keys, and egress restrictions; destructive tools require HITL or policy approval.

**Acceptance**

- There is no path from an agent or runner to `McpGw` that does not pass through `ActionValidator`.
- `McpGw` rejects replayed, expired, wrong-tenant, or wrong-argument action tokens.

---

### DSF-08 — Draft artifacts can be indexed before seal; seal publish is non-atomic and lacks version pinning

**Affected nodes/edges**

- `PH03_Agg -.-> "Draft tags" --> SealIngest`
- `SealIngest --> "Upsert scoped notes" --> T1`; `"Index & supersede" --> T2`; `"Update lineage & ont edges" --> T3`; `"Demote / Tombstone" --> T4`
- `CtxBroker <--> "scoped slice" --> SliceCompiler`; `SliceCompiler <--> OntRegistry`
- `DocSeal2 locks test_suite_sha256 & ont_v`; `Gate3_Norm` checks hash/ont parity

**Reasoning**

Drafts from `PH03_Agg` enter `SealIngest` while the contract is still being authored. `SealIngest` has no draft/quarantine branch: its outputs are authoritative writes to `T1`/`T2`/`T3` and demotion to `T4`. If drafts are indexed and can supersede prior sealed content, unapproved drafts become retrievable as authoritative evidence, and `Gate3_Norm`'s hash/ontology parity checks may compare against content that was never sealed.

`SealIngest` also writes four stores (`T1`–`T4`) from one node with no transaction/consistency protocol. Partial failure could leave lineage edges or index entries pointing to a seal that was not fully published, or leave old entries live in one store and tombstoned in another. A bulk shadow swap is mentioned, but the per-seal path is not specified.

In-flight threads have no explicit pinning of `ont_v`/`slice_hash`/`seal_version` at entry. If `OntologyEvo` or a re-seal updates the registry mid-thread, `SliceCompiler` can produce a different slice than the one the thread's tests were sealed against, violating the read-only pinning assumption at `PH04_In`.

**Recommended fix**

- **Quarantine drafts:** `SealIngest` accepts only sealed artifacts for authoritative stores. Draft tags go to a draft/quarantine area with `status=draft`, not visible to retrieval. Add `DraftStore` or a `status` partition that the broker excludes.
- **Seal envelope:** `seal_id`, `seal_version`, `parent_seal_id`, `tenant_id`, `release_id`, `test_suite_sha256`, `ont_version`, `slice_hash`, `created_at`, `status`, and signature. Define exactly what bytes are hashed and how canonicalized (file set/ordering, normalized AST, ontology JSON-LD canonical form).
- **Atomic publish:** write the seal envelope and a single `seal_published` event in one transaction, then update `T1`–`T4` idempotently from that event (outbox/projection). Retrieval queries filter on `status=sealed AND valid_to IS NULL`; readers never see half a seal.
- **Version pinning:** threads pin `seal_version`, `ont_version`, and `slice_hash` at entry. `CtxBroker` returns a stale-version signal if the pin is superseded; continuation requires explicit re-seal/re-entry, not silent substitution.
- **Immutability:** seal updates create new versions; old versions are superseded/tombstoned, never overwritten.

**Acceptance**

- No draft content is retrievable as authoritative evidence.
- A failed publish leaves no partial visibility in any store.
- A thread's compiled slice and test hashes cannot change without a recorded seal-version transition.

---

### DSF-09 — D8 is narrower than the system: `T0a` and default GenAI semconv can carry prompt/response content

**Affected nodes/edges**

- `T0a["LangGraph Checkpointer — thread_id, node outputs, interrupts (graph-owned)"]`
- `N1` (D8): prompt/response content never leaves `Model Gateway`; spans carry only usage, model, cost, hashes, IDs; “No PII. No IP.”
- `ModelGw --> OtelSdk` and `OtelSdk --> GenAiProc`
- `SqliteSpanStore` stores OTLP JSON attributes

**Reasoning**

D8 is stated as a boundary on the Model Gateway (`N1 -.- ModelGw`), but other components also persist or export content:

- **`T0a` checkpointer** stores node outputs. In an LLM agent graph, node outputs commonly include retrieved context, model messages, tool results, and intermediate reasoning. Unless explicitly redacted/encrypted, `T0a` can contain far more than “thread_id, interrupts”; the node label lists “node outputs” without a content policy.
- **OTel GenAI semantic conventions** may include prompt/completion attributes or events by default, and manual spans around `CtxBroker`, `ActionValidator`, and tools may record arguments or results containing RAG chunks, user data, or secrets. `SpanProcessor` can only transform attributes that the instrumentation emits; how to guarantee no content in `GenAiProc` is not specified.
- **Exception/event capture:** exceptions and logs often include raw request/response text unless explicitly scrubbed.
- **`SqliteSpanStore`** persists whatever attributes reach it, including any accidental payload.

So the D8 statement is a design intent, but the diagram does not place enforcement on the paths where content can leak (`T0a`, SDK attribute configuration, tool spans, exceptions).

**Recommended fix**

- State a **content policy for `T0a`**: either store only structured non-content state (IDs, decisions, hashes, approvals), or encrypt/redact content-bearing state with a defined retention period and document that it is a separate, access-controlled store (not the D8 hash-only observability path).
- Enforce deny-lists for `gen_ai.prompt`, `gen_ai.completion`, `gen_ai.request.*` message fields, tool args/results, and exception messages at the SDK/processor; allow only `gen_ai.usage.*`, model, hashes, cost, IDs, and ontology versions.
- Add span attributes for `content_redaction.status` and `redaction.policy_version` so it is auditable.
- Keep raw content inside `ModelGw` with explicit retention/encryption; do not let instrumentation libraries default-capture it.

**Acceptance**

- A static attribute-allowlist test on exported spans shows no prompt/response/RAG/tool content fields.
- `T0a` has a documented content classification and retention policy consistent with D8.

---

### DSF-10 — OTLP ingest bypasses processors; append-only triggers are not tamper-evident; retention and trace-to-ledger links missing

**Affected nodes/edges**

- `OtelSdk --> GenAiProc --> CostProc --> SqliteSpanStore`
- `BffOtlpRoute --> "persistOtlpBatch" --> SqliteSpanStore`
- `SqliteSpanStore["SqliteSpanStore (D5) spans table (OTLP JSON attrs) append-only triggers"]`
- `TraceAdapter`, `CostDash`, `EvalFeed` read `SqliteSpanStore`
- `EvalFeed -.-> "proposed policy change" --> PolicyEng` etc.

**Reasoning**

`BffOtlpRoute` writes directly to `SqliteSpanStore`, bypassing `GenAiProc` (semconv mapping/scrubbing) and `CostProc` (cost attribution). Spans arriving via OTLP from external exporters (sandbox runner, MCP tools, agents, BFF routes) will therefore miss redaction and cost enrichment, and the store's contents depend on which ingestion path was used. The route also has no shown authentication, tenant scoping, size limit, schema validation, or rate limit, which matters because OTLP ingest is an externally reachable write endpoint.

“Append-only triggers” prevent normal SQL UPDATE/DELETE by application code, but a DB administrator or anyone with file access can drop the triggers or edit the SQLite file. For an audit store this is not tamper-evident. Also absent: retention/TTL and sampling policy for spans, and span links to `approval_id`, `seal_id`, `thread_id`, `checkpoint_id`, and `gate_id`, which are needed to correlate traces with the ledger and with HITL resume events.

`EvalFeed` has dotted lines to breakers and `PolicyEng`. It does not show policy/threshold versioning, review, or rollback; tunings proposed from aggregates can silently change governance behavior unless they pass the same change control as code.

**Recommended fix**

- Route all OTLP ingest through an authenticated, tenant-scoped, schema-validated, size- and rate-limited endpoint, then the same processor chain (scrub -> semconv map -> cost) before persistence. Or restrict `BffOtlpRoute` to trusted internal exporters with mTLS and show the processor step.
- Add hash chaining or per-batch signatures to the audit trail, and periodically anchor the chain outside SQLite (or use an append-only/WORM store in production). Treat triggers as convenience, not security.
- Define retention, sampling, and aggregation policies; keep raw spans short-lived and aggregate for dashboards.
- Add trace-to-ledger linkage: approval, seal, gate, and hold records carry `trace_id`/`span_id` (or span links on resume); HITL resume creates a linked span rather than an unrelated trace.
- Put `EvalFeed` proposals through versioned policy-as-code review (PR + human approval + ledger entry + rollback), and include all breakers (`TuningBreaker`, `OntBreaker`) in the tuning path.

**Acceptance**

- No span reaches `SqliteSpanStore` without passing the scrubbing/cost processor chain.
- Audit records can be verified against a hash chain/signature and survive application-level tamper attempts.
- Policy/threshold changes from `EvalFeed` have an approval ID and version.

---

### DSF-11 — “EvalReview & Replay” conflicts with D8

**Affected nodes/edges**

- `EvalFeed["EvalReview & Replay Feed — reads aggregates -> proposes policy / ont delta / breaker changes -> human-approved"]`
- `N1` (D8): prompt/response content never leaves `Model Gateway`; spans carry hashes and metadata only
- `SqliteSpanStore --> "SQL aggregate" --> EvalFeed`

**Reasoning**

If spans contain only hashes, usage, cost, IDs, and ontology versions, there is no prompt or response content to “replay.” The name “Replay” implies reviewing the actual prompt/response or re-running a trajectory, which contradicts the D8 no-payload rule. As written, reviewers may assume debugging/replay capability that the data cannot support, or a later implementation may quietly persist content to make replay work.

**Recommended fix**

Rename the node to reflect what it can do under D8 (for example, `EvalReview & Aggregate Review`: cost/breaker/slice-miss/cache-hit aggregates and trace-structure review with hashes). If content replay is a real requirement, document a separate, opt-in, fully audited break-glass path with:

- explicit user/tenant consent per replay,
- content encrypted at rest in a controlled vault keyed by `prompt_hash`, never in spans,
- RBAC restricted to a compliance/investigation role,
- every access recorded in `ApprovalLedger`/audit log with retention and deletion.

Do not let “Replay” become an implicit exception to D8.

**Acceptance**

- The EvalFeed description and data sources match: no prompt/response access unless explicitly routed through an audited break-glass service.

---

### DSF-12 — `ApprovalLedger` vs `T0b` system-of-record is ambiguous; tenancy not explicit on all governance stores

**Affected nodes/edges**

- `ApprovalLedger["ApprovalLedger (W1) — gate_id, thread_id, checkpoint_id, approver, role, decision, artifact_hashes, ont_version, sig"]`
- `T0b["T0b: Governance State (W4) — breaker_counters, seal_hashes, ont_versions, budget_ledger"]`
- `CodeBreaker ... -->|"counter inc"| T0b`; `DocSeal* -->|"seal hash"| T0b`
- `T2["T2: Tenant-Scoped Index ..."]`
- Spans carry `tenant/workflow/agent/phase IDs`

**Reasoning**

Both `ApprovalLedger` and `T0b` hold governance facts (seal hashes, ontology versions, counters, budgets). The diagram does not say which is authoritative when they disagree, or how they are kept consistent. If the ledger is the audit record and `T0b` is mutable state, a crash between writing one and the other can leave a seal recorded in only one place. If `T0b` is authoritative, the ledger's `sig` is decorative.

Tenancy is explicit for `T2` and traces, but not for `ApprovalLedger`, `T0b`, `T3`, or the `Ontology Registry`. `Policy-as-Code & RBAC (SQLite POC; PG+RLS prod)` covers authorization, but storage-level isolation is not stated for governance data. Enterprise ontology may be global while tenant extensions are per tenant; that needs to be explicit.

**Recommended fix**

- Declare the **append-only governance event log / ledger** as the system of record. `T0b` is a materialized projection (or the transactional state store with ledger append in the same transaction via outbox). All mutations are events; projections can be rebuilt.
- Include `tenant_id` and `release_id` on every ledger, hold, seal, counter, and ontology-registry row. Apply tenant filtering/RLS consistently, including `T3` lineage edges.
- Sign ledger entries with keys managed outside the application (KMS/HSM) and define the signing/verification and key-rotation process.
- Enforce separation of duties: requester, implementer, approver, and QA signer cannot be the same identity.

**Acceptance**

- Rebuilding `T0b` from the ledger/events yields the same seal hashes, ontology versions, and counters.
- No governance query can cross tenant boundaries.

---

### DSF-13 — “Consolidated Supervisor Service, 5 isolated contexts” is context isolation, not privilege isolation

**Affected nodes/edges**

- `SupSvc["Consolidated Supervisor Service — 5 isolated invocation contexts: S1 | S2 | S3 | S4 | S5"]`
- `Sup1 & Sup2 & Sup3 & SupShell & SupChange -.-> SupSvc`
- `SupShell` used both for coding escalation and shell policy briefing
- `CtxBroker`, `PolicyEng`, `McpGw` shared across phases

**Reasoning**

Running five supervisor contexts in one service means they share a process, deployment, credentials, network identity, and likely a common prompt/tool configuration path. “Isolated invocation contexts” suggests conversation/window isolation only. A prompt-injection or tool-abuse compromise in one phase could potentially reach credentials or state for all phases, and the service becomes a high-value target for cross-context data leakage.

Additionally, `SupShell` is overloaded: it is the supervisor for build/shell policy and the destination for `CodeBreaker`'s “3: Sup” escalation. As noted in DSF-04, the supervisor's advisory/escalation role and the human shell approval authority are different.

**Recommended fix**

- Separate identities/credentials per phase or at least per role (supervisor, coder, QA, ops) with least-privilege tool allowlists; do not share one privileged service credential across S1–S5.
- Keep context windows isolated and add explicit typed handoff envelopes between phases (no shared mutable state, no raw transcript sharing).
- Split **SupervisorReview** (advisory/escalation) from **ShellApprover** (human authorizer for a specific command) and from **GateApprover** (human approval for a gate decision); enforce that a supervisor agent cannot approve its own gate.
- Emit OTel spans per supervisor invocation with the phase context and tool set.

**Acceptance**

- A compromised S4 supervisor credential cannot call S1/S2/S3/S5 tools or read their state.
- Coding-loop supervisor escalation never routes through the shell approval gate.

---

### DSF-14 — QA execution/evidence independence and flake quarantine vs suite-hash parity

**Affected nodes/edges**

- `QaLead["PH05-S3QAL: QA Lead — RTM & Flake Quarantine"]`
- `FuncQA`, `NonFuncQA --> QaPolicy --> QaEval`
- `QaEval --> "Harness / Flake Issue" --> QaBreaker --> "1-2" --> QaLead`
- `QaEval --> "PASS + RTM & Ont OK" --> Sup3 --> Gate3_HITL --> Gate3_Norm["Normalize + Check Hash Match, Ont Parity & Crit Defects == 0"]`
- `DocSealShell --> QaLead`; `FuncQA & NonFuncQA -.-> McpGw`

**Reasoning**

**Execution independence.** `FuncQA` and `NonFuncQA` have dotted edges to `McpGw` and `CtxBroker`, but no link to an execution runner. If they reuse the coder's `ExecSandbox` or its evidence without separation, the independence claim in “PH05: Independent TDD Verification” is weakened: the coder-controlled flow produces the signed build/test report (`DocSealShell`), and QA should produce its own evidence on an isolated environment with its own identity.

**Flake quarantine vs hash parity.** `QaLead` owns “RTM & Flake Quarantine.” If QA quarantines a flaky test, the effective test suite changes while `Gate3_Norm` checks hash match and ontology parity. Unless quarantine is itself part of the sealed contract (with its own hash/expiry), either Gate 3 fails on the changed suite or the hash check is bypassed, letting a real failing test be hidden as “flaky.” The `QaBreaker` loop `1-2 --> QaLead` can also repeat without a clear limit on how many tests can be quarantined or for how long.

**Recommended fix**

- Give QA its own runner identity and isolated environment; QA signs its own test reports with a QA key, distinct from the build signer. `Gate3_Norm` verifies both build evidence and QA evidence.
- Make flake quarantine a governed, expiring annotation: `quarantine_id`, `test_id`, `reason`, `evidence`, `owner`, `expires_at`, `quarantined_by`, attached to a new seal version (or a separately hashed quarantine manifest) and verified at Gate 3.
- Cap quarantined tests and flake rate; exceeding the budget blocks release or escalates to hold. Quarantined tests must have a linked defect/RTM entry.

**Acceptance**

- QA can produce release evidence without using coder-controlled signing or state.
- A quarantined test is either explicitly represented in the verified contract or blocks the gate; it cannot silently disappear from the suite.

---

### DSF-15 — Model gateway cache/fallback behaviour needs tenancy, pinning, and governance

**Affected nodes/edges**

- `ModelGw["Model Gateway / Token Interceptor (D4) — PII redaction (local SLM), surrogate token vault, token accounting, cost attribution, routing + fallback + cache, prompt compression"]`
- Gates and seals pin test/ontology hashes but not model/prompt versions

**Reasoning**

`ModelGw` performs routing, fallback, caching, and prompt compression inside one component. The diagram does not show:

- **Cache isolation:** whether cache keys include tenant, model, prompt hash, ontology/slice version, and tool/schema version. Shared cache keys across tenants or ontology versions can return a response generated under a different contract or leak tenant data through cache hits.
- **Fallback governance:** a silent model fallback can change reasoning quality or behavior for high-stakes gates (design, QA triage, approvals). `gen_ai.request.model` is recorded in spans, but there is no policy that pins an approved model/version per phase or requires re-approval when fallback occurs.
- **Prompt compression:** lossy compression may drop constraints from a sealed specification; if compressed prompts are not versioned/hashed, reproducibility of a gate decision is weakened.
- **Surrogate vault:** PII rehydration must happen only at the boundary where a tool/UI is authorized to receive it; durable token vault keys and access need definition.

**Recommended fix**

- Define cache keys as `(tenant_id, model_id, model_version, prompt_template_version, prompt_hash, ont_version, slice_hash, tool_schema_version)`; disable cross-tenant cache.
- Pin approved model/version per phase or gate; record fallback as a first-class event (`fallback_from`, `fallback_reason`) and either block high-stakes gates on unapproved fallback or mark the decision for review.
- Version prompt templates and compression policy; `rimora.prompt_hash` should cover the effective prompt (or record both raw and effective hashes).
- Encrypt the surrogate vault; restrict rehydration by RBAC and log every rehydration; expire mappings with the thread/session.
- Include prompt/model/tool-schema versions in the seal or gate evidence so a later reviewer can reproduce what contract was evaluated.

**Acceptance**

- Cache hits cannot cross tenants or ontology versions.
- Every gate decision records model and prompt-template versions; fallback events are observable and governed by policy.

---

### DSF-16 — `OntologyEvo` needs candidate isolation, eval set, and version pinning for in-flight threads

**Affected nodes/edges**

- `OntBind -.-> "propose nouns/links/verbs" --> OntRegistry`
- `OntologyEvo["Self-Evolving Ontology Loop — Observe Gaps -> Propose Delta -> Parent-vs-Candidate Eval"]`
- `OntologyEvo --> "candidate eval" --> Gate2_HITL`; `OntologyEvo --> OntBreaker`; `OntBreaker --> "1-2" --> OntologyEvo`; `"3+" --> HoldRisk`
- `Monitor -.-> "gap signals" --> OntologyEvo`; `PIR -.-> "ont delta" --> OntologyEvo`
- `SliceCompiler <--> OntRegistry`, `CtxBroker <--> SliceCompiler`
- `OntologyEvo --> Gate2_HITL --> DocSeal2 --> PH04_In` (via Gate 2 approval)

**Reasoning**

`OntBind` proposes ontology changes directly to `OntRegistry`, and `OntologyEvo` runs a self-evolution loop that can feed `Gate2_HITL`. Neither is shown using a separate candidate registry/namespace, so there is a risk that candidate or draft types/verbs are visible to `SliceCompiler` and live agents before approval. `Gate2_HITL` approval after an ontology delta leads to `DocSeal2 --> PH04_In`, which re-enters coding; that is acceptable if the delta is treated as a new change, but the diagram does not state a candidate eval dataset, scoring criteria, or regression gate for existing ontology consumers.

`Monitor` can emit gap signals continuously; there is no shown throttling/dedup, so operational noise could spam the ontology evolution loop and `OntBreaker`. `Gate2` re-entry via `OntologyEvo` also needs a clear mapping to a release/change request and a resume target (back to PH05/Gate3 vs PH04) rather than always restarting coding.

**Recommended fix**

- Keep a candidate ontology store separate from the live `OntRegistry`; publish only after Gate 2 approval and signing. `OntBind` and `OntologyEvo` write candidates only.
- Define a golden ontology eval set and parent-vs-candidate metrics (query accuracy, slice coverage, action validation pass rate, no regression on existing verbs), plus a diff review.
- Pin `ont_version` per thread/release; existing threads continue on their pinned version until an explicit migration/re-seal.
- Deduplicate/throttle gap signals and aggregate by `(tenant, domain, signal_type)` before opening a candidate.
- Specify the post-approval resume target for an ontology delta: re-seal, then route to the impacted verification stage (PH05/Gate3 for a pure ontology change; PH04+PH05 if behavior/tests change).

**Acceptance**

- Live ontology readers cannot see candidate types/verbs.
- Every ontology version promoted to live has an eval report, approval ID, signature, and rollback snapshot in `T4`.

---

### DSF-17 — GraphRAG recursive CTEs need cycle/size guards; `sqlite-vec` scan limits; `T1` eviction for long-lived ops threads

**Affected nodes/edges**

- `GraphQuery["GraphRAG Lineage (W5) Recursive CTEs over T3 Req -> Test -> Commit -> Ont -> PIR"]`
- `HybridRerank["Hybrid Retriever + Rerank — BM25 + sqlite-vec + RRF"]`
- `T1["Per-Thread Working Set ... (evict on thread end)"]`
- `T2["Tenant-Scoped Index ... (sqlite-vec exact scan)"]`
- `Ops workflow` is long-running

**Reasoning**

- **Recursive CTE safety:** lineage graphs can contain cycles (commit <-> test links, re-opened requirements, rollback links). `WITH RECURSIVE` without depth/cycle guards and result limits can loop or return huge sets, and expensive queries can be triggered by any agent through `CtxBroker`.
- **`sqlite-vec` exact scan:** fine for a POC, but latency grows linearly with tenant vector count and concurrent queries compete with SQLite writes. The threshold and migration path are not documented.
- **`T1` eviction on thread end:** long-running Ops threads may never end (or live for months), so per-thread caches can grow without bound. Re-entrant/change threads that share a release may also have stale caches after a re-seal.
- **RRF/rerank:** no weights, candidate limits, or evaluation metric are specified; low-quality retrieval may silently degrade agent decisions. `SliceMiss` and `CacheHitRate` dashboards exist, which is good, but retrieval quality should feed the eval loop.

**Recommended fix**

- Add `depth`/`path` cycle detection and `LIMIT`/timeouts to recursive CTEs; cap fan-out per hop and total rows. Precompute common lineage closures/materialized views if needed.
- Document `sqlite-vec` capacity limits, add query timeouts, and define a PostgreSQL + pgvector (or dedicated vector store) migration path with a retrieval-quality regression suite.
- Give `T1` a TTL and size cap in addition to thread-end eviction; invalidate entries when their pinned seal/ontology version is superseded.
- Track retrieval quality (slice miss, rerank win rate, stale-hit rate) and make weights/budgets versioned policy inputs reviewed through `EvalFeed`.

**Acceptance**

- Adversarial/cyclic lineage graphs cannot cause unbounded query time or rows.
- Long-lived ops threads have bounded cache memory and stale entries are invalidated on rollback/re-seal.

---

## Clarity / Minor

### DSF-18 — Edge/arrow semantics and styling are inconsistent and have no legend

**Affected elements**

- Thick arrows (`==>`) appear on some HOLD/REJECT transitions, `Escalate`, `CANCEL`, PIR backfill, `ExecRollback`, `EmergNorm` waiver record, and `DocSeal3 --> OpsIn`, but not consistently across equivalent transitions.
- Dotted edges (`-.->`) are used for policy dependencies, telemetry/observability calls, ledger records, optional flows (`HotfixOut -.-> PIR`), and backbone wiring.
- `holdNode` styling is applied to `IncDetect` (an incident detection node, not a hold) and `ExecRollback` (a rollback action), while `HoldRisk` is the actual hold hub.
- `ClosedCancelled` and `ClosedDone` are the only `terminal` nodes; `HoldRisk` is drawn as a hold but behaves like a routing hub.
- The appearance of `ExecSandbox` after `Green` plus `ShellGate` for normal execution makes the loop hard to read (see DSF-01).
- No legend explains node shapes (stadium, subroutine, hexagon, diamond, cylinder/DB) or color classes.

**Reasoning**

Mixed arrow syntax and reuse of `holdNode` for non-holds makes the diagram ambiguous for reviewers and implementers, especially evidence of governance intent. Mermaid thick arrows are purely visual; if they are meant to indicate “irreversible/requires approval,” the diagram should say so and use that rule consistently.

**Recommended fix**

Add a legend at the top:

- solid arrow = control flow,
- thick arrow = transition requiring HITL approval (or irreversible/high-impact),
- dotted arrow = policy/telemetry/data dependency, not control flow.

Reserve hold color for hold states; give incident/rollback their own classes. Use consistent arrow style for all HITL-gated transitions.

**Acceptance**

- A reader can distinguish control flow, approval-gated transitions, and observability/policy dependencies without guessing.

---

### DSF-19 — One diagram carries too many concerns; split into three views

**Affected elements**

- Whole flowchart: five swimlanes + platform backbone with ontology, RAG, memory, OTel observability, and eval feed.

**Reasoning**

The diagram is roughly 100+ nodes and well over 150 edges. It functions as a good map, but it is difficult to review as a state machine and easy to miss bypass edges or dangling nodes (for example, `T0a` has no incoming/outgoing edges at all beyond visual placement, and `PH08` is reachable only from `ChangeEval`). Mixing control flow with policy, data, and telemetry dependencies hides the lifecycle logic under backbone wiring.

**Recommended fix**

Create three linked views:

1. **Lifecycle and gates** — phases, HITL gates, holds/recovery, breakers, re-entry, closure. Only control flow and approval gates.
2. **Platform and data planes** — ontology registry/validator/slice compiler/evolution, RAG read/write paths, memory tiers, tool gateway, ledger, tenant boundaries.
3. **Observability** — model gateway, OTel SDK/processors, span store, OTLP route, dashboards, eval feed.

Keep the main lifecycle view compact and link to the platform/observability views. Add `click` links in Mermaid if rendered in a doc site.

**Acceptance**

- The lifecycle view fits on one screen/page at readable zoom, and every edge in it is control flow.
- Bypass/dangling modules (e.g., `T0a`) are either wired or explicitly marked out-of-scope.

---

### DSF-20 — `delivery_intent.mode` is captured at PH01 but not used to route or scale governance

**Affected elements**

- `PH01_Intake["PH01-S1INT: Intake Subgraph — delivery_intent.mode: NEW | ENHANCEMENT | BUG_FIX"]`
- Downstream: all modes flow through `PH02_Charter --> Sup1 --> Gate1_HITL --> PH03 ...` identically

**Reasoning**

The diagram explicitly captures `delivery_intent.mode` but never references it again. A `BUG_FIX` and a `NEW` product go through the same full charter, design, TDD, Gate 1/2/3 path. That may be intentional uniformity, but then the field is unused metadata. If it is intended to scale governance, the proportional routes are missing. Over-ceremony for small bug fixes can also drive users to bypass the workflow (for example, via emergency hotfix or CR paths), which increases risk elsewhere.

**Recommended fix**

Either:

- declare `delivery_intent.mode` informational (or remove it from PH01), or
- add explicit proportional tracks (for example, a BUG_FIX track that still requires a sealed test contract/tamper guard but uses a lighter charter and delegated approvals), recording the policy decision in `ApprovalLedger`.

Regardless, every track must preserve the core invariants (sealed tests, hash parity, QA evidence, ledger).

**Acceptance**

- Each `delivery_intent.mode` maps to a documented path and approval policy, or the field is explicitly non-routing.

---

## Summary table

| ID | Severity | Area | Finding |
|---|---|---|---|
| DSF-01 | Critical | PH04 execution | No runnable Red->Green test loop before `ReflectEval` |
| DSF-02 | Critical | Test contract | Pinned regression test conflicts with sealed, read-only test suite |
| DSF-03 | Critical | Holds / gates | Global `HoldRisk`, inconsistent `REJECT`/`HOLD`, incomplete recovery |
| DSF-04 | Critical | Breakers | Incomplete counting, undefined reset, shell-gate conflation, tamper retry |
| DSF-05 | Critical | Workflow ownership | Delivery/Ops dual writers, ops restarts, no main closure route |
| DSF-06 | Critical | Emergency/ops | Hotfix waiver, rollback, low-risk CR, tuning not closed loops |
| DSF-07 | Important | Tool boundary | `McpGw` reachable without `ActionValidator` |
| DSF-08 | Important | Seals / RAG | Draft indexing, non-atomic publish, no version pinning |
| DSF-09 | Important | Privacy | D8 not enforced for `T0a` and OTel content defaults |
| DSF-10 | Important | Observability | OTLP bypass, non-tamper-evident store, no retention/trace links |
| DSF-11 | Important | Privacy / eval | “Replay” conflicts with D8 |
| DSF-12 | Important | Governance SoR | Ledger vs `T0b` ambiguity; tenancy gaps |
| DSF-13 | Important | Isolation | Consolidated supervisor contexts not privilege-isolated |
| DSF-14 | Important | QA integrity | QA independence and flake quarantine vs hash parity |
| DSF-15 | Important | Model gateway | Cache/fallback/prompt-compression governance |
| DSF-16 | Important | Ontology | Candidate isolation, eval set, version pinning |
| DSF-17 | Important | Retrieval/runtime | Recursive CTE safety, sqlite-vec limits, `T1` eviction |
| DSF-18 | Minor | Diagram | Arrow/styling semantics without legend |
| DSF-19 | Minor | Diagram | Too many concerns in one view; split into three |
| DSF-20 | Minor | Governance fit | `delivery_intent.mode` unused for routing |
