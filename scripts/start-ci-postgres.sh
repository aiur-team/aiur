#!/usr/bin/env bash
set -euo pipefail

# Ubuntu Actions runners ship PostgreSQL 16. Start a fresh cluster for this
# job so a registry outage cannot prevent the lease tests from running.
pg=/usr/lib/postgresql/16/bin
if [[ ${GITHUB_ACTIONS:-} == true && -x "$pg/initdb" ]]; then
  dir=$(mktemp -d "$RUNNER_TEMP/aiur-postgres.XXXXXXXX")
  "$pg/initdb" -D "$dir/data" -U postgres --auth=scram-sha-256 --pwfile=<(echo postgres)
  "$pg/pg_ctl" -D "$dir/data" -l "$dir/server.log" -w start \
    -o "-h 127.0.0.1 -p 5432 -k '$dir'"
  PGPASSWORD=postgres "$pg/createdb" -h 127.0.0.1 -p 5432 -U postgres aiur_test
  exit 0
fi

container=aiur-ticket-lease-postgres
docker run --detach --name "$container" --publish 5432:5432 \
  --env POSTGRES_USER=postgres \
  --env POSTGRES_PASSWORD=postgres \
  --env POSTGRES_DB=aiur_test \
  --health-cmd 'pg_isready -U postgres -d aiur_test' \
  --health-interval 2s --health-timeout 5s --health-retries 30 \
  postgres:16

for _ in {1..60}; do
  health=$(docker inspect --format '{{.State.Health.Status}}' "$container")
  case "$health" in
    healthy) exit 0 ;;
    unhealthy)
      docker logs "$container"
      exit 1
      ;;
  esac
  sleep 1
done

docker logs "$container"
echo "PostgreSQL did not become healthy within 60 seconds" >&2
exit 1
