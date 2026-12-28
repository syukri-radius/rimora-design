#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SQL_FILE="${ROOT_DIR}/scripts/migrate.sql"

SHARED_DB="${RIMORA_DB_PATH:-${ROOT_DIR}/shared/data/rimora.sqlite}"

if ! command -v sqlite3 >/dev/null 2>&1; then
  echo "ERROR: sqlite3 CLI is required to run migrations." >&2
  exit 1
fi

mkdir -p "$(dirname "$SHARED_DB")"
echo "Applying RIMORA v1.5 migration to shared DB: $SHARED_DB"
sqlite3 "$SHARED_DB" < "$SQL_FILE"

echo "Done. Shared RIMORA v1.5 SQLite database migrated successfully."
