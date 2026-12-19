#!/bin/sh
# Starts OpenMail. Settings come from .env (template: .env.example). Secrets come from Keychain on a Mac,
# or data/secrets.json elsewhere (see README.md), and are loaded by the server itself.
set -e
cd "$(dirname "$0")"
[ -f .env ] || { echo "No .env yet: cp .env.example .env and fill it in." >&2; exit 1; }
set -a; . ./.env; set +a
[ -d dist ] || npm run build

# Stalwart's admin API only listens on the mail server, so reach it through SSH when OpenMail runs elsewhere.
if [ -n "$MAIL_SSH_HOST" ] && ! nc -z 127.0.0.1 18080 2>/dev/null; then
  ssh ${MAIL_SSH_KEY:+-i "$MAIL_SSH_KEY"} -fN -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L 18080:127.0.0.1:8080 "$MAIL_SSH_HOST"
fi
exec node server.mjs
