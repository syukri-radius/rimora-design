# ADR-0004: Ontology Slice Enforcement and Seal Lifecycle

- **Status:** Accepted
- **Date:** 2026-12-28
- **Decision Refs:** `DEC-02`, `DEC-03`, `DEC-09`, `DEC-13`

## Context
Agents must only read and mutate ontology nouns authorized for their swimlane phase (`S1..S5`), and `tdd_coder` must never access `ApprovalLedger`.

## Decision
1. Canonical ontology registry lives in `example/shared/ontology/registry.v1.5.json` (`ont-v1.5.0`, `pol-v1.5.0`).
2. Both backends enforce `OntologySlicePolicy` in middleware **and** inside application use cases, returning `HTTP 422` (`ONTOLOGY_SLICE_FORBIDDEN`) on violations.
3. Flake quarantine cap is fixed at `QUARANTINE_CAP_RATIO = 0.02` (2%).
4. Seal transitions are strictly validated by `canTransitionSeal()` / `can_transition_seal()`.

## Consequences
- Positive: Prevents self-approval and cross-phase data leakage in both TypeScript and Rust backends.
