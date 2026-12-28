# RIMORA v1.4 → v1.5 — Final Review, Cross-Review Comparison & Decision Register

| | |
|---|---|
| **Author** | Solution Architect / Software Engineering review (Arena agent) |
| **Date** | 2026-12-28 |
| **Inputs** | `docs/workflows/RIMORA-v1.4-TypeScript.mmd`, `docs/workflows/RIMORA-v1.4-Rust.mmd`, and **all 12 peer-review folders** under `docs/reviews/` |
| **Outputs** | This document · `docs/workflows/RIMORA-v1.5-Final-Workflow.mmd` (canonical unified diagram) · `docs/workflows/v1.5-views/*.mmd` (4 split views) |
| **Method** | Read every peer review in full; cluster findings across reviewers; rank by consensus; decide each cluster once; encode the decisions as `DEC-01 … DEC-20`; draw the final topology; validate every `.mmd` with Mermaid 11 (`flowchart-v2`) plus an edge-endpoint reference check. |

> **How to read the references.** Every decision below cites the exact review folder, file, and finding ID that drove it, e.g. `glm-5-3/findings.md §GLM-04`. The same `DEC-xx` tags appear inline in `docs/workflows/RIMORA-v1.5-Final-Workflow.mmd` (as `%% DEC-xx` comments and `[DEC-xx]` node badges) so the diagram is self-referencing.

---

## 1. Corpus inventory (what was compared)

| # | Review folder | Primary finding file | Finding IDs | Count |
|---|---|---|---|---|
| 1 | `claude-haiku-55/` | `review.md` | C1–C6 · L1–L7 · A1–A5 · O1–O4 · D1–D4 | 25 |
| 2 | `deepseek-v4-1flash-1214/` | `findings.md` | DSF-01 … DSF-20 | 20 |
| 3 | `gemini-4-argon/` | `findings-and-recommendations.md` | G4A-01 … G4A-11 | 11 |
| 4 | `glm-5-3/` | `findings.md` | GLM-01 … GLM-27 | 27 |
| 5 | `hy4/` | `findings.md` (+ `review.md`, `trace-notes.md`, `RIMORA-v1.5-change-map.md`) | HY-01 … HY-18 | 18 |
| 6 | `kimi/` | `review.md` | 7 numbered priorities | 7 |
| 7 | `minimax-m4/` | `findings.md` (+ `trace-notes.md`) | MM-01 … MM-23 | 23 |
| 8 | `moonshot/` | `review.md` | 4 vulnerabilities + 3 gap rows | 7 |
| 9 | `muse/` | `review.md` | 5 P0 blockers + plane-by-plane risks | ~15 |
| 10 | `nemotron-35-super-vl-free/` | `rimora-workflow-review.md` | 13 numbered points | 13 |
| 11 | `qwen4-max/` | `findings.md` + `seal-lifecycle.md` + `diagram-issues.md` | RIM-01 … RIM-21 | 21 |
| 12 | `sonet-56/` | `review.md` | 5 fix-first + 10-row fix-next table | 15 |

**Total: ~180 raw findings across 12 independent reviews.** Most are restatements of the same ~20 underlying defects. The value of this final review is the **clustering, the consensus ranking, and the single decision per cluster** — not another findings list.

---

## 2. Cross-review consensus matrix

Consensus key: **U** = unanimous (≥8 reviewers) · **N** = near-unanimous (5–7) · **M** = minority (2–4) · **O** = novel/unique (1).

