<p align="center"><img src="public/favicon.svg" width="56" height="56" alt=""></p>

<h1 align="center">OpenMail</h1>

<p align="center">Your own email platform for every brand you run: campaigns, automations, contacts and a shared inbox, in one dashboard.<br>It runs on your server and sends through your own Amazon SES account, so you pay AWS's rates and nobody else's.</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT licence">
  <img src="https://img.shields.io/badge/node-22%2B-339933" alt="Node 22 or newer">
  <img src="https://img.shields.io/badge/MCP-server-black" alt="MCP server">
</p>

<p align="center"><img src="docs/overview.png" alt="Overview: contacts, emails sent, open rate, what needs you first, the last campaign, running automations and recent activity"></p>

OpenMail is the dashboard on top of two open-source mail servers: **Plunk** sends email, keeps contacts, runs campaigns and automations and tracks opens and clicks, and **Stalwart** holds the mailboxes so replies land in OpenMail's inbox. **Amazon SES** delivers everything, at about $0.10 per 1,000 emails. Nobody using OpenMail needs to open Plunk or Stalwart.

## Features

- **Several brands, one dashboard.** Each brand has its own domain, contacts, campaigns, automations, mailboxes, logo and email footer. Switch brands from the sidebar.
- **Overview.** What needs you first (unread replies, bounces, spam reports, an unverified domain, a send about to go out), the last campaign's numbers, the automations that are running, and recent activity grouped so one email opened by 30 people is one line.
- **Campaigns.** Write in plain text (links, buttons and paragraphs become a branded email) or paste your own HTML. Preview on a phone or desktop, send yourself a test, then send now or schedule it. Each sent campaign has its own results page: delivered, opened, clicked, bounced, spam reports and unsubscribed. Filter by status and switch between cards and a list.
- **Automations on a canvas.** A flow starts when someone subscribes, buys, or does anything your app reports. Add emails, waits and Yes/No conditions with the + between steps. Every card shows its own numbers: people entered, sent, opened and clicked, and how many went each way at a condition. **People** lists who is in the flow. Everything saves switched off until you turn it on. Filter by Active or Disabled and switch between cards and a list.
- **Inbox.** Every mailbox of every brand, with folders, unread, flags, junk (after a confirm), attachments, sender pictures, remote images off until you ask (or on by default, in Settings), and whole conversations: opening an email shows everything they sent and everything you answered, in order, starting with the campaign or automation email they replied to. New emails and drafts are written here too, and Sent shows one tick for sent and two for opened. Opens are counted with an invisible picture in emails you write in OpenMail; tell people about it if the law where they live asks you to.
- **Activity.** Every send, open, click, bounce, subscribe and automation run, newest first. Filter by type, email status or contact, and open an entry for its details and a preview of the email.
- **Analytics.** Today, 7, 30 or 90 days, or any range up to 90 days, compared with the period before. Overview (sent, delivery, open, click, bounce, spam and unsubscribe rates on a chart), Deliverability (by inbox provider), Engagement (best campaigns and automations, most clicked links, and the hours people open) and Audience (new contacts and top events).
- **Audience.** Search contacts, import a CSV, add or remove people, and build segments as readable rules (for example: bought, and newsletter is not yes).
- **Domains without the DNS homework.** Add a brand and its domain, and OpenMail lists every record it needs with a live check. With a Cloudflare token it adds the missing records itself, and never touches an MX or SPF record you already have.
- **AI agents.** An MCP server lets Claude, Cursor or any MCP client draft campaigns and automations and read the mailboxes you allow. Sending, scheduling and turning automations on stay with you.
- **Sign-in.** A hosted copy asks for a password and keeps each device signed in for 30 days. An address that gets the password wrong 8 times is locked out for 15 minutes.
- **Light, dark and seven colour themes.**

## Screenshots

The brands, people and numbers here are made up.

**Automations.** Every step shows its own numbers, and clicking one opens it for editing.

![A welcome series on the canvas: an email, a three day wait, then a condition that splits people into Yes and No](docs/automations.png)

**Inbox.** The whole conversation, with your replies in place.

![A conversation of three emails between a customer and the brand, with the reply box below](docs/inbox.png)

**Analytics, in the dark theme.**

![Emails sent per day over 30 days, compared with the 30 days before](docs/analytics.png)

## What you need

