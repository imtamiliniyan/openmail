// Domains: adding a brand's domain (Plunk for sending, Stalwart for mailboxes) and checking its DNS.
// Plunk's HTTP API can't make projects or keys without a dashboard login and a second-factor check, so OpenMail
// runs Plunk's own code inside its container on the mail server, over the SSH connection it already uses.
// Nobody using OpenMail ever opens Plunk.
import { execFile } from 'node:child_process'
import { Resolver } from 'node:dns/promises'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { admin } from './inbox.mjs'
import * as secrets from './secrets.mjs'

const PLUNK = process.env.PLUNK_API
const MX_HOST = process.env.MAIL_HOST
const SES_REGION = process.env.SES_REGION || 'us-east-1'
const SAVED = join(import.meta.dirname, '..', 'data', 'projects.json')
const keyEnv = (id) => `PLUNK_KEY_${id.toUpperCase()}`
// OpenMail on another machine reaches the mail server over SSH; on the mail server itself it runs docker directly.
const SSH_HOST = process.env.MAIL_SSH_HOST
const SSH_KEY = process.env.MAIL_SSH_KEY

// Runs inside the plunk container. ARGS is prepended as JSON, so nothing reaches a shell.
const PLUNK_SCRIPT = `
// docker exec doesn't inherit Plunk's settings; copy them from Plunk's own process.
for (const kv of (await import('node:fs')).readFileSync('/proc/1/environ', 'utf8').split('\\0')) {
  const i = kv.indexOf('=')
  if (i > 0 && !process.env[kv.slice(0, i)]) process.env[kv.slice(0, i)] = kv.slice(i + 1)
}
const { prisma } = await import('/app/apps/api/dist/database/prisma.js')
const { ApiKeyService } = await import('/app/apps/api/dist/services/ApiKeyService.js')
const { generatePublicKey } = await import('@plunk/shared/api-keys')
let out
try {
  if (ARGS.action === 'create') {
    // The new project gets the same owner as a project OpenMail already uses.
    // With no brand yet, the owner is the one account on this Plunk server (sign-ups are closed after it).
    const ref = ARGS.ownerOf && await prisma.project.findUnique({ where: { id: ARGS.ownerOf }, select: { members: { where: { role: 'OWNER' }, select: { userId: true } } } })
    const users = ref ? [] : await prisma.user.findMany({ take: 2, select: { id: true, email: true } })
    if (!ref && users.length !== 1) throw new Error(users.length ? 'The mail server has more than one account, so add your first brand in its dashboard' : 'Sign up on the mail server dashboard first')
    const owner = ref ? await prisma.user.findUnique({ where: { id: ref.members[0]?.userId }, select: { id: true, email: true } }) : users[0]
    if (!owner) throw new Error('Could not find the Plunk owner')
    const project = await prisma.project.create({ data: { name: ARGS.name, public: generatePublicKey(), members: { create: { userId: owner.id, role: 'OWNER' } } } })
    const key = await ApiKeyService.create(project.id, owner, { name: 'OpenMail', fullAccess: true })
    out = { projectId: project.id, key: key.key }
  } else if (ARGS.action === 'delete') {
    const p = await prisma.project.findUnique({ where: { id: ARGS.projectId }, select: { name: true, domains: { select: { id: true } } } })
    if (!p || p.name !== ARGS.name || p.domains.length) throw new Error('Refusing to delete that project')
    await prisma.apiKey.deleteMany({ where: { projectId: ARGS.projectId } })
    await prisma.project.delete({ where: { id: ARGS.projectId } })
    out = { deleted: true }
  } else if (ARGS.action === 'flowStats') {
    // Read-only: how many people reached each step, which way conditions went, and opens and clicks per email step.
    const q = (sql) => prisma.$queryRawUnsafe(sql, ARGS.workflowId)
    const [steps, emails] = await Promise.all([
      q('SELECT se."stepId" AS id, count(*)::int AS entered, count(*) FILTER (WHERE se.output->>\\'branch\\' = \\'yes\\')::int AS yes, count(*) FILTER (WHERE se.output->>\\'branch\\' = \\'no\\')::int AS no FROM workflow_step_executions se JOIN workflow_steps s ON s.id = se."stepId" WHERE s."workflowId" = $1 GROUP BY 1'),
      q('SELECT se."stepId" AS id, count(*)::int AS sent, count(e."openedAt")::int AS opened, count(e."clickedAt")::int AS clicked FROM emails e JOIN workflow_step_executions se ON se.id = e."workflowStepExecutionId" JOIN workflow_steps s ON s.id = se."stepId" WHERE s."workflowId" = $1 GROUP BY 1'),
    ])
    out = { steps, emails }
  } else if (ARGS.action === 'sentEmails') {
    // Read-only: the campaign, automation and app emails behind these message ids.
    const emails = await prisma.$queryRawUnsafe('SELECT e.id, e.subject, e."from", e."fromName", e."toName", ct.email AS "to", e."sourceType"::text AS type, coalesce(c.name, w.name) AS name, coalesce(e."sentAt", e."createdAt") AS at FROM emails e JOIN contacts ct ON ct.id = e."contactId" LEFT JOIN campaigns c ON c.id = e."campaignId" LEFT JOIN workflow_executions x ON x.id = e."workflowExecutionId" LEFT JOIN workflows w ON w.id = x."workflowId" WHERE e."messageId" = ANY($1::text[])', ARGS.messageIds)
    out = { emails }
  }
} catch (e) { out = { error: e.message } }
process.stdout.write(JSON.stringify(out))
await prisma.$disconnect().catch(() => {})
process.exit(0)
`

