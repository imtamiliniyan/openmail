// Secrets (Plunk keys, mailbox passwords, the Stalwart admin password, the Cloudflare token).
// On a Mac they live in Keychain. Anywhere else, or with OPENMAIL_SECRETS=file, in data/secrets.json (mode 600).
// A value set as an environment variable always wins over both, so a server can pass secrets in its own way.
import { execFile } from 'node:child_process'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const KEYCHAIN = process.platform === 'darwin' && process.env.OPENMAIL_SECRETS !== 'file'
const DIR = join(import.meta.dirname, '..', 'data')
const FILE = join(DIR, 'secrets.json')

let file = null
const load = async () => (file ??= JSON.parse(await readFile(FILE, 'utf8').catch(() => '{}')))
const save = async () => { await mkdir(DIR, { recursive: true }); await writeFile(FILE, JSON.stringify(file, null, 2), { mode: 0o600 }) }

// `security -i` reads the command from stdin, so a secret never shows in the process list.
const security = (cmd) => new Promise((ok, fail) => {
  const p = execFile('security', ['-i'], (e, out, err) => (e || /error/i.test(err) ? fail(new Error('Keychain refused it')) : ok(out)))
  p.stdin.end(cmd + '\n')
})

export async function get(service, account) {
  if (!KEYCHAIN) return (await load())[service]?.[account] || ''
  return new Promise((ok) => execFile('security', ['find-generic-password', '-s', service, '-a', account, '-w'], (e, out) => ok(e ? '' : out.trim())))
}

export async function set(service, account, secret) {
  if (!KEYCHAIN) { ((await load())[service] ??= {})[account] = secret; return save() }
  await security(`add-generic-password -U -s ${service} -a ${account} -w ${secret}`)
}

export async function remove(service, account) {
  if (!KEYCHAIN) { delete (await load())[service]?.[account]; return save() }
  await security(`delete-generic-password -s ${service} -a ${account}`)
}

/** Every account saved under a service, e.g. all mailbox addresses. */
export async function accounts(service) {
  if (!KEYCHAIN) return Object.keys((await load())[service] || {})
  const dump = await new Promise((ok) => execFile('security', ['dump-keychain'], { maxBuffer: 1e8 }, (e, out) => ok(out || '')))
  return [...new Set(dump.split(/^keychain: /m)
    .filter((item) => item.includes(`"svce"<blob>="${service}"`))
    .map((item) => item.match(/"acct"<blob>="([^"]*)"/)?.[1]).filter(Boolean))].sort()
}

// npm run secret <service> <account>: saves one secret, typed or piped in (never put on the command line).
// e.g. npm run secret stalwart-admin admin
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [service, account] = process.argv.slice(2)
  if (!service || !account) { console.error('Usage: npm run secret <service> <account>'); process.exit(1) }
  if (process.stdin.isTTY) process.stderr.write(`Value for ${service} / ${account} (hidden), then Enter: `)
  if (process.stdin.isTTY) process.stdin.setRawMode(true)
  let v = ''
  for await (const chunk of process.stdin) {
    const s = chunk.toString()
    if (process.stdin.isTTY && /[\r\n\u0003]/.test(s)) { v += s.split(/[\r\n\u0003]/)[0]; if (s.includes('\u0003')) process.exit(1); break }
    v += s
  }
  if (process.stdin.isTTY) { process.stdin.setRawMode(false); process.stderr.write('\n') }
  v = v.trim()
  if (!v) { console.error('Nothing saved.'); process.exit(1) }
  await set(service, account, v)
  console.error(`Saved ${service} / ${account}.`)
  process.exit(0)
}
