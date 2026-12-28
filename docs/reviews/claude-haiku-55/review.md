# Review: RIMORA v1.4 Multi-Agent Workflow

**Diagram:** `RIMORA-v1.4-Unified-Ontology-TDD-RAG-StateGraph-OTelBFF`
**Reviewer:** Claude Haiku 5.5 (opencode-go/claude-haiku-5-5)
**Scope:** Workflow logic, governance gates, breaker policies, data tiers, observability, diagram hygiene.

## Summary

The design is strong. Gates are explicit, TDD hash-locking is rigorous, the ontology layer is separated from execution, and the OTel observability plane is well scoped. The main risks are:

1. Some paths let the system weaken its own governance without a human decision.
2. Some security events are treated as ordinary retries.
3. A few release paths can reach production without independent verification.
4. Several data-tier and breaker definitions are ambiguous.

Findings are ordered by severity. Each includes the diagram evidence and the reasoning behind the finding.

---

## Critical: governance and safety

### C1. Agent can self-modify its guardrails

**Evidence:** `EvalFeed -.->|"threshold tuning"| CodeBreaker`, `QaBreaker`, and `CRBreaker`. `EvalFeed -.->|"proposed policy change"| PolicyEng`.

**Reasoning:** The node label says "→ human-approved," but the diagram has no `interrupt()` or approval edge on these paths. Dotted edges are the same as the others, so the reader cannot tell whether a gate exists. If these edges are implemented as written, a metrics-driven loop can loosen breaker thresholds or policy rules with no human decision. The system would then judge its own safety limits.

**Recommendation:** Route every EvalFeed output through an approval gate that writes to `ApprovalLedger`. Make breaker thresholds versioned configuration, changed only through that gate.

### C2. Test or ontology tampering enters the retry loop

**Evidence:** `TamperGuard ==>|"Test/Ont Tamper Detected"| MutationPolicy`, then `MutationPolicy -->|"Denied / Protected Edit"| CodeBreaker`, then `CodeBreaker -->|"1-2"| Coder`.

**Reasoning:** A hash mismatch on sealed tests or ontology is a security event, not a failed attempt. Sending it into the 1–2 retry budget gives the Coder another attempt to modify the same protected files. The attempt should be counted, audited, and stopped.

**Recommendation:** Route tamper detection to `HoldRisk` or `EscHold` directly, with an audit record. Keep it out of the retry counter.

### C3. MutationPolicy has no allowed path

**Evidence:** `MutationPolicy` has one outbound edge, labelled "Denied / Protected Edit."

**Reasoning:** A policy node with only a deny branch is incomplete. It is unclear what happens when the mutation is allowed, or whether the node is a pass-through.

**Recommendation:** Add an explicit "Allowed" edge, or document that the node is deny-only.

### C4. Emergency hotfixes may skip independent QA

**Evidence:** `EmergEval -->|"APPROVE"| HotfixOut`, `HotfixOut -->|"re-enter PH04"| PH04_In`, and `EmergNorm` sets `seal_status = WAIVED`. `DocSeal3` unlocks the Ops workflow.

**Reasoning:** The diagram does not show whether a hotfix returns through PH05 before release. A waived seal combined with a path into Ops could mean a fix reaches production without independent verification. Emergency paths are where this matters most.

**Recommendation:** Require at least a PH05 run on the repro test before release. Make the waiver expire, so it cannot persist into a later release.

### C5. HoldRemediate can release without re-running QA

**Evidence:** `HoldRemediate -->|"Re-Eval"| Gate3_HITL`.

**Reasoning:** Gate 3 approves based on the evidence it receives. Going directly from remediation to Gate 3 means the release decision can rest on evidence from before the remediation.

**Recommendation:** Route re-evaluation through PH05 before Gate 3.

### C6. Human gates have no timeout or escalation

**Evidence:** All `interrupt()` nodes (Gate 1, Gate 2, Gate 3, ShellGate, EmergGate, ChangeGate).

**Reasoning:** The diagram has no timeout, reminder, or escalation path. A waiting gate can stall indefinitely, and HoldRisk can become a permanent state.

**Recommendation:** Add a timeout per gate with reminder and escalation, and define an action when the timeout expires.

---

## Logic gaps

### L1. Code breaker escalates to the wrong supervisor