export function plunkAdmin(args) {
  return new Promise((ok, fail) => {
    const cmd = 'sudo docker exec -i -w /app/apps/api plunk node --input-type=module'
    const [bin, argv] = SSH_HOST
      ? ['ssh', [...(SSH_KEY ? ['-i', SSH_KEY] : []), '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', SSH_HOST, cmd]]
      : ['sh', ['-c', cmd]]
    const p = execFile(bin, argv, { timeout: 60_000, maxBuffer: 1e6 }, (e, stdout, stderr) => {
      let out
      try { out = JSON.parse(stdout.slice(stdout.indexOf('{'))) } catch { console.error('plunk admin:', String(stderr).slice(-800)); return fail(new Error(e ? 'Couldn\u2019t reach the mail server' : 'Plunk gave an unexpected answer')) }
      out.error ? fail(new Error(out.error)) : ok(out)
    })
    p.stdin.end(`const ARGS = ${JSON.stringify(args)}\n${PLUNK_SCRIPT}`)
  })
}

// The campaign, automation and app emails a conversation answers, with what they said. Plunk's API has no lookup by
// message id, so its database finds them, then the brand's own key fetches each body: another brand's email never gets through.
export async function answered(project, address, refs) {
  if (!refs.length) return []
  const { emails } = await plunkAdmin({ action: 'sentEmails', messageIds: refs })
  const found = await Promise.all(emails.map(async (e) => {
    const r = await plunk(process.env[keyEnv(project.id)], `activity/emails/${e.id}`).catch(() => null)
    return r && {
      id: `sent-${e.id}`, mailbox: address, subject: e.subject, preview: e.subject, receivedAt: e.at, mine: true, via: { type: e.type, name: e.name },
      from: { name: e.fromName, email: e.from }, to: [{ name: e.toName, email: e.to }], cc: [], text: '', html: r.body || '<p>This email is no longer kept.</p>', attachments: [],
    }
  }))
  return found.filter(Boolean)
}

export const DOMAIN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/


// Brands added in Settings live in data/projects.json; their Plunk keys stay in Keychain.
export async function loadSaved(projects) {
  let saved = []
  try { saved = JSON.parse(await readFile(SAVED, 'utf8')) } catch {}
  for (const p of saved) {
    if (projects.some((x) => x.id === p.id)) continue
    const key = process.env[keyEnv(p.id)] || await secrets.get('plunk-campaigns-key', p.id)
    if (!key) continue
    process.env[keyEnv(p.id)] = key
    projects.push({ id: p.id, name: p.name, domain: p.domain })
  }
}

