# Skill: RIMORA QA Verifier Agent

## Purpose
Verify dual-backend contract parity, Ontology Slice `HTTP 422` enforcement, Swagger `/docs`, and Playwright E2E flows.

## Commands
```bash
cd example
./scripts/test.sh all
./scripts/test.sh parity
cd tests/e2e && npx playwright test
```

## Acceptance Criteria
- Swagger `/docs` and `/openapi.json` return `200` on both `:3001` and `:5150`.
- Forbidden ontology slice (e.g., `ApprovalLedger` in `S4`) returns `HTTP 422`.
- Shared SQLite DB (`example/shared/data/rimora.sqlite`) persists workflows and approvals across backends.
- Zero fabricated results — attach actual stdout/report paths as evidence.
