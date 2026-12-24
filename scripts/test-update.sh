#!/bin/bash
# Run only on an ephemeral GitHub Actions runner. Only this test mounts the Docker socket.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
image=ghcr.io/zombieht/goeat:latest
docker tag "$GOEAT_IMAGE" "$image"
export GOEAT_IMAGE="$image" GOEAT_PORT=5173
override=$(mktemp)
cat > "$override" <<'YAML'
services:
  goeat:
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
YAML
export COMPOSE_FILE="docker-compose.yml:$override"
trap 'docker logs goeat-update 2>/dev/null || true; docker compose logs --tail 30; docker compose down; rm -f "$override"' EXIT
docker compose up -d --pull never --wait --wait-timeout 120
before=$(docker inspect -f '{{.Id}}' goeat)
docker exec goeat touch /data/check-persistence
docker exec goeat gosu app node --input-type=module -e "
  import { engine, currentContainer, launch } from './updater/engine.mjs'
  import { latestDigest } from './updater/registry.mjs'
  const api = await engine()
  const current = await currentContainer(api)
  if (!current) throw Error('No eligible container')
  if (process.env.APP_VERSION !== 'v1.0.0') {
    await launch(api, current, await latestDigest())
  }
"
# The first stable release must work with an empty registry.
if [[ "$GITHUB_REF_NAME" == v1.0.0 ]]; then
  curl -fsS http://127.0.0.1:5173/cookbook -o /dev/null
  exit 0
fi
docker logs -f goeat-update
for i in {1..30}; do
  docker inspect goeat-update &>/dev/null || break
  sleep 1
done
test "$before" != "$(docker inspect -f '{{.Id}}' goeat)"
test "$(docker inspect -f '{{.State.Health.Status}}' goeat)" = healthy
docker exec goeat test -f /data/check-persistence
curl -fsS http://127.0.0.1:5173/cookbook -o /dev/null
