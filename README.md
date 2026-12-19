# OpenMail

Your own email platform for your brands: campaigns, automations, contacts, a shared inbox per brand, and domain setup, in one dashboard. It runs on your server and sends through your own Amazon SES account, so you pay AWS's rates (about $0.10 per 1,000 emails) and nobody else's.

Under the hood:

- **Plunk** (open source) sends email, keeps contacts, runs campaigns and automations, and tracks opens and clicks.
- **Stalwart** (open source) holds the mailboxes, so replies to your brands land in OpenMail's inbox.
- **Amazon SES** delivers everything, both Plunk's mail and your replies.
- **OpenMail** is the dashboard on top. Nobody using it needs to open Plunk or Stalwart.

## What you need

- A Linux server with a public IP and 2 GB of memory or more (Ubuntu with Docker). Inbound ports 80, 443, 25, 465 and 993 must be open.
- A domain for the server itself, e.g. `example.com`, for three hostnames: the dashboard, the API and the mail host.
- An AWS account with SES out of the sandbox (production access). AWS reviews that request by hand, usually within a day.
- Node 22 or newer wherever OpenMail runs: your own computer, or the server.

## 1. Amazon SES

All of this is in the AWS console, in the region you'll use (for example us-east-1).

1. **Production access.** SES, Account dashboard, Request production access. Describe what you send (product emails and opted-in newsletters) and how people unsubscribe (every email has a link).
2. **Access key.** IAM, Users, Create user (e.g. `openmail`), attach `AmazonSESFullAccess`, then create an access key. You'll put it in the server's `.env`.
3. **Events topic.** SNS, Create topic (Standard, e.g. `openmail-ses-events`). Add a subscription: protocol HTTPS, endpoint `https://<API_DOMAIN>/webhooks/sns`. Do this after step 2 below, so the endpoint answers, then check the subscription shows Confirmed.
4. **Configuration sets.** SES, Configuration sets, create two:
   - `plunk-configuration-set`: an event destination to the SNS topic for Sends, Deliveries, Hard bounces, Complaints, Opens and Clicks.
   - `plunk-no-tracking`: the same, without Opens and Clicks.

## 2. The mail server

On the server, as root:

```bash
git clone <this repository> /opt/openmail-src
cp -r /opt/openmail-src/server /opt/mail
cd /opt/mail
./install.sh
```

The first run makes `/opt/mail/.env` with fresh passwords and stops. Fill in the three hostnames and your SES keys, then add DNS A records for all three hostnames pointing at the server, and run it again:

```bash
./install.sh
```

The second run starts everything, waits for the HTTPS certificates, sets Stalwart up to relay through SES, and installs the upkeep jobs. It prints the mail server's admin password once: keep it for step 3. It's safe to run again any time.

Then make your account at `https://<DASHBOARD_DOMAIN>` (Plunk's dashboard, needed once) and close sign-ups so nobody else can make one:

```bash
./install.sh close-signups
```

## 3. OpenMail

On your computer (or the server):

```bash
git clone <this repository> openmail
cd openmail
npm install
cp .env.example .env
```

Fill in `.env`: `PLUNK_API` and `MAIL_HOST` from the server's `.env`, and how to reach the server over SSH (`MAIL_SSH_HOST`, `MAIL_SSH_KEY`). Running OpenMail on the server itself? Leave the SSH settings empty and set `STALWART_URL=http://127.0.0.1:8080`.

Save the admin password from step 2:

```bash
npm run secret stalwart-admin admin
```

Start it:

```bash
npm start
```

Open http://127.0.0.1:8787. OpenMail only listens on your own machine and has no login yet, so don't expose its port. To use it from elsewhere, reach it through SSH.

## Hosting it online

To open OpenMail from anywhere, run it on the mail server with a sign-in page:

1. Copy the code to `/opt/openmail` with Node 22 installed, and give it its own `.env` with `STALWART_URL=http://127.0.0.1:8080`, no SSH settings, and `HOST` set to the Docker network gateway Caddy is on (e.g. `172.19.0.1`, from `docker network inspect`). Never set `HOST` to a public address.
2. Create your login: `node auth.mjs you`, then type a password (10 characters or more). Run it again to change the password. Once a login exists, every page asks you to sign in, and you stay signed in for 30 days on each device. With no login, OpenMail stays open, which is only safe on your own computer.
3. Run it as a service (`node server.mjs` with that `.env`, starting after Docker).
4. Add a hostname for it to `server/Caddyfile`:
   ```
   openmail.example.com {
   	reverse_proxy 172.19.0.1:8787
   }
   ```
5. Point an A record at the server and reload Caddy. After that, `npm run deploy` from your computer ships each new build.

AI agents sign in with the same login (`OPENMAIL_USER` and `OPENMAIL_PASSWORD`, see AI agents below). After 8 wrong passwords in 15 minutes, OpenMail stops accepting tries from that address for 15 minutes.

## 4. Your first brand and campaign

1. **Settings, Add domain:** a brand name and its domain. OpenMail creates the brand on the mail server and lists the DNS records it needs, each with a live check.
2. **DNS:** add the records at your DNS provider. With Cloudflare, paste an API token (Zone, DNS, Edit) in Settings once and OpenMail adds the missing records for you. It never changes an MX or SPF record you already have.
3. **Mailboxes:** Settings, Add mailbox, e.g. hello@yourbrand.com. Read and answer its mail in Inbox, or add it to any mail app (IMAP 993 and SMTP 465 on your mail host).
4. **Contacts:** your app sends contacts and events to Plunk's API (`POST https://<API_DOMAIN>/v1/track` with the brand's key). They show up in Audience.
5. **Campaigns:** New campaign, write it, send a test to yourself, then send or schedule it.
6. **Automations:** a starting event (for example `trial-started`), then waits and emails. They save switched off; turn them on when you're ready.

