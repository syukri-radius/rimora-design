## Overall assessment

This is a strong **control-coverage architecture**: sealed test contracts, ontology versioning, human approval ledgers, independent QA, bounded loops, retrieval governance, and content-minimized telemetry are all good foundations.

I would **not implement it exactly as drawn**, however. The main risk is not agent behavior; it is **workflow correctness**:

- Can every release candidate be identified unambiguously?
- Are approvals automatically invalidated when inputs change?
- Can every hold, retry, incident, and re-entry path resume safely?
- Are side effects exactly-once after crashes or duplicate interrupts?
- Can emergency changes bypass controls indefinitely?

The best conceptual adjustment is:

> Treat RIMORA as an **artifact-centric, deterministic state machine with LLM workers**, rather than a supervisor-centric agent swarm.

---

## What is especially strong

1. **TDD contract sealing and tamper detection**  
   Locking `test_suite_sha256`, mounting tests read-only, checking red-to-green behavior, and binding QA to the same hashes are excellent controls.

2. **Deterministic gate structure**  
   The repeated `interrupt → normalize/validate → deterministic router → seal` pattern is much safer than letting an LLM supervisor decide governance outcomes.

3. **Recognition that ontology changes are software changes**  
   Binding ontology versions into design, coding, QA, rollback, and release evidence avoids treating the ontology as mutable prompt context.

4. **Retrieval lifecycle controls**  
   RBAC pre-filtering, tenant-scoped indexes, supersession, tombstones, lineage, and cache invalidation are often omitted from RAG designs.

5. **Content-minimized observability**  
   Separating model content from spans while retaining token, cost, model, ontology, and lineage metadata is the right default.

---

# Highest-priority corrections

## 1. Make approvals hash-bound, resumable, and automatically invalidatable

`ApprovalLedger` already contains useful fields, but the diagram does not fully specify their enforcement. The dotted approval-record edges from the routers also leave write timing ambiguous.

Define one canonical gate-request manifest, for example:

```text
GateRequest {
  tenant_id
  run_id
  gate_id
  state_version
  checkpoint_id
  source_commit
  charter_hash
  design_hash
  test_suite_sha256
  ontology_version
  ontology_slice_hash
  policy_version
  build_digest
  qa_report_hash
  environment_digest
  requested_action
  request_hash = SHA256(canonical_serialization(above))
}
```

Then enforce:

- The human approves the exact `request_hash`, not merely a gate or thread.
- The approval record includes approver, role, decision, timestamp, expiry, policy version, and separation-of-duties evidence.
- On resume, normalization verifies that the current manifest still equals the approved manifest.
- Any relevant artifact, ontology, policy, or environment change invalidates the approval and all dependent downstream seals.
- Duplicate resumes cannot append duplicate approvals or repeat deployment/tool side effects.

`T0a` and `T0b` can remain separate stores, but you need an explicit consistency protocol. The checkpointer should support resume; it should not be the sole proof of governance. Use transactions where possible, plus an outbox and idempotency keys for cross-store effects.

---

## 2. Replace global hold/re-entry behavior with explicit resume plans

`HoldRisk` currently mixes failures from chartering, coding, QA, ontology evolution, release, and operations. Yet `HoldRemediate` offers generic routes such as `Re-Eval → Gate3_HITL`, which would be inappropriate for many originating failures.

A coding-loop escalation, for example, does not have an obvious route back to PH04; a QA harness failure should not normally resume at Gate 3.

Use a structured hold record:

```text
Hold {
  origin_run_id
  origin_node
  reason_code
  failed_request_hash
  invalidation_set
  remediation_owner
  allowed_resume_targets
  retry_budget
  created_at
}
```

Remediation should be routed by **impact**, not selected informally:

- Code-only correction → PH04, then QA and Gate 3.
- Harness/flake correction → PH05 with controlled quarantine.
- Acceptance-contract or test correction → Gate 2 reseal, then impacted downstream phases.
- Design correction → PH03 and automatic downstream invalidation.
- Ontology correction → candidate ontology flow and compatibility analysis.
- Charter/scope correction → PH02 or Gate 1, depending on impact.

Also, breaker counters must not reset merely because a run passes through a supervisor, hold, or earlier phase. Scope them by run, category, input hash, and an overall run-level budget.

---

## 3. Make operations genuinely separate through durable commands

PH06/PH07 is labeled a separate workflow, but these edges make it operationally coupled to the delivery graph:

- `HotfixOut → PH04_In`
- `CR_LowOut → PH04_In`
- `CR_HighOut → PH02_Charter`

Prefer:

```text
Ops event
  → create ChangeRequest
  → durable ChangeRequested event
  → create a NEW delivery run
       parent_release_id
       change_request_id
       incident_id / repro_test_id
       change_reason
  → link resulting release candidate back to operations
```

Do not resume an old completed delivery thread for a hotfix or CR. A new run gives you clean budgets, approvals, artifacts, checkpoint history, and auditability.

The same principle applies to `DocSeal3 → OpsIn`: use a durable release-activated event with an idempotency key rather than relying solely on an in-process graph transition.

---

## 4. Rework the emergency path; do not use `seal_status = WAIVED`

An artifact should either have a verifiable hash/seal or it should not. “Waived seal” weakens the meaning of every other seal.

Use separate concepts:

```text
artifact_seal_status = SEALED
release_assurance_status = PROVISIONAL
release_mode = EMERGENCY
waiver = {
  scope,
  reason,
  approver,
  controls_deferred,
  compensating_controls,
  expires_at
}
```

Before emergency coding, define a minimal emergency contract containing at least:

- Reproduction test or explicit incident evidence
- Blast-radius restriction
- Mandatory pre-deploy smoke/security checks
- Rollback plan
- Waiver scope and expiry
- Required post-incident backfill

Returning to `LiveOps` after stabilization is reasonable, but it must not clear the backfill obligation. Closure should be blocked while mandatory regression tests, ontology deltas, resealing, or PIR actions remain open.

Also, the dotted `HotfixOut → PIR` path is ambiguous: PIR should follow verified deployment/rollback outcomes, not run as an unspecified parallel activity.

---

## 5. Add an explicit release execution and verification phase

Gate 3 currently appears to move directly from release approval to live operations. I do not see a concrete deployment/cutover implementation path.

Insert something equivalent to:

```text
DocSeal3
  → ReleaseExecutor
      • change-window and precondition checks
      • database/schema migration checks
      • backup and rollback readiness
      • signed artifact verification
      • canary or progressive deployment
  → PostDeployVerification
      • smoke tests
      • SLO and security checks
      • ontology/action compatibility checks
      • deployment attestation
  → OpsIn
```

Failures should route to verified rollback or remediation. `ExecRollback` likewise needs a `RollbackVerified` step before PIR or normal monitoring resumes.

Gate 3 should also validate more than hash equality and zero critical defects: accepted-risk exceptions, quarantine limits, migration readiness, artifact provenance, environment identity, and approval expiry should be explicit.

---

## 6. Establish one mediated execution path for tools and code

There are currently several paths involving `Coder`, `ActionValidator`, `McpGw`, `CmdPolicy`, `SupShell`, and `ExecSandbox`. It is also unclear where `SecVerify` executes tests before the sandboxed runner is reached.

A safer model is:

```text
Agent
  → typed action request
  → schema/precondition validation
  → RBAC/ABAC and phase policy
  → approval if required
  → MCP/tool gateway
  → sandboxed execution
  → signed, normalized result
```

Important details:

- All untrusted code and test execution occurs in a sandbox, not only post-green build execution.
- Approvals for shell actions bind to the exact command/argv, working directory, image digest, environment/secret references, network profile, and resource limits.
- Sandboxes use pinned images, restricted egress, short-lived credentials, filesystem confinement, and CPU/memory/time limits.
- `ExecSandbox` needs an explicit failure route; `DocSealShell` should only follow verified success.
- Repeated test/ontology tamper attempts should become an integrity incident or hold, not merely another coder retry.
- Retrieval and tool output must be treated as untrusted input; typed actions and confinement are more important than relying on prompt instructions against prompt injection.

---

## 7. Specify parallel joins and independent QA evidence

`PH03_Agg` and `QaPolicy` appear to be convergence points for parallel branches. In a StateGraph implementation, specify:

- Required versus optional reviewers
- Fork/join identifiers
- Exactly-once aggregation
- Timeouts and review-failure handling
- Cancellation of obsolete child tasks after `REVISE`
- The artifact version to which every review belongs

Add a **QA Evidence Seal** before Gate 3 containing:

- Source commit and build digest
- Test-suite and ontology hashes
- Test environment/image digests
- Functional and non-functional reports
- Flake/quarantine records
- Mutation/DAST/load results
- Accepted risks and open defects