**Evidence:** `CodeBreaker ==>|"3: Sup"| SupShell`. `SupShell` is "Supervisor: Build/Shell Policy."

**Reasoning:** A third coding failure is a code-quality question. The build/shell supervisor is designed for command policy, so it is the wrong reviewer.

**Recommendation:** Route to a code-focused supervisor or to `Sup2`.

### L2. No category for missing red baseline

**Evidence:** `RedGate -->|"Missing / False Green"| DefectClassify`. The classifier offers `code | ontology | design | contract`.

**Reasoning:** A missing or false-green baseline is not one of the four categories. Classifying it as `contract` sends it to Gate 2 HITL, which would flood the human queue with routine TDD issues. `RedGate` also has no owning node, so it is unclear who verifies the baseline.

**Recommendation:** Add a `tdd_baseline` category with a named owner, such as PH04-S4EXP or the QA Lead.

### L3. HoldRemediate has unrouted scopes

**Evidence:** `ReSealScope: tests_only | ontology | design | full`. Only `tests_only` and `ontology` have edges.

**Reasoning:** `design` and `full` are defined but unreachable in the diagram. Implementers will have to guess the route.

**Recommendation:** Add explicit routes for `design` (to PH03) and `full` (to Gate 1 or the full chain).

### L4. Ontology changes lack an explicit re-seal path

**Evidence:** `OntologyEvo -->|"candidate eval"| Gate2_HITL`. Gate 2 locks `test_suite_sha256` and `ont_v`.

**Reasoning:** Once Gate 2 has sealed `ont_v`, an ontology delta invalidates that seal. The diagram does not show which hashes change, or whether PH04 must re-run.

**Recommendation:** Document the re-seal explicitly. Show which seals are invalidated, and whether a re-run of PH04 and PH05 is required.

### L5. Breaker ladders are inconsistent

**Evidence:**

| Breaker | Ladder |
|---|---|
| CodeBreaker | 1–2 Coder, 3 Sup, 4+ Hold |
| QaBreaker | 1–2 QaLead, 3+ Hold |
| TuningBreaker | 1–2 apply, 3 Sup, 4+ Hold |
| OntBreaker | 1–2 Candidate, 3+ HoldRisk |
| DefectBreaker | 1–2 PH04, 3+ HoldRisk |

**Reasoning:** The thresholds differ without a stated reason. The counter scope is also undefined. It is unclear whether counters are per thread, per artifact, per gate, or per release. Without that, two implementations could behave differently.

**Recommendation:** Define one breaker policy with a shared structure. Make the counter key explicit, and store the policy as versioned configuration.

### L6. CR routing bypasses the test contract

**Evidence:** `CR_LowOut -->|"Low-Risk CR → PH04"| PH04_In`.

**Reasoning:** PH04 entry assumes sealed tests and an ontology slice. A low-risk CR that changes behaviour but does not update the test contract would bypass Gate 2.

**Recommendation:** Require each CR to carry new or updated test IDs and an ontology check before entering PH04.

### L7. No hard budget stop for agent loops

**Evidence:** `budget_ledger` in T0b. No edge from budget to a halt.

**Reasoning:** The ledger records spend but nothing enforces a cap. A runaway loop would continue until a breaker counter trips, if at all.

**Recommendation:** Add a per-run token and cost cap that halts the graph and routes to HoldRisk.

---

## Architecture and data flow

### A1. Sealed artifacts written to a per-thread tier

**Evidence:** `SealIngest -->|"Upsert scoped notes"| T1`. T1 is "evict on thread end."

**Reasoning:** Sealed evidence must outlive the thread. Writing it to a cache that is evicted at thread end risks losing the audit basis for a release.

**Recommendation:** Persist sealed artifacts in T2 (retrieval) and T3 (lineage). Use T1 only as a cache.

### A2. Rollback depends on the RAG archive

**Evidence:** `T4 -.->|"prior ont snapshot"| ExecRollback`.

**Reasoning:** Rollback is an emergency path. Making it depend on a cold archive reached through retrieval adds failure points at the worst time.

**Recommendation:** Store release and ontology snapshots in an immutable, directly addressed store that rollback reads from without retrieval.

### A3. Interrupt and ledger write are two sources of truth

**Evidence:** `Gate*_HITL -->` with `interrupt()`, and `Gate*_Eval -.->|"approval record"| ApprovalLedger`.

