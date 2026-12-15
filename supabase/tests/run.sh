#!/usr/bin/env bash
# Tests supabase/schema.sql on a plain PostgreSQL (14 or later) in a throwaway database.
# Connects with the usual libpq settings (PGHOST, PGPORT, PGUSER...); the user must be able to
# create databases and roles. Usage: supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")"

db=todo_list_schema_test
export PGOPTIONS='-c client_min_messages=warning'
psql -X -q -v ON_ERROR_STOP=1 -d postgres -c "drop database if exists $db" -c "create database $db"
apply() { psql -X -q -v ON_ERROR_STOP=1 -d "$db" -f "$1" >/dev/null; }

apply supabase-stub.sql
apply ../schema.sql
apply ../schema.sql # running it again, as the instructions allow, must work too

# Only the "ok: ..." lines of the checks, or the error that stopped them.
psql -X -q -v ON_ERROR_STOP=1 -d "$db" -f schema.test.sql 2>&1 >/dev/null | sed -E 's/^psql:[^:]+:[0-9]+: //; s/^NOTICE:  //'
psql -X -q -d postgres -c "drop database $db"
echo "Schema tests passed."
