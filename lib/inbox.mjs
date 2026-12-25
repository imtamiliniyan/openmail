import { randomBytes } from 'node:crypto'
import * as secrets from './secrets.mjs'
// Inbox: reads and answers mail in Stalwart over JMAP. Each mailbox logs in with its own password.
// Passwords come from STALWART_PASS_<address with non-letters as _>, e.g. STALWART_PASS_hello_example_com.
const STALWART = process.env.STALWART_URL || 'http://127.0.0.1:8080'
const USING = ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission']

const passFor = (address) => process.env[`STALWART_PASS_${address.replace(/[^a-z0-9]/gi, '_')}`]
// OPENMAIL_MAILBOXES lists every mailbox start.sh found in Keychain. New ones join it at runtime.
const boxes = new Set((process.env.OPENMAIL_MAILBOXES || '').split(',').filter(Boolean))
export const mailboxesFor = (domain) => [...boxes].filter((a) => a.endsWith(`@${domain}`) && passFor(a)).sort()

const auth = (address) => 'Basic ' + Buffer.from(`${address}:${passFor(address)}`).toString('base64')
const accounts = new Map() // address -> { accountId, inbox, drafts, sent, identity }

async function jmap(address, calls) {
  const r = await fetch(`${STALWART}/jmap/`, {
    method: 'POST',
    headers: { authorization: auth(address), 'content-type': 'application/json' },
    body: JSON.stringify({ using: USING, methodCalls: calls }),
  })
  if (!r.ok) throw new Error(`Stalwart answered ${r.status}`)
  const out = (await r.json()).methodResponses
  const err = out.find(([name]) => name === 'error')
  if (err) throw new Error(err[1].description || err[1].type)
  return Object.fromEntries(out.map(([, body, tag]) => [tag, body]))
}

async function account(address) {
  if (accounts.has(address)) return accounts.get(address)
  const s = await fetch(`${STALWART}/jmap/session`, { headers: { authorization: auth(address) } })
  if (!s.ok) throw new Error(`Stalwart login failed for ${address}`)
  const accountId = (await s.json()).primaryAccounts['urn:ietf:params:jmap:mail']
  const r = await jmap(address, [
    ['Mailbox/get', { accountId, properties: ['role'] }, 'm'],
    ['Identity/get', { accountId }, 'i'],
  ])
  const role = (x) => r.m.list.find((b) => b.role === x)?.id
  const a = { accountId, inbox: role('inbox'), drafts: role('drafts'), sent: role('sent'), junk: role('junk'), trash: role('trash'), identity: r.i.list.find((i) => i.email === address)?.id || r.i.list[0]?.id }
  accounts.set(address, a)
  return a
}

const LIST_PROPS = ['threadId', 'subject', 'from', 'to', 'receivedAt', 'keywords', 'preview', 'hasAttachment']

export const FOLDERS = ['inbox', 'drafts', 'sent', 'junk', 'trash']

// Counts per folder for each of the project's mailboxes.
export async function folders(domain) {
  return Promise.all(mailboxesFor(domain).map(async (address) => {
    const a = await account(address)
    const r = await jmap(address, [['Mailbox/get', { accountId: a.accountId, ids: FOLDERS.map((f) => a[f]).filter(Boolean), properties: ['role', 'totalEmails', 'unreadEmails'] }, 'm']])
    return { address, folders: Object.fromEntries(r.m.list.map((m) => [m.role, { total: m.totalEmails, unread: m.unreadEmails }])) }
  }))
}

