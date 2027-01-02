#!/usr/bin/env bash
# Applies the migrations to an empty database and checks role rights. Never point this at Supabase.
# Usage: DB=postgres://user@localhost/scratch_db supabase/tests/signup_role.sh
# SKIP="trade_scope signup_role" leaves out migrations whose file name contains those words.
set -euo pipefail
: "${DB:?set DB to an empty local database}"
cd "$(dirname "$0")/.."
run() { psql "$DB" -v ON_ERROR_STOP=1 -q "$@" >/dev/null; }
run -f tests/stubs.sql
for f in migrations/*.sql; do
  for s in ${SKIP:-}; do [[ $f == *"$s"* ]] && continue 2; done
  run -f "$f"
done
run -f seed/seed.sql
psql "$DB" -v ON_ERROR_STOP=1 -qAt -f tests/signup_role.sql
