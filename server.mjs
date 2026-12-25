// OpenMail server: serves the built app and forwards read requests to Plunk.
// Plunk keys stay here, never in the browser. One key per Plunk project.
import { createServer } from 'node:http'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import * as inbox from './lib/inbox.mjs'
import * as domains from './lib/domains.mjs'
import * as cloudflare from './lib/cloudflare.mjs'
import * as secrets from './lib/secrets.mjs'
import * as avatars from './lib/avatars.mjs'
import * as auth from './lib/auth.mjs'
import * as opens from './lib/opens.mjs'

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
// Settings made in the app: which mailboxes AI agents may read, and each brand's email footer. data/settings.json.
const SETTINGS = join(import.meta.dirname, 'data', 'settings.json')
let settings = { agentMailboxes: [], footers: {} }
try { settings = { ...settings, ...JSON.parse(await readFile(SETTINGS, 'utf8')) } } catch {}
const saveSettings = async () => { await mkdir(join(import.meta.dirname, 'data'), { recursive: true }); await writeFile(SETTINGS, JSON.stringify(settings, null, 2)) }
// Requests from OpenMail's MCP server (mcp.mjs) for an AI agent. Agents draft only, and read only mailboxes switched on for them.
const AUTH = await auth.enabled() // a login exists: everything needs signing in
const fromAgent = (req) => req.headers['x-openmail-client'] === 'mcp'
const AGENT_WRITES = { POST: /^(campaigns|workflows(\/[\w-]+\/steps)?|templates)$/, PUT: /^campaigns\/[\w-]+$/ }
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

// Our own public address, for the open tracker. Run on localhost, nobody outside could load it, so emails go out without one.
const siteOf = (req) => (req.headers.origin?.startsWith('https://') ? req.headers.origin : process.env.OPENMAIL_SITE)

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' }

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
}

