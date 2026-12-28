# Detailed Findings & Architectural Recommendations (RIMORA v1.4)

This document details all 11 findings (`G4A-01` through `G4A-11`) identified during the architectural and state-machine trace of `RIMORA-v1.4-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF`.

---

## Part I: Graph Logic & State-Machine Bugs

### G4A-01 — Emergency Hotfix & Low-Risk CR Bypass Seal Parity (`S5` → `PH04_In`)
- **Severity:** Critical
- **Affected Nodes & Edges:**
  - `EmergNorm["Normalize + Fast-Track / seal_status = WAIVED"] --> EmergEval -->|"APPROVE"| HotfixOut -->|"re-enter PH04"| PH04_In`
  - `CRBreaker -->|"OK"| CR_LowOut --> PH04_In`
  - Downstream: `RedGate`, `TamperGuard`, `QaPolicy`, `Gate3_Norm["Normalize + Check Hash Match / Ont Parity & Crit Defects == 0"]`
- **Failure Mode:**
  1. `HotfixOut` (with `seal_status = WAIVED` and a new `Repro Test ID` from `IncTriage`) and `CR_LowOut` jump directly into `PH04_In`, completely bypassing `TddSpec`, `PH03_Agg`, and `DocSeal2`.
  2. Inside `PH04` and `PH05`, `TamperGuard`, `QaPolicy`, and `Gate3_Norm` enforce cryptographic hash parity against `DocSeal2` (`test_suite_sha256`). Adding a new repro test or changing behavior for a CR without minting an updated seal hash guarantees a hash-mismatch failure at `TamperGuard` or `Gate3_Norm`.
  3. Even during a P0 production outage (`Emergency`), entering `PH04_In` forces execution through full `NonFuncQA` (Load, DAST, Mutation testing) and a full `Gate3_HITL` human release board without an explicit fast-track flag.
- **Recommendation:**
  - Introduce a **Delta Seal (`DocSeal_Delta`)** minted by `EmergNorm` (with `waiver_ttl` and `repro_test_sha256` appended to the parent `test_suite_sha256` manifest in `T0b`) and require `CR_LowOut` to pass through a lightweight `TddSpec (Delta)` seal step before `PH04_In`.
  - Add a `delivery_mode == HOTFIX` policy branch in `PH05` that runs targeted regression + SAST + repro verification immediately, deferring mutation/load suites to the mandatory `PIR` backfill queue.

---

### G4A-02 — Incomplete `HoldRemediate` Exit Paths & Authoring Bypass
- **Severity:** Critical
- **Affected Nodes & Edges:**
  - `HoldRemediate["Remediation & Re-Seal / ReSealScope: tests_only | ontology | design | full"]`
  - `HoldRemediate -->|"Re-Seal Tests (tests_only)"| Gate2_HITL`
  - `HoldRemediate -->|"Re-Seal Ont (ontology)"| OntologyEvo`
  - `HoldRemediate -->|"Re-Eval"| Gate3_HITL`
- **Failure Mode:**
  1. `HoldRemediate` declares four `ReSealScope` values (`tests_only | ontology | design | full`), yet **no outgoing edges exist for `design` or `full`**.
  2. The `tests_only` edge routes directly to `Gate2_HITL` (a human `interrupt()` approval gate), skipping `TddSpec` and `PH03_Agg`. Because `Gate2_HITL` does not author tests or recompute `test_suite_sha256`, `Gate2_Norm` will simply re-validate the stale broken state.
  3. Holds originating from `S5` Live Ops (`TuningBreaker`, `EmergEval`, `CR_HoldOut`) get trapped in `HoldRisk` whose recovery routes only target delivery gates (`Gate1_HITL`, `Gate2_HITL`, `Gate3_HITL`, `OntologyEvo`).
