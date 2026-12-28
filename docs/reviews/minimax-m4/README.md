# RIMORA v1.4 Multi-Agent Workflow — Design Review (MiniMax M4)

| | |
|---|---|
| **Reviewer** | MiniMax M4 (OpenCode agent, provider `opencode-go`) |
| **Date** | 2026-12-28 |
| **Artifact reviewed** | `RIMORA-v1.4-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF` Mermaid flowchart (pasted in conversation; no v1.4 `.mmd` source in the repo at review time) |
| **Method** | Independent manual trace of every node and edge; state-machine reasoning over gates, seals, breakers, HITL re-entry, cross-workflow (delivery ⇄ ops) flows, the retrieval read/write paths, and the observability plane. Reasoning is recorded in [`trace-notes.md`](./trace-notes.md). Findings were derived *before* reading the other reviews in `docs/reviews/`; overlap and novelty are documented in [Relationship to other reviews](#relationship-to-other-reviews). |
| **Scope** | Workflow topology, governance gates, seal/hash lifecycle, TDD loop integrity, ontology plane, RAG/memory tiers, OTel observability plane, diagram hygiene |

## Documents in this folder

| File | Contents |
|---|---|
| [`README.md`](./README.md) | This file — verdict, findings index, priority order, overlap with prior reviews |
| [`findings.md`](./findings.md) | All 23 findings with severity, edge-level evidence, reasoning, and proposed fixes |
| [`trace-notes.md`](./trace-notes.md) | Reviewer reasoning: severity rubric, flow-by-flow walkthroughs, cross-cutting checks, and what was verified as sound |
| [`RIMORA-v1.5-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF.mmd`](./RIMORA-v1.5-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF.mmd) | Proposed v1.5 topology implementing this review's recommendations (see change map below) |

### v1.5 diagram change map

| Change in the `.mmd` | Resolves |
|---|---|
| `ModelGw` becomes the sole model egress — `LiveOps`, `Monitor`, `EventClass`, `OntologyEvo`, `EvalFeed`, `DefectClassify` join the fan-in; `EgressGuard` (no direct provider credentials) and `Reconcile` (span count vs. gateway call count per `thread_id`, alert on divergence) added | MM-01 |
| `HoldRisk` split into `HoldDelivery` / `HoldOps`; `HoldRouter` re-enters the **origin** gate only (`origin = Gate 1 | 2 | 3 | Shell`), so no path runs from a Gate 1 hold to Gate 3; `HoldOpsRemediate` adds ops-local recovery to `SupChange` / `LiveOps` / `IncTriage`; `N5` states the hold contract (origin, owner, age, SLA) | MM-02 |
| `ApprovalLedger` gains read/verify edges into every `*_Norm` and every gate (`Gate1/2/3`, `ShellGate`, `EmergGate`, `ChangeGate`, `OverlayGate`, `PolicyChangeGate`); routers are labelled fail-closed; schema gains `supersedes`, `revoked_at`, `reentry`; `ApproverPolicy` supplies the role-to-gate table with separation of duties | MM-03, MM-13 (SoD) |
| `SealSM` subgraph — explicit `SEALED → STALE → RESEALED / WAIVED_SCOPED`; `OverlayGate` + `test_overlay` artifact for post-Gate-2 test additions (defect, hotfix, CR); `PH04_In` mounts sealed suite **plus** approved overlay; `TamperGuard` checks both hashes; `PIR` converts `WAIVED_SCOPED → RESEALED` | MM-04, MM-12 |
| `OpsStartGuard` (idempotent per `release_id`) + `PostBuildRouter` + `HotfixQA` — hotfix and low-risk-CR builds take a scoped QA path and rejoin the **existing** ops thread via `SupChange` instead of traversing to `DocSeal3 → OpsIn` | MM-05 |
| `ReleaseExec` (canary → verify → promote) between `DocSeal3` and ops start, with a deploy-failure exit to `RollbackEval`; `RollbackRecord → ApprovalLedger + SealIngest(supersede)` | MM-06 |
| `PH04_In` pins `ont_v` + suite sha + overlay sha into `T0b`; `OntReSeal` (Gate 2 `APPROVE (ont-only)`, no PH04 restart) and `StaleSignal` mark pinned in-flight builds STALE; `Gate3_Norm` verifies parity against the pin | MM-07 |
| `RepoIngest` indexes code, ADRs, SDD and NFRs into `T2`; `SealFilter` makes the read path sealed-only (drafts and tombstones excluded unless requested with a reason); `T4` fallback is flagged superseded and never gate evidence | MM-08 |
| `EvalFeed` proposals become artifacts with a diff and rationale and route through `PolicyChangeGate` + `BreakerCeiling` (a proposal cannot exceed the policy maximum); no ungated path into `PolicyEng`, `OntologyEvo`, or any breaker | MM-09 |
| `ontology` and `both` query cases wired (`OntRetriever` over `T3`, `Fusion` with RRF, budget split, and mandatory citations); `OntRegistry → SliceCompiler → CtxBroker` is one-directional and read-only, with `OntCandidate` isolating proposals from the live registry | MM-10 |
| `ExecSandbox` is the single authoritative sealed-suite runner producing a signed report; `StaticVerify` is lint/SAST/types only; the shell gate moves **before** the authoritative run; `ReflectEval` reads the signed report | MM-11 |
| `ClosureCheck` gates closure on a drained PIR queue (or ledgered deferrals with owner and due date) | MM-12 |
| `BudgetGuard` kill switch between `ModelGw` spend and `HoldDelivery`; charter budget and token ledger read from `T0b` | MM-13 |
| Counters scoped (`phase_instance_id`, `defect_id`, `proposal_id`, `tuning_episode_id`) with reset-on-seal at `DocSeal3`; `SupEscalate` (agent level) split from `ShellGate` (human level), with an ops equivalent; tamper becomes `TamperEvidence` → STALE + immediate escalation with no retry credit | MM-14 |
| `ActionValidator` is the only inbound edge to `McpGw` **and** the only path to `ExecSandbox`; shell actions validate through the same chokepoint; refusal reason codes emitted as spans | MM-15 |
| Ops nodes renumbered `PH06-S5OPS` / `PH07-S5MON`; `Sup2` moved into swimlane 2 | MM-16 |
| `BffOtlpRoute` gains producers (`ExecSandbox`, `Monitor`, `LiveOps`), mTLS/signed-token authn, tenant validation, rate limiting, and shares the processor chain | MM-17 |
| `T0a → GraphSpans → OtelSdk` (node enter/exit, attempt index, breaker count, interrupt/resume, checkpoint id); `N2` mandates the correlation attribute set across trace, ledger, and seal | MM-18 |
| `NodeGuard` (retry/timeout policy, retryable vs. fatal, counted in `T0b`) and a `DeadLetter` path into hold | MM-19 |
| `PricingTable` (versioned, owned, version on the span), `SigningKeys` (custodian + rotation, out of agent reach), `SpanRetention` (hot → rollup → archive, size cap) | MM-20 |
| Seal idempotency key and `supersedes`; `N4` documents the `SealIngest` transaction boundary across T1–T4 and the read-isolated bulk reindex | MM-21 |
| `N3` legend defines the three edge styles and the `W1`–`W5` / `D1`–`D8` identifiers | MM-22 |
| `GovProfile` consumes `delivery_intent.mode` at PH01 and records the selected governance profile in `T0b` | MM-23 |

**Validation:** the file parses clean under Mermaid 13.0.0 (`flowchart-v2`, no warnings), and every edge endpoint is explicitly declared — checked with a reference scanner, because Mermaid silently auto-creates nodes for misspelled IDs and a parse-only check would not catch them. Two invariants were re-verified against the final wiring: `McpGw` has exactly one inbound edge (`ActionValidator`), and the ops plane is present in the `ModelGw` fan-in.

**Known cost of the changes:** HITL interrupts rise from six to seven (`OverlayGate`, though it interrupts only when a test addition falls outside policy), and `ReleaseExec`, `BudgetGuard`, `NodeGuard`, `RepoIngest`, `Fusion`, and `SealFilter` are new components to build. The first three are small; `RepoIngest` and `Fusion` are the substantive new engineering.


## Verdict

**The primitives are right; the boundaries are not.**

The design has an unusually good set of load-bearing ideas, and they should be preserved as-is:

- **Hash-sealed TDD contracts** — Gate 2 locks `test_suite_sha256` + `ont_v`, and Gate 3 re-checks parity. This is the spine of the whole design.
- **A tamper guard inside the coding loop**, which most agentic TDD pipelines omit entirely.
- **Loop breakers on every retry cycle** (coding, QA, defect, CR, tuning, ontology drift) with counters in durable governance state rather than in agent context.
- **Ontology as a first-class, versioned, human-approved plane** with typed actions, refusal reason codes, and per-phase/role slice compilation.
- **A ledger schema that already carries the right fields** — `gate_id, thread_id, checkpoint_id, approver, role, decision, artifact_hashes, ont_version, sig`.
- **A privacy-by-construction observability plane** (D8: content never leaves the gateway; spans carry usage, hashes, versions, and IDs only).

Almost every finding below is a **cross-boundary defect**, not a conceptual one. The delivery workflow (S1–S4) and the ops workflow (S5) are *drawn* as separate, but they share three things with no contract about who owns them at any moment: the hold sink (`HoldRisk`), the seal/ontology version, and the ops workflow's own lifecycle. A second cluster is **controls that are declared but not enforced** — an approval ledger nobody reads, a mandatory PIR queue nothing checks, a budget nothing enforces at runtime, and a D8 guarantee that the ops plane structurally cannot honour.

None of this requires redesign. It requires wiring, one seal-lifecycle spec, and a small number of new nodes.

## Findings summary

| Severity | Count | IDs |
|---|---|---|
| 🔴 Blocking | 6 | MM-01 … MM-06 |
| 🟠 Significant | 9 | MM-07 … MM-15 |
| 🟡 Minor | 8 | MM-16 … MM-23 |

### 🔴 Blocking — correctness or governance failures

| ID | Title |
|---|---|
| MM-01 | Ops plane and ontology loop bypass the Model Gateway — D8 is void for S5 and cost is under-counted |
| MM-02 | `HoldRemediate --"Re-Eval"--> Gate3_HITL` is a governance bypass: a Gate 1 hold can reach release |
| MM-03 | `ApprovalLedger` is write-only — no gate verifies the decision it routes on, and approvals cannot be revoked |
| MM-04 | Three re-entry edges inject tests into a read-only sealed suite with no re-seal path |
| MM-05 | Ops workflow lifecycle is broken in both directions: ops holds recover into delivery, and every hotfix/CR starts a second ops workflow |
| MM-06 | There is no deployment/cutover node, and rollback writes no record nor supersedes the rolled-back seal |

### 🟠 Significant

| ID | Title |
|---|---|
| MM-07 | Ontology version is not pinned for in-flight builds while ops can advance it concurrently |
| MM-08 | Nothing ingests repository code or ADRs into `T2`; the `T4` cold fallback resurrects tombstoned content into live retrieval |
| MM-09 | `EvalFeed` mutates policy, ontology, and breaker thresholds with no gate |
| MM-10 | `CtxBroker`'s query classifier over-promises (`ontology`, `both` unwired, no fusion node); bidirectional edges imply writes to the ontology registry |
| MM-11 | Two verification authorities in PH04 — `SecVerify` and `ExecSandbox` both produce a green, and the diagram never says which one seals |
| MM-12 | "Mandatory" PIR backfill is unenforceable — closure never checks the queue is drained |
| MM-13 | No runtime token/cost kill-switch, and no separation-of-duties or approver-role mapping per gate |
| MM-14 | Breaker counter scope/reset undefined; `SupShell` conflates build escalation with shell approval; tampering is treated as a retryable attempt |
| MM-15 | `McpGw` is reachable directly, bypassing `ActionValidator` — two policy chokepoints that can drift |

### 🟡 Minor

MM-16 phase IDs collide with swimlanes; `Sup2 (context: S2)` is drawn in S3, leaving S2 with no supervisor · MM-17 `BffOtlpRoute` has no producers and no authn as drawn · MM-18 `T0a` has zero edges; no run/thread/gate correlation convention across graph, ledger, seal, and trace · MM-19 no graph-level error, timeout, retry, or dead-letter path · MM-20 unowned pricing table, unowned build signing keys, no span retention/rotation · MM-21 seal emission has no idempotency key and no supersede semantics on re-seal · MM-22 no legend for the three edge styles; `W1`/`W4`/`W5` and `D1`–`D8` are undefined · MM-23 `delivery_intent.mode` is captured at PH01 and never read downstream.

## Recommended priority order

1. **Close the two governance holes first** — MM-02 (hold recovery must return to its origin gate) and MM-03 (every `*_Norm` must verify a signed, role-authorized, hash-bound ledger entry and fail closed). Both are small, both are pure control-flow, and until they are fixed the rest of the governance story is decorative.
2. **Write one seal-lifecycle spec** covering MM-04, MM-07, MM-11, MM-21 together: `SEALED → STALE → RESEALED / WAIVED(scoped)`, a ledgered `test_overlay` for added/pinned tests, `ont_v` pinned at `PH04_In`, and one authoritative test runner. These four findings are one missing document, not four bugs.
3. **Fix the delivery⇄ops contract** — MM-05 and MM-06: split `HoldDelivery`/`HoldOps`, make ops start idempotent per `release_id`, route post-build hotfix/CR back into the *existing* ops thread, and add a `ReleaseExec` (canary → verify → promote) plus a `RollbackRecord`.
4. **Make the platform controls real** — MM-01 (gateway as the only model egress), MM-09 (gate on `EvalFeed` proposals), MM-13 (runtime budget stop + approver-role table), MM-15 (single tool chokepoint).
5. **Fix the retrieval read path** — MM-08 (ingest code/ADRs; filter by seal status, exclude tombstones) and MM-10 (wire the classifier's `ontology`/`both` cases or delete them).
6. **Then the hygiene pass** — MM-12, MM-14, MM-16 … MM-23.

## Relationship to other reviews

Eight prior reviews of v1.4 exist in `docs/reviews/`. This review was derived independently; the overlap is reported here so the novelty claim is checkable.

**Consistent with prior findings** (independently reproduced): MM-02, MM-03, MM-04, MM-05, MM-06, MM-07, MM-11 (adjacent), MM-13 (budget half), MM-14, MM-15, MM-17, MM-18, MM-19, MM-21, MM-22, MM-23.

**New in this review** (no equivalent heading found in the prior reviews):

| ID | Why it appears to be new |
|---|---|
| MM-01 | Prior reviews flag that D8 is *narrower than the system* (span attributes, `T0a`, GenAI semconv). None identify that the **ops agents and the ontology-evolution loop are not wired to the Model Gateway at all**, which voids D8 for S5 by construction and silently under-reports the spend that feeds `CRBreaker`. |
| MM-08 | Prior reviews cover the *write* side (drafts indexed before seal). This finding is the *read* side: nothing ever ingests repository code or ADRs into `T2`, and `T4 -.-> HybridRerank` re-injects tombstoned/superseded content into live retrieval. |
| MM-09 | `EvalFeed`'s own label says "human-approved", but its five outbound edges reach `PolicyEng`, `OntologyEvo`, and three breakers with no gate node in between — a policy-as-code mutation path with no `ChangeGate`. |
| MM-10 | The `CtxBroker` classifier advertises `ontology` and `both` with no corresponding edge and no fusion node; `CtxBroker <--> SliceCompiler <--> OntRegistry` is bidirectional, implying the broker can write the canonical registry. |
| MM-12 | The PIR queue is labelled "Mandatory Regression & Ont Delta", but `ChangeEval --"APPROVE Closure"--> DocSealOps --> PH08` never checks it is drained, so a hotfix can close with unremediated regression debt. |
| MM-13 (SoD half) | No node states which role may approve which gate, or that an authoring agent cannot approve its own `ShellGate`. The ledger has a `role` column but no authority table. |
