#!/usr/bin/env bash
# Starts the local PostgreSQL used in Claude's cloud workspace (Docker images can't be pulled there).
# On your own machine, use `docker compose up -d db` instead.
set -euo pipefail
PG=/usr/lib/postgresql/16/bin
DATA=/var/lib/pgdev/data
if ! id postgres >/dev/null 2>&1; then useradd -m postgres; fi
if [ ! -d "$DATA" ]; then
  mkdir -p /var/lib/pgdev && chown postgres /var/lib/pgdev
  su postgres -c "$PG/initdb -D $DATA -U postgres --auth=trust >/dev/null"
fi
su postgres -c "$PG/pg_ctl -D $DATA status >/dev/null 2>&1 || $PG/pg_ctl -D $DATA -l /var/lib/pgdev/pg.log -o '-k /tmp -p 5432' start"
sleep 1
psql -h /tmp -U postgres -tc "SELECT 1 FROM pg_roles WHERE rolname='rentals'" | grep -q 1 || \
  psql -h /tmp -U postgres -c "CREATE USER rentals WITH PASSWORD 'rentals_dev' CREATEDB;"
for db in rentals_dev rentals_test; do
  psql -h /tmp -U postgres -tc "SELECT 1 FROM pg_database WHERE datname='$db'" | grep -q 1 || \
    psql -h /tmp -U postgres -c "CREATE DATABASE $db OWNER rentals;"
done
echo "PostgreSQL ready on localhost:5432"
