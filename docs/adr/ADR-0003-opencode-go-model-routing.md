# ADR-0003: OpenCode Go AI API with Per-Node-Kind Model Routing

- **Status:** Accepted
- **Date:** 2026-12-28
- **Decision Refs:** `DEC-11`, `DEC-18`

## Context
Different SDLC phases have distinct cost, latency, and reasoning requirements. Hardcoding `gpt-4o-mini` prevented using OpenCode Go AI API or assigning specialized models per node kind (`intake`, `design_tdd`, `tdd_coder`, `qa_verify`).

## Decision
Introduce symmetrical model factories:
- TypeScript: `example/apps/backend-nextjs/src/infrastructure/ai/modelFactory.ts`
- Rust: `example/apps/backend-rust-loco/src/infrastructure/model_factory.rs`

Both resolve `OPENCODE_API_KEY` (fallback `OPENAI_API_KEY`, else deterministic offline POC mode), `OPENCODE_BASE_URL` (default `https://opencode.ai/zen/go/v1`), and per-node-kind overrides (`RIMORA_MODEL_INTAKE`, `RIMORA_MODEL_DESIGN`, `RIMORA_MODEL_CODER`, `RIMORA_MODEL_QA`, `RIMORA_MODEL_DEFAULT` / `OPENCODE_MODEL`).

## Consequences
- Positive: Zero code changes required to swap models across phases or providers.
- Positive: Offline POC mode works out of the box without any API key.
