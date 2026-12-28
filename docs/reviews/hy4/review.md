# Review: RIMORA v1.4 Multi-Agent Workflow

**Reviewer:** Hy4 (`opencode-go/hy4`) · **Date:** 2026-12-28
**Artifact:** `RIMORA-v1.4-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF`
**Companion docs:** [`README.md`](./README.md) (index/verdict), [`findings.md`](./findings.md) (register), [`trace-notes.md`](./trace-notes.md) (reasoning)

---

## Verdict

**The governance primitives are excellent; the state machine around them is not yet implementable.** Your core loop —

> Gate 2 seals `(test_suite_sha256, ont_v)` → PH04 red-green-refactor under tamper guard → PH05 independent QA → Gate 3 hash/ontology parity → sealed release → separate Ops workflow

— is the right architecture. Hash-bound contracts, `interrupt()`+ledger gates, loop breakers, typed ontology actions, seal-driven RAG invalidation, and content-free telemetry are all decisions most agent designs get wrong. Preserve them verbatim.

The problem is that **the diagram is a component inventory, not a state machine**. Almost every defect traces to four missing specifications, not missing nodes:

1. **Artifact identity** — what exactly a seal binds, and what invalidates it.
2. **Re-entry semantics** — resume at checkpoint vs. new run, and which obligations survive.
3. **Workflow boundaries** — S5 declared "separate" but wired with ordinary Mermaid edges.
4. **Consistency between `T0a` / `T0b` / `ApprovalLedger` / `SealIngest` / RAG tiers** — five writers to governed state, no transaction or reconciliation protocol.

My independent mechanical trace of the lifecycle edges (128 edges, 87 nodes) confirmed two structural facts worth noting: **`ApprovalLedger` is a pure sink with zero readers**, and **`OntologyEvo` has no write edge to `OntRegistry`** — the "self-evolving" loop can propose candidates to Gate 2 but nothing publishes the approved version. Both are strong signals that the diagram documents *intent* where it should document *contracts*.

You also have 11 prior reviews in `docs/reviews/`. They converge hard on the same ~15 issues, which is useful evidence: those are real, not reviewer quirks. Below I've organized by what to fix, cross-referencing the consensus, and flagged the handful of items the corpus underweights.

---

## P0 — correctness bugs that will misbehave at runtime

### 1. Every hotfix/CR restarts the Ops workflow
`DocSeal3 ==>|"start ops workflow"| OpsIn` is unconditional, while `HotfixOut → PH04_In` and `CR_LowOut → PH04_In` re-enter delivery, which flows back to `DocSeal3`. Since an ops instance already produced the incident, each hotfix spawns a duplicate long-running monitor/tuning loop — all writing breaker counters and gap signals.
**Unanimous** (RIM-01, GLM-01, DSF-05, G4A-06, sonet-56, Kimi).
**Fix:** `DocSeal3` emits a `release_sealed` event with `(release_id, seal_hash)`; `OpsIn` is idempotent (start if absent, else `update_state` on the live thread). Model cross-workflow transitions as durable commands / events, not graph edges.

### 2. `HoldRisk` is a global sink that loses origin
Ten producers from S1/S3/S4/S5 feed one node whose recovery exits target only delivery gates. Ops holds cannot return to ops; `ReSealScope` advertises `design | full` with no edges; `HoldRisk → Gate1_HITL → HOLD → HoldRisk` ping-pongs unbounded; `CANCEL → ClosedCancelled` bypasses any `interrupt()`.
**Unanimous** (RIM-02, GLM-02, DSF-03, G4A-02, sonet-56, Kimi, muse).
**Fix:** Make Hold a **state**, not a node: `Hold { origin_run, origin_node, reason_code, held_from, allowed_resume_targets, invalidation_set, retry_budget }`. Scope per workflow, gate the cancel decision, and route remediation by impact.

### 3. `CodeBreaker (3) → SupShell → ShellGate APPROVE → ExecSandbox → DocSealShell` ships failing code
This is the single most dangerous edge in the diagram. `CodeBreaker` trips on failing assertions **or tamper attempts**; escalating to a *shell-policy* supervisor means a human "APPROVE" produces a signed build artifact and hands to QA with no green-test check. Tamper detection also gets 1–2 more Coder retries — a security event treated as an ordinary retry.
**Unanimous** (G4A-04, sonet-56, C2, L1, DSF-04, RIM-08, Kimi).
**Fix:** Separate coding escalation from shell approval. `CodeBreaker 3 → DefectClassify` or a dedicated escalation gate with `RETRY_WITH_GUIDANCE | HOLD | ABORT`. Route tamper detection straight to Hold with an audit record.