const readBody = (req, limit = 1e6) => new Promise((ok, fail) => {
  let b = ''
  req.on('data', (c) => { b += c; if (b.length > limit) req.destroy() })
  req.on('end', () => ok(b)).on('error', fail)
})

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  // The open tracker in emails we sent. Public: the people we write to have no login. Always the same picture, whatever is asked.
  const seen = url.pathname.match(/^\/o\/([a-f0-9]{32})\.gif$/)
  if (seen) {
    res.writeHead(200, { 'content-type': 'image/gif', 'cache-control': 'no-store, private, max-age=0' })
    res.end(req.method === 'HEAD' ? undefined : opens.GIF)
    if (req.method === 'GET') opens.opened(seen[1], req.headers['user-agent']).then((n) => n && inbox.notify(n.address, n.subject, n.text)).catch((e) => console.error('Open tracker:', e.message))
    return
  }
  if (AUTH) {
    if (url.pathname === '/api/login' && req.method === 'POST') {
      if (!sameOrigin(req) || !req.headers['content-type']?.startsWith('application/json')) return send(res, 403, { error: 'forbidden' })
      let body = {}
      try { body = JSON.parse(await readBody(req, 4096)) } catch {}
      const [code, out, setCookie] = await auth.login(req, body)
      if (setCookie) res.setHeader('set-cookie', setCookie)
      return send(res, code, out)
    }
    if (url.pathname === '/api/logout' && req.method === 'POST') {
      if (!sameOrigin(req)) return send(res, 403, { error: 'forbidden' })
      res.setHeader('set-cookie', auth.logout(req))
      return send(res, 200, { ok: true })
    }
    const who = await auth.user(req)
    if (!who) {
      if (url.pathname === '/login') return send(res, 200, await readFile(join(DIST, 'login.html')), 'text/html')
      if (url.pathname === '/favicon.svg') return send(res, 200, await readFile(join(DIST, 'favicon.svg')), 'image/svg+xml')
      if (url.pathname.startsWith('/api/')) return send(res, 401, { error: 'Sign in first' })
      res.writeHead(302, { location: '/login' })
      return res.end()
    }
    if (url.pathname === '/login') { res.writeHead(302, { location: '/' }); return res.end() }
  }
  if (url.pathname === '/api/session') return send(res, 200, { signin: AUTH })
  if (url.pathname === '/api/projects') return send(res, 200, projects.map((p) => ({ ...p, mailboxes: inbox.mailboxesFor(p.domain), logo: brands[p.id], style: styles[p.id], footer: settings.footers[p.id] || '', agentMailboxes: inbox.mailboxesFor(p.domain).filter((m) => settings.agentMailboxes.includes(m)) })))
  // Everything below /api/settings changes OpenMail itself: never for agents.
  if (fromAgent(req) && url.pathname.startsWith('/api/settings')) return send(res, 403, { error: 'Agents can\'t change settings' })
  if (url.pathname === '/api/settings/footer') {
    if (req.method !== 'POST') return send(res, 405, { error: 'not allowed' })
    if (!sameOrigin(req) || !req.headers['content-type']?.startsWith('application/json')) return send(res, 403, { error: 'forbidden' })
    const { project, text } = JSON.parse((await readBody(req)) || '{}')
    if (!projects.some((p) => p.id === project)) return send(res, 404, { error: 'unknown project' })
    if (typeof text !== 'string' || text.length > 1000) return send(res, 400, { error: 'Keep the footer under 1000 characters' })
    if (text.trim()) settings.footers[project] = text.trim(); else delete settings.footers[project]
    await saveSettings()
    return send(res, 200, { ok: true })
  }
  if (url.pathname === '/api/settings/agent-access') {
    if (req.method !== 'POST') return send(res, 405, { error: 'not allowed' })
    if (!sameOrigin(req) || !req.headers['content-type']?.startsWith('application/json')) return send(res, 403, { error: 'forbidden' })
    const { address, allowed } = JSON.parse((await readBody(req)) || '{}')
    if (!projects.some((p) => inbox.mailboxesFor(p.domain).includes(address))) return send(res, 404, { error: 'unknown mailbox' })
    settings.agentMailboxes = settings.agentMailboxes.filter((m) => m !== address).concat(allowed ? [address] : [])
    await saveSettings()
    return send(res, 200, { ok: true })
  }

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
  // Where the MCP server for AI agents lives, for the setup steps in Settings.
  if (url.pathname === '/api/avatar') {
    const img = await avatars.get(url.searchParams.get('email'))
    if (!img) { res.writeHead(404, { 'cache-control': 'private, max-age=86400' }); return res.end() }
    res.writeHead(200, { 'content-type': img.type, 'cache-control': 'private, max-age=604800', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" })
    return res.end(img.body)
  }
  if (url.pathname === '/api/settings/mcp') return send(res, 200, { path: join(import.meta.dirname, 'mcp.mjs') })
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
  // /api/inbox/:project/:address/compose (new email) or /draft (keep it for later), /api/inbox/:project/:address/:id[/thread|/answered|/flags|/move|/reply], /api/inbox/:project/:address/blob/:blobId?name=&type=
  const ib = url.pathname.match(/^\/api\/inbox\/([a-z0-9-]+)(?:\/(folders)|\/([^/]+@[^/]+)\/(?:blob\/([A-Za-z0-9_-]+)|([A-Za-z0-9_-]+)(?:\/(thread|answered|flags|move|reply))?))?$/)
  if (ib) {
    const [, pid, foldersPath, address, blobId, id, action] = ib
    const project = projects.find((p) => p.id === pid)
    if (!project) return send(res, 404, { error: 'unknown project' })
    if (address && !inbox.mailboxesFor(project.domain).includes(address)) return send(res, 404, { error: 'unknown mailbox' })
    const agent = fromAgent(req)
    if (agent && (req.method !== 'GET' || blobId)) return send(res, 403, { error: 'Agents can only read mail' })
    if (agent && address && !settings.agentMailboxes.includes(address)) return send(res, 403, { error: `${address} is private: switch it on for AI agents in OpenMail Settings first` })
    // Writes only from our own page: blocks other sites posting to localhost.
    if (req.method !== 'GET' && (!sameOrigin(req) || !req.headers['content-type']?.startsWith('application/json')))
      return send(res, 403, { error: 'forbidden' })
    try {
      if (req.method === 'GET') {
        if (foldersPath) return send(res, 200, (await inbox.folders(project.domain)).filter((c) => !agent || settings.agentMailboxes.includes(c.address)))
        if (!address) return send(res, 200, (await inbox.list(project.domain, url.searchParams.get('folder') || 'inbox')).filter((i) => !agent || settings.agentMailboxes.includes(i.mailbox)))
        if (blobId) {
          const name = url.searchParams.get('name') || 'attachment'
          const r = await inbox.download(address, blobId, name, url.searchParams.get('type'))
          if (!r.ok) return send(res, r.status, { error: 'Download failed' })
          // A download, so a file can't run as a page here. Only plain raster images show inline (pictures inside an email).
          const pic = url.searchParams.get('inline') === '1' && /^image\/(png|jpe?g|gif|webp)$/.test(url.searchParams.get('type') || '')
          res.writeHead(200, { 'content-type': pic ? url.searchParams.get('type') : 'application/octet-stream', 'content-disposition': `${pic ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'", 'cache-control': 'private, max-age=86400' })
          return res.end(Buffer.from(await r.arrayBuffer()))
        }
        if (!action) return send(res, 200, await inbox.read(address, id))
        if (action === 'thread') return send(res, 200, await inbox.thread(address, id))
        if (action === 'answered') return send(res, 200, await domains.answered(project, address, await inbox.outsideRefs(address, id)))
      }
      if (req.method === 'POST' && (id === 'compose' || id === 'draft') && !action) {
        const body = JSON.parse((await readBody(req, 30e6)) || '{}')
        const files = Array.isArray(body.files) ? body.files : []
        const subject = String(body.subject || '').replace(/\s+/g, ' ').trim()
        const text = String(body.text || '')
        const name = SIGNER ? `${SIGNER} from ${project.name}` : project.name
        const draft = body.draft?.id ? { address: String(body.draft.address), id: String(body.draft.id) } : undefined
        if (draft && !inbox.mailboxesFor(project.domain).includes(draft.address)) return send(res, 404, { error: 'unknown mailbox' })
        if (id === 'draft') return send(res, 200, await inbox.saveDraft(address, { to: inbox.recipients(body.to, true), subject, text }, name, files, draft))
        let to
        try { to = inbox.recipients(body.to) } catch (e) { return send(res, 400, { error: e.message }) }
        if (!to.length) return send(res, 400, { error: 'Add who it goes to' })
        if (to.length > 10) return send(res, 400, { error: 'Up to 10 people. For more, use a campaign' })
        if (!subject) return send(res, 400, { error: 'Add a subject' })
        if (!text.trim() && !files.length) return send(res, 400, { error: 'Write a message first' })
        return send(res, 200, await inbox.compose(address, { to, subject, text }, name, files, { site: siteOf(req), draft }))
      }
      if (req.method === 'POST' && action) {
        const body = JSON.parse((await readBody(req, action === 'reply' ? 30e6 : 1e6)) || '{}')
        if (action === 'flags') { await inbox.setFlags(address, id, body); return send(res, 200, { ok: true }) }
        if (action === 'move') { await inbox.move(address, id, body.folder); return send(res, 200, { ok: true }) }
        if (action === 'reply') {
          const files = Array.isArray(body.files) ? body.files : []
          if (!body.text?.trim() && !files.length) return send(res, 400, { error: 'Write a reply first' })
          return send(res, 200, await inbox.reply(address, id, body.text || '', SIGNER ? `${SIGNER} from ${project.name}` : project.name, files, siteOf(req)))
        }
      }
      return send(res, 405, { error: 'not allowed' })
    } catch (e) {
      return send(res, 502, { error: e.message })
    }
  }

  const m = url.pathname.match(/^\/api\/([a-z0-9-]+)\/(.+)$/)
  if (m) {
    // Reads pass through. Writes only for campaigns, automations (workflows and their steps), their email templates, segments and contacts.
    const write = req.method !== 'GET'
    if (write) {
      const allowed = {
        POST: /^(campaigns(\/[\w-]+\/(test|send|cancel|duplicate))?|workflows(\/[\w-]+\/(steps|transitions(\/[\w-]+\/insert-step)?))?|templates|segments|contacts(\/import)?)$/,
        PUT: /^campaigns\/[\w-]+$/,
        PATCH: /^(workflows\/[\w-]+(\/steps\/[\w-]+)?|templates\/[\w-]+|segments\/[\w-]+)$/,
        DELETE: /^((campaigns|workflows|templates|segments|contacts)\/[\w-]+|workflows\/[\w-]+\/(steps|transitions)\/[\w-]+)$/,
      }
      const ok = (fromAgent(req) ? AGENT_WRITES : allowed)[req.method]?.test(m[2])
      if (!ok) return send(res, 405, { error: 'not allowed' })
      if (!sameOrigin(req) || !req.headers['content-type']?.startsWith(m[2] === 'contacts/import' ? 'text/csv' : 'application/json'))
        return send(res, 403, { error: 'forbidden' })
    }
    const key = projects.some((p) => p.id === m[1]) && process.env[`PLUNK_KEY_${m[1].toUpperCase()}`]
    if (!key) return send(res, 404, { error: 'unknown project' })
    // Contact import: the page sends the CSV as text, Plunk wants it as a file upload. It parses it and imports in the background.
    if (m[2] === 'contacts/import' && req.method === 'POST') {
      const form = new FormData()
      form.append('file', new Blob([await readBody(req, 5e6)], { type: 'text/csv' }), 'contacts.csv')
      try {
        const r = await fetch(`${PLUNK}/contacts/import`, { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: form })
        return send(res, r.status, await r.text())
      } catch { return send(res, 502, { error: 'Plunk did not answer' }) }
    }
    // Per-step numbers for the automation canvas. Plunk's API doesn't give them, so they're read from its database,
    // after Plunk confirms this brand's key can see the automation.
    const stats = !write && m[2].match(/^workflows\/([\w-]+)\/stats$/)
    if (stats) {
      try {
        const own = await fetch(`${PLUNK}/workflows/${stats[1]}`, { headers: { authorization: `Bearer ${key}` } })
        if (!own.ok) return send(res, own.status, { error: 'unknown automation' })
        return send(res, 200, await domains.plunkAdmin({ action: 'flowStats', workflowId: stats[1] }))
      } catch (e) { return send(res, 502, { error: e.message }) }
    }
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
