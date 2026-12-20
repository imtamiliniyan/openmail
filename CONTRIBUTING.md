# Contributing to OpenMail

Thanks for helping. Bug reports, fixes, docs and small features are all welcome. AI agents working on this repo: this file is your guide too, and [AGENTS.md](AGENTS.md) sums it up.

## Before you start

- **Bugs:** open an issue with what you did, what you expected, what happened, and your setup (OS, Node version, where OpenMail runs). Leave out keys, passwords, email addresses and server IPs.
- **Features:** open an issue first so we can agree on the shape before you build it. Small fixes can go straight to a pull request.
- **Security problems:** don't open a public issue. See [SECURITY.md](SECURITY.md).

## Running it locally

You need a mail server set up as in [README.md](README.md) (steps 1 and 2), or access to one.

```bash
npm install
cp .env.example .env
npm start
```

In a second terminal, for live editing:

```bash
npm run dev
```

Then open http://localhost:5180. `npm start` serves the API on 8787, and the dev server forwards to it.

## Where things are

| Path | What it does |
| --- | --- |
| `server.mjs` | The OpenMail server: serves the app and passes requests to Plunk, keeping keys out of the browser |
| `mcp.mjs` | MCP server for AI agents: drafts campaigns and automations through OpenMail's API |
| `lib/inbox.mjs` | Mailboxes and the inbox, through Stalwart's JMAP API |
| `lib/domains.mjs` | Adding brands and domains, the DNS checks, and read-only queries on the mail server (automation numbers) |
| `lib/cloudflare.mjs` | One-click DNS records for domains on Cloudflare |
| `lib/auth.mjs` | Sign-in for hosted copies: login hashes, 30-day session cookies, `node lib/auth.mjs <user>` to set a password |
| `lib/avatars.mjs` | Sender profile pictures: Gravatar, then the company's own icon, fetched by the server and cached |
| `lib/secrets.mjs` | Where secrets live: Keychain on a Mac, `data/secrets.json` elsewhere |
| `src/` | The React app (Vite, TypeScript) |
| `src/insights.tsx` | The Activity and Analytics pages, plus the shared filter menu, search box and grid/list toggle |
| `src/automations.tsx` | The automation canvas: steps, Yes/No branches, per-step numbers, the step editor |
| `src/segments.tsx` | Segment editor: rules as rows, converted to and from Plunk's condition tree |
| `src/brandmail.mjs` | Plain text to branded email HTML |
| `public/` | The sign-in page and icon |
| `mail-server/` | The mail server stack (Plunk, Stalwart, Caddy) and `install.sh` |
| `scripts/deploy.sh` | Ships a build to a hosted OpenMail |
| `data/` | Not in git: brands, settings, secrets file, cached pictures |

## Ground rules

- **Secrets never reach the browser** and never go in `.env`, logs or error messages. Save them with `lib/secrets.mjs`.
- **Plunk and Stalwart stay unchanged.** OpenMail talks to them only over their APIs. Don't copy their code in: they are AGPL v3, and OpenMail is MIT.
- **Users never see "Plunk" or "Stalwart"** in the interface. Say what something does ("the mail server"), not what runs it.
- **Never touch a user's existing DNS records** (MX, SPF) without them asking. Add only what's missing.
- **Anything that emails real people** (sending, scheduling, turning an automation on) asks for a confirm first.
- **Keep it small.** No new dependency for what a few lines can do. Plain JavaScript on the server, no build step there.
- **Plain words in the interface.** Short sentences, no jargon, and no em dashes.

## Pull requests

1. Fork, then branch from `main`.
2. Keep each pull request to one change.
3. Before you open it, run:
   ```bash
   npm run build
   npm run lint
   ```
4. Describe what changed and how you checked it. Add a screenshot for anything visible, in both light and dark mode, and on a phone-width screen if it touches layout.
5. Changed `mail-server/install.sh`? Say how you tested it, for example on a throwaway server or a test Stalwart in Docker.

## Licence

By contributing, you agree that your work is released under the [MIT licence](LICENSE).