| Service | For | Cost |
| --- | --- | --- |
| A Linux server (Ubuntu, Docker, 2 GB of memory, a public IP) | The mail servers, and OpenMail if you host it | A small VPS |
| [Amazon SES](https://aws.amazon.com/ses/), out of the sandbox | Delivering every email | $0.10 per 1,000 emails |
| A domain for the server | Four hostnames: OpenMail, Plunk's dashboard, its API, and the mail host | What your registrar charges |
| Node 22 or newer | Running OpenMail (the installer adds it on the server) | Free |
| [Cloudflare](https://dash.cloudflare.com/) API token (optional) | Adding each brand's DNS records in one click | Free |

The server needs inbound ports 80, 443, 25, 465 and 993 open. AWS reviews the SES production request by hand, usually within a day, so start with step 1.

## Environment variables

OpenMail reads `.env`. The installer writes it on the server; on your own computer, copy it from `.env.example`. Secrets never go in it: see [Secrets](#secrets).

| Variable | What it does |
| --- | --- |
| `PLUNK_API` | Your Plunk API address, the `API_DOMAIN` from the mail server's `.env` |
| `MAIL_HOST` | The mail server's hostname, the MX record every brand domain points at |
| `SES_REGION` | The AWS region of your SES account, `us-east-1` by default |
| `MAIL_SSH_HOST`, `MAIL_SSH_KEY` | How OpenMail on your computer reaches the mail server over SSH. Leave both empty on the server itself |
| `STALWART_URL` | Stalwart's admin API: `http://127.0.0.1:18080` through the SSH tunnel `npm start` opens, `http://127.0.0.1:8080` on the server |
| `OPENMAIL_SIGNER` | Optional. Replies go out as "Sam from Acme" instead of just the brand |
| `OPENMAIL_PROJECTS` | Optional. Brands that already have a Plunk project, as `id:Name:domain`, comma separated. Brands added in Settings don't need it |
| `HOST`, `PORT` | Where OpenMail listens, `127.0.0.1:8787` by default. Never a public address |

The mail server has its own `.env` in `mail-server/`, made by the installer in step 2.

## 1. Amazon SES

All of this is in the AWS console, in the region you'll use (for example us-east-1).

1. **Production access.** SES, Account dashboard, Request production access. Describe what you send (product emails and opted-in newsletters) and how people unsubscribe (every email has a link).
2. **Access key.** IAM, Users, Create user (for example `openmail`), attach `AmazonSESFullAccess`, then create an access key. It goes in the mail server's `.env` in step 2.
3. **Events topic.** SNS, Create topic (Standard, for example `openmail-ses-events`). Add a subscription: protocol HTTPS, endpoint `https://<API_DOMAIN>/webhooks/sns`. Do this after step 2, so the endpoint answers, then check the subscription shows Confirmed.
4. **Configuration sets.** SES, Configuration sets, create two:
   - `plunk-configuration-set`: an event destination to the SNS topic for Sends, Deliveries, Hard bounces, Complaints, Opens and Clicks.
   - `plunk-no-tracking`: the same, without Opens and Clicks.

## 2. Install it on the server

One command on a fresh Ubuntu server with Docker, as a user with sudo:

```bash
sudo git clone https://github.com/imtamiliniyan/openmail /opt/openmail && sudo /opt/openmail/mail-server/install.sh
```

It asks for your domain (and suggests `mail.`, `mail-api.`, `mx.` and `openmail.` hostnames on it), your SES region and your SES access key. Point A records for those four hostnames at the server while it runs: the HTTPS certificates need them. Then it:

- starts Plunk, Stalwart and Caddy, and sets Stalwart up to relay through SES,
- installs Node 22, builds OpenMail and runs it as a service under its own `openmail` user,
- serves OpenMail at your `openmail.` hostname with a sign-in page, and prints its login once,
- installs the upkeep jobs (certificate copy, Plunk watchdog).

Then make your account at Plunk's dashboard (needed once, so OpenMail can create brands there) and close sign-ups so nobody else can make one:

```bash
sudo /opt/openmail/mail-server/install.sh close-signups
```

Change the OpenMail password any time with `cd /opt/openmail && sudo -u openmail node lib/auth.mjs admin`. It's safe to run the installer again; it skips what's done. To update OpenMail later:

```bash
cd /opt/openmail && sudo git pull && sudo mail-server/install.sh openmail
```

No terminal (for example in a provisioning script)? The first run writes `mail-server/.env` and stops; fill it in and run it again.

## 3. OpenMail on your own computer (optional)

For development, or to run the dashboard locally against your server:

```bash
git clone https://github.com/imtamiliniyan/openmail
cd openmail
npm install
cp .env.example .env
```

Fill in `.env` (see the table above), save the mail server's admin password (the installer prints it once), and start it:

```bash
npm run secret stalwart-admin admin
npm start
```

Open http://127.0.0.1:8787. With no login set, OpenMail is open to anyone who can reach it, so it only listens on your own machine.

## 4. Your first brand and campaign

1. **Settings, Add domain:** a brand name and its domain. OpenMail creates the brand on the mail server and lists the DNS records it needs, each with a live check.
2. **DNS:** add the records at your DNS provider, or paste a Cloudflare token (Zone, DNS, Edit) in Settings once and let OpenMail add them.
3. **Mailboxes:** Settings, Add mailbox, for example hello@yourbrand.com. Read and answer its mail in Inbox, or add it to any mail app (IMAP 993 and SMTP 465 on your mail host).
4. **Contacts:** import a CSV in Audience, or have your app send contacts and events to Plunk's API (`POST https://<API_DOMAIN>/v1/track` with the brand's key).
5. **Campaigns:** New campaign, write it, send yourself a test, then send or schedule it.
6. **Automations:** New automation, pick what starts it, then build the flow on the canvas and turn it on when you're ready.

## Using it

### Secrets

Plunk keys, mailbox passwords, the admin password, the login and the Cloudflare token never go in `.env` and never reach the browser.

- **On a Mac** they live in Keychain (services `plunk-campaigns-key`, `stalwart-mailbox`, `stalwart-admin`, `cloudflare-dns`, `openmail-login`).
- **Anywhere else** (or with `OPENMAIL_SECRETS=file`) they live in `data/secrets.json`, readable only by its owner.
- `npm run secret <service> <account>` saves one, typed or piped in. An environment variable (`PLUNK_KEY_<BRAND>`, `STALWART_ADMIN_PASS`, `CLOUDFLARE_TOKEN`) wins over both.

OpenMail makes mailbox passwords and brand keys itself and saves them before using them, so nothing is lost if a step fails.

### Email styles

Emails are written as plain text: a blank line starts a paragraph, `[Text](https://link)` is a link, and a link at the end of a paragraph becomes a button. Each brand's look comes from `data/email-styles.json`, keyed by brand id; copy `email-styles.example.json` to start. A style sets the paragraph and link CSS, the button colours, the page around the text (`{{body}}` and `{{subject}}` mark where they go) and, optionally, a signature used when the last paragraph is exactly `signName`. The editor's HTML switch lets you hand-write any email instead.

### Contacts and footers

- **Audience, Import CSV:** a file with an `email` column, an optional `subscribed` column (yes or no), and any other columns saved on the contact for segments. Up to 5 MB; existing contacts are updated.
- **Settings, Footer** (on each brand): a few lines under every campaign and automation email, like the postal address marketing email needs in many countries. The mail server adds the unsubscribe link below it.

## AI agents (MCP)

`mcp.mjs` is an MCP server, so Claude, Cursor or any agent that supports MCP can work with OpenMail. It talks to a running OpenMail over its API and needs no extra packages.

Agents can list and read brands, segments, campaigns and automations, create and edit draft campaigns, and create automations (switched off). They read mail only in mailboxes you tick in **Settings, AI agents**, and never change settings. They can't send, schedule, send tests or turn an automation on: those stay in OpenMail, where you confirm them.

Claude Code:

```bash
claude mcp add openmail -- node /path/to/openmail/mcp.mjs
```

Claude Desktop, Cursor and others, in the app's MCP settings file:

```json
{ "mcpServers": { "openmail": { "command": "node", "args": ["/path/to/openmail/mcp.mjs"] } } }
```

For an OpenMail hosted behind a sign-in, also set `OPENMAIL_URL`, `OPENMAIL_USER` and `OPENMAIL_PASSWORD` in the server's `env`. **Settings, AI agents** shows the exact command for your setup.

## Sending well

- **Send from the brand's own domain**, with DKIM, SPF and DMARC in place. OpenMail's DNS checks show all three.
- **Only email people who asked.** Never import a bought or scraped list, and keep the `subscribed` column honest when you import.
- **Warm up a new domain.** Start with your most engaged contacts (a segment) and grow each send over a few weeks.
- **Watch complaints and bounces** in Analytics, under Deliverability (Overview flags them too). Keep complaints under 0.1% and bounces under 2%, or SES may pause your account.
- **Make leaving easy.** Every campaign and automation email gets an unsubscribe link from the mail server, under your footer.

## Repository

| Path | What's in it |
| --- | --- |
| `server.mjs` | The OpenMail server: serves the app and passes requests to Plunk, keeping keys out of the browser |
| `mcp.mjs` | The MCP server for AI agents |
| `lib/` | Server modules: inbox, domains and DNS, Cloudflare, sign-in, sender pictures, secrets |
| `src/` | The React app (Vite, TypeScript) |
| `public/` | The sign-in page and icon |
| `mail-server/` | The mail server stack (Plunk, Stalwart, Caddy) and `install.sh`, which sets up the server and OpenMail |
| `scripts/` | `deploy.sh`, which ships a local build to a server set up by hand |

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) first, whether you're a person or an AI agent ([AGENTS.md](AGENTS.md) has the short version). Security problems go through [SECURITY.md](SECURITY.md), never a public issue.

```bash
npm install
cp .env.example .env
npm start          # the API and app on 8787
npm run dev        # live editing on 5180, in a second terminal
```

Before a pull request, run `npm run build` and `npm run lint`.

## Licence

OpenMail's own code is MIT licensed (see [LICENSE](LICENSE)). That covers this repository only, not Plunk or Stalwart.

Plunk and Stalwart are AGPL v3 and run here unchanged from their official images (`ghcr.io/useplunk/plunk`, `stalwartlabs/stalwart`); their source is at github.com/useplunk/plunk and github.com/stalwartlabs/stalwart. OpenMail talks to them only over their APIs. `mail-server/docker-compose.yml` is based on Plunk's self-hosting compose file.
