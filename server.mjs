// OpenMail server: serves the built app and forwards read requests to Plunk.
// Plunk keys stay here, never in the browser. One key per Plunk project.
import { createServer } from 'node:http'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import * as inbox from './inbox.mjs'
import * as domains from './domains.mjs'
import * as cloudflare from './cloudflare.mjs'
import * as secrets from './secrets.mjs'

// Settings come from .env (see .env.example), which start.sh loads.
for (const v of ['PLUNK_API', 'MAIL_HOST']) if (!process.env[v]) { console.error(`OpenMail: set ${v} in .env (see .env.example)`); process.exit(1) }
const PLUNK = process.env.PLUNK_API
const SIGNER = process.env.OPENMAIL_SIGNER // replies go out as "<signer> from <brand>", or just the brand
const PORT = Number(process.env.PORT || 8787)
// Only ever a local or private address: OpenMail has no login of its own, so put a password in front of it (README).
const HOST = process.env.HOST || '127.0.0.1'
const DIST = join(import.meta.dirname, 'dist')

// Brand logos chosen in Settings, kept in data/brands.json as small images ({ projectId: dataUrl }).
const BRANDS = join(import.meta.dirname, 'data', 'brands.json')
let brands = {}
try { brands = JSON.parse(await readFile(BRANDS, 'utf8')) } catch {}
// Each brand's email look (see email-styles.example.json), read once at start.
let styles = {}
try { styles = JSON.parse(await readFile(join(import.meta.dirname, 'data', 'email-styles.json'), 'utf8')) } catch {}
const saveBrands = async () => { await mkdir(join(import.meta.dirname, 'data'), { recursive: true }); await writeFile(BRANDS, JSON.stringify(brands)) }
const LOGO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/

// Brands from OPENMAIL_PROJECTS="id:Name:domain,..." (optional), keys from PLUNK_KEY_<ID> or the secret store.
// Brands added in Settings are kept in data/projects.json.
const projects = []
for (const s of (process.env.OPENMAIL_PROJECTS || '').split(',').filter(Boolean)) {
  const [id, name, domain] = s.split(':')
  const env = `PLUNK_KEY_${id.toUpperCase()}`
  process.env[env] ||= await secrets.get('plunk-campaigns-key', id)
  if (process.env[env]) projects.push({ id, name, domain })
}
await inbox.loadSaved()
await domains.loadSaved(projects) // brands added in Settings

// Writes are accepted only from OpenMail's own page: same host, over http locally or https behind a proxy.
const sameOrigin = (req) => [`http://${req.headers.host}`, `https://${req.headers.host}`].includes(req.headers.origin)

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' }

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
}