| Cluster | Underlying defect | Reviewers (finding IDs) | Cons. |
|---|---|---|---|
| **C1** | Every hotfix / low-risk CR re-enters delivery and re-starts the Ops workflow | qwen RIM-01 · glm GLM-01 · deepseek DSF-05 · gemini G4A-06 · minimax MM-05 · hy4 HY-01 · sonet-56 · kimi §3 · muse | **U** |
| **C2** | `HoldRisk` is a global sink that loses origin; ops holds can only "recover" into delivery gates | qwen RIM-02 · glm GLM-02 · deepseek DSF-03 · gemini G4A-02 · minimax MM-02 · hy4 HY-02 · claude C5/C6 · sonet-56 §2 · kimi §2 · muse §3a · nemotron | **U** |
| **C3** | `CodeBreaker (3) → SupShell → ShellGate` lets a human APPROVE ship failing/tampered code | gemini G4A-04 · sonet-56 §1 · claude C2/L1 · deepseek DSF-04 · qwen RIM-08 · minimax MM-14 · hy4 HY-03 · kimi §6 · muse §4 | **U** |
| **C4** | The Gate-2-sealed read-only suite contradicts hotfix repro tests, pinned regressions, CRs, flake quarantine and red-baseline waivers | glm GLM-03/05/06 · deepseek DSF-01/02/14 · qwen RIM-03/05/06/07 + `seal-lifecycle.md` · gemini G4A-01/10 · minimax MM-04/11 · hy4 HY-04 · claude C4/C5 · sonet-56 §3/§5 · kimi §4/§6 | **U** |
| **C5** | No ontology version pinning; a telemetry gap signal can re-seal `ont_v` mid-build and restart delivery | glm GLM-04/08 · qwen RIM-04 · deepseek DSF-16 · gemini G4A-06 · minimax MM-07 · hy4 HY-05 · claude L4 · sonet-56 §4 · muse · kimi · nemotron | **N** |
| **C6** | `McpGw` is reachable directly, bypassing `ActionValidator` (two policy chokepoints that drift) | deepseek DSF-07 · qwen RIM-07 · minimax MM-15 · hy4 HY-06 · sonet-56 · muse §4d · kimi §6 | **U** |
| **C7** | Agent code/tests run outside the sandbox (`SecVerify` before `CmdPolicy`); two authorities produce "green" | deepseek DSF-01 · qwen RIM-07 · gemini G4A-01 · minimax MM-11 · hy4 HY-08 · sonet-56 §5 · muse §3a · kimi §6 | **U** |
| **C8** | `EvalFeed` can retune breakers / rewrite policy / propose ontology deltas with no gate | claude C1 · qwen RIM-21 + F4 · deepseek DSF-11 · minimax MM-09 · hy4 HY-09 · sonet-56 · muse §4 · kimi §7 | **U** |
| **C9** | `ApprovalLedger` is write-only; `sig` is decorative; no `*_Norm` verifies the decision it routes on | glm GLM-18 · deepseek DSF-12 · claude A3 · minimax MM-03 · hy4 HY-10 · kimi §1 · muse §3c · qwen A5/D5 | **N** |
| **C10** | D8 is narrower than the system; ops/ontology agents bypass the Model Gateway entirely; `T0a`/GenAI defaults can carry content | minimax MM-01 · deepseek DSF-09/10/11 · qwen RIM-12 · gemini G4A-08 · hy4 HY-11 · claude O1/O4 · kimi §7 · sonet-56 · moonshot | **U** |
| **C11** | `delivery_intent.mode` is captured at PH01 and never read (no proportional governance) | deepseek DSF-20 · gemini G4A-09 · minimax MM-23 · hy4 HY-16 · nemotron §8 | **N** |
| **C12** | No deployment / cutover / post-deploy verification node; Gate 3 approves a decision, not a deployment | kimi §5 · minimax MM-06 · hy4 HY-15 · sonet-56 · nemotron §1 | **M→N** |
| **C13** | Breaker counter scope and reset are undefined; gate REVISE loops are unbounded; no runtime budget stop | glm GLM-07/09/27 · qwen RIM-10/18 · deepseek DSF-04 · minimax MM-13/14 · hy4 HY-14 · claude L5/L7 · muse §4 | **N** |
| **C14** | SQLite single-writer contention across state/RAG/OTel; no partition | gemini G4A-07 · minimax MM-08 (adjacent) · muse §5 · qwen RIM-11 · hy4 HY-18 | **M** |
| **C15** | No `REJECT`/timeout/escalation on most gates; `interrupt()` can stall forever | claude C6 · hy4 HY-17 · minimax MM-02/19 · sonet-56 · muse §3a · nemotron §10 | **N** |
| **C16** | PH03 5-way fan-out has no join/timeout/conflict semantics | glm GLM-10 · qwen RIM-14 · gemini G4A-05 · moonshot · hy4 | **N** |
| **C17** | Dangling wires: `T0a` (0 edges), `BffOtlpRoute` (no producer), `ExecRollback` (no record), `PH08` unreachable for cancel, ont snapshot lands in T3 but rollback reads T4 | glm GLM-14/15/16/17 · qwen RIM-09 + A1–A6 · gemini G4A-06 · minimax MM-17/18 · hy4 HY-11 | **U** |
| **C18** | One ~200-edge diagram; no legend; `W1/W4/W5` and `D1–D8` undefined; phase IDs collide with swimlanes | claude D1/D2/D3/D4 · deepseek DSF-18/19 · minimax MM-16/22 · qwen G1/G2 · muse §5 · nemotron | **U** |
| **C19** | `OntologyEvo` has two unconditional outgoing edges — LangGraph runs **both** | hy4 HY-12 · sonet-56 §4 | **M** |
| **C20** | No ontology promotion edge exists (candidates can reach the live registry; approved versions never publish) | hy4 HY-13 · deepseek DSF-16 · muse | **M** |
| **C21** | `CRBreaker` guards only the low-risk branch; high-risk CR bypasses the budget | hy4 HY-14 · muse §4 | **M** |
| **C22** | Nothing ingests repository code / ADRs into `T2`; `T4` cold fallback resurrects tombstoned content into live retrieval | minimax MM-08 | **O** |
| **C23** | `CtxBroker` classifier advertises `ontology`/`both` with no edge and no fusion; registry edges are bidirectional (compiler can write canonical types) | minimax MM-10 | **O** |
| **C24** | "Mandatory" PIR backfill is never checked at closure | minimax MM-12 | **O** |
| **C25** | No separation-of-duties / approver-role table (ledger has `role` but no authority model) | minimax MM-13 | **O** |
| **C26** | No graph-level error / timeout / retry / dead-letter path | minimax MM-19 · nemotron §7 | **M** |
| **C27** | Unowned pricing table, unowned build-signing keys, unbounded span retention | minimax MM-20 | **O** |
| **C28** | Breaker counters live in graph-checkpointable state and can be rewound by `T0a` | moonshot | **O** |
| **C29** | PH03 fan-in needs a deterministic conflict-precedence matrix | moonshot | **O** |
| **C30** | Emergency hotfix poisons lineage (unsealed changes break later Gate-3 parity); needs ephemeral seal + strict reconciliation SLA | moonshot | **M** (overlaps C4) |
| **C31** | QA evidence must be independent (fresh checkout, separate identity, own signature) | deepseek DSF-14 · kimi §7 | **M** |
| **C32** | HITL SLA / auto-escalation undefined | nemotron §10 · claude C6 | **M** |
| **C33** | S5 topology undefined (separate graph? subgraph? same thread?) | nemotron §6 · hy4 HY-01 | **M** |

