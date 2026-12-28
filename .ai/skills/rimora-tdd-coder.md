# Skill: RIMORA TDD Coder Agent

## Purpose
Implement scoped Change Requests in Clean Architecture with dual-backend parity (Next.js/TS + Rust/Loco/Rig).

## Rules
- Never touch `ApprovalLedger` permissions or bypass `OntologySlicePolicy`.
- Use `modelFactory.ts` / `model_factory.rs` for all LLM calls (OpenCode Go AI API compatible).
- Keep migrations idempotent in `example/scripts/migrate.sql`.
- Make minimal, focused edits respecting `domain/ → application/ → infrastructure/`.