async function plunk(key, path, init = {}) {
  const r = await fetch(`${PLUNK}/${path}`, { ...init, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' } })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(body.message || body.error?.message || body.error || `Plunk said ${r.status}`), { status: r.status })
  return body
}

// SES signs outgoing mail (DKIM) and Caddy holds the certificate, so Stalwart manages neither.
async function stalwartDomain(domain) {
  const [[, { list }]] = await admin([['x:Domain/get', { accountId: 'b', ids: null, properties: ['name'] }, '0']])
  if (list.some((d) => d.name === domain)) return
  const [[, res]] = await admin([['x:Domain/set', { accountId: 'b', create: { n: { name: domain, dkimManagement: { '@type': 'Manual' }, certificateManagement: { '@type': 'Manual' }, dnsManagement: { '@type': 'Manual' } } } }, '0']])
  if (!res.created?.n) throw new Error(res.notCreated?.n?.description || 'The mail server refused the domain')
}

export async function addBrand(projects, { name, domain }) {
  name = String(name || '').trim()
  domain = String(domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
  if (!name || name.length > 40) throw new Error('Give the brand a name')
  if (!DOMAIN.test(domain)) throw new Error('That doesn\u2019t look like a domain, e.g. mybrand.com')
  if (projects.some((p) => p.domain === domain)) throw new Error(`${domain} is already in OpenMail`)
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'brand'
  if (projects.some((p) => p.id === id)) throw new Error(`There is already a brand called ${name}`)

  // The owner of the new Plunk project is whoever owns the brands OpenMail already has,
  // or for the first brand, the one account on the Plunk server.
  const refKey = projects.map((p) => process.env[keyEnv(p.id)]).find(Boolean)
  const [ref] = refKey ? await plunk(refKey, 'domains/project/x') : []

  const { projectId, key } = await plunkAdmin({ action: 'create', name, ownerOf: ref?.projectId })
  let saved = false
  try {
    // Saved first, so the key is never lost.
    await secrets.set('plunk-campaigns-key', id, key)
    saved = true
    await plunk(key, 'domains', { method: 'POST', body: JSON.stringify({ projectId, domain }) })
    await stalwartDomain(domain)
  } catch (e) {
    // Undo: the Plunk project (only while it has no domain) and the saved key.
    await plunkAdmin({ action: 'delete', projectId, name }).catch(() => {})
    if (saved) await secrets.remove('plunk-campaigns-key', id).catch(() => {})
    throw e
  }

  let list = []
  try { list = JSON.parse(await readFile(SAVED, 'utf8')) } catch {}
  list.push({ id, name, domain, plunkProjectId: projectId })
  await mkdir(join(import.meta.dirname, '..', 'data'), { recursive: true })
  await writeFile(SAVED, JSON.stringify(list, null, 2))
  process.env[keyEnv(id)] = key
  const project = { id, name, domain }
  projects.push(project)
  return project
}

// DNS: what the domain needs, and what is live right now (asked of 1.1.1.1, not the Mac's cache).
const dns = new Resolver()
dns.setServers(['1.1.1.1', '8.8.8.8'])
const look = (fn, name) => fn.call(dns, name).catch(() => [])
const txt = async (name) => (await look(dns.resolveTxt, name)).map((r) => r.join(''))
const same = (a, b) => a.replace(/\.$/, '').toLowerCase() === b.replace(/\.$/, '').toLowerCase()

export async function dnsStatus(project) {
  const key = process.env[keyEnv(project.id)]
  const d = project.domain
  const [plunkDomain] = (await plunk(key, 'domains/project/x')).filter((x) => x.domain === d)
  const verify = plunkDomain ? await plunk(key, `domains/${plunkDomain.id}/verify`).catch(() => null) : null
  const records = []

  for (const t of plunkDomain?.dkimTokens || []) {
    const name = `${t}._domainkey.${d}`, value = `${t}.dkim.amazonses.com`
    const live = await look(dns.resolveCname, name)
    records.push({ purpose: 'Signs your email (DKIM)', type: 'CNAME', name, value, status: live.some((v) => same(v, value)) ? 'ok' : 'missing' })
  }

  const bounceMx = await look(dns.resolveMx, `plunk.${d}`)
  const feedback = `feedback-smtp.${SES_REGION}.amazonses.com`
  records.push({ purpose: 'Bounces come back to OpenMail', type: 'MX', name: `plunk.${d}`, value: feedback, priority: 10,
    status: bounceMx.some((m) => same(m.exchange, feedback)) ? 'ok' : 'missing' })
  const bounceSpf = await txt(`plunk.${d}`)
  records.push({ purpose: 'Lets Amazon send for the bounce address', type: 'TXT', name: `plunk.${d}`, value: 'v=spf1 include:amazonses.com ~all',
    status: bounceSpf.some((v) => v.includes('include:amazonses.com')) ? 'ok' : 'missing' })

  const mx = await look(dns.resolveMx, d)
  const mxOk = mx.some((m) => same(m.exchange, MX_HOST))
  records.push({ purpose: 'Delivers replies to your OpenMail inbox', type: 'MX', name: d, value: MX_HOST, priority: 10,
    status: mxOk ? 'ok' : mx.length ? 'elsewhere' : 'missing',
    note: !mxOk && mx.length ? `Mail for ${d} goes to ${mx.map((m) => m.exchange).join(', ')} now. Replace those MX records only when you want replies here instead.` : undefined })

  const spf = (await txt(d)).filter((v) => v.startsWith('v=spf1'))
  const spfOk = spf.length === 1 && spf[0].includes('include:amazonses.com')
  records.push({ purpose: 'Lets Amazon send as your domain (SPF)', type: 'TXT', name: d,
    value: spf.length === 1 && !spfOk ? (/[-~?+]all$/.test(spf[0]) ? spf[0].replace(/\s*([-~?+]all)$/, ' include:amazonses.com $1') : `${spf[0]} include:amazonses.com`) : 'v=spf1 include:amazonses.com ~all',
    status: spfOk ? 'ok' : spf.length ? 'change' : 'missing',
    note: !spfOk && spf.length === 1 ? 'Edit the SPF record you already have to this value. A domain can only have one.' : spf.length > 1 ? 'There are two SPF records. Keep one with this value.' : undefined })

  const dmarc = (await txt(`_dmarc.${d}`)).some((v) => v.startsWith('v=DMARC1'))
  records.push({ purpose: 'Tells inboxes what to do with fakes (DMARC)', type: 'TXT', name: `_dmarc.${d}`, value: 'v=DMARC1; p=none;', status: dmarc ? 'ok' : 'missing' })

  return { domain: d, verified: !!verify?.verified, records }
}
