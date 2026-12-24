import { useEffect, useRef, useState } from 'react'
import { render, sourceText, stripMark } from './brandmail.mjs'
import { SegmentEditor } from './segments'
import { useApi, post, type Project, pct, fmtPct, fmtNum, fmtDate, ago, TZ, useSub } from './api'
import { Icon } from './App'
import { ActIcon, actTitle, kind, FilterMenu, ViewToggle, useView, SearchBox, type Act } from './insights'

type Rates = { sent: number; delivered: number; opened: number; clicked: number; bounced: number; complained: number; unsubscribed: number; deliveryRate: number; openRate: number; clickRate: number; bounceRate: number; complaintRate: number; unsubscribeRate: number; clickToOpenRate: number }
type Overview = { current: Rates; previous: Rates; streams: (Rates & { stream: string })[] }
type Campaign = { id: string; name: string; subject: string; status: string; from: string; fromName: string; segment?: { name: string } | null; totalRecipients: number; sentCount: number; deliveredCount: number; openedCount: number; clickedCount: number; bouncedCount: number; complainedCount: number; unsubscribedCount: number; sentAt: string | null; scheduledFor: string | null; createdAt: string; body: string }
type Contact = { id: string; email: string; subscribed: boolean; data: Record<string, string> | null; createdAt: string }
type Filter = { field: string; operator: string; value?: string | number; unit?: string }
type Group = { filters: Filter[]; conditions?: Condition }
type Condition = { logic: string; groups: Group[] }
type Segment = { id: string; name: string; memberCount: number; type: string; condition: Condition | null; updatedAt: string }

export const Loading = () => <div className="empty">Loading…</div>
export const Failed = ({ error }: { error: string }) => <div className="empty">Couldn't load this. {error}</div>

export function Head({ title, soft, sub, back, children }: { title: string; soft?: string; sub?: string; back?: { label: string; onClick: () => void }; children?: React.ReactNode }) {
  return (
    <div className="head">
      <div className="head-title">
        {back && <button className="crumb" onClick={back.onClick}><svg className="ico" viewBox="0 0 24 24" aria-hidden><path d="M14.5 6 8.5 12l6 6" /></svg>{back.label}</button>}
        <h1>{title}{soft && <> <span className="soft">{soft}</span></>}</h1>
        {sub && <p className="head-sub">{sub}</p>}
      </div>
      {children}
    </div>
  )
}

/* ---------- Overview ---------- */