### 2.1 What each reviewer uniquely contributes

- **minimax-m4** — the strongest novel contributions: **MM-01** (ops + ontology agents are not wired through `ModelGw`, so D8 is *void* for S5 and cost is under-counted), **MM-08** (retrieval read path never ingests code/ADRs; `T4` resurrects tombstones), **MM-10** (classifier over-promises; bidirectional registry writes), **MM-12** (PIR unenforced at closure), **MM-13** (no SoD), **MM-19** (no error/dead-letter), **MM-20** (unowned pricing/signing/retention).
- **hy4** — the only synthesis pass; contributes **HY-12** (double unconditional edge), **HY-13** (missing promotion edge), **HY-14** (CR budget bypass), and the "four missing specs" root-cause framing.
- **moonshot** — **T0b counters must be non-rollbackable** (checkpoint rewind must not reset breakers), **PH03 conflict matrix**, **ephemeral hotfix seal**.
- **qwen4-max** — the concrete **seal-lifecycle state machine** (`seal-lifecycle.md`) and the edge-level correction tables (`diagram-issues.md` A1–G5).
- **kimi** — the **artifact-centric deterministic state machine** reframing, the `GateRequest` manifest schema, QA evidence seal, and "supervisor proposes / StateGraph disposes".
- **muse** — read-only mount must be enforced at FS level (TamperGuard is detective), all prod mutations via ChangeGate, `defer_count`, CR-budget placement.
- **gemini-4-argon** — 2-stage PH03, 3-file SQLite partition, break-glass redacted vault.
- **deepseek** — single authoritative runner, draft quarantine, ledger-vs-T0b system-of-record, supervisor privilege isolation.
- **claude-haiku-55** — EvalFeed self-modification, tamper-as-retry, HITL timeout, HMAC prompt hashes, vault placement.
- **glm-5-3** — 27 findings including counter reset semantics, HITL re-entry (`resume` vs `new_thread`), GenAI dual-write dedupe, emergency-before-triage.
- **nemotron** — S5 topology, agent error handling, HITL SLA, state-schema formalisation, normal closure path.
- **sonet-56** — the crisp "hold stores `held_from`/`return_to`; resume only to held_from or earlier" rule and the contract-delta mini-pattern.

---

## 3. Final review verdict

### 3.1 What is preserved verbatim (do not let the corpus erode it)

1. **The core loop**: Gate 2 seals `(test_suite_sha256, ont_v, slice_hash, quarantine_list_hash)` → PH04 red-green-refactor under tamper guard → PH05 independent QA → Gate 3 hash/ontology/quarantine parity → sealed release → **separate** long-running Ops workflow. (All 12 reviews agree this spine is correct.)
2. **`interrupt() → Normalize/Verify → deterministic Router → Seal`** on every gate. Deterministic routers over LLM supervisors for governance outcomes is the design's best decision (kimi §"Simplify", hy4 §"What to keep").
3. **`MutationPolicy` (protected file/AST edits) vs `CmdPolicy` (shell execution)** as **distinct** controls (deepseek strength; qwen RIM-08; muse §4e).
4. **Typed ontology actions** with preconditions, RBAC, field guards and refusal reason codes, plus `SliceCompiler` least-privilege reads (all reviews).
5. **Seal-driven RAG supersession/tombstoning** and tiered memory T0a–T4 (minimax MM-08 refines, does not reject).
6. **D8 zero-payload telemetry** with cost attribution (restated, not removed — DEC-11).
7. **Loop breakers on every retry cycle** (scope/refine only — DEC-14).
8. **Pragmatic POC → prod path**: SQLite → PG + RLS, exact scan → ANN, BFF → OTel Collector.

### 3.2 What must change (the decisions)

The v1.4 diagram is a **component inventory, not a state machine**. Almost every critical finding traces to **four missing specifications**, not missing nodes (hy4 §"Verdict"):

