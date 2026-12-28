# AGENTS.md — RIMORA AI Agentic Coding Context

Read this file before implementing any Change Request (CR) in `rimora-design`.

## Architecture
- **Frontend:** `example/apps/frontend-web` (Next.js + `@xyflow/react`, port `3000`)
- **Backend A (TypeScript):** `example/apps/backend-nextjs` (Next.js App Router + LangChain/LangGraph/DeepAgents, port `3001`, Swagger `/docs`)
- **Backend B (Rust):** `example/apps/backend-rust-loco` (Rust + Loco + Rig, port `5150`, Swagger `/docs`)
- **Shared SQLite DB:** `example/shared/data/rimora.sqlite` (override via `RIMORA_DB_PATH`, WAL + `busy_timeout = 5000`)
- **Shared Ontology:** `example/shared/ontology/registry.v1.5.json` (`ont-v1.5.0`, `pol-v1.5.0`)
- **Canonical Workflow:** `docs/final-review/RIMORA-v1.5-Final-Workflow.mmd`
- **Final Review & Decision Register:** `docs/final-review/RIMORA-v1.5-Final-Review.md` (`DEC-01 … DEC-20`)
- **ADRs:** `docs/adr/ADR-0001..0004.md`

## Clean Architecture Boundaries
Both backends follow strict inward dependency flow:
`presentation (routes/controllers) → application (useCases/ports) → domain (entities/ontology/governance) ← infrastructure (db/ai/http/events)`

## Required Skills & Guardrails
- Guardrails: `.ai/guardrails.md` (mandatory for all agents)
- Architect skill: `.ai/skills/rimora-architect.md`
- TDD Coder skill: `.ai/skills/rimora-tdd-coder.md`
- QA Verifier skill: `.ai/skills/rimora-qa-verifier.md`
- Change Request workflow skill: `.ai/skills/rimora-change-request.md`

## Dual-Backend Parity Rule
Any change to domain entities, ontology rules, governance state, or OpenAPI endpoints **MUST** be applied symmetrically to both `backend-nextjs` (TS) and `backend-rust-loco` (Rust), and reflected in Swagger (`/openapi.json` + `/docs`).
