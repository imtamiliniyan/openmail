// Cloudflare: adds a domain's missing DNS records. The token lives in Keychain (cloudflare-dns / openmail).
// Only records marked missing are created: existing MX and SPF records are never touched.
import * as secrets from './secrets.mjs'
import { dnsStatus } from './domains.mjs'

const API = 'https://api.cloudflare.com/client/v4'
let token = null

const readToken = async () => process.env.CLOUDFLARE_TOKEN || await secrets.get('cloudflare-dns', 'openmail')

async function cf(path, init = {}, t = token) {
  const r = await fetch(API + path, { ...init, headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' } })
  const body = await r.json().catch(() => ({}))
  if (!body.success) throw Object.assign(new Error(body.errors?.[0]?.message || `Cloudflare said ${r.status}`), { code: body.errors?.[0]?.code })
  return body.result
}

async function zones(t = token) {
  return (await cf('/zones?per_page=50', {}, t)).map((z) => ({ id: z.id, name: z.name }))
}

export async function status() {
  if (token === null) token = await readToken()
  if (!token) return { connected: false }
  try { return { connected: true, zones: (await zones()).map((z) => z.name) } } catch (e) { return { connected: false, error: e.message } }
}

export async function saveToken(t) {
  t = String(t || '').trim()
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(t)) throw new Error('That doesn\u2019t look like a Cloudflare API token')
  let list
  try { list = await zones(t) } catch { throw new Error('Cloudflare didn\u2019t accept that token') }
  if (!list.length) throw new Error('That token can\u2019t see any domains. Give it Zone: DNS Edit on all zones.')
  await secrets.set('cloudflare-dns', 'openmail', t)
  token = t
  return { connected: true, zones: list.map((z) => z.name) }
}

export async function addRecords(project) {
  if (token === null) token = await readToken()
  if (!token) throw new Error('Connect Cloudflare first')
  const d = project.domain
  const zone = (await zones()).filter((z) => d === z.name || d.endsWith('.' + z.name)).sort((a, b) => b.name.length - a.name.length)[0]
  if (!zone) throw new Error(`${d} isn\u2019t in your Cloudflare account`)
  const { records } = await dnsStatus(project)
  const added = [], failed = []
  for (const r of records.filter((x) => x.status === 'missing')) {
    const body = { type: r.type, name: r.name, content: r.value, ttl: 1, ...(r.type === 'MX' ? { priority: r.priority } : {}), ...(r.type === 'CNAME' ? { proxied: false } : {}) }
    try { await cf(`/zones/${zone.id}/dns_records`, { method: 'POST', body: JSON.stringify(body) }); added.push(r.name) }
    catch (e) { e.code === 81057 || e.code === 81058 ? added.push(r.name) : failed.push(`${r.type} ${r.name}: ${e.message}`) }
  }
  return { added: added.length, failed, skipped: records.filter((x) => x.status === 'elsewhere' || x.status === 'change').length }
}