1. **Artifact identity** — what a seal binds and what invalidates it → **DEC-01, DEC-02**.
2. **Re-entry semantics** — resume at checkpoint vs. new run; which obligations survive → **DEC-03, DEC-06, DEC-07**.
3. **Workflow boundaries** — S5 declared "separate" but wired with ordinary edges → **DEC-07, DEC-08**.
4. **Consistency protocol** — five writers to governed state (`T0a`/`T0b`/`ApprovalLedger`/`SealIngest`/RAG tiers) with no transaction or reconciler → **DEC-10, DEC-17, DEC-18**.

Two structural facts anchor this verdict (hy4 mechanical parse, confirmed here): **`ApprovalLedger` has zero readers** and **`OntologyEvo` has no write edge to `OntRegistry`**. Both are fixed below.

### 3.3 Suggested actions (execution order)

1. **Write the four specs first** (artifact manifest + seal lifecycle + hold/resume record + cross-workflow event contract). They resolve ~70% of the critical mass in one design pass.
2. **Fix the P0 routing bugs**: ops re-entry (C1), hold scoping (C2), code escalation (C3), single execution path (C7), seal contradiction (C4).
3. **Wire the dangling edges** (C17) and make the platform controls real (C6, C8, C9, C10, C12).
4. **Then simplify**: intent-mode tracks (C11), split views + transition table (C18), POC slice first.
5. **Do not add agents.** The corpus is explicit: "adding more agents will not compensate for unresolved state and invalidation semantics" (kimi). For a POC, prove **one slice**: `intake → Gate 2 seal → PH04 → PH05 → Gate 3`, plus **one bug-fix loop**.

---

## 4. Decision register (with references)

Each decision lists the **references where it was taken**. `DEC-xx` tags are embedded in `docs/workflows/RIMORA-v1.5-Final-Workflow.mmd`.

