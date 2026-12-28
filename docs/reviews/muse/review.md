This is an ambitious design — and 80% of it is *right*. You’ve thought about the failure modes most multi-agent demos ignore: infinite loops, test tampering, ontology drift, RAG staleness, cost attribution, and auditability.

`RIMORA-v1.4` is not a toy graph. It’s: **Portfolio Governance + TDD-Contract-First Delivery + Typed Ontology Actions + Tiered RAG + OTel-Native BFF**.

Here’s my review as if this was going to production:

### 1. TL;DR Verdict

**Keep the philosophy, split the implementation.**

You have 1 diagram trying to be 3 deployable systems:

1. **Build Workflow:** PH01 -> PH02 -> PH03 -> Gate2 -> PH04 -> PH05 -> Gate3
2. **Live Ops Workflow:** PH06/PH07 long-running loop — you already correctly marked this SEPARATE
3. **Governance Backbone:** PolicyEng + ApprovalLedger + Ontology Plane + RAG Plane + OTel Plane

Right now everything is wired to everything with `-.->`. That will be un-debuggable in LangGraph. Split into subgraphs with explicit input/output state schemas and deploy backbone as services.

Completeness: 9/10, Correct patterns: 8/10, Operability / Cognitive load: 5/10.

### 2. What you got very right

1. **Gates with `interrupt() + ApprovalLedger + Seal`:** Gate1/2/3, ShellGate, Emergency, ChangeGate all follow the same `HITL -> Normalize -> Router -> Seal` pattern. Excellent for SOC2 / audit.
2. **TDD Contract as immutable artifact:** `test_suite_sha256 + ont_v + seal_status=SEALED`, `Red Baseline Verified?`, `TamperGuard`, `MutationPolicy Block Test/Ont Edits`. This is the only way to stop coders from “fixing tests to pass”.
3. **Breakers everywhere:** `CodeBreaker 1-2 / 3 / 4+, QABreaker, DefectBreaker, CRBreaker, TuningBreaker, OntDriftBreaker`. You prevent the #1 multi-agent failure: infinite self-retry loops.
4. **Ontology as first-class layer:** Registry(vN) + SliceCompiler + Typed ActionValidator with refusal codes + Self-Evolving loop. Much better than “system prompt says be careful”.
5. **RAG read/write separation:** `CtxBroker -> lineage(GraphQuery on T3) vs semantic(HybridRerank on T2)` for reads, `SealIngest -> T1/T2/T3/T4 + Supersede/Tombstone` for writes. You solved staleness, most people don’t.
6. **OTel-Native BFF D1-D8:** Model Gateway with PII redaction + surrogate vault + token accounting -> `GenAiSpanProcessor -> TokenCostProcessor -> SqliteSpanStore`. `D8: content NEVER leaves gateway, spans carry only hashes/cost/ids` is exactly right for privacy.
7. **Eval closed-loop:** `EvalFeed reads aggregates -> proposes policy/ont/breaker changes -> human-approved`. That’s how this gets better without silent drift.

### 3. P0 Blockers - Fix before code

**a) Global `HoldRisk` sink will deadlock you**
Everything `==>` to `HoldRisk`. Who owns it? What priority? If 10 threads HOLD, how do you triage? What is SLA for human response to `interrupt()`? LangGraph `interrupt()` without timeout = stuck thread forever + checkpointer bloat.

Fix: Make Hold a *state*, not a node. Add:
```
HoldRisk { reason, source_gate, thread_id, sla_deadline, escalate_to }
HoldRemediate.ReSealScope: tests_only | ontology | design | full
```
+ global `max_global_iterations` in T0b, not just local breakers. You have cycles: `Gate2 -> PH04 -> QA -> DefectClassify(contract) -> Gate2 -> PH03 -> Gate2...` Local counters won’t catch that.

