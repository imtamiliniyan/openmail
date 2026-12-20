// Profile pictures for senders, fetched by the server so the browser never contacts third parties.
// Order: the person's Gravatar, then (for company domains) the site's own app icon or favicon.
// Results, misses included, are cached in data/avatars for a week.
import { createHash } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

const DIR = join(import.meta.dirname, '..', 'data', 'avatars')
const WEEK = 7 * 864e5
const MAX = 300_000
// Personal mail providers: their favicon is the provider's logo, not the person's.
const FREE = new Set('gmail.com googlemail.com outlook.com hotmail.com live.com msn.com icloud.com me.com mac.com yahoo.com ymail.com aol.com proton.me protonmail.com pm.me gmx.com gmx.de mail.com zoho.com yandex.com yandex.ru hey.com fastmail.com qq.com 163.com rediffmail.com web.de'.split(' '))

const privateIp = (ip) => /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip) || /^(::1?|f[cd]|fe80)/i.test(ip) || /^::ffff:(127|10|192\.168|169\.254)\./i.test(ip)

// Only public hosts: sender addresses are written by strangers, so never fetch inside the network.
async function publicHost(host) {
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) || isIP(host)) return false
  try { return (await lookup(host, { all: true })).every((a) => !privateIp(a.address)) } catch { return false }
}

async function image(url) {
  try {
    const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(4000), headers: { 'user-agent': 'OpenMail avatar fetch' } })
    const type = r.headers.get('content-type') || ''
    if (r.status !== 200 || !/^image\/(png|jpe?g|gif|webp|x-icon|vnd\.microsoft\.icon)/.test(type)) return null
    const body = Buffer.from(await r.arrayBuffer())
    return body.length > 100 && body.length < MAX ? { type: type.split(';')[0], body } : null
  } catch { return null }
}

async function find(email) {
  const md5 = createHash('md5').update(email).digest('hex')
  const g = await image(`https://www.gravatar.com/avatar/${md5}?s=96&d=404`)
  if (g) return g
  const domain = email.split('@')[1]
  if (FREE.has(domain)) return null
  // mail.example.com sends for example.com: try the address's domain, then its parent.
  const hosts = [domain, domain.split('.').slice(-2).join('.')].filter((h, i, a) => a.indexOf(h) === i)
  for (const h of hosts) {
    if (!(await publicHost(h))) continue
    for (const path of ['/apple-touch-icon.png', '/favicon.ico']) {
      const i = (await image(`https://${h}${path}`)) || (await image(`https://www.${h}${path}`))
      if (i) return i
    }
  }
  return null
}

const pending = new Map()

export async function get(raw) {
  const email = String(raw || '').trim().toLowerCase()
  if (!/^[^@\s]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) return null
  const key = createHash('sha256').update(email).digest('hex')
  const file = join(DIR, key)
  try {
    if (Date.now() - (await stat(file)).mtimeMs < WEEK) {
      const [type, b64] = (await readFile(file, 'utf8')).split('\n')
      return type ? { type, body: Buffer.from(b64, 'base64') } : null
    }
  } catch {}
  if (!pending.has(key)) {
    pending.set(key, find(email).then(async (i) => {
      await mkdir(DIR, { recursive: true })
      await writeFile(file, i ? `${i.type}\n${i.body.toString('base64')}` : '')
      return i
    }).finally(() => pending.delete(key)))
  }
  return pending.get(key)
}