| DEC | Decision | Rationale (short) | References |
|---|---|---|---|
| **DEC-01** | **Artifact identity.** One canonical `GateRequest` manifest; `request_hash = SHA256(canonical(tenant, run, gate, state_version, checkpoint, source_commit, charter, design, test_suite, ont_v, slice_hash, policy_version, build_digest, qa_report, environment))`. Approvals bind to the exact `request_hash`; any bound change invalidates the approval and dependent seals. | Approvals must be hash-bound, resumable, auto-invalidatable; ledger is currently decorative. | `kimi/review.md §1`; `hy4/findings.md §HY-10`; `hy4/RIMORA-v1.5-change-map.md §1`; `minimax-m4/findings.md §MM-03`; `deepseek-v4-1-flash-1214/findings.md §DSF-12`; `glm-5-3/findings.md §GLM-18`; `qwen4-max/diagram-issues.md §A5` |
| **DEC-02** | **Seal lifecycle state machine** in `T0b`: `SEALED → STALE → RESEALED` and transient `WAIVED(scoped, expiring)`; `parent_seal_id`, `seal_version`, `reason`. Pin `(suite_sha256, ont_v, slice_hash, quarantine_list_hash, overlay_hash)` at `PH04_In`; `TamperGuard` compares against the **pin**, never the live registry. | One spec resolves hotfix/pinning/CR/quarantine/red-waiver coherently; a seal must never be overwritten in place. | `qwen4-max/seal-lifecycle.md §§1–4`; `hy4/findings.md §HY-04/05`; `glm-5-3/findings.md §GLM-03/04/05/15`; `minimax-m4/findings.md §MM-04/21`; `deepseek-v4-1-flash-1214/findings.md §DSF-02/08`; `gemini-4-argon/v1.5-proposed-fixes.md` |
| **DEC-03** | **Governed contract amendment** is the *only* re-entry to `PH04_In` for contract changes: `TddSpec` authors the delta → re-hash → `DocSeal_Delta` with `waiver_ref, scope, ttl, parent_seal_id`. Red-baseline waiver gets its own `RedWaiverGate{{interrupt() → ApprovalLedger}}`. Declared change proposals go through `MutationPolicy → ContractAmend`; surreptitious edits go to the breaker. | Five legitimate paths require changing the sealed suite; the waiver must be scoped/expiring and ledgered. | `qwen4-max/seal-lifecycle.md §3`; `qwen4-max/findings.md §RIM-06`; `hy4/findings.md §HY-04`; `gemini-4-argon/findings-and-recommendations.md §G4A-01`; `minimax-m4/findings.md §MM-04`; `sonet-56/review.md §3`; `claude-haiku-55/review.md §C4/C5` |
| **DEC-04** | **Single authoritative execution environment.** `CmdPolicy` is checked **before** execution; `ExecSandbox` is the sole runner of the sealed suite and produces the signed report; `ReflectEval` consumes that report; `TamperGuard` rechecks hashes **after** execution. `SecVerify` is static-only (lint/SAST/diff). Tamper → `MutationPolicy → IntegrityIncident → HoldDelivery` (hard stop, audit, **out of the retry budget**). | Removes the circular "tests must run before green but green is needed to run tests" loop and the sandbox bypass. | `deepseek-v4-1-flash-1214/findings.md §DSF-01`; `hy4/findings.md §HY-03/04/08`; `minimax-m4/findings.md §MM-11/14`; `qwen4-max/findings.md §RIM-07/08`; `claude-haiku-55/review.md §C2/C3`; `sonet-56/review.md §1/§5`; `muse/review.md §3a/§4` |
| **DEC-05** | **Separate coding escalation from shell approval.** `CodeBreaker (3) → CodeEscGate{{RETRY_WITH_GUIDANCE \| HOLD \| ABORT}}`; never into `SupShell`/`ShellGate`. `ShellEval REVISE` returns to `SupShell` with `shell_request_id`. | A human APPROVE on a shell gate must never produce a signed build from a red/tampered state. | `hy4/findings.md §HY-03`; `gemini-4-argon/findings-and-recommendations.md §G4A-04`; `sonet-56/review.md §1`; `claude-haiku-55/review.md §L1`; `minimax-m4/findings.md §MM-14`; `kimi/review.md §6` |
| **DEC-06** | **Hold is a state, not a node.** `HoldDelivery` / `HoldOps` records `{origin_gate, origin_workflow, reason_code, invalidation_set, allowed_resume_targets, retry_budget, sla_due}` in `T0b`. Remediation re-enters the **origin** gate or a stricter one (never a downstream gate); `Re-Eval` passes through PH05 first. `CancelGate{{interrupt() → ApprovalLedger}}`; `HoldEscBreaker` time-boxes escalation. | Ten producers, one sink, delivery-only exits; a Gate-1 hold could reach Gate 3 in two hops. | `hy4/findings.md §HY-02/17`; `glm-5-3/findings.md §GLM-02`; `deepseek-v4-1-flash-1214/findings.md §DSF-03`; `minimax-m4/findings.md §MM-02`; `qwen4-max/findings.md §RIM-02`; `claude-haiku-55/review.md §C5/C6`; `sonet-56/review.md §2`; `muse/review.md §3a` |
| **DEC-07** | **Cross-workflow durable event contract.** `DocSeal3` emits `release_sealed(release_id, seal_hash)`; `OpsStartGuard` starts Ops only if absent, else signals the live thread. Hotfix / low-risk CR emit `ChangeRequested` and spawn a **new** delivery run (`parent_release_id`, `incident_id`, `repro_test_id`, idempotency key) — never resume a completed thread. | S5 is declared separate but wired with ordinary edges; each hotfix spawns a duplicate ops loop. | `hy4/findings.md §HY-01`; `glm-5-3/findings.md §GLM-01`; `qwen4-max/findings.md §RIM-01`; `deepseek-v4-1-flash-1214/findings.md §DSF-05`; `minimax-m4/findings.md §MM-05`; `sonet-56/review.md §3`; `kimi/review.md §3`; `nemotron-35-super-vl-free/rimora-workflow-review.md §6` |
| **DEC-08** | **Release execution & verification.** `DocSeal3 → ReleaseExecutor` (change window, migration checks, backup, signed artifact digest, canary) `→ PostDeployVerification` (smoke, SLO/security, ontology/action compatibility, deployment attestation) `→ OpsIn`. Failure → `RollbackEval`. `ExecRollback → RollbackVerified → RollbackRecord → ApprovalLedger + SealIngest(tombstone)`. `ClosureReadiness` blocks closure on open PIR/waiver. | Gate 3 approves a decision, not a deployment; rollback currently writes nothing. | `hy4/findings.md §HY-15`; `kimi/review.md §5`; `minimax-m4/findings.md §MM-06/12`; `sonet-56/review.md`; `nemotron-35-super-vl-free/rimora-workflow-review.md §1`; `qwen4-max/diagram-issues.md §A5` |
| **DEC-09** | **Single mediated tool ingress.** `ActionValidator` is the only inbound edge to `McpGw`; shell actions validate through the same chokepoint. `PolicyEng` invariant: shell allowlist **denies** operation classes governed by typed actions (SoR writes, ontology mutations, ledger writes). Read-only mount enforced at FS level, not prompt level. | Two chokepoints with different rule sets drift; shell can do what typed actions forbid. | `hy4/findings.md §HY-06/07/08`; `deepseek-v4-1-flash-1214/findings.md §DSF-07`; `minimax-m4/findings.md §MM-15`; `qwen4-max/findings.md §RIM-07/08`; `muse/review.md §4d/4e`; `claude-haiku-55/review.md §C2` |
| **DEC-10** | **Approval ledger is a control.** Every `*_Norm` verifies `sig + role + decision + request_hash` from the ledger and **fails closed**. Ledger schema gains `supersedes, revoked_at, reentry (resume(checkpoint_id) \| new_thread(supersedes))`. Idempotent on `(gate_id, checkpoint_id)`. `ApproverPolicy` supplies the role→gate table and separation of duties (Gate 2 ≠ Gate 3 approver; author cannot approve own gate). | An audit log nobody reads cannot fail a release; `sig` is currently decorative. | `hy4/findings.md §HY-10`; `minimax-m4/findings.md §MM-03/13`; `glm-5-3/findings.md §GLM-18`; `deepseek-v4-1-flash-1214/findings.md §DSF-12`; `claude-haiku-55/review.md §A3`; `kimi/review.md §1`; `qwen4-max/diagram-issues.md §D5` |
| **DEC-11** | **Model Gateway is the sole model egress.** Route `LiveOps`, `Monitor`, `EventClass`, `OntologyEvo`, `TraceReplay`, `DefectClassify`, breakers and `PIR` through `ModelGw`; no direct provider credentials (egress allowlist). D8 restated: content is **never written to span, log, analytics, checkpoint or replay stores** (the gateway still sends content to an approved model endpoint). Per-tenant **HMAC** prompt/response hashes; `ContentVault` is a **separate**, encrypted, TTL-bound, break-glass-RBAC store. | D8 is void for S5 as drawn; cost is under-counted exactly where spend is longest. | `minimax-m4/findings.md §MM-01`; `hy4/findings.md §HY-11`; `deepseek-v4-1-flash-1214/findings.md §DSF-09/10/11`; `qwen4-max/findings.md §RIM-12`; `claude-haiku-55/review.md §O1/O4`; `gemini-4-argon/findings-and-recommendations.md §G4A-08`; `kimi/review.md §7` |
| **DEC-12** | **`EvalFeed` → `TraceReplay` (metadata-only).** All proposals (policy, ontology, breaker thresholds, budget) become artifacts with a diff + rationale and route through `PolicyVersionGate{{interrupt() → ApprovalLedger}}` with `policy_version, effective-from, rollback`; a proposal cannot exceed a policy ceiling. | The label says "human-approved" but no gate exists; an aggregate loop could loosen its own guardrails. | `hy4/findings.md §HY-09`; `claude-haiku-55/review.md §C1`; `qwen4-max/findings.md §RIM-21` + `diagram-issues.md §F4`; `minimax-m4/findings.md §MM-09`; `glm-5-3/findings.md §GLM-12`; `muse/review.md §4`; `kimi/review.md §7` |
| **DEC-13** | **Ontology pinning + candidate isolation + publish.** `OntBind`/`OntologyEvo` write only to `OntCandidate`; `OntProof` (DAG acyclicity + invariants + golden-query eval) gates promotion; `Gate2_Eval "APPROVE (ont-only)" → OntPublish` writes the **signed live** `vN+1` and emits `STALE` to pinned builds (scoped resume, not full restart). Evolution is **async**; `GapDebounce` dedupes telemetry signals. | The "self-evolving" loop had no publish path; candidates could reach the live registry; a gap signal could restart coding. | `hy4/findings.md §HY-05/12/13`; `glm-5-3/findings.md §GLM-04/08`; `deepseek-v4-1-flash-1214/findings.md §DSF-16`; `qwen4-max/findings.md §RIM-04/20`; `moonshot/review.md §"Ontology Drift"`; `muse/review.md §"Ontology Plane"`; `sonet-56/review.md §4` |
| **DEC-14** | **Breaker scope/reset + budget enforcement.** Counter key `(tenant, release, breaker_id, scope_key)`; reset on successful seal (delivery-scoped counters reset at `DocSeal3`); thresholds are versioned policy. Add `RevBreaker1/2` on gate REVISE loops. `BudgetGuard` is a runtime kill-switch at `ModelGw` (per-node, per-phase, per-thread token/cost cap). `CRBudgetGuard` moves **before** the change router; `defer_count` recorded. Low-risk tuning auto-applies **only** inside a sealed parameter envelope with audit + auto-rollback. | Counters persist but nothing defines scope/reset; a long-lived ops thread ratchets to Hold or evades it by opening a thread. | `hy4/findings.md §HY-14`; `glm-5-3/findings.md §GLM-07/09/27`; `qwen4-max/findings.md §RIM-10/18`; `deepseek-v4-1-flash-1214/findings.md §DSF-04`; `claude-haiku-55/review.md §L5/L7`; `minimax-m4/findings.md §MM-13/14`; `muse/review.md §4`; `moonshot/review.md §1` |
| **DEC-15** | **Intent-mode proportional governance.** `IntentRouter` after `PH01_Intake` (validated by `PolicyEng`): `NEW` = full lifecycle; `ENHANCEMENT` (within charter budget + `ont_vN`) = delta contract, skip PH02/Gate 1; `BUG_FIX` (zero ontology/schema delta, within SLA) = repro-first to `TddSpec`. Selected profile recorded in `T0b`/`ApprovalLedger`. | A 5-line bug fix currently runs 8+ LLM review nodes and two executive gates; over-ceremony drives users to the emergency/CR bypass. | `hy4/findings.md §HY-16`; `gemini-4-argon/findings-and-recommendations.md §G4A-09`; `deepseek-v4-1-flash-1214/findings.md §DSF-20`; `nemotron-35-super-vl-free/rimora-workflow-review.md §8`; `minimax-m4/findings.md §MM-23` |
| **DEC-16** | **PH03 two-stage + join semantics.** Stage A: `PH03_Lead → OntBind → TddSpec` (tests authored **against** the bound slice). Stage B: parallel `ArchRev`, `SecThreat`, `CompRev` on the bound bundle. `PH03_Agg` is an **all-must-complete** join with per-branch timeout; conflict precedence `Compliance/GRC > Security > Ontology invariants > Architecture/FinOps > Design Lead`; unresolved conflict → `DesignConflictEvent → PH03_Lead`. | Concurrent authoring of tests and ontology guarantees schema drift; no barrier/timeout/veto rule. | `gemini-4-argon/findings-and-recommendations.md §G4A-05`; `glm-5-3/findings.md §GLM-10`; `qwen4-max/findings.md §RIM-14`; `moonshot/review.md §2`; `hy4/findings.md §HY-04` (change map §16) |
| **DEC-17** | **Storage partition + retrieval read-path trust.** Three physical stores: `governance_state.db` (`T0a`/`T0b`/ledger/`OntRegistry` metadata), `rag_index.db` (`T2`/`T3`/`T4`), `observability_spans.db` (buffered async writer). `RepoIngest` indexes code/ADRs/SDDs/NFRs into `T2`; `SealFilter` makes reads **sealed-only** by default (drafts/tombstones excluded, `T4` fallback flagged `superseded`, never gate evidence). `GraphQuery` uses depth-limited CTEs + visited-set + `tenant_id`. `T1` gets TTL/size compaction. `ArtifactStore`/VCS added as an explicit backbone dependency. | Six writers contend for one SQLite writer; agents retrieve code/ADRs that were never ingested; tombstoned content re-enters live answers. | `hy4/findings.md §HY-18`; `gemini-4-argon/findings-and-recommendations.md §G4A-07`; `minimax-m4/findings.md §MM-08`; `deepseek-v4-1-flash-1214/findings.md §DSF-17`; `glm-5-3/findings.md §GLM-20/21/25`; `qwen4-max/findings.md §RIM-09/16/17` + `diagram-issues.md §A3/A6` |
| **DEC-18** | **Observability hardening.** `BffOtlpRoute` gains producers (`ExecSandbox`, `Monitor`, `LiveOps`), authn (mTLS/signed token), tenant validation, rate/size limits, and shares the processor chain. `T0a` emits graph spans (node enter/exit, attempt index, breaker count, interrupt/resume, checkpoint id). Mandatory correlation attrs: `rimora.thread_id, run_id, phase, gate_id, checkpoint_id, seal_id, ont.version, pricing_version`. Versioned `PricingTable`; custodied `SigningKeys` (out of agent reach); `SpanRetention` (hot → rollup → archive, size cap). | OTLP ingest is an unauthenticated write path; traces cannot be joined to approvals/seals; cost inputs are unowned. | `minimax-m4/findings.md §MM-17/18/19/20`; `deepseek-v4-1-flash-1214/findings.md §DSF-10`; `glm-5-3/findings.md §GLM-22/23`; `claude-haiku-55/review.md §O2`; `muse/review.md §"Observability BFF"` |
| **DEC-19** | **Timeouts, error paths, dead-letter.** Every HITL gate has `timeout → HoldDelivery` + reminder + escalation. `NodeGuard` defines per-node retry policy (max attempts, backoff, retryable vs fatal, timeout); unrecoverable failures route to `DeadLetter → Hold` with the error attached; retries counted in `T0b`. Emergency `HOLD` defaults to **rollback + page on-call**. | `interrupt()` without a timeout stalls forever; a tool/model failure is an unhandled graph death invisible to breakers. | `claude-haiku-55/review.md §C6`; `hy4/findings.md §HY-17`; `minimax-m4/findings.md §MM-19`; `muse/review.md §3a`; `sonet-56/review.md`; `nemotron-35-super-vl-free/rimora-workflow-review.md §7/§10`; `glm-5-3/findings.md §GLM-24` |
| **DEC-20** | **Diagram hygiene.** Legend defining `-->` / `==>` / `-.->`; define `W1–W5` and `D1–D8`; renumber ops nodes to `PH06-S5OPS`/`PH07-S5MON`; move `Sup2` to S2 (or annotate context≠lane); split into 4 linked views; add a transition table (`from, decision, guard, to, max_retries`) from which path tests are generated. | ~200 edges in one flowchart is un-debuggable; undefined `W`/`D` references and ID/lane collisions mislead implementers. | `glm-5-3/findings.md §D1/D2/D3/D4`; `deepseek-v4-1-flash-1214/findings.md §DSF-18/19`; `minimax-m4/findings.md §MM-16/22`; `qwen4-max/diagram-issues.md §G1/G2`; `muse/review.md §5`; `nemotron-35-super-vl-free/rimora-workflow-review.md`; `claude-haiku-55/review.md §D1–D4` |

