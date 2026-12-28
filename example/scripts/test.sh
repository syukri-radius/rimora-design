#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="${1:-all}"

echo "==> Checking ontology registry JSON"
node -e "
  const fs = require('fs');
  const reg = JSON.parse(fs.readFileSync('${ROOT_DIR}/shared/ontology/registry.v1.5.json', 'utf8'));
  if (reg.version !== 'ont-v1.5.0') throw new Error('Expected ont-v1.5.0');
  console.log('OK: registry', reg.version, 'policy', reg.policy_version);
"

if [[ "$MODE" == "ts" || "$MODE" == "all" ]]; then
  echo "==> Running contract parity tests (TypeScript backend :3001)"
  (cd "${ROOT_DIR}/tests/contract-parity" && npm run test:ts-only)
fi

if [[ "$MODE" == "rust" || "$MODE" == "all" ]]; then
  echo "==> Running contract parity tests (Rust backend :5150)"
  (cd "${ROOT_DIR}/tests/contract-parity" && npm run test:rust-only)
fi

if [[ "$MODE" == "parity" ]]; then
  echo "==> Running full dual-backend contract parity suite"
  (cd "${ROOT_DIR}/tests/contract-parity" && ./run-parity.sh)
fi
