# RIMORA v1.5 — AI Agent Guardrails

These rules are **hard constraints** for every AI coding agent working on RIMORA.

## 1. Security & Privacy (D8 / DEC-11)
- Never commit API keys, tokens, `.env` files, or credentials.
- Never log or persist raw prompt/response payloads into telemetry spans, analytics, or replay stores.
- Keep `ApprovalLedger` inaccessible to `tdd_coder` nodes (enforced by `OntologySlicePolicy`).

## 2. Deterministic Control Plane (DEC-01, DEC-02, DEC-06, DEC-07)
- Every HITL gate decision must compute and persist `request_hash` (`GateRequestManifest`).
- Never silently drop a hold: use `HOLD_DELIVERY` / `HOLD_OPS` with a structured `HoldRecord`.
- Never allow failing code to bypass `CodeEscGate` via shell approval.
- Cross-workflow `release_sealed` events must carry an `idempotency_key`.

## 3. Clean Architecture & Dual-Backend Parity
- Keep domain logic pure (no framework or DB imports in `domain/`).
- Update **both** `example/apps/backend-nextjs` and `example/apps/backend-rust-loco` for any API or domain change.
- Keep both backends pointing to the shared SQLite database (`RIMORA_DB_PATH` / `example/shared/data/rimora.sqlite`).
- Keep SQLite migrations idempotent in `example/scripts/migrate.sql`.

## 4. Verification Before Done
- Validate Mermaid edits with `.mmdval/validate.mjs` (or mermaid-cli).
- Validate shell scripts with `bash -n`.
- Never fabricate test results: clearly report any test that could not run in the current environment.