**Reasoning:** The graph checkpoint and the ledger can disagree after a crash between approval and resume.

**Recommendation:** Make the ledger write idempotent on `gate_id + checkpoint_id`. Verify approver identity and role at resume time, not only at request time.

### A4. Supervisor isolation is asserted, not specified

**Evidence:** "Consolidated Supervisor Service: 5 isolated invocation contexts."

**Reasoning:** One shared service makes isolation a property that must be implemented. The diagram does not say how.

**Recommendation:** Specify the mechanism, such as a per-phase thread ID and scoped memory, and add a test that S1 context cannot be read from S4.

### A5. Tenant isolation depends on a production store not present in the POC

**Evidence:** "Policy-as-Code & RBAC: SQLite POC; PG+RLS prod."

**Reasoning:** Tenant isolation is a security property. Testing it on SQLite and deploying on Postgres with RLS means the POC does not verify the production behaviour.

**Recommendation:** Plan the migration explicitly. Add a cross-tenant leak test to the suite that runs against the production store.

---

## Observability and security (D1–D8)

### O1. Prompt hashes can be brute-forced

**Evidence:** `rimora.prompt_hash`, `rimora.response_hash` (D8 note).

**Reasoning:** Unkeyed SHA-256 of prompts is vulnerable to dictionary attacks for templated or low-entropy inputs. Hashes that are meant to correlate, but not reveal, content can leak it.

**Recommendation:** Use HMAC with a per-tenant key.

### O2. OTLP ingest endpoint needs hardening

**Evidence:** `POST /api/otel/v1/traces`, `BffOtlpRoute -->|"persistOtlpBatch"|`.

**Reasoning:** An unauthenticated ingest endpoint allows log injection and storage exhaustion.

**Recommendation:** Require authentication, apply rate limits, and enforce schema and payload-size limits.

### O3. Dual-write of semantic conventions

**Evidence:** `GenAiSpanProcessor (D3) dual-write OpenInference → GenAI`.

**Reasoning:** Writing two conventions doubles attribute volume and makes queries ambiguous.

**Recommendation:** Choose one canonical schema, and convert at the edge if an external tool needs the other.

### O4. Vault placement

**Evidence:** "surrogate token vault" inside the Model Gateway, and `SqliteSpanStore` as a SQLite file.

**Reasoning:** The vault maps surrogates back to real values. Keeping it in the same store as telemetry lowers the bar for an attacker or a misconfigured query to reach it.

**Recommendation:** Store the vault separately, with its own keys and access policy.

---

## Consistency and diagram hygiene

### D1. Phase IDs don't match swimlanes

**Evidence:** PH02 (`S2CHR`) appears in swimlane 1. PH06 and PH07 (`S4OPS`, `S4MON`) appear in swimlane 5. PH08 (`S1HND`) appears in swimlane 1.

**Recommendation:** Pick one scheme: either IDs encode the swimlane, or they encode the phase only. Apply it everywhere.

### D2. Undefined W-numbers

**Evidence:** `ApprovalLedger (W1)`, `T0b (W4)`, `GraphRAG (W5)`.

**Recommendation:** Define the W-numbers in a legend, or remove them.

### D3. Diagram size

**Evidence:** Roughly 200 edges in one flowchart.

**Recommendation:** Split into one diagram per swimlane plus a backbone diagram, linked through named gate nodes.

### D4. Unowned nodes

**Evidence:** `RedGate` has no owner.

**Recommendation:** Assign an owner to every decision node.

---

## Priority order

1. **C1**: Gate or remove the EvalFeed threshold-tuning path.
2. **C2**: Make tamper detection a hard stop.
3. **C4, C5**: Enforce QA re-run for hotfixes and HoldRemediate.
4. **C6, L7**: Add human-gate timeouts and a budget hard stop.
5. **A1, A2**: Fix the seal ingest tier and the rollback source.
6. **L5**: Unify the breaker policy.

The rest are refinements that can follow once the critical items are settled.

## Limitations

- This review is based only on the diagram text. It does not reflect any implementation, schema, or tests.
- Several findings depend on whether dotted edges (`-.->`) are meant to be gated. The review treats them as ungated, which is the conservative reading.
- No code was executed or checked against the repository, which is not a git repo and contains no workflow source in this session.
