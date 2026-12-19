#!/bin/sh
# Ships this build to the OpenMail running on your mail server (README, "Hosting it online").
# Code only: the server keeps its own .env and data/ (brands, styles, secrets).
set -e
cd "$(dirname "$0")"
set -a; . ./.env; set +a
[ -n "$MAIL_SSH_HOST" ] || { echo "Set MAIL_SSH_HOST in .env" >&2; exit 1; }
npm run build
COPYFILE_DISABLE=1 tar --no-xattrs -czf - server.mjs inbox.mjs domains.mjs cloudflare.mjs secrets.mjs avatars.mjs auth.mjs mcp.mjs src/brandmail.mjs package.json dist |
  ssh ${MAIL_SSH_KEY:+-i "$MAIL_SSH_KEY"} "$MAIL_SSH_HOST" \
    'tar -xzf - -C /opt/openmail && sudo systemctl restart openmail && sleep 2 && systemctl is-active openmail'
