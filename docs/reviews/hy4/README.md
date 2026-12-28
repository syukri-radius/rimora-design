# RIMORA v1.4 Multi-Agent Workflow — Design Review (Hy4)

| | |
|---|---|
| **Reviewer** | Hy4 (`opencode-go/hy4`) |
| **Date** | 2026-12-28 |
| **Artifact reviewed** | `RIMORA-v1.4-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF` Mermaid flowchart (provided in conversation; no source `.mmd` in the repo at review time) |
| **Method** | Independent manual trace of the lifecycle and backbone edge sets, plus a mechanical parse of the diagram's edges (128 lifecycle edges / 87 nodes; 82 backbone edges) to verify node in-/out-degree claims. Then a **synthesis pass** over the 10 pre-existing reviews in `docs/reviews/` to establish consensus, identify underweighted items, and avoid duplicating a findings list. See [`trace-notes.md`](./trace-notes.md). |
| **Scope** | Workflow topology, governance gates, seal/hash lifecycle, TDD loop integrity, ontology plane, RAG/memory tiers, OTel observability plane, diagram maintainability |
| **Not verified** | No implementation, schema, or runtime was available. Findings are design-level reasoning from the diagram text. |

## Documents in this folder

| File | Contents |
|---|---|
| [`README.md`](./README.md) | This file — verdict, document index, findings summary, priority order |
| [`review.md`](./review.md) | The review delivered to the user: verdict, P0/P1/P2 findings, strengths to preserve, recommended sequence |
| [`findings.md`](./findings.md) | Consolidated findings register with severity, diagram evidence, cross-review consensus IDs, and fixes |
| [`trace-notes.md`](./trace-notes.md) | Reasoning method, edge-parse results, walkthroughs, invariants used, and relationship to other reviews |
| [`RIMORA-v1.5-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF.mmd`](./RIMORA-v1.5-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF.mmd) | **Proposed v1.5 topology** — canonical single-file diagram implementing this review's fixes |
| [`RIMORA-v1.5-change-map.md`](./RIMORA-v1.5-change-map.md) | Change-by-change map: v1.4 edge → v1.5 change → HY finding resolved, plus validation notes and open spec work |
| [`v1.5-views/`](./v1.5-views/) | Four split views (delivery, ops, platform, observability) — implements recommendation #5 |

### v1.5 diagram validation

All five `.mmd` files were parsed with Mermaid 11 (`mermaid.parse` → `flowchart-v2`), and a reference check confirmed every edge endpoint is a declared node — no silently auto-created nodes from typo'd IDs.

## Verdict

**The governance primitives are excellent; the state machine around them is not yet implementable.**

The core loop is right:

> Gate 2 seals `(test_suite_sha256, ont_v)` → PH04 red-green-refactor under tamper guard → PH05 independent QA → Gate 3 hash/ontology parity → sealed release → separate Ops workflow.

Hash-bound contracts, `interrupt()`+ledger gates, loop breakers, typed ontology actions, seal-driven RAG invalidation, and content-free telemetry are all decisions most agent designs get wrong. Preserve them verbatim.

The problem is that **the diagram is a component inventory, not a state machine**. Nearly every defect traces to four missing *specifications*, not missing nodes:

1. **Artifact identity** — what exactly a seal binds, and what invalidates it.
2. **Re-entry semantics** — resume at checkpoint vs. new run, and which obligations survive.
3. **Workflow boundaries** — S5 declared "separate" but wired with ordinary Mermaid edges.
4. **Consistency protocol** between `T0a` / `T0b` / `ApprovalLedger` / `SealIngest` / RAG tiers — five writers to governed state, no transaction or reconciliation.

Two structural facts from the mechanical edge parse anchor this verdict:

- **`ApprovalLedger` is a pure sink with zero readers.** Its `sig` field is decorative as drawn; no `*_Norm` node verifies signature or decision at resume.
- **`OntologyEvo` has no write edge to `OntRegistry`.** The "self-evolving" loop can propose candidates to Gate 2, but nothing publishes the approved version. `OntRegistry`'s only incoming edges are `OntBind` proposals and `SliceCompiler` reads.

