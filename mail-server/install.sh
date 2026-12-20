#!/bin/sh
# Installs the OpenMail mail server: Plunk (sending, campaigns, automations), Stalwart (mailboxes) and Caddy (HTTPS),
# all sending through your own Amazon SES, plus OpenMail itself when this folder sits in an OpenMail clone.
# Run as root on the server: sudo ./install.sh
# Safe to run again: each step skips what is already done.
#   ./install.sh                 set up, or finish setting up
#   ./install.sh openmail        update OpenMail only, after a git pull
#   ./install.sh close-signups   after you made your account on the dashboard, nobody else can sign up
set -eu
cd "$(dirname "$0")"
DIR=$(pwd)
APP=$(cd .. && pwd)

need() { command -v "$1" >/dev/null 2>&1 || { echo "Install $1 first." >&2; exit 1; }; }
need docker; need python3; need openssl; need curl
docker compose version >/dev/null 2>&1 || { echo "Install the docker compose plugin first." >&2; exit 1; }

if [ "${1:-}" = close-signups ]; then
  sed -i 's/^DISABLE_SIGNUPS=.*/DISABLE_SIGNUPS=true/' .env
  docker compose up -d plunk
  echo "Sign-ups are closed."; exit 0
fi

# OpenMail: built from the clone this folder is in, run as its own user, served by Caddy at OPENMAIL_DOMAIN.
openmail() {
  [ -f "$APP/server.mjs" ] || return 0
  v=$(node -v 2>/dev/null | sed 's/^v\([0-9]*\).*/\1/')
  if [ "${v:-0}" -lt 22 ]; then
    echo "Installing Node 22..."
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
    apt-get install -y nodejs >/dev/null
  fi
  id openmail >/dev/null 2>&1 || useradd --system --home-dir "$APP" --shell /usr/sbin/nologin openmail
  # Adding a brand and the automation numbers run one fixed script inside Plunk's container, and nothing else.
  echo "openmail ALL=(root) NOPASSWD: $(command -v docker) exec -i -w /app/apps/api plunk node --input-type=module" > /etc/sudoers.d/openmail
  chmod 440 /etc/sudoers.d/openmail
  gw=$(docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}')
  if [ ! -f "$APP/.env" ]; then
    (umask 077; printf 'PLUNK_API=https://%s\nMAIL_HOST=%s\nSES_REGION=%s\nSTALWART_URL=http://127.0.0.1:8080\nHOST=%s\nPORT=8787\n' \
      "$API_DOMAIN" "$MAIL_HOST" "$AWS_SES_REGION" "$gw" > "$APP/.env")
  fi
  echo "Building OpenMail..."
  (cd "$APP" && npm ci --no-audit --no-fund --loglevel=error && npm run build >/dev/null)
  mkdir -p "$APP/data" && chown openmail "$APP/data" && chmod 700 "$APP/data"
  as() { runuser -u openmail -- "$@"; }
  if [ -n "${NEW_ADMIN:-}" ]; then printf '%s' "$NEW_ADMIN" | (cd "$APP" && as node lib/secrets.mjs stalwart-admin admin) >/dev/null; fi
  if ! grep -q openmail-login "$APP/data/secrets.json" 2>/dev/null; then
    pw=$(openssl rand -base64 18)
    printf '%s\n' "$pw" | (cd "$APP" && as node lib/auth.mjs admin) >/dev/null
    LOGIN="admin / $pw"
  fi
  grep -q stalwart-admin "$APP/data/secrets.json" 2>/dev/null ||
    echo "OpenMail needs the mail server's admin password for the inbox: cd $APP && sudo -u openmail node lib/secrets.mjs stalwart-admin admin"
  cat > /etc/systemd/system/openmail.service <<EOF
[Unit]
Description=OpenMail
After=docker.service network-online.target
Wants=network-online.target

[Service]
User=openmail
WorkingDirectory=$APP
EnvironmentFile=$APP/.env
ExecStartPre=/bin/sh -c 'for i in \$(seq 1 60); do ip -4 addr | grep -q "inet $gw/" && exit 0; sleep 2; done; exit 1'
ExecStart=$(command -v node) server.mjs
Restart=always

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable openmail >/dev/null 2>&1
  systemctl restart openmail
}

if [ "${1:-}" = openmail ]; then
  [ -f .env ] || { echo "Run ./install.sh first." >&2; exit 1; }
  set -a; . ./.env; set +a
  openmail; echo "OpenMail is updated."; [ -z "${LOGIN:-}" ] || echo "OpenMail login (shown once): $LOGIN"; exit 0
fi