const greeting = () => { const h = new Date().getHours(); return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening' }

export function Overview({ project }: { project: Project }) {
  const id = project.id
  const ov = useApi<Overview>(`${id}/analytics/overview`)
  const au = useApi<{ totalContacts: number; subscribedContacts: number; current: { newContacts: number }[] }>(`${id}/analytics/audience?tz=${encodeURIComponent(TZ)}`)
  const live = useApi<{ count: number }>(`${id}/activity/recent-count?minutes=5`)
  const act = useApi<{ data: Act[] }>(`${id}/activity?limit=60`)
  const setup = useSetup(project, au.data?.totalContacts)

  if (ov.error) return <Failed error={ov.error} />
  const c = ov.data?.current
  const p = ov.data?.previous
  const ok = c ? c.bounceRate < 2 && c.complaintRate < 0.05 : true
  const newContacts = au.data?.current.reduce((n, b) => n + b.newContacts, 0) || 0

  return (
    <>
      <div className="head">
        <div className="head-title">
          <h1>{greeting()}</h1>
          <p className="head-sub">{c ? (c.sent ? `${project.name} sent ${fmtNum(c.sent)} emails in the last 30 days, and ${fmtPct(c.openRate)} were opened.` : `${project.name} hasn't sent anything in the last 30 days.`) : ' '}</p>
        </div>
        <span className={`live ${live.data?.count ? 'on' : ''}`}><i />{live.data?.count ? `${fmtNum(live.data.count)} events in the last 5 minutes` : 'Quiet right now'}</span>
      </div>

      <div className="stat-row">
        <div className="stat">
          <div className="stat-top"><span>Total contacts</span><span className="stat-ico"><Icon name="users" /></span></div>
          <b>{au.data ? fmtNum(au.data.totalContacts) : '…'}</b>
          <span className="stat-note">{au.data ? (newContacts ? `+${fmtNum(newContacts)} this month, ` : '') + `${fmtNum(au.data.subscribedContacts)} subscribed` : ' '}</span>
        </div>
        <div className="stat">
          <div className="stat-top"><span>Emails sent</span><span className="stat-ico"><Icon name="mail" /></span></div>
          <b>{c ? fmtNum(c.sent) : '…'}</b>
          {c && p && <Change now={c.sent} prev={p.sent} />}
        </div>
        <div className="stat">
          <div className="stat-top"><span>Open rate</span><span className="stat-ico"><Icon name="trend" /></span></div>
          <b>{c ? fmtPct(c.openRate) : '…'}</b>
          {c && p && <Change now={c.openRate} prev={p.openRate} hasPrev={p.sent > 0} points />}
        </div>
        <div className="stat">
          <div className="stat-top"><span>Deliverability</span>{c && <span className={`state ${ok ? 'good' : 'warn'}`}><i />{ok ? 'Healthy' : 'Needs a look'}</span>}</div>
          <b>{c ? fmtPct(c.deliveryRate) : '…'}</b>
          {c && <span className="stat-note">Bounces {fmtPct(c.bounceRate)}, spam reports {fmtPct(c.complaintRate)}</span>}
        </div>
      </div>

      <NeedsYou project={project} rates={c} setup={setup} />

      <div className="grid-2 even ov-grid">
        <div className="ov-col">
          {setup.show && <SetupCard setup={setup} />}
          <LastCampaign camps={setup.camps} />
          <Running project={id} flows={setup.flows} />
        </div>
        <section className="card">
          <div className="card-head">
            <div><h2>Recent activity</h2><p className="faint small">What's happening across {project.name}</p></div>
            <a className="ghost sm" href="#activity">View all</a>
          </div>
          {act.error ? <Failed error={act.error} /> : !act.data ? <Loading /> : !act.data.data.length ? <div className="empty">Nothing yet. Sends, opens and clicks show up here.</div> : <Grouped items={act.data.data} camps={setup.camps} />}
        </section>
      </div>
      {!setup.show && <SetupDock setup={setup} />}
    </>
  )
}

function Change({ now, prev, hasPrev = prev > 0, points }: { now: number; prev: number; hasPrev?: boolean; points?: boolean }) {
  if (!hasPrev) return <span className="stat-note">{now ? <span className="chip-new"><Icon name="trend" />New</span> : null} vs the 30 days before</span>
  const d = points ? now - prev : ((now - prev) / prev) * 100
  return <span className="stat-note"><span className={`chip-new ${d < 0 ? 'down' : ''}`}>{d >= 0 ? '+' : '−'}{points ? `${Math.abs(d).toFixed(1)} pts` : `${Math.round(Math.abs(d))}%`}</span> vs the 30 days before</span>
}

/* ---------- Overview cards ---------- */

type Flow = { id: string; name: string; enabled: boolean; triggerConfig?: { eventName?: string } }
const plural = (n: number, one: string, many = `${one}s`) => `${fmtNum(n)} ${n === 1 ? one : many}`

// Only what someone has to act on. Nothing to show means a single calm line.
function NeedsYou({ project, rates, setup }: { project: Project; rates?: Rates; setup: Setup }) {
  const box = useApi<{ folders: Record<string, { unread: number }> }[]>(project.mailboxes?.length ? `inbox/${project.id}/folders` : null)
  const unread = (box.data || []).reduce((n, b) => n + (b.folders.inbox?.unread || 0), 0)
  const items: { ico: string; tone: string; text: string; href: string }[] = []
  if (setup.steps[0].done === false) items.push({ ico: 'shield', tone: 'amber', text: `${project.domain} isn't verified yet, so emails can't go out.`, href: '#settings' })
  if (unread) items.push({ ico: 'inbox', tone: 'blue', text: `${plural(unread, 'unread reply', 'unread replies')} in the inbox`, href: '#inbox' })
  if (rates?.complained) items.push({ ico: 'alert', tone: 'red', text: `${plural(rates.complained, 'spam report')} in the last 30 days`, href: '#analytics' })
  if (rates?.bounced) items.push({ ico: 'bounce', tone: 'amber', text: `${plural(rates.bounced, 'bounce')} in the last 30 days`, href: '#analytics' })
  for (const c of (setup.camps || []).filter((c) => c.status === 'SCHEDULED' && c.scheduledFor)) items.push({ ico: 'calendar', tone: 'violet', text: `${c.name} goes out ${fmtDate(c.scheduledFor!)}`, href: `#campaigns/${c.id}` })
  if (!rates || (project.mailboxes?.length && !box.data && !box.error)) return <div className="needs quiet"> </div>
  if (!items.length) return <div className="needs quiet"><span className="act-ico green"><Icon name="check" /></span>Nothing needs you right now. No unread replies, bounces or spam reports.</div>
  return (
    <div className="needs" role="list" aria-label="Needs you">
      {items.map((x) => <a key={x.text} role="listitem" href={x.href}><span className={`act-ico ${x.tone}`}><Icon name={x.ico} /></span>{x.text}<Icon name="right" /></a>)}
    </div>
  )
}

function LastCampaign({ camps }: { camps?: Campaign[] }) {
  if (!camps) return <section className="card"><Loading /></section>
  const c = camps.filter((x) => x.status === 'SENT' && x.sentAt).sort((a, b) => b.sentAt!.localeCompare(a.sentAt!))[0]
  if (!c) return (
    <section className="card">
      <div className="card-head"><div><h2>Last campaign</h2><p className="faint small">Nothing sent yet.</p></div><a className="ghost sm" href="#campaigns">New campaign</a></div>
    </section>
  )
  const d = c.deliveredCount || c.sentCount
  const row = (label: string, n: number) => <div><span>{label}</span><b>{fmtPct(pct(n, d))}</b><small>{fmtNum(n)}</small></div>
  return (
    <a className="card last-camp" href={`#campaigns/${c.id}`}>
      <div className="card-head">
        <div><h2>{c.name}</h2><p className="faint small">Last campaign, sent {ago(c.sentAt!)} to {plural(c.sentCount, 'person', 'people')}{c.segment ? ` in ${c.segment.name}` : ''}</p></div>
        <Icon name="right" />
      </div>
      <div className="last-nums">{row('Opened', c.openedCount)}{row('Clicked', c.clickedCount)}{row('Bounced', c.bouncedCount)}{row('Unsubscribed', c.unsubscribedCount)}</div>
    </a>
  )
}

// Live automations with how many people are in them now and how their emails do.
function Running({ project, flows }: { project: string; flows?: Flow[] }) {
  const on = flows?.filter((f) => f.enabled)
  return (
    <section className="card">
      <div className="card-head"><div><h2>Automations running</h2><p className="faint small">{!on ? ' ' : on.length ? `${on.length} of ${flows!.length} switched on` : 'None switched on. They only send once you turn them on.'}</p></div><a className="ghost sm" href="#automations">All automations</a></div>
      {!on ? <Loading /> : on.length > 0 && <ul className="run-list">{on.map((f) => <RunRow key={f.id} project={project} flow={f} />)}</ul>}
    </section>
  )
}

function RunRow({ project, flow }: { project: string; flow: Flow }) {
  const runs = useApi<{ executions: { status: string }[]; total: number }>(`${project}/workflows/${flow.id}/executions?pageSize=100`).data
  const stats = useApi<{ emails: { sent: number; opened: number }[] }>(`${project}/workflows/${flow.id}/stats`).data
  const done = runs?.executions.filter((r) => r.status === 'COMPLETED').length || 0
  const now = runs?.executions.filter((r) => !['COMPLETED', 'FAILED', 'CANCELLED', 'EXITED'].includes(r.status)).length || 0
  const sent = stats?.emails.reduce((n, e) => n + e.sent, 0) || 0
  const opened = stats?.emails.reduce((n, e) => n + e.opened, 0) || 0
  return (
    <li>
      <a href={`#automations/${flow.id}`}>
        <span className="act-ico green"><Icon name="flow" /></span>
        <span className="act-text"><b>{flow.name}</b><span className="act-sub"><span>Starts when <code>{flow.triggerConfig?.eventName || 'an event'}</code></span></span></span>
        <span className="run-nums">
          <span><b>{runs ? fmtNum(now) : '…'}</b>in it now</span>
          <span><b>{runs ? fmtNum(done) : '…'}</b>finished</span>
          <span><b>{sent ? fmtPct(pct(opened, sent)) : '–'}</b>opened</span>
        </span>
      </a>
    </li>
  )
}

// Same email and same action collapse into one row: "Opened by 3 people". Who it was stays one click away.
// The feed only holds the latest events, so a campaign row takes its number from the campaign, or shows none if we don't have it.
const TOTAL: Record<string, 'sentCount' | 'deliveredCount' | 'openedCount' | 'clickedCount' | 'bouncedCount' | 'complainedCount'> = {
  'email.sent': 'sentCount', 'email.delivered': 'deliveredCount', 'email.opened': 'openedCount',
  'email.clicked': 'clickedCount', 'email.bounced': 'bouncedCount', 'email.complaint': 'complainedCount',
}
function Grouped({ items, camps }: { items: Act[]; camps?: Campaign[] }) {
  const total = ({ first: a, people }: { first: Act; people: string[] }) => {
    if (!a.metadata?.campaignId || !TOTAL[a.type]) return people.length
    const c = camps?.find((x) => x.id === a.metadata!.campaignId)
    return c ? Math.max(c[TOTAL[a.type]], people.length) : 0
  }
  const groups: { key: string; first: Act; people: string[]; at: string }[] = []
  const byKey = new Map<string, (typeof groups)[number]>()
  for (const a of items) {
    const key = `${a.type}|${a.metadata?.campaignId || actTitle(a)}`
    const g = byKey.get(key)
    if (g) { if (a.contactEmail && !g.people.includes(a.contactEmail)) g.people.push(a.contactEmail) }
    else { const n = { key, first: a, people: a.contactEmail ? [a.contactEmail] : [], at: a.timestamp }; byKey.set(key, n); groups.push(n) }
  }
  return (
    <ul className="mini-feed grouped">
      {groups.slice(0, 8).map((g) => (
        <li key={g.key}>
          <details>
            <summary>
              <ActIcon type={g.first.type} />
              <span className="act-text"><span className="act-title"><b>{actTitle(g.first)}</b></span><span className="act-sub"><span>{kind(g.first.type)[0]}{total(g) ? ` ${/^email\.(sent|delivered|bounced)|scheduled/.test(g.first.type) ? 'to' : 'by'} ${plural(total(g), 'person', 'people')}` : ''}</span></span></span>
              <time>{ago(g.at)}</time>
            </summary>
            {g.people.length > 0 && <ul className="who">{g.people.map((e) => <li key={e}>{e}</li>)}{total(g) > g.people.length && <li className="faint">Only the latest {fmtNum(g.people.length)} are listed here.</li>}</ul>}
          </details>
        </li>
      ))}
    </ul>
  )
}

/* ---------- Setup checklist ---------- */

type Setup = ReturnType<typeof useSetup>
function useSetup(project: Project, contacts?: number) {
  const dns = useApi<{ verified: boolean }>(`settings/dns/${project.id}`)
  const camps = useApi<{ data: Campaign[] }>(`${project.id}/campaigns?limit=50`)
  const flows = useApi<{ data: Flow[] }>(`${project.id}/workflows?pageSize=100`)
  const key = `setup-min-${project.id}`
  const [min, setMin] = useState(() => localStorage.getItem(key) === '1')
  const steps = [
    { k: 'Verify your sending domain', note: `Add the DNS records for ${project.domain}.`, done: dns.data?.verified, href: '#settings' },
    { k: 'Add a mailbox', note: 'So replies land in the shared inbox.', done: !!project.mailboxes?.length, href: '#settings' },
    { k: 'Import your contacts', note: 'Upload a CSV or add people one by one.', done: contacts === undefined ? undefined : contacts > 0, href: '#audience' },
    { k: 'Send your first campaign', note: 'A one-off email to a segment.', done: camps.data ? camps.data.data.some((c) => c.status === 'SENT') : undefined, href: '#campaigns' },
    { k: 'Turn on an automation', note: 'Emails that send themselves after an event.', done: flows.data ? flows.data.data.some((f) => f.enabled) : undefined, href: '#automations' },
  ]
  const known = steps.every((x) => x.done !== undefined)
  const left = steps.filter((x) => !x.done).length
  // The card sits on the overview until everything is done or it's tucked away, then it waits in the corner.
  return { steps, left, camps: camps.data?.data, flows: flows.data?.data, show: known && left > 0 && !min, minimize: (v: boolean) => { localStorage.setItem(key, v ? '1' : '0'); setMin(v) } }
}

function Steps({ setup }: { setup: Setup }) {
  return (
    <ol className="steps">
      {setup.steps.map((x) => (
        <li key={x.k} className={x.done ? 'done' : ''}>
          <span className="step-mark">{x.done && <Icon name="check" />}</span>
          <span className="step-text"><b>{x.k}</b><span>{x.note}</span></span>
          {!x.done && <a className="ghost sm" href={x.href}>Start</a>}
        </li>
      ))}
    </ol>
  )
}

const Ring = ({ done, all }: { done: number; all: number }) => (
  <svg className="ring" viewBox="0 0 36 36" aria-hidden><circle cx="18" cy="18" r="15" /><circle cx="18" cy="18" r="15" className="on" style={{ strokeDasharray: `${(done / all) * 94.2} 94.2` }} /></svg>
)

function SetupCard({ setup }: { setup: Setup }) {
  const all = setup.steps.length
  return (
    <section className="card setup">
      <div className="card-head">
        <div className="setup-title"><Ring done={all - setup.left} all={all} /><div><h2>Finish setting up</h2><p className="faint small">{all - setup.left} of {all} done</p></div></div>
        <button className="ghost sm" onClick={() => setup.minimize(true)}>Hide</button>
      </div>
      <Steps setup={setup} />
    </section>
  )
}

function SetupDock({ setup }: { setup: Setup }) {
  const [open, setOpen] = useState(false)
  const all = setup.steps.length
  if (!setup.left || setup.steps.some((x) => x.done === undefined)) return null
  return (
    <div className="dock">
      {open && (
        <div className="dock-panel card" role="dialog" aria-label="Setup">
          <div className="card-head">
            <div><h2>{setup.left ? 'Finish setting up' : 'All set'}</h2><p className="faint small">{setup.left ? `${all - setup.left} of ${all} done` : 'Domain, mailbox, contacts, a campaign and an automation.'}</p></div>
            {setup.left > 0 && <button className="ghost sm" onClick={() => { setup.minimize(false); setOpen(false) }}>Pin to overview</button>}
          </div>
          <Steps setup={setup} />
        </div>
      )}
      <button className={`dock-btn ${setup.left ? '' : 'done'}`} onClick={() => setOpen(!open)} aria-expanded={open}>
        {setup.left ? <Ring done={all - setup.left} all={all} /> : <span className="dock-check"><Icon name="check" /></span>}
        {setup.left ? `Setup ${all - setup.left} of ${all}` : 'Setup done'}
      </button>
    </div>
  )
}

/* ---------- Campaigns ---------- */

const STATUS: Record<string, string> = { SENT: 'Sent', SENDING: 'Sending', DRAFT: 'Draft', SCHEDULED: 'Scheduled', CANCELLED: 'Cancelled' }

const STATUS_OPTS: [string, string][] = [['DRAFT', 'Draft'], ['SCHEDULED', 'Scheduled'], ['SENDING', 'Sending'], ['SENT', 'Sent'], ['CANCELLED', 'Cancelled']]
const sentLine = (c: Campaign) =>
  c.status === 'SENT' || c.status === 'SENDING' ? `Sent ${ago(c.sentAt)}` : c.status === 'SCHEDULED' ? `Sends ${fmtWhen(c.scheduledFor)}` : `Edited ${ago(c.createdAt)}`

export function Campaigns({ project }: { project: string }) {
  const [rev, setRev] = useState(0)
  const { data, error } = useApi<{ data: Campaign[]; total: number }>(`${project}/campaigns?limit=100`, rev)
  const sub = useSub()
  const [editing, setEditing] = useState<Campaign | 'new' | null>(null)
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<string[]>([])
  const [view, setView] = useView('campaigns')
  if (error) return <Failed error={error} />
  const done = () => { setEditing(null); setRev((r) => r + 1) }
  if (editing) return <CampaignEditor project={project} draft={editing === 'new' ? null : editing} onClose={done} />
  if (sub) return <CampaignPage project={project} id={sub} onEdit={setEditing} />

  const all = data?.data || []
  const needle = q.trim().toLowerCase()
  const list = all.filter((c) => (!status.length || status.includes(c.status)) && (!needle || `${c.name} ${c.subject}`.toLowerCase().includes(needle)))
  // Drafts open in the editor, everything else on its results page.
  const open = (c: Campaign) => (c.status === 'DRAFT' ? setEditing(c) : (location.hash = `campaigns/${c.id}`))
  const rate = (c: Campaign, n: number) => (c.sentCount ? fmtPct(pct(n, c.deliveredCount || c.sentCount)) : '–')

  return (
    <>
      <Head title="Campaigns" sub={`One-off emails sent to a segment.${data ? ` ${fmtNum(all.length)} in all.` : ''}`}><button className="pill" onClick={() => setEditing('new')}><Icon name="plus" />New campaign</button></Head>
      <div className="filters">
        <SearchBox value={q} onChange={setQ} placeholder="Search campaigns" />
        <FilterMenu label="Status" options={STATUS_OPTS} value={status} onChange={setStatus} />
        <ViewToggle value={view} onChange={setView} />
      </div>
      {!data ? <Loading /> : !all.length ? <div className="card empty">No campaigns yet. A campaign is one email to a segment, like a launch note or a monthly update.</div>
        : !list.length ? <div className="card empty">No campaign matches.</div>
        : view === 'grid' ? (
          <div className="card-grid">
            {list.map((c) => (
              <button key={c.id} className="item-card" onClick={() => open(c)}>
                <span className="item-top"><b>{c.name}</b><span className={`pill-s ${c.status.toLowerCase()}`}>{STATUS[c.status] || c.status}</span></span>
                <span className="item-sub">{preview(c.subject)}</span>
                {c.sentCount ? (
                  <span className="item-nums"><span><b>{fmtNum(c.sentCount)}</b> sent</span><span><b>{rate(c, c.openedCount)}</b> opened</span><span><b>{rate(c, c.clickedCount)}</b> clicked</span></span>
                ) : <span className="item-nums faint">{c.status === 'DRAFT' ? 'Not sent yet' : ' '}</span>}
                <span className="item-foot"><span><Icon name="users" />{c.segment?.name || 'Everyone'}</span><span>{sentLine(c)}</span></span>
              </button>
            ))}
          </div>
        ) : (
          <section className="card flush">
            <table className="table">
              <thead><tr><th>Campaign</th><th>Status</th><th>Audience</th><th className="r">Sent to</th><th className="r">Opened</th><th className="r">Clicked</th><th className="r">Date</th></tr></thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.id} onClick={() => open(c)}>
                    <td><b>{c.name}</b><small>{preview(c.subject)}</small></td>
                    <td><span className={`pill-s ${c.status.toLowerCase()}`}>{STATUS[c.status] || c.status}</span></td>
                    <td className="faint">{c.segment?.name || 'Everyone'}</td>
                    <td className="r num">{c.totalRecipients ? fmtNum(c.totalRecipients) : '–'}</td>
                    <td className="r num">{rate(c, c.openedCount)}</td>
                    <td className="r num">{rate(c, c.clickedCount)}</td>
                    <td className="r faint">{fmtDate(c.sentAt || c.scheduledFor || c.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
    </>
  )
}

function CampaignPage({ project, id, onEdit }: { project: string; id: string; onEdit: (c: Campaign) => void }) {
  const { data, error } = useApi<{ data: Campaign & { replyTo?: string; segment?: { name: string; memberCount?: number } | null } }>(`${project}/campaigns/${id}`)
  const back = { label: 'Campaigns', onClick: () => { location.hash = 'campaigns' } }
  if (error) return <><Head title="Campaign" back={back} /><Failed error={error} /></>
  if (!data) return <Loading />
  const c = data.data
  const of = c.sentCount || c.totalRecipients
  const when = (iso?: string | null) => iso ? new Date(iso).toLocaleString('en-US', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''
  const nums = [
    { k: 'Delivered', n: c.deliveredCount }, { k: 'Clicked', n: c.clickedCount }, { k: 'Bounced', n: c.bouncedCount },
    { k: 'Spam reports', n: c.complainedCount }, { k: 'Unsubscribed', n: c.unsubscribedCount },
  ]
  const editable = c.status === 'DRAFT' || c.status === 'SCHEDULED'
  return (
    <>
      <Head title={c.name} back={back}>
        <span className={`pill-s ${c.status.toLowerCase()}`}>{STATUS[c.status] || c.status}</span>
        {editable && <button className="pill" onClick={() => onEdit(c)}>{c.status === 'DRAFT' ? 'Edit and send' : 'Edit or reschedule'}</button>}
      </Head>
      {c.sentCount > 0 ? (
        <section className="card results">
          <h2>Results</h2>
          <p className="faint small">Sent to {fmtNum(of)} contacts on {when(c.sentAt)}.</p>
          <div className="results-big"><b>{fmtNum(c.openedCount)}</b><span>opens</span></div>
          <p className="faint small">{fmtPct(pct(c.openedCount, c.deliveredCount || of))} open rate, measured against the {fmtNum(c.deliveredCount || of)} emails delivered.</p>
          <div className="results-row">
            {nums.map((x) => <div key={x.k}><span>{x.k}</span><b>{fmtNum(x.n)}<small>{fmtPct(pct(x.n, of))}</small></b></div>)}
          </div>
        </section>
      ) : <div className="card empty">{c.status === 'SCHEDULED' ? `Scheduled for ${when(c.scheduledFor)}. Results show up here once it sends.` : 'Not sent yet. Results show up here once it sends.'}</div>}
      <div className="grid-2 detail">
        <Preview title={preview(c.subject)} sub={<>From {c.fromName ? `${c.fromName} <${c.from}>` : c.from}</>} html={c.body} />
        <section className="card info">
          <h2>Campaign info</h2>
          <dl>
            <dt>Audience</dt><dd><Icon name="users" />{c.segment?.name || 'Everyone'}{c.segment?.memberCount !== undefined && <small>{fmtNum(c.segment.memberCount)} contacts now</small>}</dd>
            <dt>From</dt><dd>{c.fromName ? `${c.fromName} <${c.from}>` : c.from}</dd>
            {c.replyTo && <><dt>Replies go to</dt><dd>{c.replyTo}</dd></>}
            {c.sentAt && <><dt>Sent on</dt><dd><Icon name="send" />{when(c.sentAt)}</dd></>}
            {!c.sentAt && c.scheduledFor && <><dt>Sends on</dt><dd><Icon name="clock" />{when(c.scheduledFor)}</dd></>}
            <dt>Created</dt><dd>{when(c.createdAt)}</dd>
          </dl>
        </section>
      </div>
    </>
  )
}

const fmtWhen = (iso?: string | null) => iso ? new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''
// datetime-local wants local time without a zone.
const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)

// Date and time picker: a month grid plus 15-minute slots. Value is local "YYYY-MM-DDTHH:mm".
function WhenPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const sel = value ? new Date(value) : new Date()
  const [month, setMonth] = useState(new Date(sel.getFullYear(), sel.getMonth(), 1))
  const times = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc) }
  }, [open])
  useEffect(() => {
    const t = times.current, on = t?.querySelector<HTMLElement>('.on')
    if (t && on) t.scrollTop = on.offsetTop - t.offsetTop - t.clientHeight / 2 + on.clientHeight / 2
  }, [open, value])

  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const set = (d: Date) => onChange(toLocalInput(d))
  const pickDay = (d: Date) => {
    const n = new Date(d.getFullYear(), d.getMonth(), d.getDate(), sel.getHours(), sel.getMinutes())
    set(n < now ? new Date(Math.ceil((now.getTime() + 60000) / 900000) * 900000) : n)
  }
  const first = new Date(month); first.setDate(1 - first.getDay())
  const days = Array.from({ length: 42 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i))
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  const slots = Array.from({ length: 96 }, (_, i) => new Date(sel.getFullYear(), sel.getMonth(), sel.getDate(), 0, i * 15))
  const fmtT = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  const quick = [
    ['In 1 hour', new Date(Math.ceil((now.getTime() + 3600000) / 900000) * 900000)],
    ['Tomorrow 9 AM', new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9)],
    ['Monday 9 AM', new Date(now.getFullYear(), now.getMonth(), now.getDate() + ((8 - now.getDay()) % 7 || 7), 9)],
  ] as const

  return (
    <div className="when" ref={box}>
      <button type="button" className="when-btn" onClick={() => setOpen(!open)}>
        <svg className="ico" viewBox="0 0 24 24" aria-hidden><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
        {sel.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} at {fmtT(sel)}
      </button>
      {open && (
        <div className="when-pop" role="dialog" aria-label="Pick a date and time">
          <div className="when-quick">{quick.map(([k, d]) => <button type="button" key={k} onClick={() => { set(d); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)) }}>{k}</button>)}</div>
          <div className="when-body">
            <div className="cal">
              <div className="cal-head">
                <b>{month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</b>
                <button type="button" className="icon-btn" aria-label="Previous month" disabled={month <= new Date(today.getFullYear(), today.getMonth(), 1)}
                  onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><svg className="ico" viewBox="0 0 24 24"><path d="m15 6-6 6 6 6" /></svg></button>
                <button type="button" className="icon-btn" aria-label="Next month"
                  onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><svg className="ico" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg></button>
              </div>
              <div className="cal-grid">
                {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i} className="cal-dow">{d}</span>)}
                {days.map((d) => (
                  <button type="button" key={d.toISOString()} disabled={d < today}
                    className={`${d.getMonth() !== month.getMonth() ? 'out' : ''} ${sameDay(d, sel) ? 'on' : ''} ${sameDay(d, today) ? 'today' : ''}`}
                    onClick={() => pickDay(d)}>{d.getDate()}</button>
                ))}
              </div>
            </div>
            <div className="times" ref={times}>
              {slots.map((t) => (
                <button type="button" key={t.getTime()} disabled={t < now} className={t.getHours() === sel.getHours() && t.getMinutes() === sel.getMinutes() ? 'on' : ''}
                  onClick={() => set(t)}>{fmtT(t)}</button>
              ))}
            </div>
          </div>
          <div className="when-foot">
            <span className="faint small">{new Date().toLocaleTimeString('en-US', { timeZoneName: 'long' }).split(' ').slice(2).join(' ')}</span>
            <button type="button" className="pill sm-pill" onClick={() => setOpen(false)}>Done</button>
          </div>
        </div>
      )}
    </div>
  )
}

