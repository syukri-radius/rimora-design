# ADR-0002: Dual Hot-Swappable Backends Sharing a Single SQLite WAL Database

- **Status:** Accepted
- **Date:** 2026-12-28
- **Decision Refs:** `DEC-17`, `DEC-18`

## Context
RIMORA provides two backends implementing the same OpenAPI v3 contract:
- Backend A: Next.js App Router + LangChain/LangGraph/DeepAgents (`:3001`)
- Backend B: Rust + Loco + Rig (`:5150`)

Using separate files (`rimora_ts.sqlite` and `rimora_rust.sqlite`) prevented hot-swapping backends against shared workflow state, threads, approvals, and `sqlite-vec` chunks.

## Decision
Both backends default to the **single shared SQLite database** at `example/shared/data/rimora.sqlite` (overridable via `RIMORA_DB_PATH`), configured with:
- `PRAGMA journal_mode = WAL;`
- `PRAGMA busy_timeout = 5000;`

Schema evolution is managed via the idempotent script `example/scripts/migrate.sql` / `example/scripts/migrate.sh`.

## Consequences
- Positive: True hot-swap parity between TypeScript and Rust backends; single backup and migration target.
- Trade-off: For production multi-node deployments, migrate to PostgreSQL + RLS + pgvector per `DEC-17`.
