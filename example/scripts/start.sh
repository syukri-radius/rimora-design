#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${1:-all}"

# Shared SQLite database for both Next.js and Rust backends
export RIMORA_DB_PATH="${RIMORA_DB_PATH:-${ROOT_DIR}/shared/data/rimora.sqlite}"
mkdir -p "$(dirname "$RIMORA_DB_PATH")"

# Optional OpenCode Go AI API defaults (override via environment)
export OPENCODE_BASE_URL="${OPENCODE_BASE_URL:-https://opencode.ai/zen/go/v1}"
export RIMORA_MODEL_DEFAULT="${RIMORA_MODEL_DEFAULT:-glm-5}"

echo "RIMORA v1.5 Startup"
echo "  Target:            ${TARGET}"
echo "  RIMORA_DB_PATH:    ${RIMORA_DB_PATH}"
echo "  OPENCODE_BASE_URL: ${OPENCODE_BASE_URL}"
echo "  Default Model:     ${RIMORA_MODEL_DEFAULT}"
if [[ -z "${OPENCODE_API_KEY:-}" && -z "${OPENAI_API_KEY:-}" ]]; then
  echo "  AI Mode:           offline deterministic POC (set OPENCODE_API_KEY or OPENAI_API_KEY for live LLM)"
else
  echo "  AI Mode:           live API"
fi

start_ts() {
  (cd "${ROOT_DIR}/apps/backend-nextjs" && npm run dev) &
  echo "  Backend A (Next.js):  http://localhost:3001  | Swagger: http://localhost:3001/docs"
}

start_rust() {
  (cd "${ROOT_DIR}/apps/backend-rust-loco" && cargo run -- start) &
  echo "  Backend B (Rust):     http://localhost:5150  | Swagger: http://localhost:5150/docs"
}

start_fe() {
  (cd "${ROOT_DIR}/apps/frontend-web" && npm run dev) &
  echo "  Frontend (@xyflow):   http://localhost:3000"
}

case "$TARGET" in
  ts)       start_ts; wait ;;
  rust)     start_rust; wait ;;
  frontend) start_fe; wait ;;
  all)      start_ts; start_rust; start_fe; wait ;;
  *)
    echo "Usage: $0 [all|ts|rust|frontend]" >&2
    exit 1
    ;;
esac