// Text is styled in the brand's look (src/brandmail.mjs); text that starts with "<" is hand-written HTML, sent as written.
const isHtml = (t: string) => /^\s*</.test(t)
export const toHtml = (t: string, brand = '', subject = '') => (isHtml(t) ? t : render(t, brand, subject))
export const fromHtml = (h: string) => sourceText(h) ?? h
export const previewDoc = (h: string) => (/<html/i.test(h) ? preview(h) : `<body style="margin:20px">${preview(h)}</body>`)

const DESKTOP_W = 720, PREVIEW_H = 'min(720px, calc(100vh - 200px))'
/** The email preview, at phone width or desktop width (desktop is drawn at 720px and scaled to fit). */
export function Preview({ title, sub, html }: { title: string; sub?: React.ReactNode; html: string }) {
  const [desk, setDesk] = useState(() => localStorage.getItem('mr-preview') === 'desktop')
  // Desktop renders the email at a real desktop width and scales it to fit the column; the page layout never moves.
  const frame = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(1)
  useEffect(() => {
    const el = frame.current
    if (!el) return
    const ro = new ResizeObserver(() => setFit(Math.min(1, el.clientWidth / DESKTOP_W)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const pick = (d: boolean) => { setDesk(d); localStorage.setItem('mr-preview', d ? 'desktop' : 'mobile') }
  const icon = (d: string) => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
  return (
    <section className={`card preview ${desk ? 'desk' : 'phone'}`}>
      <div className="card-head"><h2>{title}</h2>
        <span className="seg-toggle" role="group" aria-label="Preview size">
          <button type="button" className={desk ? '' : 'on'} onClick={() => pick(false)} aria-label="Mobile preview" title="Mobile">{icon('M8 2.5h8a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5ZM11 18.5h2')}</button>
          <button type="button" className={desk ? 'on' : ''} onClick={() => pick(true)} aria-label="Desktop preview" title="Desktop">{icon('M3.5 4.5h17a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-17a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1ZM9 20.5h6M12 16.5v4')}</button>
        </span>
      </div>
      {sub && <p className="faint small">{sub}</p>}
      {/* Sandboxed: the email body is HTML, never allowed to run scripts. */}
      <div className="frame" ref={frame}>
        <iframe title="Email preview" sandbox="" srcDoc={previewDoc(html)}
          style={desk ? { width: DESKTOP_W, height: `calc(${PREVIEW_H} / ${fit})`, transform: `scale(${fit})`, transformOrigin: 'top left', marginBottom: `calc(${PREVIEW_H} - ${PREVIEW_H} / ${fit})` } : undefined} />
      </div>
    </section>
  )
}

/** The message box: write text in the brand's style, or switch to HTML and edit the full email. */
export function BodyField({ value, onChange, brand, subject, rows = 14, placeholder }: { value: string; onChange: (v: string) => void; brand: string; subject: string; rows?: number; placeholder?: string }) {
  const html = isHtml(value)
  const last = useRef<{ text: string; html: string } | null>(null)
  const toggle = (want: boolean) => {
    if (want === html) return
    if (want) { const h = stripMark(render(value, brand, subject)); last.current = { text: value, html: h }; return onChange(h) }
    const back = sourceText(value) ?? (last.current?.html === value ? last.current.text : null)
    if (back !== null) return onChange(back)
    if (confirm('Switch back to text? Your HTML changes will be lost.')) onChange(last.current?.text ?? '')
  }
  return (
    <>
      <span className="body-head"><span>Message</span>
        <span className="seg-toggle">{(['Text', 'HTML'] as const).map((m) => <button key={m} type="button" className={(m === 'HTML') === html ? 'on' : ''} onClick={() => toggle(m === 'HTML')}>{m}</button>)}</span>
      </span>
      <textarea className={html ? 'mono' : ''} value={value} onChange={(e) => onChange(e.target.value)} rows={html ? Math.max(rows, 18) : rows} spellCheck={!html}
        placeholder={html ? '<!doctype html>…' : placeholder ?? 'Hi {{firstName | default: "there"}},\n\nA blank line starts a new paragraph. [Button text](https://link) at the end of a paragraph becomes a button.'} />
    </>
  )
}

function CampaignEditor({ project, draft, onClose }: { project: string; draft: Campaign | null; onClose: () => void }) {
  const brand = useApi<Project[]>('projects').data?.find((p) => p.id === project)
  const segs = useApi<Segment[]>(`${project}/segments`).data || []
  const [id, setId] = useState(draft?.id || '')
  const [f, setF] = useState({
    name: draft?.name || '', subject: draft?.subject || '', fromName: draft?.fromName || '',
    from: draft?.from || '', segmentId: (draft as Campaign & { segmentId?: string })?.segmentId || '', text: draft ? fromHtml(draft.body) : '',
  })
  const [testTo, setTestTo] = useState('')
  const scheduled = draft?.status === 'SCHEDULED'
  const [when, setWhen] = useState(scheduled && draft?.scheduledFor ? toLocalInput(new Date(draft.scheduledFor)) : '')
  const [picking, setPicking] = useState(scheduled)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({})
  const from = f.from || (brand ? `hello@${brand.domain}` : '')
  const fromName = f.fromName || brand?.name || ''
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
  const seg = segs.find((s) => s.id === f.segmentId)
  const ready = f.subject.trim() && f.text.trim() && from

  const save = async () => {
    const body = {
      name: f.name.trim() || f.subject.trim(), subject: f.subject.trim(), body: toHtml(f.text, project, f.subject.trim()), from, fromName,
      audienceType: f.segmentId ? 'SEGMENT' : 'ALL', ...(f.segmentId ? { segmentId: f.segmentId } : {}),
    }
    if (id) { await post(`${project}/campaigns/${id}`, body, 'PUT'); return id }
    const r = await post<{ data?: { id: string }; id?: string }>(`${project}/campaigns`, body)
    const nid = r.data?.id || r.id || ''
    setId(nid)
    return nid
  }
  const run = (what: string, fn: () => Promise<string | void>) => async () => {
    setBusy(what); setMsg({})
    try { const ok = await fn(); if (ok) setMsg({ ok }) } catch (e) { setMsg({ err: (e as Error).message }) } finally { setBusy('') }
  }
  const saveDraft = run('save', async () => { await save(); return 'Saved as a draft.' })
  const sendTest = run('test', async () => {
    const cid = await save()
    await post(`${project}/campaigns/${cid}/test`, { email: testTo.trim() })
    return `Test sent to ${testTo.trim()}.`
  })
  const sendNow = run('send', async () => {
    const who = seg ? `${seg.name} (${fmtNum(seg.memberCount)} people)` : 'everyone in this brand\'s audience'
    if (!confirm(`Send "${f.subject.trim()}" to ${who} now? This can't be undone.`)) return
    const cid = await save()
    await post(`${project}/campaigns/${cid}/send`, {})
    onClose()
  })
  const schedule = run('schedule', async () => {
    const at = new Date(when)
    if (!(at.getTime() > Date.now() + 60000)) throw new Error('Pick a time at least a minute from now')
    const who = seg ? `${seg.name} (${fmtNum(seg.memberCount)} people)` : 'everyone in this brand\'s audience'
    if (!confirm(`Send "${f.subject.trim()}" to ${who} on ${fmtWhen(at.toISOString())}?`)) return
    const cid = await save()
    await post(`${project}/campaigns/${cid}/send`, { scheduledFor: at.toISOString() })
    onClose()
  })
  const unschedule = run('cancel', async () => {
    if (!confirm('Cancel this scheduled send? It goes back to your drafts.')) return
    await post(`${project}/campaigns/${id}/cancel`, {})
    const copy = await post<{ data?: { id: string }; id?: string }>(`${project}/campaigns/${id}/duplicate`, {})
    const cid = copy.data?.id || copy.id
    if (cid) await post(`${project}/campaigns/${cid}`, { name: f.name.trim() || f.subject.trim() }, 'PUT')
    onClose()
  })
  const remove = run('delete', async () => {
    if (!confirm('Delete this draft?')) return
    await post(`${project}/campaigns/${id}`, {}, 'DELETE')
    onClose()
  })

  return (
    <>
      <Head title={draft ? 'Edit campaign' : 'New campaign'}><button className="ghost sm" onClick={onClose}>Back to campaigns</button></Head>
      <div className="grid-2 editor">
        <section className="card">
          <div className="add-grid">
            <label className="wide"><span>Subject</span><input value={f.subject} onChange={set('subject')} placeholder="What's new this week" /></label>
            <label><span>From name</span><input value={f.fromName} onChange={set('fromName')} placeholder={brand?.name} /></label>
            <label><span>From address</span>
              <select value={from} onChange={set('from')}>
                {[...new Set([from, ...(brand?.mailboxes || [])])].filter(Boolean).map((m) => <option key={m}>{m}</option>)}
              </select>
            </label>
            <label className="wide"><span>Send to</span>
              <select value={f.segmentId} onChange={set('segmentId')}>
                <option value="">Everyone</option>
                {segs.map((s) => <option key={s.id} value={s.id}>{s.name} ({fmtNum(s.memberCount)})</option>)}
              </select>
            </label>
            <label className="wide"><BodyField value={f.text} onChange={(text) => setF({ ...f, text })} brand={project} subject={f.subject} /></label>
            <label className="wide"><span>Internal name <i className="faint">(optional)</i></span><input value={f.name} onChange={set('name')} placeholder={f.subject || 'Defaults to the subject'} /></label>
          </div>
          {msg.err && <p className="bad small">{msg.err}</p>}
          {msg.ok && <p className="small ok">{msg.ok}</p>}
          <div className="editor-actions">
            {id && !scheduled && <button className="ghost sm danger" onClick={remove} disabled={!!busy}>Delete draft</button>}
            {scheduled && <button className="ghost sm danger" onClick={unschedule} disabled={!!busy}>{busy === 'cancel' ? 'Cancelling…' : 'Cancel schedule'}</button>}
            <span className="grow" />
            <button className="ghost sm" onClick={saveDraft} disabled={!!busy || !ready}>{busy === 'save' ? 'Saving…' : scheduled ? 'Save changes' : 'Save draft'}</button>
            {!picking && <button className="ghost sm" onClick={() => { setPicking(true); if (!when) setWhen(toLocalInput(new Date(Math.ceil((Date.now() + 3600000) / 900000) * 900000))) }} disabled={!!busy || !ready}>Schedule</button>}
            <button className="pill" onClick={sendNow} disabled={!!busy || !ready}>{busy === 'send' ? 'Sending…' : 'Send now'}</button>
          </div>
          {picking && (
            <div className="test-row">
              <WhenPicker value={when} onChange={setWhen} />
              <button className="pill sm-pill" onClick={schedule} disabled={!!busy || !ready || !when}>{busy === 'schedule' ? 'Scheduling…' : scheduled ? 'Reschedule' : 'Schedule'}</button>
              {!scheduled && <button className="ghost sm" onClick={() => setPicking(false)}>Cancel</button>}
            </div>
          )}
          <div className="test-row">
            <input value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="you@example.com" type="email" />
            <button className="ghost sm" onClick={sendTest} disabled={!!busy || !ready || !/^\S+@\S+\.\S+$/.test(testTo)}>{busy === 'test' ? 'Sending…' : 'Send test'}</button>
          </div>
        </section>
        <Preview title={preview(f.subject) || 'Subject'} sub={<>From {fromName} &lt;{from}&gt;</>} html={toHtml(f.text || '', project, f.subject)} />
      </div>
    </>
  )
}

// Show Liquid tags the way a reader without a first name sees them.
// A tag without a default is empty for them, so it shows as [firstName] instead.
export const preview = (html: string) => html.replace(/\{\{\s*(\w+)\s*(?:\|\s*default:\s*"([^"]*)"\s*)?\}\}/g, (_, name, fallback) => fallback ?? `[${name}]`)

/* ---------- Audience ---------- */

export function Audience({ project }: { project: string }) {
  const [tab, setTab] = useState<'contacts' | 'segments'>('contacts')
  const [segRev, setSegRev] = useState(0)
  const segs = useApi<Segment[]>(`${project}/segments`, segRev)
  const count = useApi<{ total: number }>(`${project}/contacts?limit=1`)
  return (
    <>
      <Head title="Audience" soft="contacts and segments" />
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'contacts'} onClick={() => setTab('contacts')}>Contacts <small>{count.data?.total ?? ''}</small></button>
        <button role="tab" aria-selected={tab === 'segments'} onClick={() => setTab('segments')}>Segments <small>{segs.data?.length ?? ''}</small></button>
      </div>
      {tab === 'contacts' ? <Contacts project={project} /> : <Segments state={segs} project={project} onChange={() => setSegRev((r) => r + 1)} />}
    </>
  )
}

function AddContact({ project, onDone, onCancel }: { project: string; onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState({ email: '', firstName: '', subscribed: true })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { await post(`${project}/contacts`, { email: f.email.trim(), subscribed: f.subscribed, data: f.firstName.trim() ? { firstName: f.firstName.trim() } : {} }); onDone() }
    catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <form className="add-domain contact-form" onSubmit={save}>
      <div className="add-grid">
        <label><span>Email</span><input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} disabled={busy} autoFocus /></label>
        <label><span>First name (optional)</span><input value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} disabled={busy} /></label>
      </div>
      <label className="check small"><input type="checkbox" checked={f.subscribed} onChange={(e) => setF({ ...f, subscribed: e.target.checked })} /> They agreed to get marketing email (campaigns go only to subscribed contacts)</label>
      {err && <p className="bad small">{err}</p>}
      <div className="add-actions">
        <button className="pill" disabled={busy || !f.email.trim()}>{busy ? 'Adding…' : 'Add contact'}</button>
        <button type="button" className="ghost sm" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

// CSV import: OpenMail passes the file to the mail server, which imports it in the background.
function ImportContacts({ project, onDone, onCancel }: { project: string; onDone: () => void; onCancel: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [ok, setOk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({})
  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!file) return
    if (file.size > 5e6) return setMsg({ err: 'That file is over 5 MB. Split it into smaller files.' })
    setBusy(true); setMsg({})
    try {
      const r = await fetch(`/api/${project}/contacts/import`, { method: 'POST', headers: { 'content-type': 'text/csv' }, body: await file.text() })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error?.message || j.error || j.message || `Import failed (${r.status})`)
      setMsg({ ok: 'Importing. New contacts show up here within a minute; rows without a valid email are skipped.' })
      setFile(null); setOk(false)
      setTimeout(onDone, 4000); setTimeout(onDone, 15000)
    } catch (e) { setMsg({ err: (e as Error).message }) } finally { setBusy(false) }
  }
  return (
    <form className="add-domain contact-form" onSubmit={send}>
      <p className="small">A CSV file with an <b>email</b> column. Optional: <b>subscribed</b> (yes or no). Every other column, like firstname or plan, is saved on the contact for segments. Existing contacts are updated, not duplicated.</p>
      <input type="file" accept=".csv,text/csv" onChange={(e) => { setFile(e.target.files?.[0] || null); setMsg({}) }} disabled={busy} aria-label="CSV file" />
      <label className="check small"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> Everyone in this file agreed to get email from this brand</label>
      {msg.err && <p className="bad small">{msg.err}</p>}
      {msg.ok && <p className="ok-text small">{msg.ok}</p>}
      <div className="add-actions">
        <button className="pill" disabled={busy || !file || !ok}>{busy ? 'Uploading…' : 'Import'}</button>
        <button type="button" className="ghost sm" onClick={onCancel}>Close</button>
      </div>
    </form>
  )
}

function Contacts({ project }: { project: string }) {
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [cursors, setCursors] = useState<string[]>([])
  const qs = new URLSearchParams({ limit: '25' })
  if (search) qs.set('search', search)
  if (cursors.length) qs.set('cursor', cursors.at(-1)!)
  const [rev, setRev] = useState(0)
  const { data, error, loading } = useApi<{ data: Contact[]; total: number; cursor: string; hasMore: boolean }>(`${project}/contacts?${qs}`, rev)
  const [panel, setPanel] = useState<'' | 'add' | 'import'>('')
  const refresh = () => setRev((r) => r + 1)
  const remove = async (c: Contact) => {
    if (!confirm(`Remove ${c.email} from this brand's contacts? Their history goes with them.`)) return
    await post(`${project}/contacts/${c.id}`, {}, 'DELETE'); refresh()
  }

  return (
    <section className="card flush">
      <form className="search" onSubmit={(e) => { e.preventDefault(); setCursors([]); setSearch(q.trim()) }}>
        <input type="search" placeholder="Search by email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search contacts" />
        {data && <span className="faint small">{fmtNum(data.total)} {search ? 'found' : 'contacts'}</span>}
        <span className="search-actions">
          <button type="button" className={`ghost sm ${panel === 'add' ? 'on' : ''}`} onClick={() => setPanel(panel === 'add' ? '' : 'add')}>Add contact</button>
          <button type="button" className={`ghost sm ${panel === 'import' ? 'on' : ''}`} onClick={() => setPanel(panel === 'import' ? '' : 'import')}>Import CSV</button>
        </span>
      </form>
      {panel === 'add' && <AddContact project={project} onDone={() => { setPanel(''); refresh() }} onCancel={() => setPanel('')} />}
      {panel === 'import' && <ImportContacts project={project} onDone={refresh} onCancel={() => setPanel('')} />}
      {error ? <Failed error={error} /> : !data ? <Loading /> : !data.data.length ? <div className="empty">No contacts match.</div> : (
        <table className="table">
          <thead><tr><th>Contact</th><th>Status</th><th>Tags</th><th className="r">Added</th><th aria-label="Actions" /></tr></thead>
          <tbody>
            {data.data.map((c) => (
              <tr key={c.id} className="static">
                <td><b>{c.data?.firstName || c.email.split('@')[0]}</b><small>{c.email}</small></td>
                <td><span className={`pill-s ${c.subscribed ? 'sent' : 'draft'}`}>{c.subscribed ? 'Subscribed' : 'Not subscribed'}</span></td>
                <td>{Object.entries(c.data || {}).filter(([k, v]) => k !== 'firstName' && v !== 'none').map(([k, v]) => <span key={k} className="chip">{k}: {v}</span>)}</td>
                <td className="r faint">{fmtDate(c.createdAt)}</td>
                <td className="r"><button className="link-btn faint" onClick={() => remove(c)} aria-label={`Remove ${c.email}`}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="pager">
        <button className="ghost" disabled={!cursors.length || loading} onClick={() => setCursors((c) => c.slice(0, -1))}>Previous</button>
        <button className="ghost" disabled={!data?.hasMore || loading} onClick={() => data && setCursors((c) => [...c, data.cursor])}>Next</button>
      </div>
    </section>
  )
}

function Segments({ state, project, onChange }: { state: { data?: Segment[]; error?: string }; project: string; onChange: () => void }) {
  const [openId, setOpenId] = useState<string | null>(null)
  const [editing, setEditing] = useState<'new' | string | null>(null)
  useEffect(() => { setEditing(null); setOpenId(null) }, [project])
  if (state.error) return <Failed error={state.error} />
  if (!state.data) return <Loading />
  const open = state.data.find((s) => s.id === openId) || state.data[0]
  const done = (id?: string) => { setEditing(null); if (id) setOpenId(id); onChange() }
  return (
    <div className="split">
      <section className="card flush list">
        <button className="list-add" onClick={() => setEditing('new')}>+ New segment</button>
        {state.data.map((s) => (
          <button key={s.id} className={open?.id === s.id && editing !== 'new' ? 'on' : ''} onClick={() => { setOpenId(s.id); setEditing(null) }}>
            <span>{s.name}</span><b className="num">{fmtNum(s.memberCount)}</b>
          </button>
        ))}
      </section>
      <section className="card">
        {editing ? (
          <>
            <div className="card-head"><h2>{editing === 'new' ? 'New segment' : `Edit ${open?.name}`}</h2></div>
            <SegmentEditor key={editing} project={project} seg={editing === 'new' ? null : open || null} others={state.data.filter((s) => s.id !== editing && s.type === 'DYNAMIC')} onDone={done} />
          </>
        ) : open ? (
          <>
            <div className="card-head"><h2>{open.name}</h2><button className="ghost sm" onClick={() => setEditing(open.id)}>Edit</button></div>
            <p className="faint small">{fmtNum(open.memberCount)} people, {open.type === 'DYNAMIC' ? 'keeps itself up to date' : 'fixed list'}</p>
            {open.condition && <div className="rule"><Rule c={open.condition} /></div>}
          </>
        ) : <div className="empty">No segments yet. Make one to target a campaign.</div>}
      </section>
    </div>
  )
}

// Turn Plunk's condition tree into readable chips: "plan is pro AND (trial is missing OR ...)".
function Rule({ c }: { c: Condition }) {
  const parts = c.groups.map((g, i) => {
    const bits = [
      ...g.filters.map((f, j) => <span key={j} className="chip">{says(f)}</span>),
      ...(g.conditions ? [<span key="n" className="nest">(<Rule c={g.conditions} />)</span>] : []),
    ]
    return <span key={i} className="rule-group">{bits}</span>
  })
  return <>{parts.flatMap((p, i) => (i ? [<b key={`l${i}`} className="logic">{c.logic}</b>, p] : [p]))}</>
}

function says(f: Filter) {
  const field = f.field.replace(/^data\./, '')
  const ev: Record<string, string> = { 'email.opened': 'opened an email', 'email.clicked': 'clicked an email', 'email.sent': 'was sent an email', 'email.bounced': 'bounced' }
  if (ev[f.field]) {
    const when = f.value ? ` in the last ${f.value} ${f.unit || 'days'}` : ''
    if (f.operator.startsWith('not')) return `never ${ev[f.field]}${when}`
    return `${ev[f.field]}${when}`
  }
  const op: Record<string, string> = { equals: 'is', notEquals: 'is not', notExists: 'is empty', exists: 'is set', contains: 'contains' }
  return `${field} ${op[f.operator] || f.operator}${f.value !== undefined ? ` ${f.value}` : ''}`
}