**b) Emergency `WAIVED` is a backdoor**
`EmergNorm seal_status = WAIVED -> HotfixOut -> PH04_In`. Good you force `PIR & Backfill Queue`, but nothing enforces PIR *must* complete before next seal. Add time-bound waiver: `waived_until, waived_by, mandatory_regression_test_id`. `SealIngest` should reject `DocSealOps` if open WAIVED PIRs exist.

**c) Dual-write consistency**
You have: `T0a Checkpointer (graph-owned)` vs `T0b Governance State (breaker_counters, seal_hashes)` vs `ApprovalLedger (W1)`. Which is source of truth if `DocSeal2 -> seal hash -> T0b` succeeds but `SealIngest -> T2` fails? Make `SealIngest` idempotent with `seal_id + sha256` as idempotency key, and make T0b update transactional with seal.

**d) Supervisor isolation is hand-wavy**
`Consolidated Supervisor Service, 5 isolated invocation contexts: S1|S2|S3|S4|S5` — how? Separate system prompts? Separate models? Separate tool allowlists? If `SupShell` can approve shell, can prompt-injection in `Coder` output escalate to `SupChange`? You need:
`SupSvc.can(context, action) + McpGw allowlist per phase` enforced in code, not prompt.

You have `ActionValidator -> PolicyEng -> McpGw` which is good, but diagram also shows `Coder & ExecSandbox & FuncQA -.-> McpGw` directly. That’s a bypass. Force *all* tool calls through `ActionValidator`.

**e) Read-only mount unenforced**
`PH04 Entry Mount Tests & Ont Slice Read-Only` — is that Docker read-only mount, git hook, or “please don’t edit” in prompt? `TamperGuard: Hash Unchanged?` is detective, not preventive. You need both: FS-level RO + `MutationPolicy` deny in `PolicyEng.can()`.

### 4. Major design risks by plane

**TDD Coding Loop (PH04):**
* `RedGate Missing / False Green -> DefectClassify` is ambiguous. That’s a contract defect, should go straight to `Gate2_HITL`, not generic classifier.
* `CodeBreaker 3: Sup` — what does `SupShell` do? Edit code? Just approve retry? Define autonomy levels.
* `CmdPolicy Allowlisted -> ExecSandbox` vs `Needs Approval -> SupShell -> ShellGate`. Good. But `ShellEval REVISE -> Coder` loses shell context. Route back to `SupShell` with `shell_request_id`.
* Missing timeouts for `Sandboxed Runner`. LLM-generated build that hangs = stuck worker.

**QA & Defects (PH05):**
* `QaPolicy: RTM Mapped + Hash/Ont Match` before `QaEval` is perfect.
* `DefectBreaker 1-2 (Pin Failing Test) -> PH04_In` — pinning is key, keep it. But `DefectClassify ontology -> OntologyEvo -> candidate eval -> Gate2_HITL` will block delivery on ontology evolution. Make Evo async: delivery continues on `ont vN`, Evo proposes `vN+1` out-of-band.
* `QaEval PASS + RTM & Ont OK -> Sup3` needs `Crit Defects == 0` check duplicated in `Gate3_Norm` — good defense in depth, keep.

**Ops / Change:**
* `TuningBreaker 1-2: apply | 3: Sup` — auto-apply tuning in prod without ChangeGate? Very risky. All prod mutations should go via `SupChange -> ChangeGate`, even low-risk.
* `ChangeEval DEFER -> LiveOps` creates loop: `LiveOps -> Monitor -> EventClass -> SupChange -> DEFER -> LiveOps` with no counter. Add `defer_count` to T0b.
* `CRBreaker` only guards Low-Risk path. High-Risk `-> PH02_Charter` bypasses `max_cr_per_30d`. Move budget guard *before* router.
* Naming confusion: `PH06-S4OPS` lives in `S5`, `PH08-S1HND` lives in `S1`. Renumber to swimlane to avoid on-call confusion.

