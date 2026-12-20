// Sign-in for OpenMail when it runs online. Off until a login exists, so a copy on your own Mac stays open.
// Set or change a login:  node auth.mjs <username>   (then type the password and press Enter)
// Passwords are kept as scrypt hashes in the secrets store; sessions are signed cookies that last 30 days.
import { scrypt, randomBytes, timingSafeEqual, createHmac } from 'node:crypto'
import { promisify } from 'node:util'
import * as secrets from './secrets.mjs'

const hash = promisify(scrypt)
const DAYS = 30
const COOKIE = 'om_session'
let key = null

export async function enabled() {
  return (await secrets.accounts('openmail-login')).length > 0
}

async function sessionKey() {
  if (key) return key
  key = await secrets.get('openmail-session', 'key')
  if (!key) { key = randomBytes(32).toString('hex'); await secrets.set('openmail-session', 'key', key) }
  return key
}

async function verify(user, password) {
  const stored = user && (await secrets.get('openmail-login', user))
  const [salt, want] = (stored || 'x:00').split(':')
  const got = await hash(String(password || ''), salt, 32) // hash even for unknown users, so timing gives nothing away
  return !!stored && timingSafeEqual(got, Buffer.from(want, 'hex'))
}

// ponytail: failed tries are counted in memory per IP, so a restart resets them; fine for one small server.
const fails = new Map()
const ip = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim()
const blocked = (req) => { const f = fails.get(ip(req)); return !!f && f.n >= 8 && Date.now() - f.t < 15 * 60e3 }
const failed = (req) => { const f = fails.get(ip(req)); fails.set(ip(req), { n: f && Date.now() - f.t < 15 * 60e3 ? f.n + 1 : 1, t: Date.now() }) }

const sign = async (v) => createHmac('sha256', await sessionKey()).update(v).digest('base64url')
const secure = (req) => req.headers['x-forwarded-proto'] === 'https' || !!req.socket.encrypted
const cookie = (req, value, age) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure(req) ? '; Secure' : ''}`

// The signed-in user for this request, from the session cookie, or from Basic auth sent by mcp.mjs.
// Browsers remember Basic logins and resend them, which would undo Sign out, so they only count with the agent header.
export async function user(req) {
  const c = (req.headers.cookie || '').split(/;\s*/).find((x) => x.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
  if (c) {
    const [u, exp, sig] = c.split('.')
    const want = await sign(`${u}.${exp}`)
    if (sig && sig.length === want.length && timingSafeEqual(Buffer.from(sig), Buffer.from(want)) && +exp > Date.now()) return Buffer.from(u, 'base64url').toString()
  }
  const basic = req.headers.authorization?.match(/^Basic (.+)$/)?.[1]
  if (basic && req.headers['x-openmail-client'] === 'mcp' && !blocked(req)) {
    const [u, ...p] = Buffer.from(basic, 'base64').toString().split(':')
    if (await verify(u, p.join(':'))) return u
    failed(req)
  }
  return null
}

// POST /api/login {user, password}: returns [status, body, set-cookie header or undefined].
export async function login(req, body) {
  if (blocked(req)) return [429, { error: 'Too many tries. Wait 15 minutes and try again.' }]
  const { user: u, password } = body
  if (!(await verify(String(u || '').trim(), password))) { failed(req); return [401, { error: 'That username and password don\'t match.' }] }
  fails.delete(ip(req))
  const exp = Date.now() + DAYS * 864e5
  const v = `${Buffer.from(String(u).trim()).toString('base64url')}.${exp}`
  return [200, { ok: true }, cookie(req, `${v}.${await sign(v)}`, DAYS * 86400)]
}

export const logout = (req) => cookie(req, '', 0)

// CLI: node auth.mjs <username>
if (process.argv[1] === import.meta.filename) {
  const u = process.argv[2]
  if (!u || !/^[\w.@-]{2,64}$/.test(u)) { console.error('Usage: node auth.mjs <username>, then type the password'); process.exit(1) }
  process.stdout.write(process.stdin.isTTY ? `New password for ${u}: ` : '')
  let pw = ''
  for await (const c of process.stdin) { pw += c; if (pw.includes('\n')) break }
  pw = pw.split('\n')[0]
  if (pw.length < 10) { console.error('\nUse at least 10 characters.'); process.exit(1) }
  const salt = randomBytes(16).toString('hex')
  await secrets.set('openmail-login', u, `${salt}:${(await hash(pw, salt, 32)).toString('hex')}`)
  console.log(`\nLogin saved for ${u}. Restart OpenMail to use it.`)
  process.exit(0)
}
