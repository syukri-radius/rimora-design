The governance intent is strong: sealed test and ontology hashes, typed gate outcomes, loop breakers, a separate ops workflow and content-free telemetry. **The main weaknesses are in the routing**, where several paths skip controls or can't complete.

## Fix first

**1. A human approval can ship failing code.**
`CodeBreaker (3) → SupShell → ShellGate → APPROVE → ExecSandbox` skips the green-test check. You're reusing the shell approval gate for coding escalation. Give escalation its own gate, with outcomes `RETRY_WITH_GUIDANCE | HOLD | ABORT`. `TuningBreaker (3)` has the same problem, since `ChangeGate` has no "apply tuning" outcome.

**2. Hold recovery can jump to release.**
`HoldRemediate → Gate3_HITL` is reachable from a Gate 1 or PH04 hold, before QA has run. `HoldRisk` also has three exits with no interrupt or router. Make it a real HITL gate that stores `held_from` and `return_to`, allows only legal resume points, and logs to `ApprovalLedger`.

**3. Hotfixes and CRs can't get through PH04.**
They enter with the old sealed suite, so:
- With no new test, `RedGate` sees false green.
- If the coder adds a repro test, `MutationPolicy` blocks it.

You need a contract-delta step before PH04:

```mermaid
flowchart LR
    Change["Hotfix / CR"] --> Author["TDD Author:<br/>repro or acceptance test"]
    Author --> Red{"Fails on current release?"}
    Red -->|yes| Seal["Approve + seal delta"] --> PH04
    Red -->|no| Triage["Human triage"]
```

For emergencies, define which QA and Gate 3 checks are deferred under `WAIVED`, and when they must be repaid.

**4. Ontology evolution can restart delivery.**
`OntologyEvo → Gate2 → APPROVE → DocSeal2 → PH04` means a telemetry gap signal can trigger coding. It needs its own approval gate and seal. `OntologyEvo` also has unconditional edges to both `Gate2_HITL` and `OntBreaker`, which in LangGraph runs both, and the breaker loops back.

**5. Agent code may run outside the sandbox.**
`SecVerify` runs tests before `CmdPolicy` and `ExecSandbox`. All execution should happen inside the sandbox, with policy checked beforehand and hashes rechecked afterward.

## Fix next

| Gap | Recommendation |
|---|---|
| Only `code` defects pass through `DefectBreaker` | Count design, contract and ontology loops too |
| `contract` defects go straight to Gate 2 | Route to `TddSpec` first, so there's something new to approve |
| Missing red baseline goes to the code defect path | Route it to the test author |
| Tools are reachable directly through `McpGw` | Make `ActionValidator` the only path for state-changing actions |
| No deploy or cutover node | Add deploy, smoke test and auto-rollback after Gate 3, tied to the tested artifact digest |
| `ExecSandbox` has only a success edge | Add build failure and policy denial routes |
| No `REJECT` route for shell, emergency or change gates | Handle every decision, plus approval timeouts |
| Emergency `HOLD` parks a live incident | Default to rollback and page on-call |
| `PIR` can verify telemetry before the hotfix deploys | Trigger it from a deployment event |
| `EvalFeed` changes are "human-approved" with no gate | Draw the gate and version the policies |

## Architecture

- **Workflow boundaries:** Ops is described as separate, but edges jump directly into PH02, PH04 and PH08. Define these as events that start child runs, with `release_id`, `parent_thread_id` and idempotency keys. Otherwise a hotfix passing Gate 3 may start a second ops workflow.
- **Parallel joins:** Make sure both aggregators wait for all branches, and define state reducers. On `REVISE`, rerun only the affected reviewers.
- **Privacy claim:** "No PII, no IP" covers spans at most. Checkpoints, RAG stores and caches can still hold both, and SLM redaction can miss things. State retention and access rules for those stores.
- **Scope:** For a POC, I would first prove one slice: intake → design/test seal → code → QA → release, plus one bug-fix loop. Add ontology evolution and most dashboards later.

## Diagram

Split it into four views: delivery graph, ops graph, shared platform and observability. Then add a transition table listing `from`, `decision`, `guard`, `to` and `max retries`. Missing routes become much easier to spot, and you can generate path tests from it.

This review is based on the diagram alone, so some gaps may already be handled in your code. If so, the diagram should show it. I can draft the corrected delivery graph or the transition table next.