- **Recommendation:**
  - Route `HoldRemediate` authoring scopes back to authoring nodes before human gates:
    - `tests_only` → `TddSpec` → `PH03_Agg` → `Sup2` → `Gate2_HITL`
    - `design | full` → `PH03_Lead`
    - `ontology` → `OntologyEvo` → `PH03_Agg` → `Sup2` → `Gate2_HITL`
    - `ops_hold` → `SupChange` → `ChangeGate` (preserving `S5` return continuity).

---

### G4A-03 — `DefectBreaker` Label vs. Edge Mismatch Leaves Design & Contract Loops Unbounded
- **Severity:** High
- **Affected Nodes & Edges:**
  - `DefectClassify{"Defect Classifier / code | ontology | design | contract"}`
  - `DefectBreaker{"Defect Breaker / code→PH04 | ont→Evo | design→PH03 / contract→Gate2 | 3+→Hold"}`
  - Actual edges:
    - `DefectClassify -->|"code"| DefectBreaker`
    - `DefectClassify -->|"ontology"| OntologyEvo`
    - `DefectClassify -->|"design"| PH03_Lead`
    - `DefectClassify -->|"contract"| Gate2_HITL`
- **Failure Mode:**
  1. Despite `DefectBreaker`'s label describing all four routes, `DefectClassify` routes `ontology`, `design`, and `contract` **around** `DefectBreaker`. If an architectural or contract flaw causes repeated `PH03 → PH04 → PH05 → DefectClassify (design)` cycles, no breaker counter in `T0b` increments—creating an unbounded token-burning loop.
  2. Just like `G4A-02`, `DefectClassify -->|"contract"| Gate2_HITL` jumps directly to the human approval gate without routing through `TddSpec` + `PH03_Agg` to revise the faulty test contract first.
- **Recommendation:**
  - Place `DefectBreaker` **immediately downstream of `DefectClassify` for all categories** (`DefectClassify --> DefectBreaker`), incrementing category-scoped counters in `T0b` (`defect_count[category]` + `total_defect_loops`).
  - Route `contract` defects from `DefectBreaker` (`1-2`) to `TddSpec` (not directly to `Gate2_HITL`).

---

### G4A-04 — `CodeBreaker` Step 3 Escalates Failing/Tampered Tests into `SupShell` (`ShellGate`)
- **Severity:** Critical
- **Affected Nodes & Edges:**
  - `MutationPolicy -->|"Denied / Protected Edit"| CodeBreaker`
  - `ReflectEval -->|"Fail (Assertion/Diff)"| CodeBreaker`
  - `CodeBreaker -->|"1-2"| Coder`
  - `CodeBreaker ==>|"3: Sup"| SupShell`
  - `SupShell --> ShellGate ==> ShellNorm --> ShellEval -->|"APPROVE"| ExecSandbox --> DocSealShell --> QaLead`
- **Failure Mode:**
  - `CodeBreaker` trips when **unit tests fail assertions** (`ReflectEval`) or when **`Coder` attempts illegal edits to sealed tests/ontology** (`TamperGuard` → `MutationPolicy`).
  - On attempt 3, `CodeBreaker` routes to `SupShell` ("Supervisor: Build/Shell Policy"). `SupShell`'s sole downstream flow is `ShellGate`, where an `"APPROVE"` decision executes `ExecSandbox`, **seals the build artifact (`DocSealShell`), and hands off to `QaLead`**—even though `ReflectEval` was Red or tampered!
  - `ShellGate` is designed to authorize privileged/non-allowlisted shell commands *after* `ReflectEval -->|"Green"| CmdPolicy`, not to adjudicate failing code or test tampering.
- **Recommendation:**
  - Separate coding escalation from shell approval:
    - Route `CodeBreaker ==>|"3: Diagnostics / Architect"| DefectClassify` (to evaluate whether the sealed test contract itself is contradictory, or generate an architect hint for one final `Coder` pass before `EscHold`), **never** into `SupShell` / `ShellGate`.

---