### 4. The sealed test suite contradicts three legitimate paths
`PH04_In` mounts tests read-only, `TamperGuard` requires hash unchanged, but:
- `HotfixOut` arrives with a **new Repro Test ID**,
- `DefectBreaker -->|"1-2 (Pin Failing Test)"| PH04_In` **pins a failing test**,
- `CR_LowOut` changes behavior with no test contract update,
- `QaLead` flake quarantine changes the *effective* suite without changing its hash (or vice versa),
- `RedGate -->|"Red Confirmed / Waived"|` self-waives with no ledger record.

Also **PH04 cannot run tests as drawn**: the only runner (`ExecSandbox`) is downstream of `ReflectEval -->|"Green"|`, but `RedGate`, `SecVerify`, and `ReflectEval` all require test results first (DSF-01, RIM-07, sonet-56, G4A-01, Kimi).
**Fix — one seal lifecycle spec resolves all five coherently** (don't patch individually):
- `SEALED → STALE → RESEALED / WAIVED(scoped, expiring)` state machine in `T0b`.
- Governed **contract amendment** step (`TddSpec`-authored repro test → re-hash → `DocSeal_Delta` with `waiver_ref`) before any `PH04_In` re-entry.
- Pin `(suite_sha256, ont_v, slice_hash)` at `PH04_In`; `TamperGuard` compares against pinned, never live registry.
- Quarantine as ledger-recorded metadata (`quarantine_list_hash`), never content mutation, with caps + expiry verified by `Gate3_Norm`.
- Make `ExecSandbox` the **single authoritative execution environment**; `SecVerify` static-only or inside it.

### 5. No ontology pinning; evolution can restart delivery mid-flight
`Monitor` and `PIR` continuously feed `OntologyEvo → Gate2_HITL`, which can advance `ont_v` while PH04 runs against a read-only slice. `Gate3_Norm`'s "Ont Parity" then has no defined comparison target.
**Fix:** pin per above; emit STALE on registry advance for affected `slice_hash` intersections; make ontology evolution **asynchronous** (delivery continues on `vN`, Evo proposes `vN+1` out-of-band, per muse). Add `OntologyEvo → OntRegistry` publish-after-approval edge, candidate isolation, and a golden-query eval set.

---

## P1 — security boundaries with provable bypasses

| Bypass | Evidence | Fix |
|---|---|---|
| `McpGw` reachable directly | `Coder & ExecSandbox & FuncQA & NonFuncQA & Monitor -.-> McpGw` alongside `ActionValidator -->|"allowed"| McpGw` | Single tool ingress through `ActionValidator` for all state-changing actions |
| Shell can do what typed actions forbid | `CmdPolicy → ExecSandbox` unconstrained | `PolicyEng` invariant: shell allowlist denies SoR writes, ontology mutations, ledger writes |
| Sandbox bypassed for frequent execution | `SecVerify` runs unit/lint/SAST before `CmdPolicy` | All untrusted execution inside sandbox |
| `EvalFeed` self-modifies guardrails | `-.->|"threshold tuning"| CodeBreaker / QaBreaker / CRBreaker`, `-.->|"proposed policy change"| PolicyEng` with only "human-approved" in the label | Versioned policy change gate → `ApprovalLedger`, `policy_version` + effective-from + rollback |
| Approval signature is decorative | **`ApprovalLedger` has 0 outbound/read edges** | `*_Norm` nodes verify `sig + decision` at resume; idempotent on `(gate_id, checkpoint_id)`; bind approval to a full `GateRequest.request_hash` (Kimi's schema) |
| D8 is narrower than claimed | `T0a` checkpoints, GenAI semconv defaults, RAG drafts and exception/log events can all carry content | Restate as "never written to span/log/analytics stores"; encrypt + TTL + break-glass RBAC on the surrogate vault; HMAC (per-tenant key) instead of plain SHA-256 for `prompt_hash` |

**Also:** `BffOtlpRoute` has no inbound edge (Python/LangGraph exporter path unmodeled), `T0a` has zero edges despite `checkpoint_id` in the ledger, `ExecRollback` writes no record and no `SealIngest` invalidation, and `PH08` is unreachable for cancelled/rejected projects. These are cheap dangling-wire fixes.

---

## P2 — things the corpus underweights (my additions)

**1. `OntologyEvo` has two unconditional outgoing edges.** `OntologyEvo -->|"candidate eval"| Gate2_HITL` and `OntologyEvo --> OntBreaker` are both unconditional. In LangGraph, a node returning both branches runs **both** — so every candidate simultaneously goes to a human approval gate *and* into a breaker loop that feeds back into `OntologyEvo`. sonet-56 noted this; it deserves P0-adjacent attention because it's a concrete LangGraph semantic violation, not just ambiguity. Add a conditional routing function (`candidate_eval_pass ? Gate2 : OntBreaker`).

**2. No promotion edge exists at all.** `OntRegistry`'s only incoming edges are `OntBind -.->|"propose..."|` and `SliceCompiler <-->`. `Gate2_Eval APPROVE → DocSeal2` seals `ont_v` but nothing writes the approved version to the registry. The "Self-Evolving Ontology Loop" is thus a proposal loop with no publish path — the most consequential missing edge that no review lists explicitly (DSF-16 and muse come closest with candidate isolation).

**3. `CRBreaker` guards only the low-risk branch.** `ChangeEval -->|"High-Risk CR"| CR_HighOut --> PH02_Charter` bypasses `max_cr_per_release` / `max_cr_per_30d` entirely. Move the budget guard **before** the router (muse flagged this; it's a real control hole, not polish).

**4. Deployment/cutover doesn't exist.** `DocSeal3` → `OpsIn` with no deploy, smoke test, artifact-digest verification, or auto-rollback. Gate 3 approves a *decision*, not a *deployment* (Kimi #5, sonet-56). Also `ExecSandbox` has only a success edge — no build failure or policy denial route.

**5. `delivery_intent.mode` is dead state.** Captured at `PH01_Intake` (`NEW | ENHANCEMENT | BUG_FIX`), never read. A 5-line bug fix runs 8+ LLM review nodes and two executive HITL gates. Add a policy-driven Intent Mode Router with proportional tracks (DSF-20, G4A-09). This is your biggest available latency/cost win.

**6. Missing `REJECT` / timeout handling on gates.** Only `Gate1_Eval` has a `REJECT` edge. Shell, emergency, and change gates have no REJECT; no gate has a timeout/reminder/escalation. `interrupt()` without a timeout = permanently stuck thread + checkpointer bloat. Emergency `HOLD` parks a *live incident* — should default to rollback + page on-call.

**7. SQLite write-lock contention is a POC blocker, not a scale note.** Six writers (`T0a`, `T0b`, `ApprovalLedger`, `T2`, `T3`, `SqliteSpanStore`) contend for one writer per DB file exactly during PH03/PH05 parallelism. G4A-07's 3-file partition (`governance_state.db` / `rag_index.db` / `observability_spans.db`) is the right call and also makes `SealIngest`'s "shadow-db swap" safe.

---

## What to keep (don't let the review corpus erode these)

- `interrupt() → Normalize → deterministic Router → Seal` gate pattern. Deterministic routers over LLM supervisors for governance outcomes is the design's best decision (Kimi).
- Hash-bound immutable test/ontology contracts with independent PH05 QA.
- Loop breakers on every retry cycle — with counter scope `(tenant, release, breaker_id, scope_key)`, reset on green/seal, thresholds as versioned policy in `PolicyEng`.
- `MutationPolicy` vs `CmdPolicy` as **distinct** controls (DSF strengths).
- Typed action layer with refusal reason codes; `SliceCompiler` for least-privilege ontology reads.
- `SEALED`-driven RAG supersession/tombstoning — solves staleness most designs ignore.
- D8 zero-payload telemetry with cost attribution.
- Pragmatic POC → prod path (SQLite → PG+RLS, exact scan → ANN, BFF → OTel Collector).

---

## Recommended sequence

1. **Write the four missing specs first, before touching the diagram:** artifact manifest / `GateRequest`, seal lifecycle state machine, hold/resume record, and cross-workflow event contract. These four resolve ~70% of the critical findings in one design pass (Kimi's "artifact-centric deterministic state machine" framing).
2. **Fix the P0 routing bugs** (ops re-entry, hold scoping, code escalation, single execution path).
3. **Wire the dangling edges** (ledger reads, OTLP inbound, T0a, rollback record, PH08-for-cancel, ont promotion).
4. **Enforce security boundaries** (single tool ingress, sandbox, gated policy changes).
5. **Then simplify:** intent-mode tracks, split into 3–4 views (delivery / ops / backbone / observability) with a **transition table** (`from, decision, guard, to, max_retries`) from which you can generate path tests. ~200 edges in one `flowchart TD` is un-debuggable; a legend for `-->` / `==>` / `-.->` and defined `W1/W4/W5`, `D1–D8` references would help immediately.

For a POC, I'd prove exactly one slice first: `intake → Gate 2 seal → PH04 → PH05 → Gate 3`, plus one bug-fix loop. Ontology self-evolution, GraphRAG, and most dashboards can follow — they're valuable but they're also the source of most of the cross-workflow coupling above.

---

Two concrete artifacts I can produce next if useful: (a) the corrected delivery + ops `.mmd` pair with the seal lifecycle and resume targets drawn explicitly, or (b) a `T0b` + `ApprovalLedger` schema/DDL with the breaker and seal state tables.
