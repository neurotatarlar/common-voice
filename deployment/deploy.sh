#!/bin/bash
set -euo pipefail
cd /opt/ttvoice
exec 9>/run/lock/ttvoice.lock
flock 9
[[ $1 =~ ^sha256:[0-9a-f]{64}$ ]]
export VOICE_IMAGE="ghcr.io/neurotatarlar/common-voice@$1"
previous=$(cat current 2>/dev/null || true)
docker compose pull app
docker run --rm --env-file /etc/ttvoice/migrate.env -v /etc/ttvoice/aiven-ca.pem:/run/aiven-ca.pem:ro "$VOICE_IMAGE" node manage.mjs migrate
if docker compose up -d && curl --fail --retry 20 --retry-connrefused --retry-delay 2 --max-time 5 http://127.0.0.1:9010/ready; then
  echo "$VOICE_IMAGE" > current.new
  mv current.new current
else
  if [[ -n $previous ]]; then
    VOICE_IMAGE="$previous" docker compose up -d
  fi
  exit 1
fi