**Ontology Plane:**
* `SliceCompiler <-> OntRegistry` + `CtxBroker <-> SliceCompiler` is elegant for least-privilege. Add `slice_hash` to all spans (you already do `ont.slice_hash`) + cache invalidation rule: `ont vN bump => evict T1 slices`.
* `OntBreaker 1-2: Candidate | 3+: HoldRisk` needs parent-vs-candidate eval harness defined. Who scores? LLM-judge + human? Don’t let `OntologyEvo` self-approve.

**RAG Plane:**
* POC `T2: sqlite-vec exact scan + BM25 + RRF` is fine, but `shadow-db swap on bulk` + `T4 cold fallback` implies you already hit scale limits. Define prod path now: PG+pgvector+RLS (you note `SQLite POC; PG+RLS prod` for PolicyEng only — extend to T2/T3).
* `HoldRemediate ==> STALE hash check ==> SealIngest` — good, but make explicit: any `ont_version` or `test_suite_sha256` mismatch = auto-invalid query cache in T1.
* `GraphQuery Recursive CTEs over T3 Req->Test->Commit->Ont->PIR` — powerful. Ensure tenant_id in every CTE to avoid cross-tenant lineage leak. `CtxBroker RBAC Pre-Filter` must happen *before* GraphQuery, not after rerank.

**Observability BFF:**
* `ModelGw` as single choke point for *all* LLM calls: great for governance/cost, but latency + availability risk. Need local fallback cache + routing table you mention, plus circuit-breaker if gateway down (fail-closed vs fail-open? Decide).
* `BFF OTLP Ingest POST /api/otel/v1/traces -> SqliteSpanStore` mixing product traffic with telemetry in Next.js BFF = noisy neighbor + DoS vector. Rate-limit + separate table partition, move to dedicated collector in prod.
* `TraceAdapter (AgentPrism) OTLP JSON -> span tree` without prompt/response content (D8) makes replay hard. Solution: secure replay via vault rehydration with dual-control approval — don’t put content in spans, but allow `EvalReview` to request `prompt_hash -> vault` with audit.
* `EvalFeed -.-> threshold tuning -> CodeBreaker/QaBreaker/CRBreaker` — who approves EvalFeed proposals? Add HITL gate, otherwise your observability loop can silently loosen breakers.

### 5. Diagram itself

It’s unreadable at 100% zoom, which is a signal. Add legend:
* `--> control flow, ==> sealed/audited transition, -.-> telemetry/read/proposal`
* What are `W1, W4, W5, D1-D8`? Dangling references. Either link docs or remove.
* `Sup1 & Sup2 ... -.-> SupSvc` direction is backwards — should be `SupSvc -.-> Sup1` (delegates).

Split the mermaid into 4 files: `build.mmd, ops.mmd, backbone.mmd, observability.mmd` with `DocSeal3 ==> OpsIn` as the only cross-link.

### 6. Concrete next steps I’d do

1. **Define state schemas first:** `Gate1State, Gate2State {test_suite_sha256, ont_version, rtm_links}, Gate3State {hash_match, ont_parity, crit_defects}, ShellState, ChangeState`. Without this LangGraph will drift.
2. **Define breaker table in T0b:** `key=(thread_id, breaker_name), count, limit, last_reset, policy_version`. Write unit tests for 3+ -> Hold.
3. **Write policy-as-code tests:** `Authorizer.can(role, action, ont_slice)` for every edge to `PolicyEng`. Especially `deny test edit` and `deny cross-phase tool`.
4. **Chaos test:** inject test tamper, false-green, ontology gap, gateway timeout — verify Hold + Remediate + Re-Seal paths.
5. **Load test RAG:** T2 exact scan will OOM at ~100k chunks. Measure `SliceMiss, CacheHitRate, BreakerFreq` — you already have dashboards for them, use them as SLOs.

Want me to turn this into:
* a simplified 3-workflow StateGraph skeleton with explicit `interrupt()` timeouts, or
* the T0b breaker + seal schema + `ApprovalLedger` DDL?

Both are ~1 page and will de-risk implementation a lot.