### G4A-05 — `PH03` 5-Way Parallel Fan-Out Creates Schema Drift & Blind Security Reviews
- **Severity:** High
- **Affected Nodes & Edges:**
  - `PH03_Lead` fans out concurrently to `TddSpec`, `OntBind`, `ArchRev`, `SecThreat`, and `CompRev`, joining at `PH03_Agg`.
- **Failure Mode:**
  1. **Ontology–Test Drift:** If `TddSpec` authors acceptance schemas and test payloads concurrently with `OntBind` defining canonical Nouns, Verbs, Links, and Invariants, their field names, types, and refusal codes will diverge—causing `PH03_Agg` or `Gate2_Norm` ("Validate Gate2State + SHA + Ont") to reject the bundle repeatedly.
  2. **Premature Assurance Reviews:** `SecThreat` and `CompRev` need to inspect `OntBind` (PII attributes, System-of-Record bindings, RBAC preconditions) and `TddSpec` (negative/abuse-case test coverage), not merely `PH03_Lead`'s high-level SDD.
- **Recommendation:**
  - Refactor `PH03` into a **2-Stage Pipeline**:
    - **Stage 3A (Contract Definition):** `PH03_Lead` → `OntBind` → `TddSpec` (tests are generated *against* the bound ontology slice).
    - **Stage 3B (Parallel Assurance Fan-Out):** Fan out the bound `(SDD + Ont vN Candidate + TDD Suite)` concurrently to `ArchRev`, `SecThreat`, and `CompRev` → join at `PH03_Agg`.

---

### G4A-06 — Unwired `T0a` Checkpointer & Ambiguous Cross-Workflow Handoffs (`S1–S4` ↔ `S5`)
- **Severity:** Medium
- **Affected Nodes & Edges:**
  - `T0a["T0a: LangGraph Checkpointer..."]` (0 incoming or outgoing edges)
  - `DocSeal3 ==>|"start ops workflow"| OpsIn`
  - `HotfixOut -->|"re-enter PH04"| PH04_In`
  - `CR_LowOut --> PH04_In` and `CR_HighOut --> PH02_Charter`
- **Failure Mode:**
  1. `T0a` is visually orphaned despite `ApprovalLedger` explicitly persisting `thread_id` and `checkpoint_id` from `T0a` at every `interrupt()` gate.
  2. Swimlane `S5` is labeled *"SEPARATE LONG-RUNNING WORKFLOW"*, yet edges cross directly between `S5` and `S1`/`S4` as standard Mermaid transitions. In implementation:
     - When `S5` spawns a Low-Risk CR or Hotfix into `PH04_In`, the Live Ops loop (`LiveOps → Monitor`) **must keep running** while a child delivery `thread_id` executes `PH04 → PH05 → Gate3`.
     - When that child hotfix/CR passes `DocSeal3`, `DocSeal3 ==>|"start ops workflow"| OpsIn` must **hot-reload / update** the active `S5` deployment state rather than spawning a duplicate parallel `S5` Ops workflow per CR.
- **Recommendation:**
  - Model cross-workflow transitions via an explicit **Workflow Dispatcher / Event Bus** (`SpawnDeliveryThread` from `S5`, and `PublishReleaseEvent` from `DocSeal3` that either initializes `S5` on `v1.0` or updates active release pointers in `S5` on `v1.x`).
  - Add a reference link from HITL `interrupt()` gates / `ApprovalLedger` to `T0a`.

---

## Part II: Runtime, Scale & Governance Risks