### 4.1 Explicitly rejected / adjusted suggestions

| Suggestion | Source | Disposition |
|---|---|---|
| Route **all** prod tuning through `ChangeGate` (no autonomous apply) | `muse/review.md §4` | **Adjusted.** Keep bounded autonomous apply (1–2) *only* inside a sealed parameter envelope with audit + auto-rollback; 3+ goes to `SupChange`. Pure-apply tuning is the latency win, but it must be envelope-bound (DEC-14). |
| `DocSeal3 → PH08_Closure` as a normal completion path | `nemotron-.../rimora-workflow-review.md §1` | **Adjusted.** Every release enters Ops; `PH08` is reachable from `DocSealOps`, `Gate1 REJECT` and `CancelGate`. Adding a delivery-side closure would create a second, conflicting closure authority (DEC-08). |
| Separate `redacted_prompt_vault.db` as a 4th store | `gemini-4-argon/v1.5-proposed-fixes.md` | **Adjusted** to a `ContentVault` **inside** the Model-Gateway boundary (DEC-11), not a separate top-level store — keeps the D8 boundary coherent. |
| 3–4 agent roles total | `kimi/review.md §"Simplify"` | **Adopted as sequencing, not topology.** The role set is retained for enterprise governance; the POC proves one slice first (§3.3). |
| `SealIngest` writes T1–T4 in one transaction | `minimax-m4/README.md` | **Adjusted.** SQLite has no cross-DB transaction: commit `T0b` seal hash first, then tiers idempotently, with a reconciler replay (DEC-17). |

