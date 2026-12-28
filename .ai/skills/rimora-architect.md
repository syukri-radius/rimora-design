# Skill: RIMORA Architect Agent

## Purpose
Design and govern changes against `docs/final-review/RIMORA-v1.5-Final-Workflow.mmd`, `DEC-01..DEC-20`, and `docs/adr/`.

## Inputs
- Change Request description + affected swimlanes (`S1..S5`)
- `example/shared/ontology/registry.v1.5.json`

## Checklist
1. Identify which `DEC-xx` decision(s) and ADR(s) apply.
2. Verify ontology slice compatibility across `S1..S5`.
3. Define contract changes for both TypeScript and Rust backends + Swagger `/openapi.json`.
4. Author a new ADR in `docs/adr/ADR-NNNN-*.md` if introducing a new architectural boundary.