### G4A-07 — SQLite Write-Lock Contention (`SQLITE_BUSY`) Across State, RAG, and OTel Spans
- **Severity:** High
- **Affected Components:** `T0a`, `T0b`, `ApprovalLedger`, `T2` (`FTS5` + `sqlite-vec`), `T3`, `SealIngest` ("shadow-db swap on bulk"), and `SqliteSpanStore` (`POST /api/otel/v1/traces` + internal span processors).
- **Failure Mode:**
  - SQLite allows only **one writer at a time per database file** (even in WAL mode).
  - During parallel graph phases (`PH03` reviews, `PH05` Functional + Non-Functional QA), `OtelSdk` and `BffOtlpRoute` emit high-frequency span batches into `SqliteSpanStore` at the exact moment LangGraph commits node checkpoints (`T0a`), breaker increments (`T0b`), and `SealIngest` index updates (`T2`/`T3`).
  - Moreover, `SealIngest`'s *"shadow-db swap on bulk"* cannot safely swap a SQLite file that holds live `T0a`/`T0b` transactions or append-only `SqliteSpanStore` triggers.
- **Recommendation:**
  - Explicitly partition the SQLite POC into **three physical SQLite files**:
    1. **`governance_state.db`** (`T0a`, `T0b`, `ApprovalLedger`, `OntRegistry` metadata) — `WAL`, `synchronous = FULL`, strict ACID transactional integrity.
    2. **`rag_index.db`** (`T2` FTS5/`sqlite-vec`, `T3` lineage graph, `T4` tombstones) — read-mostly, safely supports atomic shadow-DB file swaps by `SealIngest`.
    3. **`observability_spans.db`** (`SqliteSpanStore`) — `WAL`, `synchronous = NORMAL`, buffered async batch writer (e.g., 250ms / 100-span flush queue) so telemetry spikes never block agent state commits.

---

### G4A-08 — Tension Between D8 Zero-Payload Rule, Failure Triage, and `EvalFeed` Replay
- **Severity:** Medium
- **Affected Components:** `ModelGw`, `N1` (D8 Privacy Rule), `TraceAdapter` (`AgentPrism TraceViewer`), and `EvalFeed` ("EvalReview & Replay Feed").
- **Failure Mode:**
  - `N1` mandates: *"Prompt/response content NEVER leaves Model Gateway. Spans carry only... `rimora.prompt_hash`, `rimora.response_hash`... No PII. No IP."*
  - While hashes protect `SqliteSpanStore` from PII/IP leakage, two downstream capabilities degrade if content is completely discarded:
    1. When `CodeBreaker` or `OntBreaker` hits `HoldRisk`, engineers inspecting `AgentPrism TraceViewer` see *which* span failed and its cost, but cannot inspect the redacted prompt or tool-call reasoning that caused the failure.
    2. `EvalFeed` is named **"EvalReview & Replay Feed"**, but deterministic prompt replay or candidate-ontology A/B evaluation is impossible from SHA-256 hashes alone.
- **Recommendation:**
  - Keep OTel spans strictly zero-payload (preserving D8), while adding an **Encrypted Redacted Content Vault** inside the `ModelGw` boundary (keyed by `rimora.prompt_hash` / `rimora.response_hash`, storing *post-PII-redaction* surrogate text with short TTL and break-glass RBAC audit logging in `ApprovalLedger`).

---

### G4A-09 — `delivery_intent.mode` (`NEW | ENHANCEMENT | BUG_FIX`) Is Under-Utilized Downstream
- **Severity:** Medium
- **Affected Components:** `PH01_Intake` (`delivery_intent.mode: NEW | ENHANCEMENT | BUG_FIX`), `PH02_Charter`, `Gate1_HITL`, `PH03`.
- **Failure Mode:**
  - `PH01_Intake` classifies intent into `NEW | ENHANCEMENT | BUG_FIX`, yet the graph routes all three modes identically through `PH02_Charter` (Sponsor/PMO Investment Charter) → `Gate 1 HITL` → full 5-node `PH03` (FinOps, Architecture, GRC, Threat Modeling) → `Gate 2 HITL`.
  - Running 8+ LLM supervisor/review nodes and 2 executive HITL gates before writing a 5-line non-emergency `BUG_FIX` will cause severe reviewer fatigue, high latency, and unnecessary token spend.