Both are signals that the diagram documents *intent* where it should document *contracts*.

## Findings summary

| Priority | Count | IDs |
|---|---:|---|
| 🔴 P0 (runtime correctness) | 5 | HY-01 … HY-05 |
| 🟠 P1 (security boundaries) | 6 | HY-06 … HY-11 |
| 🟡 P2 (underweighted / hygiene) | 7 | HY-12 … HY-18 |

### P0 — correctness bugs that will misbehave at runtime

| ID | Title | Consensus |
|---|---|---|
| HY-01 | Every hotfix/CR restarts the Ops workflow | unanimous |
| HY-02 | `HoldRisk` is a global sink that loses origin | unanimous |
| HY-03 | `CodeBreaker (3) → SupShell → ShellGate` can ship failing code | unanimous |
| HY-04 | Sealed read-only suite contradicts hotfix / pinning / CR / quarantine / red-waiver paths | unanimous |
| HY-05 | No ontology version pinning; evolution can restart delivery mid-flight | near-unanimous |

### P1 — security boundaries with provable bypasses

HY-06 `McpGw` reachable directly · HY-07 shell can do what typed actions forbid · HY-08 sandbox bypassed for frequent execution · HY-09 `EvalFeed` can self-modify guardrails · HY-10 approval signature is decorative · HY-11 D8 is narrower than claimed (plus dangling governance wires).

### P2 — items the existing corpus underweights

HY-12 `OntologyEvo` has two unconditional outgoing edges (LangGraph runs both) · HY-13 no ontology promotion edge exists at all · HY-14 `CRBreaker` guards only the low-risk branch · HY-15 deployment/cutover doesn't exist · HY-16 `delivery_intent.mode` is dead state · HY-17 missing `REJECT` / timeout handling on gates · HY-18 SQLite write-lock contention is a POC blocker.

## Recommended priority order

1. **Write the four missing specs first, before touching the diagram**: artifact manifest / `GateRequest`, seal lifecycle state machine, hold/resume record, cross-workflow event contract. Resolves ~70% of the critical mass in one design pass.
2. **Fix the P0 routing bugs** (ops re-entry, hold scoping, code escalation, single execution path).
3. **Wire the dangling edges** (ledger reads, OTLP inbound, `T0a`, rollback record, PH08-for-cancel, ontology promotion).
4. **Enforce security boundaries** (single tool ingress, sandbox, gated policy changes).
5. **Then simplify**: intent-mode tracks, split into 3–4 views with a transition table (`from, decision, guard, to, max_retries`) from which path tests can be generated.

For a POC, prove exactly one slice first: `intake → Gate 2 seal → PH04 → PH05 → Gate 3`, plus one bug-fix loop. Ontology self-evolution, GraphRAG, and most dashboards can follow — they are valuable but are the source of most of the cross-workflow coupling above.

## Relationship to the other reviews

Unlike most folders here, this review was **not** produced in isolation from the corpus. Ten independent reviews already exist under `docs/reviews/` and they converge hard on the same ~15 issues — that convergence is itself the strongest evidence available about which v1.4 problems are real rather than reviewer quirks. This review therefore does three things the corpus cannot do individually:

- **Ranks by consensus**, so the user gets a decision list rather than ~150 overlapping findings.
- **Identifies underweighted items** (HY-12 … HY-18) that appeared in only one or two folders, or nowhere explicitly.
- **States the shared root cause** (four missing specs) that resolves most of the critical mass coherently.

Cross-reference IDs used in [`findings.md`](./findings.md): `GLM-*` ([glm-5-3](../glm-5-3/)), `DSF-*` ([deepseek-v4-1-flash-1214](../deepseek-v4-1-flash-1214/)), `RIM-*` ([qwen4-max](../qwen4-max/)), `G4A-*` ([gemini-4-argon](../gemini-4-argon/)), `C*/L*/A*/O*/D*` ([claude-haiku-55](../claude-haiku-55/)), plus unnumbered findings from [sonet-56](../sonet-56/), [kimi](../kimi/), [muse](../muse/), [moonshot](../moonshot/), and [nemotron-35-super-vl-free](../nemotron-35-super-vl-free/).
