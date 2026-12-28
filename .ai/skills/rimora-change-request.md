# Skill: RIMORA Change Request (CR) Playbook

## Workflow
1. **Classify Intent (`DEC-15`):** `NEW | ENHANCEMENT | BUG_FIX`.
2. **Load Context:** Read `AGENTS.md`, `.ai/guardrails.md`, and relevant `docs/adr/`.
3. **Design:** Produce brief CR impact note (affected `DEC-xx`, ontology slices, DB migration, OpenAPI).
4. **Implement:** Update shared ontology/SQL first, then `backend-nextjs`, `backend-rust-loco`, and `frontend-web`.
5. **Verify:** Run `./scripts/migrate.sh`, `./scripts/test.sh`, and Playwright E2E (`example/tests/e2e`).
6. **Document:** Update `example/README.md` and UAT steps in `docs/uat/RIMORA-v1.5-UAT.md` if user-facing behavior changed.