---

## 5. Residual risks / open spec work (not topology)

These need written schemas, not more nodes:

1. `GateRequest` canonical serialization order + exact invalidation graph (which hash change invalidates which approval/seal).
2. `SealSM` transition table (`from, event, guard, to`) + waiver expiry enforcement point.
3. `T0b` DDL: breaker counters, hold records, pinned build contexts, quarantine entries, budget ledger.
4. `Hold.allowed_resume_targets` legality matrix (origin → permitted resume nodes).
5. Cross-workflow event schemas + idempotency-key derivation + outbox/reconciler behaviour.
6. `OntProof` golden-query corpus + scoring (deterministic harness vs. LLM judge vs. human).
7. `PolicyVersionGate` quorum + separation-of-duties for loosening a breaker threshold.
8. `ApproverPolicy` role→gate table + "author cannot approve own gate" enforcement point.
9. State schemas for `Gate1State … Gate3State`, `ShellState`, `OpsState` (Pydantic/Zod on TS; serde types on Rust).
10. Retention/encryption/access rules for `T0a`, RAG stores, caches and the `ContentVault`.

---

## 6. Testable invariants (acceptance criteria for v1.5)

- No entry to `PH04_In` without a sealed contract or an explicitly scoped, approved, expiring waiver.
- No seal is created without a matching ledger record; no approval is resumed against a changed `request_hash`.
- No `Gate 3` approval when suite/ontology hashes mismatch, quarantine caps are exceeded, or a waiver/PIR obligation is open.
- No path from a failing `ReflectEval` or a `TamperGuard` mismatch to `DocSealShell`.
- A breaker cap cannot be bypassed; every loop has a finite budget and a reset rule tied to a seal version or explicit human action.
- A rollback or hotfix cannot reach closure while PIR, waiver, regression-test or re-seal obligations remain open.
- Every state mutation emits a ledger/event record and a trace link.
- Prompt/response content never appears outside `ModelGw`/approved model endpoint — including checkpoints, span attributes, events, exceptions and replay views.
- Cross-tenant retrieval is denied through caches, archives, lineage and telemetry.
- Two hotfixes on one release produce exactly one ops thread; all `T0b` counters for that release have one writer.

---

## 7. Reference index (paths)

**Workflows:** `docs/workflows/RIMORA-v1.4-TypeScript.mmd` · `docs/workflows/RIMORA-v1.4-Rust.mmd` · **`docs/workflows/RIMORA-v1.5-Final-Workflow.mmd`** · `docs/workflows/v1.5-views/{01-delivery,02-ops,03-platform,04-observability}.mmd`

**Peer reviews:** `docs/reviews/{claude-haiku-55,deepseek-v4-1-flash-1214,gemini-4-argon,glm-5-3,hy4,kimi,minimax-m4,moonshot,muse,nemotron-35-super-vl-free,qwen4-max,sonet-56}/`

**Key deep-dive files:** `qwen4-max/seal-lifecycle.md` · `qwen4-max/diagram-issues.md` · `hy4/RIMORA-v1.5-change-map.md` · `hy4/trace-notes.md` · `minimax-m4/trace-notes.md` · `gemini-4-argon/v1.5-proposed-fixes.md` · `gemini-4-argon/findings-and-recommendations.md`
