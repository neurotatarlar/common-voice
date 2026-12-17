#!/bin/bash
set -euo pipefail
cd /opt/ttvoice
exec 9>/run/lock/ttvoice.lock
flock -n 9
export VOICE_IMAGE="$(cat current)"
docker compose run --rm --no-deps app node release.mjs
