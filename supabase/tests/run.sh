#!/usr/bin/env bash
# Builds a throwaway database from schema.sql and runs the money and access tests.
# Needs a local PostgreSQL. Uses the PG* environment variables; never point it at your live database.
set -euo pipefail
cd "$(dirname "$0")"
DB=app_rules_test
case "${PGHOST:-}" in *supabase*) echo "Refusing to run against Supabase."; exit 1 ;; esac
dropdb --if-exists "$DB"
createdb "$DB"
run() { psql -X -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
run -f 00_supabase_stub.sql >/dev/null
# Drop lines from the dump that only newer PostgreSQL versions understand.
grep -vE '^\\(un)?restrict|^SET transaction_timeout|^CREATE SCHEMA public;' ../schema.sql | run >/dev/null
# Migrations newer than the schema.sql dump. Later ones are picked up by their date.
for f in ../migrations/*.sql; do
  [[ "$(basename "$f")" > "20261231000000" ]] || continue
  grep -v "^CREATE EXTENSION" "$f" | run >/dev/null
done
# Each test file runs in one transaction and is rolled back.
for f in [1-9][0-9]_*.sql; do
  echo "== $f"
  PGOPTIONS="-c client_min_messages=warning" run -c BEGIN -f "$f" -c ROLLBACK >/dev/null
done
echo "All tests passed."
