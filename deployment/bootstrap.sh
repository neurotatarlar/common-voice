#!/bin/bash
set -euo pipefail
install -d -m 755 /opt/ttvoice
install -d -m 700 /etc/ttvoice
install -m 600 runtime.env /etc/ttvoice/voice.env
install -m 600 migrate.env /etc/ttvoice/migrate.env
install -m 755 deploy.sh dispatch.sh export.sh /opt/ttvoice/
install -m 644 compose.yaml preview.yaml nginx.conf /opt/ttvoice/
if ! id ttvoice >/dev/null 2>&1; then
  useradd -m -s /bin/bash ttvoice
fi
install -d -m 700 -o ttvoice -g ttvoice /home/ttvoice/.ssh
printf 'restrict,command="/opt/ttvoice/dispatch.sh" %s\n' "$(cat ttvoice-actions.pub)" > authorized_keys
install -m 600 -o ttvoice -g ttvoice authorized_keys /home/ttvoice/.ssh/authorized_keys
echo 'ttvoice ALL=(root) NOPASSWD: /opt/ttvoice/deploy.sh *, /opt/ttvoice/export.sh' > ttvoice-sudo
visudo -cf ttvoice-sudo
install -m 440 ttvoice-sudo /etc/sudoers.d/ttvoice
cd /opt/ttvoice
VOICE_IMAGE=ttvoice:check docker compose config --quiet