const readBody = (req) => new Promise((ok, fail) => {
  let b = ''
  req.on('data', (c) => { b += c; if (b.length > 1e6) req.destroy() })
  req.on('end', () => ok(b)).on('error', fail)
})

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/api/projects') return send(res, 200, projects.map((p) => ({ ...p, mailboxes: inbox.mailboxesFor(p.domain), logo: brands[p.id], style: styles[p.id] })))

  // Settings: set or clear a brand's logo. The page resizes it first, so it arrives small.
  if (url.pathname === '/api/settings/logo') {
    if (req.method !== 'POST') return send(res, 405, { error: 'not allowed' })
    if (!sameOrigin(req) || !req.headers['content-type']?.startsWith('application/json'))
      return send(res, 403, { error: 'forbidden' })
    try {
      const body = JSON.parse((await readBody(req)) || '{}')
      if (!projects.some((p) => p.id === body.project)) return send(res, 400, { error: 'Unknown brand' })
      if (body.image === null) delete brands[body.project]
      else if (typeof body.image === 'string' && body.image.length < 300_000 && LOGO.test(body.image)) brands[body.project] = body.image
      else return send(res, 400, { error: 'Use a PNG, JPEG or WebP image' })
      await saveBrands()
      return send(res, 200, { ok: true })
    } catch (e) {
      return send(res, 500, { error: e.message })
    }
  }

  // Settings: add a brand and its domain, and check a domain's DNS.
  if (url.pathname === '/api/settings/domains') {
    if (req.method !== 'POST') return send(res, 405, { error: 'not allowed' })
    if (!sameOrigin(req) || !req.headers['content-type']?.startsWith('application/json'))
      return send(res, 403, { error: 'forbidden' })
    try {
      return send(res, 200, await domains.addBrand(projects, JSON.parse((await readBody(req)) || '{}')))
    } catch (e) {
      return send(res, 400, { error: e.message })
    }
  }
  // Settings: Cloudflare token, and adding a domain's missing records with it.
  if (url.pathname === '/api/settings/cloudflare' && req.method === 'GET') return send(res, 200, await cloudflare.status())
  const cfPath = url.pathname.match(/^\/api\/settings\/(cloudflare|dns\/([a-z0-9-]+)\/apply)$/)
  if (cfPath && req.method === 'POST') {
    if (!sameOrigin(req) || !req.headers['content-type']?.startsWith('application/json'))
      return send(res, 403, { error: 'forbidden' })
    try {
      if (!cfPath[2]) return send(res, 200, await cloudflare.saveToken(JSON.parse((await readBody(req)) || '{}').token))
      const project = projects.find((p) => p.id === cfPath[2])
      if (!project) return send(res, 404, { error: 'unknown project' })
      return send(res, 200, await cloudflare.addRecords(project))
    } catch (e) {
      return send(res, 400, { error: e.message })
    }
  }
  const dnsPath = url.pathname.match(/^\/api\/settings\/dns\/([a-z0-9-]+)$/)
  if (dnsPath && req.method === 'GET') {
    const project = projects.find((p) => p.id === dnsPath[1])
    if (!project) return send(res, 404, { error: 'unknown project' })
    try { return send(res, 200, await domains.dnsStatus(project)) } catch (e) { return send(res, 502, { error: e.message }) }
  }

  // Settings: add a mailbox to a project's domain.
  if (url.pathname === '/api/settings/mailboxes') {
    if (req.method !== 'POST') return send(res, 405, { error: 'not allowed' })
    if (!sameOrigin(req) || !req.headers['content-type']?.startsWith('application/json'))
      return send(res, 403, { error: 'forbidden' })
    try {
      const body = JSON.parse((await readBody(req)) || '{}')
      const project = projects.find((p) => p.id === body.project)
      if (!project) return send(res, 400, { error: 'Pick a domain' })
      const name = String(body.name || '').trim().toLowerCase()
      if (!/^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/.test(name) || name.includes('..'))
        return send(res, 400, { error: 'Use letters, numbers, dots, dashes or underscores' })
      return send(res, 200, await inbox.createMailbox(name, project.domain))
    } catch (e) {
      return send(res, 502, { error: e.message })
    }
  }

  // Inbox: /api/inbox/:project[?folder=], /api/inbox/:project/folders,
  // /api/inbox/:project/:address/:id[/flags|/move|/reply], /api/inbox/:project/:address/blob/:blobId?name=&type=
  const ib = url.pathname.match(/^\/api\/inbox\/([a-z0-9-]+)(?:\/(folders)|\/([^/]+@[^/]+)\/(?:blob\/([A-Za-z0-9_-]+)|([A-Za-z0-9_-]+)(?:\/(flags|move|reply))?))?$/)
  if (ib) {
    const [, pid, foldersPath, address, blobId, id, action] = ib
    const project = projects.find((p) => p.id === pid)
    if (!project) return send(res, 404, { error: 'unknown project' })
    if (address && !inbox.mailboxesFor(project.domain).includes(address)) return send(res, 404, { error: 'unknown mailbox' })
    // Writes only from our own page: blocks other sites posting to localhost.
    if (req.method !== 'GET' && (!sameOrigin(req) || !req.headers['content-type']?.startsWith('application/json')))
      return send(res, 403, { error: 'forbidden' })
    try {
      if (req.method === 'GET') {
        if (foldersPath) return send(res, 200, await inbox.folders(project.domain))
        if (!address) return send(res, 200, await inbox.list(project.domain, url.searchParams.get('folder') || 'inbox'))
        if (blobId) {
          const name = url.searchParams.get('name') || 'attachment'
          const r = await inbox.download(address, blobId, name, url.searchParams.get('type'))
          if (!r.ok) return send(res, r.status, { error: 'Download failed' })
          // Always a download, never shown inline, so a file can't run as a page here.
          res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, 'x-content-type-options': 'nosniff' })
          return res.end(Buffer.from(await r.arrayBuffer()))
        }
        if (!action) return send(res, 200, await inbox.read(address, id))
      }
      if (req.method === 'POST' && action) {
        const body = JSON.parse((await readBody(req)) || '{}')
        if (action === 'flags') { await inbox.setFlags(address, id, body); return send(res, 200, { ok: true }) }
        if (action === 'move') { await inbox.move(address, id, body.folder); return send(res, 200, { ok: true }) }
        if (action === 'reply') {
          if (!body.text?.trim()) return send(res, 400, { error: 'Write a reply first' })
          return send(res, 200, await inbox.reply(address, id, body.text, SIGNER ? `${SIGNER} from ${project.name}` : project.name))
        }
      }
      return send(res, 405, { error: 'not allowed' })
    } catch (e) {
      return send(res, 502, { error: e.message })
    }
  }

  const m = url.pathname.match(/^\/api\/([a-z0-9-]+)\/(.+)$/)
  if (m) {
    // Reads pass through. Writes only for campaigns, automations (workflows and their steps) and their email templates.
    const write = req.method !== 'GET'
    if (write) {
      const allowed = {
        POST: /^(campaigns(\/[\w-]+\/(test|send|cancel|duplicate))?|workflows(\/[\w-]+\/steps)?|templates)$/,
        PUT: /^campaigns\/[\w-]+$/,
        PATCH: /^(workflows\/[\w-]+(\/steps\/[\w-]+)?|templates\/[\w-]+)$/,
        DELETE: /^(campaigns|workflows|templates)\/[\w-]+$/,
      }
      const ok = allowed[req.method]?.test(m[2])
      if (!ok) return send(res, 405, { error: 'not allowed' })
      if (!sameOrigin(req) || !req.headers['content-type']?.startsWith('application/json'))
        return send(res, 403, { error: 'forbidden' })
    }
    const key = projects.some((p) => p.id === m[1]) && process.env[`PLUNK_KEY_${m[1].toUpperCase()}`]
    if (!key) return send(res, 404, { error: 'unknown project' })
    // Plunk's campaign test only reaches its own logins, so a test goes out as a one-off email to any address.
    const test = write && m[2].match(/^campaigns\/([\w-]+)\/test$/)
    if (test) {
      try {
        const { email } = JSON.parse((await readBody(req)) || '{}')
        const auth = { authorization: `Bearer ${key}`, 'content-type': 'application/json' }
        const c = await (await fetch(`${PLUNK}/campaigns/${test[1]}`, { headers: auth })).json()
        const camp = c.data || c
        const r = await fetch(`${PLUNK}/v1/send`, { method: 'POST', headers: auth, body: JSON.stringify({
          to: email, subject: `[Test] ${camp.subject}`, body: camp.body, from: { name: camp.fromName || undefined, email: camp.from } }) })
        return send(res, r.status, await r.text())
      } catch (e) {
        return send(res, 502, { error: e.message })
      }
    }
    try {
      const r = await fetch(`${PLUNK}/${m[2]}${url.search}`, write
        ? { method: req.method, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: req.method === 'DELETE' ? undefined : (await readBody(req)) || '{}' }
        : { headers: { authorization: `Bearer ${key}` } })
      return send(res, r.status, await r.text())
    } catch {
      return send(res, 502, { error: 'Plunk did not answer' })
    }
  }

  // Static files, falling back to index.html for app routes.
  const file = normalize(join(DIST, url.pathname))
  if (!file.startsWith(DIST)) return send(res, 400, 'bad path', 'text/plain')
  try {
    return send(res, 200, await readFile(file), types[extname(file)] || 'application/octet-stream')
  } catch {
    try { return send(res, 200, await readFile(join(DIST, 'index.html')), 'text/html') }
    catch { return send(res, 404, 'run npm run build first', 'text/plain') }
  }
}).listen(PORT, HOST, () => console.log(`openmail on http://${HOST}:${PORT} (${projects.map((p) => p.name).join(', ')})`))
