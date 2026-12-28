#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "=================================================================="
echo " RIMORA v1.4 — Automated OpenAPI, Ontology, sqlite-vec & SSE Parity"
echo " Canonical Spec: ../../shared/contracts/openapi.v1.json"
echo " Target A (TS) : ${TS_BACKEND_URL:-http://localhost:3001}"
echo " Target B (RS) : ${RUST_BACKEND_URL:-http://localhost:5150}"
echo "=================================================================="

node --test verify-parity.mjs
