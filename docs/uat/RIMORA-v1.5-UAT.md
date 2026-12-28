# RIMORA v1.5 — Step-by-Step User Acceptance Test (UAT) Document

- **Version:** `1.5.0` (`ont-v1.5.0`, `pol-v1.5.0`)
- **Shared Database:** `example/shared/data/rimora.sqlite` (`RIMORA_DB_PATH`)
- **Automated Suite:** `example/tests/e2e/tests/rimora-v1.5.spec.ts`

---

## Pre-requisites
1. Run the shared SQLite migration:
   ```bash
   cd example
   ./scripts/migrate.sh
   ```
2. Start all services (offline deterministic POC mode works without an API key; optionally export `OPENCODE_API_KEY` for live OpenCode Go AI API):
   ```bash
   ./scripts/start.sh all
   ```
3. Verify ports are listening:
   - Frontend Studio: `http://localhost:3000`
   - Next.js Backend (A): `http://localhost:3001`
   - Rust Backend (B): `http://localhost:5150`

---

## UAT Scenarios

### UAT-01: Swagger / OpenAPI Documentation — Next.js Backend (`:3001`)
1. Open `http://localhost:3001/openapi.json` — **Expected:** HTTP `200`, `info.version === "1.5.0"`.
2. Open `http://localhost:3001/docs` — **Expected:** Swagger UI renders **RIMORA v1.5 SDLC Assistant API**.

### UAT-02: Swagger / OpenAPI Documentation — Rust Backend (`:5150`)
1. Open `http://localhost:5150/openapi.json` — **Expected:** HTTP `200`, `info.version === "1.5.0"`.
2. Open `http://localhost:5150/docs` — **Expected:** Swagger UI renders **RIMORA v1.5 SDLC Assistant API**.

### UAT-03: Ontology Slice Enforcement (`HTTP 422`)
1. Send `POST /api/v1/rag/search` with headers `X-Rimora-Phase: S4` and `X-Rimora-Ontology-Slice: ApprovalLedger` to both `:3001` and `:5150`.
2. **Expected:** Both return HTTP `422` with `code: "ONTOLOGY_SLICE_FORBIDDEN"`.

### UAT-04: Shared SQLite Persistence Across Both Backends
1. Create a workflow via `POST http://localhost:3001/api/v1/workflows`.
2. List workflows via `GET http://localhost:5150/api/v1/workflows`.
3. **Expected:** The workflow created via Next.js appears immediately in Rust (shared `example/shared/data/rimora.sqlite`).

### UAT-05: HITL Gate Decisions (`APPROVE` / `HOLD` / `REJECT`)
1. Start a thread via `POST /api/v1/threads` with a workflow containing a `hitl_gate` node.
2. **Expected:** Thread pauses at `WAITING_APPROVAL`.
3. Submit `decision: "HOLD"` — **Expected:** Status becomes `HOLD_DELIVERY`, `artifacts.hold_record_json` contains `origin_gate`, `origin_workflow`, `allowed_resume_targets`, `retry_budget`, and `sla_due`.
4. Submit `decision: "APPROVE"` on a new thread — **Expected:** `artifacts.seal_status === "SEALED"`, `artifacts.gate_request_hash` is populated, and `artifacts.release_sealed_event_json` is emitted on completion.

### UAT-06: OpenCode Go AI API Per-Node Model Routing
1. Export `OPENCODE_API_KEY`, `RIMORA_MODEL_DEFAULT="glm-5"`, `RIMORA_MODEL_CODER="minimax-m2.5"`, `RIMORA_MODEL_QA="deepseek-r1"`.
2. Restart with `./scripts/start.sh all` and run a workflow thread.
3. **Expected:** Each node executes with its configured model via `https://opencode.ai/zen/go/v1` (or `OPENCODE_BASE_URL`).

---

## Sign-Off

| Role | Name | Date | Result (`PASS` / `FAIL`) | Notes |
| :--- | :--- | :--- | :--- | :--- |
| Product Owner / Sponsor | | | | |
| Solution Architect | | | | |
| QA Lead | | | | |
| Security / GRC | | | | |