# 1. Settings. The first run makes .env with fresh passwords and asks for the rest (or, without a terminal,
#    stops so you can fill it in).
if [ ! -f .env ]; then
  r() { openssl rand -hex 24; }
  (umask 077; sed -e "s/__DB__/$(r)/" -e "s/__JWT__/$(r)/" -e "s/__MINIO__/$(r)/g" -e "s/__NTFY__/$(r)/" .env.example > .env)
  if [ ! -t 0 ]; then
    echo "Made .env with fresh passwords. Fill in the domains and SES keys in $DIR/.env, then run ./install.sh again."
    exit 0
  fi
  put() { V="$2" python3 -c 'import os,re,sys; k=sys.argv[1]; s=open(".env").read(); open(".env","w").write(re.sub(rf"(?m)^{k}=.*$", lambda m: k + "=" + os.environ["V"], s))' "$1"; }
  ask() { printf '%s [%s]: ' "$2" "$3"; read -r a; put "$1" "${a:-$3}"; }
  printf 'Your domain for the mail server, e.g. example.com: '; read -r d
  [ -n "$d" ] || { echo "No domain. Fill in $DIR/.env yourself, then run ./install.sh again."; exit 0; }
  ask DASHBOARD_DOMAIN 'Plunk dashboard (needed once)' "mail.$d"
  ask API_DOMAIN 'Plunk API' "mail-api.$d"
  ask MAIL_HOST 'Mail host, where brand MX records point' "mx.$d"
  ask OPENMAIL_DOMAIN 'OpenMail' "openmail.$d"
  ask AWS_SES_REGION 'Amazon SES region' us-east-1
  printf 'SES access key ID: '; read -r a; put AWS_SES_ACCESS_KEY_ID "$a"
  printf 'SES secret access key (hidden): '; stty -echo; read -r a; stty echo; echo; put AWS_SES_SECRET_ACCESS_KEY "$a"; a=
  echo "Saved in $DIR/.env. Point A records for those four hostnames at this server now; the certificates need them."
fi
set -a; . ./.env; set +a
for v in DASHBOARD_DOMAIN API_DOMAIN MAIL_HOST OPENMAIL_DOMAIN AWS_SES_REGION AWS_SES_ACCESS_KEY_ID AWS_SES_SECRET_ACCESS_KEY; do
  eval "val=\${$v:-}"
  case "$val" in ''|*example.com) echo "Set $v in .env" >&2; exit 1 ;; esac
done

# 2. Stalwart's settings file: the SES SMTP password (made from your SES secret key) and, until step 5,
#    a one-time admin login for setting it up.
if [ ! -f stalwart.env ]; then
  smtp=$(python3 - "$AWS_SES_SECRET_ACCESS_KEY" "$AWS_SES_REGION" <<'PY'
import base64, hashlib, hmac, sys
key, region = sys.argv[1], sys.argv[2]
sign = lambda k, m: hmac.new(k, m.encode(), hashlib.sha256).digest()
sig = sign(('AWS4' + key).encode(), '11111111')
for m in (region, 'ses', 'aws4_request', 'SendRawEmail'):
    sig = sign(sig, m)
print(base64.b64encode(bytes([4]) + sig).decode())
PY
)
  admin=$(openssl rand -hex 16)
  (umask 077; printf 'SES_SMTP_PASSWORD=%s\nSTALWART_RECOVERY_ADMIN=admin:%s\n' "$smtp" "$admin" > stalwart.env)
fi
[ -f stalwart-config.json ] || echo '{"@type":"RocksDb","path":"/var/lib/stalwart/"}' > stalwart-config.json
mkdir -p stalwart-tls

# 3. Start everything.
docker compose up -d

# 4. Stalwart needs the mail host's certificate, which Caddy gets once MAIL_HOST points at this server.
echo "Waiting for the certificate for $MAIL_HOST (needs its A record to point here)..."
i=0; until ./stalwart-cert-sync; do
  i=$((i + 1)); [ $i -ge 30 ] && { echo "No certificate yet. Check the A record for $MAIL_HOST, then run ./install.sh again." >&2; exit 1; }
  sleep 10
done

# 5. First run only: set Stalwart up (its domain, certificate, relay through SES), make the real admin, and
#    remove the one-time login.
if grep -q '^STALWART_RECOVERY_ADMIN=' stalwart.env; then
  admin=$(sed -n 's/^STALWART_RECOVERY_ADMIN=admin://p' stalwart.env)
  python3 - "$admin" "$MAIL_HOST" "$AWS_SES_REGION" "$AWS_SES_ACCESS_KEY_ID" <<'PY'
import base64, json, sys, time, urllib.request
pw, host, region, key_id = sys.argv[1:]
auth = 'Basic ' + base64.b64encode(f'admin:{pw}'.encode()).decode()

