#!/bin/bash
# Run only on an ephemeral GitHub Actions runner. Only this test mounts the Docker socket.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
candidate=${GOEAT_IMAGE:?}
export GOEAT_PORT=5173
work=$(mktemp -d)
export COMPOSE_FILE="docker-compose.yml:$work/override.yml"
registry_id=
cleanup() {
  docker logs goeat-update 2>/dev/null || true
  docker compose logs --tail 30 || true
  docker compose down -v || true
  if [[ -n "$registry_id" ]]; then docker rm -f "$registry_id"; fi
  rm -rf "$work"
}
cat > "$work/override.yml" <<'YAML'
volumes:
  update-test:
services:
  goeat:
    volumes:
      - update-test:/data
      - /var/run/docker.sock:/var/run/docker.sock
YAML
trap cleanup EXIT

# The first release has no predecessor. Otherwise test a forward upgrade on
# fresh data, without publishing the untested candidate to GHCR.
digest=
if [[ "$GITHUB_REF_NAME" == v1.0.0 ]]; then
  export GOEAT_IMAGE=ghcr.io/zombieht/goeat:latest
  docker tag "$candidate" "$GOEAT_IMAGE"
else
  previous=$(docker run --rm --entrypoint node "$candidate" --input-type=module -e "
    import { latestDigest } from './updater/registry.mjs'
    console.log(await latestDigest())
  ")
  registry_id=$(docker run -d --rm -p 127.0.0.1:5000:5000 registry:2)
  registry=127.0.0.1:5000
  curl -fsS --retry 10 --retry-connrefused --retry-delay 1 "http://$registry/v2/"
  export GOEAT_IMAGE="$registry/goeat:latest"
  docker tag "$candidate" "$GOEAT_IMAGE"
  docker push "$GOEAT_IMAGE"
  digest=$(curl -fsSI -H 'Accept: application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json' \
    "http://$registry/v2/goeat/manifests/latest" |
    awk 'tolower($1) == "docker-content-digest:" {sub(/\r$/, "", $2); print $2}')
  [[ "$digest" =~ ^sha256:[a-f0-9]{64}$ ]]

  # Run the candidate updater on the published app. Only this disposable
  # fixture points at the loopback registry. The release image stays intact.
  cp -R updater "$work/"
  sed "s|ghcr.io/zombieht/goeat|$registry/goeat|g" updater/engine.mjs > "$work/updater/engine.mjs"
  docker build -t "$GOEAT_IMAGE" -f - "$work" <<DOCKERFILE
FROM ghcr.io/zombieht/goeat@$previous
COPY updater /app/updater
DOCKERFILE
  # v1.0.7 predates /api/health. Its Compose probe is inherited on upgrade.
  if [[ "$(docker run --rm --entrypoint printenv "$GOEAT_IMAGE" APP_VERSION)" == v1.0.7 ]]; then
    cat >> "$work/override.yml" <<'YAML'
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/setup').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
YAML
  fi
fi

docker compose up -d --pull never --wait --wait-timeout 120
before=$(docker inspect -f '{{.Id}}' goeat)
docker exec goeat touch /data/check-persistence
docker exec -e UPDATE_DIGEST="$digest" goeat gosu app node --input-type=module -e "
  import { engine, currentContainer, launch } from './updater/engine.mjs'
  const api = await engine()
  const current = await currentContainer(api)
  if (!current) throw Error('No eligible container')
  if (process.env.UPDATE_DIGEST) await launch(api, current, process.env.UPDATE_DIGEST)
"
if [[ -n "$digest" ]]; then
  docker logs -f goeat-update
  for i in {1..30}; do
    docker inspect goeat-update &>/dev/null || break
    sleep 1
  done
  test "$before" != "$(docker inspect -f '{{.Id}}' goeat)"
fi
test "$(docker exec goeat printenv APP_VERSION)" = "$GITHUB_REF_NAME"
test "$(docker inspect -f '{{.State.Health.Status}}' goeat)" = healthy
docker exec goeat test -f /data/check-persistence
curl -fsS http://127.0.0.1:5173/api/health |
  jq -e --arg version "$GITHUB_REF_NAME" '.ok == true and .version == $version'
curl -fsS http://127.0.0.1:5173/cookbook -o /dev/null