// Newest mail in one folder across the project's mailboxes.
export async function list(domain, folder = 'inbox') {
  if (!FOLDERS.includes(folder)) throw new Error('Unknown folder')
  const all = await Promise.all(mailboxesFor(domain).map(async (address) => {
    const a = await account(address)
    if (!a[folder]) return []
    const r = await jmap(address, [
      ['Email/query', { accountId: a.accountId, filter: { inMailbox: a[folder] }, sort: [{ property: 'receivedAt', isAscending: false }], limit: 60 }, 'q'],
      ['Email/get', { accountId: a.accountId, '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: LIST_PROPS }, 'g'],
    ])
    return r.g.list.map((e) => ({ ...short(e), mailbox: address }))
  }))
  return all.flat().sort((x, y) => y.receivedAt.localeCompare(x.receivedAt))
}

const short = (e) => ({
  id: e.id, threadId: e.threadId, subject: e.subject || '(no subject)', from: e.from?.[0] || { email: '' }, to: e.to || [],
  receivedAt: e.receivedAt, unread: !e.keywords?.$seen, flagged: !!e.keywords?.$flagged, answered: !!e.keywords?.$answered, preview: e.preview || '', hasAttachment: !!e.hasAttachment,
})

const FULL = { properties: [...LIST_PROPS, 'mailboxIds', 'cc', 'replyTo', 'messageId', 'references', 'htmlBody', 'textBody', 'bodyValues', 'attachments'], fetchHTMLBodyValues: true, fetchTextBodyValues: true }

export async function read(address, id) {
  const a = await account(address)
  const r = await jmap(address, [['Email/get', { accountId: a.accountId, ids: [id], ...FULL }, 'g']])
  if (!r.g.list[0]) throw new Error('Email not found')
  return full(address, r.g.list[0])
}

// The whole conversation an email belongs to, oldest first: what they sent and what we answered.
// Drafts, junk and trash stay out, unless the email itself was opened from there.
export async function thread(address, id) {
  const a = await account(address)
  const r = await jmap(address, [
    ['Email/get', { accountId: a.accountId, ids: [id], properties: ['threadId'] }, 'e'],
    ['Thread/get', { accountId: a.accountId, '#ids': { resultOf: 'e', name: 'Email/get', path: '/list/*/threadId' } }, 't'],
    ['Email/get', { accountId: a.accountId, '#ids': { resultOf: 't', name: 'Thread/get', path: '/list/*/emailIds' }, ...FULL }, 'g'],
  ])
  const opened = r.g.list.find((e) => e.id === id)
  if (!opened) throw new Error('Email not found')
  const show = new Set([a.inbox, a.sent, ...Object.keys(opened.mailboxIds)])
  return r.g.list.filter((e) => Object.keys(e.mailboxIds).some((m) => show.has(m)))
    .sort((x, y) => x.receivedAt.localeCompare(y.receivedAt))
    .map((e) => ({ ...full(address, e), mine: !!e.mailboxIds[a.sent] }))
}

// Message ids this conversation answers that aren't in the mailbox: emails that went out through SES (campaigns, automations).
export async function outsideRefs(address, id) {
  const a = await account(address)
  const r = await jmap(address, [
    ['Email/get', { accountId: a.accountId, ids: [id], properties: ['threadId'] }, 'e'],
    ['Thread/get', { accountId: a.accountId, '#ids': { resultOf: 'e', name: 'Email/get', path: '/list/*/threadId' } }, 't'],
    ['Email/get', { accountId: a.accountId, '#ids': { resultOf: 't', name: 'Thread/get', path: '/list/*/emailIds' }, properties: ['inReplyTo', 'references'] }, 'g'],
  ])
  const refs = r.g.list.flatMap((e) => [...(e.references || []), ...(e.inReplyTo || [])])
  return [...new Set(refs.map((x) => x.match(/^<?([\w-]{20,100})@(?:[\w-]+\.)*amazonses\.com>?$/)?.[1]).filter(Boolean))].slice(0, 50)
}

function full(address, e) {
  const text = e.textBody.map((p) => e.bodyValues[p.partId]?.value || '').join('\n')
  const html = e.htmlBody.some((p) => p.type === 'text/html') ? e.htmlBody.map((p) => e.bodyValues[p.partId]?.value || '').join('\n') : null
  return { ...short(e), mailbox: address, cc: e.cc || [], replyTo: e.replyTo || null, messageId: e.messageId, references: e.references, text, html,
    attachments: (e.attachments || []).filter((x) => x.disposition !== 'inline').map((x) => ({ blobId: x.blobId, name: x.name || 'attachment', type: x.type, size: x.size })),
    // Pictures inside the email (<img src="cid:...">), by content id.
    inline: Object.fromEntries((e.attachments || []).filter((x) => x.cid).map((x) => [x.cid.replace(/^<|>$/g, ''), { blobId: x.blobId, type: x.type, name: x.name || 'image' }])) }
}

// Change read and flag state: { seen: true } or { flagged: false }.
export async function setFlags(address, id, flags) {
  const a = await account(address)
  const update = {}
  if ('seen' in flags) update['keywords/$seen'] = flags.seen ? true : null
  if ('flagged' in flags) update['keywords/$flagged'] = flags.flagged ? true : null
  await jmap(address, [['Email/set', { accountId: a.accountId, update: { [id]: update } }, 's']])
}

// Move to another folder (Trash, Junk, back to Inbox). Nothing is ever deleted for good here.
export async function move(address, id, folder) {
  const a = await account(address)
  if (!['inbox', 'junk', 'trash'].includes(folder) || !a[folder]) throw new Error('Unknown folder')
  const update = { mailboxIds: { [a[folder]]: true } }
  if (folder === 'junk') update['keywords/$junk'] = true
  if (folder === 'inbox') update['keywords/$junk'] = null
  const r = await jmap(address, [['Email/set', { accountId: a.accountId, update: { [id]: update } }, 's']])
  if (r.s.notUpdated?.[id]) throw new Error(r.s.notUpdated[id].description || 'Move failed')
}

export async function download(address, blobId, name, type) {
  const a = await account(address)
  return fetch(`${STALWART}/jmap/download/${a.accountId}/${encodeURIComponent(blobId)}/${encodeURIComponent(name)}?accept=${encodeURIComponent(type || 'application/octet-stream')}`, { headers: { authorization: auth(address) } })
}

async function upload(address, a, files) {
  const attachments = []
  for (const f of files.slice(0, 10)) {
    const type = /^[\w.+-]+\/[\w.+-]+$/.test(f.type || '') ? f.type : 'application/octet-stream'
    const up = await fetch(`${STALWART}/jmap/upload/${a.accountId}/`, { method: 'POST', headers: { authorization: auth(address), 'content-type': type }, body: Buffer.from(String(f.data || ''), 'base64') })
    if (!up.ok) throw new Error(`Couldn't attach ${f.name}`)
    attachments.push({ blobId: (await up.json()).blobId, type, name: String(f.name || 'file').slice(0, 200), disposition: 'attachment' })
  }
  return attachments
}

// Saves an email as a draft, sends it and moves it to Sent. If sending fails the draft stays in Drafts.
async function submit(address, a, email, text, files, after = []) {
  const attachments = await upload(address, a, files)
  const r = await jmap(address, [
    ['Email/set', { accountId: a.accountId, create: { draft: {
      mailboxIds: { [a.drafts]: true }, keywords: { $draft: true, $seen: true }, ...email,
      bodyValues: { t: { value: text } }, textBody: [{ partId: 't', type: 'text/plain' }], ...(attachments.length && { attachments }),
    } } }, 'c'],
    ['EmailSubmission/set', {
      accountId: a.accountId,
      create: { send: { identityId: a.identity, emailId: '#draft' } },
      onSuccessUpdateEmail: { '#send': { [`mailboxIds/${a.drafts}`]: null, [`mailboxIds/${a.sent}`]: true, 'keywords/$draft': null } },
    }, 's'],
    ...after,
  ])
  const failed = r.c.notCreated?.draft || r.s.notCreated?.send
  if (failed) throw new Error(failed.description || failed.type)
  return { sent: true, to: email.to.map((t) => t.email) }
}

// "a@x.com, Bea <b@y.com>" as addresses. Throws on one that isn't an address, naming it.
export function recipients(text) {
  const out = String(text || '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean).map((s) => {
    const [, name, inside] = s.match(/^"?([^"<]*?)"?\s*<([^<>]+)>$/) || [s, '', s]
    const email = inside.trim()
    if (!/^[^\s@<>"(),:;[\]\\]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(email) || email.includes('..')) throw new Error(`"${s.slice(0, 80)}" isn't an email address`)
    return { name: name || null, email }
  })
  return out.filter((a, n) => out.findIndex((b) => b.email.toLowerCase() === a.email.toLowerCase()) === n)
}

// A new plain-text email from one of our mailboxes to a few people. Bigger lists are what campaigns are for.
export async function compose(address, { to, subject, text }, name, files = []) {
  return submit(address, await account(address), { from: [{ name, email: address }], to, subject }, `${text.trim()}\n`, files)
}

// Plain-text reply from the mailbox the email arrived at, threaded with In-Reply-To and References.
export async function reply(address, id, body, name, files = []) {
  const a = await account(address)
  const orig = await read(address, id)
  const to = orig.replyTo?.length ? orig.replyTo : [orig.from]
  const subject = /^re:/i.test(orig.subject) ? orig.subject : `Re: ${orig.subject}`
  const when = new Date(orig.receivedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
  const quoted = orig.text.trim().split('\n').map((l) => `> ${l}`).join('\n')
  const text = `${body.trim()}\n\nOn ${when}, ${orig.from.name || orig.from.email} wrote:\n${quoted}\n`
  return submit(address, a, {
    from: [{ name, email: address }], to, subject,
    inReplyTo: orig.messageId, references: [...(orig.references || []), ...(orig.messageId || [])],
  }, text, files, [['Email/set', { accountId: a.accountId, update: { [id]: { 'keywords/$answered': true, 'keywords/$seen': true } } }, 'u']])
}

// Loads every saved mailbox password and the admin password (secrets.mjs), unless already set in the environment.
export async function loadSaved() {
  process.env.STALWART_ADMIN_PASS ||= await secrets.get('stalwart-admin', 'admin')
  for (const a of await secrets.accounts('stalwart-mailbox')) {
    const k = `STALWART_PASS_${a.replace(/[^a-z0-9]/gi, '_')}`
    process.env[k] ||= await secrets.get('stalwart-mailbox', a)
    if (process.env[k]) boxes.add(a)
  }
}

// Admin: create a mailbox. The password is made here and saved first (so it is never lost),
// then the account is created in Stalwart. If Stalwart refuses, the saved password is removed again.

export async function admin(calls) {
  const r = await fetch(`${STALWART}/jmap/`, {
    method: 'POST',
    headers: { authorization: 'Basic ' + Buffer.from(`admin:${process.env.STALWART_ADMIN_PASS}`).toString('base64'), 'content-type': 'application/json' },
    body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', 'urn:stalwart:jmap'], methodCalls: calls }),
  })
  if (!r.ok) throw new Error(`Mail server said ${r.status}`)
  const out = (await r.json()).methodResponses
  const err = out.find(([n]) => n === 'error')
  if (err) throw new Error(err[1].description || err[1].type)
  return out
}

export async function createMailbox(name, domain) {
  if (!process.env.STALWART_ADMIN_PASS) throw new Error('No mail server admin password. Save it with: npm run secret stalwart-admin admin')
  const address = `${name}@${domain}`
  if (boxes.has(address)) throw new Error(`${address} already exists`)
  const [[, { list: domains }]] = await admin([['x:Domain/get', { accountId: 'b', ids: null, properties: ['name'] }, '0']])
  const domainId = domains.find((d) => d.name === domain)?.id
  if (!domainId) throw new Error(`${domain} isn't set up on the mail server`)

  const secret = randomBytes(18).toString('base64url')
  await secrets.set('stalwart-mailbox', address, secret)
  try {
    const [[, res]] = await admin([['x:Account/set', { accountId: 'b', create: { n: {
      '@type': 'User', name, domainId, roles: { '@type': 'User' },
      credentials: { 0: { '@type': 'Password', secret } },
    } } }, '0']])
    if (!res.created?.n) throw new Error(res.notCreated?.n?.description || 'The mail server refused it')
  } catch (e) {
    await secrets.remove('stalwart-mailbox', address).catch(() => {})
    throw e
  }
  process.env[`STALWART_PASS_${address.replace(/[^a-z0-9]/gi, '_')}`] = secret
  boxes.add(address)
  return { address }
}