def call(method, args):
    body = json.dumps({'using': ['urn:ietf:params:jmap:core', 'urn:stalwart:jmap'],
                       'methodCalls': [[method, {'accountId': 'b', **args}, '0']]}).encode()
    req = urllib.request.Request('http://127.0.0.1:8080/jmap/', body, {'authorization': auth, 'content-type': 'application/json'})
    out = json.load(urllib.request.urlopen(req))['methodResponses'][0]
    if out[0] == 'error' or out[1].get('notCreated') or out[1].get('notUpdated'):
        sys.exit(f'Stalwart refused {method}: {json.dumps(out[1])[:400]}')
    return out[1]

for _ in range(30):
    try: urllib.request.urlopen('http://127.0.0.1:8080/', timeout=3); break
    except Exception as e:
        if getattr(e, 'code', None): break
        time.sleep(2)

domain = host.split('.', 1)[1]
manual = {'@type': 'Manual'}
existing = call('x:Domain/get', {'ids': None, 'properties': ['name']})['list']
did = next((d['id'] for d in existing if d['name'] == domain), None)
if not did:
    # SES signs outgoing mail (DKIM), so Stalwart doesn't.
    did = call('x:Domain/set', {'create': {'d': {'name': domain, 'certificateManagement': manual, 'dkimManagement': manual, 'dnsManagement': manual}}})['created']['d']['id']
if not call('x:Certificate/get', {'ids': None})['list']:
    call('x:Certificate/set', {'create': {'c': {'certificate': {'@type': 'File', 'filePath': '/tls/cert.pem'}, 'privateKey': {'@type': 'File', 'filePath': '/tls/key.pem'}}}})
if not any(r.get('name') == 'ses' for r in call('x:MtaRoute/get', {'ids': None})['list']):
    call('x:MtaRoute/set', {'create': {'r': {'@type': 'Relay', 'name': 'ses', 'host': f'email-smtp.{region}.amazonaws.com', 'port': 587,
        'protocol': 'smtp', 'implicitTls': False,
        'auth': {'@type': 'Basic', 'username': key_id, 'secret': {'@type': 'EnvironmentVariable', 'variableName': 'SES_SMTP_PASSWORD'}}}}})
# Mail for your own domains stays here; everything else leaves through SES.
call('x:MtaOutboundStrategy/set', {'update': {'singleton': {'route': {'match': {'0': {'if': 'is_local_domain(rcpt_domain)', 'then': "'local'"}}, 'else': "'ses'"}}}})
call('x:SystemSettings/set', {'update': {'singleton': {'defaultHostname': host, 'defaultDomainId': did}}})
accounts = call('x:Account/get', {'ids': None, 'properties': ['name']})['list']
if not any(a.get('name') == 'admin' for a in accounts):
    call('x:Account/set', {'create': {'a': {'@type': 'User', 'name': 'admin', 'domainId': did, 'roles': {'@type': 'Admin'},
        'credentials': {'0': {'@type': 'Password', 'secret': pw}}}}})
print('Stalwart is set up.')
PY
  sed -i '/^STALWART_RECOVERY_ADMIN=/d' stalwart.env
  docker compose up -d --force-recreate stalwart
  NEW_ADMIN=$admin
fi

# 6. Upkeep: certificate copy (daily), Plunk watchdog (every 5 minutes), and turning off Plunk's unused
#    landing page, docs and SMTP apps after a reboot to save memory.
cat > /etc/cron.d/openmail <<EOF
*/5 * * * * root $DIR/plunk-watchdog
17 4 * * * root $DIR/stalwart-cert-sync
@reboot root sleep 180 && docker exec plunk pm2 delete landing wiki smtp
EOF
docker exec plunk pm2 delete landing wiki smtp >/dev/null 2>&1 || true

# 7. OpenMail.
openmail

ip=$(curl -s -m 5 https://checkip.amazonaws.com || echo "this server's IP")
echo
if [ -n "${NEW_ADMIN:-}" ]; then
  echo "Mail server admin password (shown once; OpenMail here already has it): $NEW_ADMIN"
  echo "Only needed if you also run OpenMail on your own computer: npm run secret stalwart-admin admin"
fi
[ -n "${LOGIN:-}" ] && echo "OpenMail login (shown once, change it with: cd $APP && sudo -u openmail node lib/auth.mjs admin): $LOGIN"
cat <<EOF

Done. Next:
  1. DNS: A records for $DASHBOARD_DOMAIN, $API_DOMAIN, $MAIL_HOST and $OPENMAIL_DOMAIN pointing at $ip
     (if not already), and open ports 80, 443, 25, 465 and 993.
  2. Make your account at https://$DASHBOARD_DOMAIN, then run: ./install.sh close-signups
  3. Amazon SES: the configuration sets and event topic in README.md ("Amazon SES"), sending events to
     https://$API_DOMAIN/webhooks/sns
  4. Sign in to OpenMail at https://$OPENMAIL_DOMAIN and add your first brand in Settings.
EOF
