#!/usr/bin/env node
// OpenMail MCP server: lets an AI agent (Claude, Cursor, ...) draft campaigns and automations through OpenMail.
// Talks to a running OpenMail over its own API. Agents only make and edit drafts: sending, scheduling,
// test emails and turning an automation on stay in the OpenMail app, where a person confirms them.
// Agents read mail only in mailboxes the user switched on for AI agents in Settings; the server enforces it.
//
// Settings (environment): OPENMAIL_URL (default http://127.0.0.1:8787), and for a hosted OpenMail behind
// a password, OPENMAIL_USER and OPENMAIL_PASSWORD.
import { createInterface } from 'node:readline'
import { render, setStyles, setFooters, sourceText } from './src/brandmail.mjs'

const BASE = (process.env.OPENMAIL_URL || 'http://127.0.0.1:8787').replace(/\/$/, '')
const AUTH = process.env.OPENMAIL_USER
  ? { authorization: `Basic ${Buffer.from(`${process.env.OPENMAIL_USER}:${process.env.OPENMAIL_PASSWORD || ''}`).toString('base64')}` } : {}

async function api(path, method = 'GET', body) {
  const r = await fetch(`${BASE}/api/${path}`, {
    method, headers: { ...AUTH, 'x-openmail-client': 'mcp', ...(method === 'GET' ? {} : { origin: new URL(BASE).origin, 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await r.text()
  let data; try { data = JSON.parse(text) } catch { data = text }
  if (!r.ok) throw new Error(`OpenMail ${r.status}: ${typeof data === 'string' ? data.slice(0, 200) : data.error || data.message || JSON.stringify(data).slice(0, 200)}`)
  return data && typeof data === 'object' && 'data' in data ? data.data : data
}

// Brands, with their email styles loaded so drafts come out in the brand's design.
async function brands() {
  const list = await api('projects')
  setStyles(Object.fromEntries(list.map((p) => [p.id, p.style])))
  setFooters(Object.fromEntries(list.map((p) => [p.id, p.footer])))
  return list
}
async function brand(id) {
  const b = (await brands()).find((p) => p.id === id)
  if (!b) throw new Error(`No brand "${id}". Call list_brands for the ids.`)
  return b
}
const html = (text, b, subject) => (/^\s*</.test(text) ? text : render(text, b.id, subject))
const textOf = (body) => sourceText(body || '') ?? body
const idOf = (r) => r?.id || r?.data?.id

const TEXT_HELP = 'Plain text: blank lines between paragraphs, links as [label](https://...). A paragraph that is only a link becomes a button. Or full HTML starting with <.'
const str = (description) => ({ type: 'string', description })
const BRAND = str('Brand id from list_brands')

const tools = {
  list_brands: {
    description: 'List the brands (sending domains) in OpenMail, and which of their mailboxes you may read.',
    schema: {},
    run: async () => (await brands()).map((p) => ({ id: p.id, name: p.name, domain: p.domain, readable_mailboxes: p.agentMailboxes || [] })),
  },
  list_mail: {
    description: 'List recent emails in a brand\'s mailboxes that the user allowed AI agents to read. Other mailboxes are private and never shown.',
    schema: { brand: BRAND, folder: { type: 'string', enum: ['inbox', 'drafts', 'sent', 'junk', 'trash'], description: 'Folder (default inbox)' }, mailbox: str('One mailbox address, or leave out for all readable ones'), unread_only: { type: 'boolean' } },
    required: ['brand'],
    run: async (a) => {
      let list = await api(`inbox/${a.brand}?folder=${a.folder || 'inbox'}`)
      if (a.mailbox) list = list.filter((m) => m.mailbox === a.mailbox)
      if (a.unread_only) list = list.filter((m) => m.unread)
      return list.slice(0, 50).map((m) => ({ id: m.id, mailbox: m.mailbox, from: m.from, subject: m.subject, received: m.receivedAt, unread: m.unread, preview: m.preview }))
    },
  },
  read_mail: {
    description: 'Read one email (from list_mail) in a mailbox the user allowed AI agents to read. Reading does not mark it as read.',
    schema: { brand: BRAND, mailbox: str('Mailbox address'), id: str('Email id from list_mail') },
    run: async (a) => {
      const m = await api(`inbox/${a.brand}/${a.mailbox}/${a.id}`)
      return { from: m.from, to: m.to, cc: m.cc, subject: m.subject, received: m.receivedAt, text: m.text || (m.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), attachments: m.attachments?.map((x) => x.name) }
    },
  },
  list_segments: {
    description: 'List a brand\'s audience segments, to target a campaign.',
    schema: { brand: BRAND },
    run: async ({ brand: id }) => (await api(`${id}/segments`)).map((s) => ({ id: s.id, name: s.name, members: s.memberCount ?? s._count?.memberships })),
  },
  list_campaigns: {
    description: 'List a brand\'s campaigns with status and numbers.',
    schema: { brand: BRAND },
    run: async ({ brand: id }) => {
      const r = await api(`${id}/campaigns?pageSize=100`)
      return (r.campaigns || r.data || r).map((c) => ({ id: c.id, name: c.name, subject: c.subject, status: c.status, scheduledFor: c.scheduledFor, sent: c.sentCount, delivered: c.deliveredCount, opened: c.openedCount, clicked: c.clickedCount }))
    },
  },
  get_campaign: {
    description: 'Read one campaign, including its text.',
    schema: { brand: BRAND, id: str('Campaign id') },
    run: async ({ brand: id, id: cid }) => { const c = await api(`${id}/campaigns/${cid}`); return { ...c, body: undefined, text: textOf(c.body) } },
  },
  create_campaign: {
    description: 'Create a campaign as a draft. It is not sent: the user reviews, tests and sends or schedules it in OpenMail.',
    schema: { brand: BRAND, subject: str('Subject line'), text: str(TEXT_HELP), name: str('Internal name (defaults to the subject)'),
      segment_id: str('Segment id from list_segments; leave out for all contacts'), from: str('From address (defaults to hello@ the brand domain)'), from_name: str('From name (defaults to the brand name)') },
    required: ['brand', 'subject', 'text'],
    run: async (a) => {
      const b = await brand(a.brand)
      const r = await api(`${b.id}/campaigns`, 'POST', campaignBody(a, b))
      return { id: idOf(r), status: 'draft', note: 'Saved as a draft. Review and send it from Campaigns in OpenMail.' }
    },
  },
  update_campaign: {
    description: 'Change a draft campaign. Give every field you want it to have; missing ones keep their current value.',
    schema: { brand: BRAND, id: str('Campaign id'), subject: str('Subject line'), text: str(TEXT_HELP), name: str('Internal name'),
      segment_id: str('Segment id, or "all" for all contacts'), from: str('From address'), from_name: str('From name') },
    required: ['brand', 'id'],
    run: async (a) => {
      const b = await brand(a.brand)
      const c = await api(`${b.id}/campaigns/${a.id}`)
      if (c.status && c.status !== 'DRAFT') throw new Error(`This campaign is ${c.status.toLowerCase()}, so it can't be changed.`)
      const merged = { subject: c.subject, text: textOf(c.body), name: c.name, from: c.from, from_name: c.fromName, segment_id: c.segmentId || 'all', ...a }
      await api(`${b.id}/campaigns/${a.id}`, 'PUT', campaignBody(merged, b))
      return { id: a.id, status: 'draft', note: 'Draft updated.' }
    },
  },
  list_automations: {
    description: 'List a brand\'s automations (email sequences started by an event) and whether each is on.',
    schema: { brand: BRAND },
    run: async ({ brand: id }) => (await api(`${id}/workflows?pageSize=100`)).map((f) => ({ id: f.id, name: f.name, event: f.triggerConfig?.eventName, on: f.enabled })),
  },
  get_automation: {
    description: 'Read one automation: its trigger event and each wait and email in order.',
    schema: { brand: BRAND, id: str('Automation id') },
    run: async ({ brand: id, id: wid }) => {
      const f = await api(`${id}/workflows/${wid}`)
      const steps = []
      for (const s of (f.steps || []).slice().sort((x, y) => (x.position?.y ?? 0) - (y.position?.y ?? 0))) {
        if (s.type === 'DELAY') steps.push({ wait: `${s.config.amount} ${s.config.unit}` })
        else if (s.type === 'SEND_EMAIL' && s.templateId) {
          const t = await api(`${id}/templates/${s.templateId}`)
          steps.push({ email: { subject: t.subject, text: textOf(t.body) } })
        }
      }
      return { id: f.id, name: f.name, event: f.triggerConfig?.eventName, on: f.enabled, steps }
    },
  },
  create_automation: {
    description: 'Create an automation that sends a sequence of emails after an event (for example "signup"). It is created switched off: the user turns it on in OpenMail.',
    schema: {
      brand: BRAND, name: str('Name, e.g. Welcome series'), event: str('Event that starts it, as your app tracks it, e.g. signup'),
      emails: { type: 'array', description: 'Emails in order. wait_amount/wait_unit is the wait before that email (0 = right away).',
        items: { type: 'object', properties: { subject: str('Subject'), text: str(TEXT_HELP), wait_amount: { type: 'number' }, wait_unit: { type: 'string', enum: ['minutes', 'hours', 'days'] } }, required: ['subject', 'text'] } },
      from: str('From address (defaults to hello@ the brand domain)'), from_name: str('From name (defaults to the brand name)'),
    },
    required: ['brand', 'name', 'event', 'emails'],
    run: async (a) => {
      const b = await brand(a.brand)
      if (!a.emails?.length) throw new Error('Give at least one email.')
      const from = a.from || `hello@${b.domain}`, fromName = a.from_name || b.name
      const f = await api(`${b.id}/workflows`, 'POST', { name: a.name.trim(), eventName: a.event.trim(), enabled: false })
      const wid = idOf(f)
      for (const [n, e] of a.emails.entries()) {
        const amount = Number(e.wait_amount || 0), unit = e.wait_unit || 'days'
        if (amount > 0) await api(`${b.id}/workflows/${wid}/steps`, 'POST', { type: 'DELAY', name: `Wait ${amount} ${amount === 1 ? unit.replace(/s$/, '') : unit}`, position: { x: 0, y: n * 200 + 100 }, config: { amount, unit } })
        const t = await api(`${b.id}/templates`, 'POST', { name: `${a.name.trim()} ${n + 1}: ${e.subject.trim()}`.slice(0, 100), subject: e.subject.trim(), body: html(e.text, b, e.subject.trim()), from, fromName, type: 'MARKETING' })
        const tid = idOf(t)
        await api(`${b.id}/workflows/${wid}/steps`, 'POST', { type: 'SEND_EMAIL', name: `Email ${n + 1}`, position: { x: 0, y: n * 200 + 200 }, config: { templateId: tid, recipient: { type: 'CONTACT' } }, templateId: tid })
      }
      return { id: wid, on: false, note: 'Created switched off. Review it and turn it on from Automations in OpenMail.' }
    },
  },
}

function campaignBody(a, b) {
  const seg = a.segment_id && a.segment_id !== 'all' ? a.segment_id : null
  return {
    name: (a.name || a.subject).trim(), subject: a.subject.trim(), body: html(a.text, b, a.subject.trim()),
    from: a.from || `hello@${b.domain}`, fromName: a.from_name || b.name,
    audienceType: seg ? 'SEGMENT' : 'ALL', ...(seg ? { segmentId: seg } : {}),
  }
}

// MCP over stdio: one JSON-RPC message per line.
const out = (msg) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n')
createInterface({ input: process.stdin }).on('line', async (line) => {
  let msg; try { msg = JSON.parse(line) } catch { return }
  const { id, method, params } = msg
  if (id === undefined) return // notifications need no answer
  try {
    if (method === 'initialize') return out({ id, result: { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'openmail', version: '1.0.0' } } })
    if (method === 'ping') return out({ id, result: {} })
    if (method === 'tools/list') return out({ id, result: { tools: Object.entries(tools).map(([name, t]) => ({
      name, description: t.description, inputSchema: { type: 'object', properties: t.schema, required: t.required || Object.keys(t.schema) } })) } })
    if (method === 'tools/call') {
      const t = tools[params?.name]
      if (!t) return out({ id, error: { code: -32602, message: `Unknown tool ${params?.name}` } })
      try { return out({ id, result: { content: [{ type: 'text', text: JSON.stringify(await t.run(params.arguments || {}), null, 2) }] } }) }
      catch (e) { return out({ id, result: { content: [{ type: 'text', text: e.message }], isError: true } }) }
    }
    out({ id, error: { code: -32601, message: `Unknown method ${method}` } })
  } catch (e) { out({ id, error: { code: -32603, message: e.message } }) }
})
