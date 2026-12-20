# For AI agents

You're working on OpenMail: a React dashboard (`src/`) and a small Node server (`server.mjs`, `lib/`) on top of Plunk and Stalwart. [CONTRIBUTING.md](CONTRIBUTING.md) is the full guide; this is the short version.

## Commands

```bash
npm start        # server and built app on 127.0.0.1:8787 (needs .env and a mail server)
npm run dev      # Vite on 5180 for live editing, with npm start running
npm run build    # typecheck and build; run before you finish
npm run lint     # oxlint; leave no new warnings
```

There's no test suite. Check your change in the running app, in light and dark mode.

## Rules

- **No secrets or personal data** in code, commits, logs, error messages or screenshots. Secrets go through `lib/secrets.mjs`, never `.env` or the browser.
- **Plunk and Stalwart stay unchanged.** Talk to them over their APIs. Don't copy their code (AGPL v3; OpenMail is MIT).
- **New server routes** that write go on the allowlist in `server.mjs`, and agent writes on the narrower `AGENT_WRITES` list.
- **Never send email to real people** while testing, and never turn an automation on. Clean up any test object you create.
- **Plain words in the interface**, no "Plunk" or "Stalwart", and no em dashes anywhere.
- **Keep it small.** No new dependency for a few lines of code. Plain JavaScript on the server, no build step there.
