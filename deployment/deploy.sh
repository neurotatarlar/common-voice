#!/bin/bash
set -euo pipefail
cd /opt/ttvoice
exec 9>/run/lock/ttvoice.lock
flock 9
[[ $1 =~ ^sha256:[0-9a-f]{64}$ ]]
export VOICE_IMAGE="ghcr.io/neurotatarlar/common-voice@$1"
previous=$(cat current 2>/dev/null || true)
export COMPOSE_FILE=compose.yaml
if [[ -f /etc/ttvoice/preview ]]; then export COMPOSE_FILE=compose.yaml:preview.yaml; fi
# Use the job's short-lived read-only package token only for the pull.
authdir=$(mktemp -d /run/ttvoice-auth.XXXXXXXX)
trap 'rm -f "$authdir/config.json"; rmdir "$authdir"' EXIT
docker --config "$authdir" login ghcr.io -u github-actions --password-stdin
if ! docker image inspect "$VOICE_IMAGE" >/dev/null 2>&1; then
  for attempt in 1 2 3; do
    if docker --config "$authdir" pull "$VOICE_IMAGE"; then break; fi
    if [[ $attempt == 3 ]]; then exit 1; fi
    sleep 5
  done
fi
docker compose up -d redis
docker run --network ttvoice_default --rm --env-file /etc/ttvoice/migrate.env -v /etc/ttvoice/aiven-ca.pem:/run/aiven-ca.pem:ro "$VOICE_IMAGE" node manage.mjs migrate
if docker compose up -d --pull never && curl --fail --retry 20 --retry-all-errors --retry-delay 2 --max-time 5 http://127.0.0.1:9010/ready; then
  echo "$VOICE_IMAGE" > current.new
  mv current.new current
else
  if [[ -n $previous ]]; then
    VOICE_IMAGE="$previous" docker compose up -d --pull never
  fi
  exit 1
fi