## Secrets

Plunk keys, mailbox passwords, the admin password and the Cloudflare token never go in `.env` or reach the browser.

- **On a Mac** they live in Keychain (services `plunk-campaigns-key`, `stalwart-mailbox`, `stalwart-admin`, `cloudflare-dns`).
- **Anywhere else** (or with `OPENMAIL_SECRETS=file`) they live in `data/secrets.json`, readable only by its owner.
- `npm run secret <service> <account>` saves one, typed or piped in. An environment variable (`PLUNK_KEY_<BRAND>`, `STALWART_ADMIN_PASS`, `CLOUDFLARE_TOKEN`) wins over both.

OpenMail makes mailbox passwords and brand keys itself and saves them before using them, so nothing is lost if a step fails.

## Email styles

Emails are written as plain text: a blank line starts a paragraph, `[Text](https://link)` is a link, and a link at the end of a paragraph becomes a button. Each brand's look comes from `data/email-styles.json`, keyed by brand id; copy `email-styles.example.json` to start. A style sets the paragraph and link CSS, the button colours, the whole page around the text (`{{body}}` and `{{subject}}` mark where they go) and, optionally, a signature used when the last paragraph is exactly `signName`. Brands without a style get a plain look. The editor's HTML switch lets you hand-write any email instead.

## What's in it

- **Overview:** 30 days of sending, delivery, opens and clicks, inbox providers, latest activity.
- **Inbox:** every mailbox per brand, with folders, unread, flags, junk and trash, attachments, remote images off until asked, and threaded replies.
- **Campaigns:** write, preview on phone or desktop, test, send now or schedule, then see the funnel.
- **Automations:** event-started series of waits and emails, with optional checks before each email.
- **Audience:** contacts with search, and segments as readable rules.
- **Settings:** brands and domains with live DNS checks, Cloudflare one-click records, mailboxes, brand logos, light and dark.

## Development

Run `npm start` and `npm run dev` together, then open http://localhost:5180 for live editing. `npm run build` rebuilds what `npm start` serves.

## Contacts and footers

- **Audience, Import CSV:** a file with an `email` column, an optional `subscribed` column (yes or no), and any other columns saved on the contact for segments. Up to 5 MB; existing contacts are updated. **Add contact** adds one by hand, and **Remove** deletes one.
- **Settings, Footer** (on each brand): a few lines under every campaign and automation email, like the postal address marketing email needs in many countries. The mail server adds the unsubscribe link below it.
- **Settings, AI agents, Mailboxes agents can read:** tick a mailbox to let AI agents read it. Every mailbox is private until you do.

## AI agents (MCP)

`mcp.mjs` is an MCP server, so Claude, Cursor or any agent that supports MCP can draft campaigns and automations for you. It talks to a running OpenMail over its API and needs no extra packages.

Agents can list brands, segments, campaigns and automations, read them, create and edit draft campaigns, and create automations (switched off). They can read mail only in mailboxes you tick in Settings (all are private until then), and never change settings. They can't send, schedule, send test emails or turn an automation on: those stay in OpenMail, where you confirm them.

Claude Code:

```bash
claude mcp add openmail -- node /path/to/openmail/mcp.mjs
```

Claude Desktop, Cursor and others, in the app's MCP settings file:

```json
{ "mcpServers": { "openmail": { "command": "node", "args": ["/path/to/openmail/mcp.mjs"] } } }
```

OpenMail must be running (`npm start`). For an OpenMail hosted behind a password, also set `OPENMAIL_URL`, `OPENMAIL_USER` and `OPENMAIL_PASSWORD` in the server's `env`. Settings, AI agents shows the exact command for your setup.

## Contributing

Fixes, docs and features are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licences

OpenMail's own code is MIT licensed (see [LICENSE](LICENSE)). That covers this repository only, not Plunk or Stalwart.

Plunk and Stalwart are AGPL v3 and run here unchanged from their official images (`ghcr.io/useplunk/plunk`, `stalwartlabs/stalwart`); their source is at github.com/useplunk/plunk and github.com/stalwartlabs/stalwart. OpenMail talks to them only over their APIs. `server/docker-compose.yml` is based on Plunk's self-hosting compose file.
