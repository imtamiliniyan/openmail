# Security

## Reporting a problem

Please don't open a public issue. Use **Report a vulnerability** on the repository's Security tab, which reaches the maintainer privately. Say what you found, how to reproduce it, and what someone could do with it. You'll get an answer, and a fix ships before anything is made public.

## What's built in

- **Keys stay on the server.** The browser never sees a Plunk key, mailbox password, admin password or Cloudflare token. `server.mjs` adds them when it passes a request on, and secrets live in Keychain or a `data/secrets.json` only its owner can read.
- **Writes are allowlisted.** Every route that changes something is on a list per method, and must come from OpenMail's own page (same origin, JSON body). Anything else gets 405 or 403.
- **Sign-in.** Passwords are hashed with scrypt. Sessions are signed cookies (HttpOnly, SameSite=Lax, Secure over HTTPS) that last 30 days. An address that gets the password wrong 8 times in 15 minutes is refused for 15 minutes. Signing out clears the session cookie, and a browser that remembers an old password prompt can't sign back in with it.
- **AI agents get less.** The MCP server can draft, but never send, schedule, send tests, turn an automation on or change settings. It reads only the mailboxes ticked in Settings.
- **Sender pictures can't reach inside your network.** The server refuses private and local addresses, doesn't follow redirects, and skips free-mail domains.
- **Remote images in mail stay off** until you ask for them, so opening an email doesn't tell the sender.
- **Mail server queries are read-only and scoped.** Automation numbers come from a fixed query on the mail server, run only after Plunk confirms the brand's key can see that automation.
- **Its own user on the server.** The installer runs OpenMail as an `openmail` user with no shell, whose only extra right is that one command inside Plunk's container. It listens on Docker's internal address, reachable only through Caddy.
- **Your DNS is safe.** OpenMail adds missing records and never changes an MX or SPF record you already have.

## Known gaps

- **One login per server**, with no roles and no two-factor sign-in. Anyone signed in can do everything the dashboard does.
- **The lockout lives in memory.** A restart clears it, and it counts addresses as the proxy in front reports them.
- **Only sign-in is rate limited.** Other API routes rely on being behind the login.
- **Signing everyone out** means deleting the session key (`openmail-session` in the secrets store) and restarting.
- **Plunk and Stalwart** have their own security; follow their releases and keep their images up to date.