Independent QA should also mean operational independence: fresh checkout/environment, separate service identity, no coder credentials, and no ability to alter sealed tests or evidence.

---

# Ontology, RAG, and observability refinements

### Ontology evolution

The self-evolving loop should never mutate the production `ont_v` in place. Use:

```text
Observe gap
  → propose candidate in isolated namespace
  → schema/invariant/SoR validation
  → compatibility and migration analysis
  → parent-versus-candidate replay on a fixed evaluation set
  → security/owner review
  → risk-classed approval
  → publish new immutable version
  → impacted-artifact invalidation and targeted rerun
```

An additive compatible change and a breaking verb/precondition change should not have the same governance cost. Version domain ontology, action schemas, and policy separately where practical, even if a release binds them together.

Rollback must also consider data and schema compatibility; restoring a prior ontology snapshot alone may not be sufficient.

### RAG and memory

- Keep drafts such as `PH03_Agg` in a separate trust/lifecycle namespace. Gates should default to sealed evidence unless draft retrieval is explicitly requested.
- Include tenant and authorization/ACL fingerprints in working-set and retrieval cache keys.
- Supersession or tombstoning must invalidate T1, T2, derived lineage results, and pending evidence briefs.
- Do not let `T4 → cold fallback` silently reintroduce archived content into normal answers. Historical retrieval should be explicit, authorized, and labeled.
- Return citations with document/version/seal identifiers so gate packages can be reproduced.
- Apply tenant isolation to lineage, archives, caches, telemetry, and cost records—not only T2.

### OTel/BFF

The Next.js BFF is reasonable for low-volume control APIs, dashboards, and trace viewing. It is less suitable as the durable high-throughput telemetry backbone, especially with serverless deployment or SQLite.

For production, prefer an OTel Collector or similarly durable ingest path, with backpressure, authentication, tenant binding, payload limits, retention, and buffered export. SQLite is reasonable for a single-writer POC.

Two smaller corrections:

- Change “prompt/response content never leaves Model Gateway” to **“is never written to span, log, or analytics stores.”** The gateway must still send content to an approved model endpoint.
- Make `EvalFeed` proposal-only. Its outputs should enter versioned human-approved policy/ontology/breaker changes, not appear as direct control-plane writes.

---

# Simplify the agent topology

Many nodes should be deterministic services rather than agents:

- Normalizers and gate routers
- Policy evaluation
- Hash/seal verification
- Breakers and budget enforcement
- Slice compilation
- Seal ingestion
- Approval validation
- Release precondition checks

LLM workers are most useful for:

- Design and contract drafting
- Repository exploration
- Code generation
- Incident triage assistance
- Evidence summarization
- Ontology gap/delta proposals

Supervisors can prepare briefings or propose routing, but StateGraph should own transitions. Security, compliance, architecture, and investment reviews should explicitly distinguish **advisory agent analysis** from **accountable human/control sign-off**.

For an initial implementation, three or four agent roles are enough: design, coding, verification/triage, and evidence summarization. Adding more agents will not compensate for unresolved state and invalidation semantics.

---

## Recommended implementation order

1. **Core correctness:** artifact manifest, approval binding, invalidation graph, idempotent resume, contextual holds, and breaker budgets.
2. **Delivery safety:** sandboxed execution, immutable TDD contracts, independent QA evidence, and release execution/verification.
3. **Operations:** durable cross-workflow commands, emergency obligations, rollback verification, and closure preconditions.
4. **Retrieval and telemetry:** sealed-evidence RAG, tenant-safe caches, OTel ingest, and cost enforcement.
5. **Advanced capabilities:** GraphRAG, ontology candidate evaluation, and EvalFeed-driven proposals.

Before calling the workflow production-ready, test at least:

- Approval becomes invalid after any bound hash changes.
- Crash/resume at every interrupt does not duplicate side effects.
- Parallel PH03/PH05 branches aggregate exactly once.
- Retrying or re-entering a phase cannot reset loop budgets.
- Test or ontology tampering cannot produce a release seal.
- Cross-tenant retrieval is denied through caches, archives, and lineage.
- Emergency work cannot close with mandatory backfill outstanding.
- CRs and hotfixes create linked new runs rather than resurrecting old threads.

**Bottom line:** the control ideas are strong, but the next iteration should remove ambiguity rather than add more agents or nodes. Make artifact identity, approval invalidation, workflow re-entry, and side-effect recovery boring and deterministic; the TDD, ontology, RAG, and observability capabilities will then sit on a much safer foundation.