- **Recommendation:**
  - Introduce a policy-driven **Intent Mode Router** after `PH01_Intake` (validated by `PolicyEng`):
    - `NEW`: Full lifecycle (`PH02` → `Gate 1` → full `PH03` → `Gate 2` → `PH04` → `PH05` → `Gate 3`).
    - `ENHANCEMENT` (within existing `Charter` budget & `Ont vN`): Skip `PH02`/`Gate 1`; enter `PH03` (delta contract + Gate 2).
    - `BUG_FIX` (zero ontology/schema delta, within SLA budget): Fast-track `PH01` → `TddSpec` (author failing repro test + `Gate 2` auto/tech-lead seal) → `PH04`.

---

### G4A-10 — `QaLead` Flake Quarantine Loophole vs. `Gate3_Norm` Sealed Suite Hash Parity
- **Severity:** High
- **Affected Components:** `DocSeal2` (`Lock test_suite_sha256`), `QaLead` (`RTM & Flake Quarantine`), `QaPolicy`, `Gate3_Norm` (`Check Hash Match`).
- **Failure Mode:**
  - If `QaLead` quarantines a failing test as "flaky" during `PH05`:
    - **Case A (Modifies test file/manifest):** `test_suite_sha256` changes, causing `QaPolicy` and `Gate3_Norm` to fail hash parity.
    - **Case B (Skips execution silently while keeping file untouched):** `test_suite_sha256` still matches `DocSeal2`, creating a dangerous governance loophole where `QaLead` (an LLM agent!) can bypass hard-to-pass sealed Gate 2 tests by labeling them "flaky".
- **Recommendation:**
  - Prohibit `QaLead` from unilaterally skipping sealed tests. Require `QaLead` to emit a structured **`FlakeQuarantineProposal`** (with multi-run variance evidence) that:
    1. Never mutates the sealed test files (`test_suite_sha256` remains intact).
    2. Cannot apply to `CRITICAL` / security / invariant RTM tests.
    3. Must be recorded in `T0b` (`quarantined_test_ids`, max cap e.g. `<= 2%`) and explicitly surfaced by `Sup3` for human sign-off at `Gate3_HITL`, while queuing a mandatory deflake ticket.

---

## Part III: Diagram Readability & Maintainer Ergonomics

### G4A-11 — Monolithic Diagram Density (~105 Nodes / ~170 Edges) & 19-Way Fan-In Crossings
- **Severity:** Low (Documentation / Ergonomics)
- **Affected Sections:** Cross-cutting dashed wiring to `ModelGw` (19 sources), `OtelSdk` (16 sources), `CtxBroker` (15 sources), and `PolicyEng` (11 sources).
- **Problem:**
  - Combining full SDLC + Live Ops state transitions *and* every cross-cutting infrastructure call (`ModelGw`, `OtelSdk`, `CtxBroker`, `PolicyEng`, `McpGw`) into a single Mermaid `flowchart TD` forces layout engines (Dagre/ELK) to draw dozens of long-distance crossing edges across all 5 swimlanes.
- **Recommendation:**
  - Maintain a **2-View Architecture Specification**:
    1. **View 1 — Lifecycle StateGraph (`Control Plane`):** Swimlanes `S1–S5`, `ApprovalLedger`, `T0a/T0b`, and `OntologyEvo`. Use concise node badges (e.g., `[LLM]`, `[MCP]`, `[RAG]`) instead of drawing 60+ dashed infrastructure wires.
    2. **View 2 — Reference Agent Execution & Backbone (`Data / Governance / OTel Plane`):** Show in high detail how *any* single Agent Node executes through `CtxBroker` (`T1–T4` + `SliceCompiler`), `ModelGw` (D8 boundary), `ActionValidator` → `PolicyEng` → `McpGw`, and `OtelSdk` → `SqliteSpanStore` → `EvalFeed`.
