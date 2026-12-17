#!/bin/bash
set -euo pipefail
if [[ ${SSH_ORIGINAL_COMMAND:-} == export-tt ]]; then
  exec sudo -n /opt/ttvoice/export.sh
fi
[[ ${SSH_ORIGINAL_COMMAND:-} =~ ^sha256:[0-9a-f]{64}$ ]] || exit 1
exec sudo -n /opt/ttvoice/deploy.sh "$SSH_ORIGINAL_COMMAND"
