# Proposed Seal Lifecycle State Machine

Addresses: **RIM-03** (hotfix vs. sealed suite), **RIM-04** (version pinning / resume-vs-restart), **RIM-05** (flake quarantine), **RIM-15** (Gate 2 re-entry bypass), and supports **RIM-06** (red waiver record).

Status: proposal for discussion — not yet part of the RIMORA spec.

---

## 1. Seal object

A seal is the immutable governance record produced at Gate 2 (and amended thereafter):

```
Seal {
  seal_id
  release_id, tenant_id
  version                      # monotonically increasing per release
  suite_sha256                 # hash of test suite CONTENT only
  ont_v                        # pinned ontology registry version
  ont_slice_hash               # hash of the compiled slice for this release
  quarantine_list_hash         # hash of governed flake-exclusion metadata (may be empty-list hash)
  status                       # see state machine below
  waiver_ref                   # ApprovalLedger record id, if waived/fast-tracked
  supersedes                   # prior seal_id (chain)
  approver, role, sig          # from ApprovalLedger
  checkpoint_id, thread_id
}
```

Key decisions:

1. **Content vs. metadata split.** `suite_sha256` covers test file content only. Quarantine is a separate, ledger-recorded exclusion list with its own hash (RIM-05). Quarantining never mutates suite content, so it never trips TamperGuard — but Gate 3 verifies both hashes and enforces policy caps (e.g., zero quarantined critical-path tests; expiry forces re-triage).
2. **Builds pin, never chase.** At `PH04_In`, the build captures `build.suite_sha256`, `build.ont_v`, `build.quarantine_list_hash` from the *current effective seal*. `TamperGuard` compares against the pinned values, never the live registry (RIM-04). A mid-flight re-seal does not invalidate in-flight builds by itself — impact is computed explicitly (§4).
3. **Every seal change is a ledger event.** Amendments, waivers, quarantine changes, and stale-marking all write ApprovalLedger records and flow through SealIngest (hash-first commit order per RIM-11).

## 2. States

```mermaid
stateDiagram-v2
    [*] --> DRAFT: PH03 authors suite + ont binding
    DRAFT --> SEALED: Gate 2 APPROVE (DocSeal2)
    SEALED --> STALE: defect(contract/design/ont) OR re-seal request
    SEALED --> QUARANTINED_META: flake quarantine approved (content hash unchanged)
    QUARANTINED_META --> SEALED: quarantine list re-hashed & recorded
    STALE --> RESEALED: Gate 2 re-approval (scoped by ReSealScope)
    RESEALED --> SEALED: new seal version effective
    SEALED --> WAIVED: emergency amendment approved (EmergGate)
    WAIVED --> SEALED: fast-track amendment sealed (new version, waiver_ref)
    SEALED --> SUPERSEDED: next seal version becomes effective
    SUPERSEDED --> [*]: demoted to T4 (archive)
```

Notes:
- `QUARANTINED_META` is not really a seal-status change — it is a metadata revision of the same seal version. Shown as a state for clarity; implement as `quarantine_list_hash` bump + ledger record, status stays `SEALED`.
- `WAIVED` is transient: it authorizes a specific amendment, then immediately produces a new `SEALED` version carrying `waiver_ref`. A seal never *rests* in WAIVED while builds run (this is what makes hotfixes compatible with TamperGuard — RIM-03).
- `STALE` is mandatory on **every** re-entry path to Gate 2, including `DefectClassify → contract → Gate2_HITL` (RIM-15). No path may re-enter Gate 2 while the prior seal still claims `SEALED` for the affected scope.

## 3. Fast-track amendment (hotfix path, RIM-03)

Sequence replacing the current `EmergGate → WAIVED → PH04` shortcut:

1. `EmergGate` interrupt → human approves emergency change with **explicit amendment scope** (repro test addition + code fix).
2. ApprovalLedger record: `decision=APPROVE, waiver_ref, scope=[test_ids], reason`.
3. Governed amendment action adds the repro test to the suite → recompute `suite_sha256` → emit **new seal version** with `waiver_ref`, status `SEALED` (fast-tracked). Old version → `SUPERSEDED` → T4.
4. `HotfixOut → PH04_In` pins the **new** seal. TamperGuard passes; the repro test is part of the sealed suite, so PIR's "Mandatory Regression" backfill is satisfied by construction (PIR still records the ont delta and links).
5. Waiver record flows to SealIngest (already drawn: `EmergNorm ==> SealIngest`).

The same pattern governs **red-baseline waivers** (RIM-06): `RedGate "Waived"` requires an interrupt + ledger record with scope and expiry; no self-waiver by agents.

## 4. Re-seal impact: resume vs. restart (RIM-04)

On any re-seal (`RESEALED → SEALED`, new version), compute impact against in-flight builds:

| ReSealScope | Impact test | In-flight PH04 action |
|---|---|---|
| `tests_only` | Which pinned tests changed content? | Resume; re-run affected tests; unaffected green work preserved |
| `ontology` | Does the ont delta intersect the build's `ont_slice_hash` scope (types/edges used)? | If yes: mark affected work items STALE, scoped re-entry to PH04. If no: notify, continue on pinned version until next natural checkpoint |
| `design` | WBS/RTM items touched | Restart affected work items via PH03 → Gate 2 → PH04 |
| `full` | Everything | Full restart from PH04_In (current behavior) |

Required edges missing from the current diagram: `HoldRemediate → PH03_Lead (design)`, `HoldRemediate → Gate2_HITL (full)`, and a scoped-resume edge into PH04 that does **not** re-run the Red baseline for already-green, unaffected items.

## 5. Gate 3 verification contract

`Gate3_Norm` should verify, against the seal version pinned by the release candidate:

- `suite_sha256` match (content integrity),
- `quarantine_list_hash` match + policy caps (no critical tests quarantined; no expired entries),
- `ont_v` parity with the sealed binding,
- critical defects == 0 (already drawn),
- all waiver_refs resolved (no open WAIVED amendments),
- RTM coverage: every requirement maps to ≥1 non-quarantined passing test.

## 6. Invariants (policy-as-code candidates)

1. No build executes against an unpinned suite/ont version.
2. No seal content hash changes without a new seal version + ledger record.
3. No Gate 2 re-entry without `STALE` transition of the affected seal scope.
4. Quarantine never edits suite content; every quarantine entry has approver, evidence, expiry.
5. `WAIVED` is transient and scope-bound; it always terminates in a new `SEALED` version or `STALE`.
6. Superseded seals and ont versions are demoted to T4, never deleted (rollback dependency: `ExecRollback` reads prior ont snapshot from T4 — requires the ont demotion edge from RIM-09).
