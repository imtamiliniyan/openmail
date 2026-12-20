import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useApi, fmtNum, fmtPct, fmtDate, TZ } from './api'
import { Icon } from './App'
import { Head, Loading, Failed, Preview } from './pages'

/* ---------- Shared controls ---------- */

// Closes a popover on a click outside it or on Escape.
function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [open, close])
  return ref
}

// A dashed "+ Type" chip that opens a checkbox list. Shows what's picked once something is.
export function FilterMenu({ label, options, value, onChange }: { label: string; options: [string, string][]; value: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useOutside(open, () => setOpen(false))
  const picked = options.filter(([k]) => value.includes(k)).map(([, v]) => v)
  return (
    <div className="filter" ref={ref}>
      <button className={`filter-chip ${picked.length ? 'set' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon name="pluscircle" />{label}
        {picked.length > 0 && <><span className="filter-sep" /><b>{picked.length > 2 ? `${picked.length} selected` : picked.join(', ')}</b></>}
      </button>
      {picked.length > 0 && <button className="filter-clear" onClick={() => onChange([])} aria-label={`Clear ${label}`}><Icon name="x" /></button>}
      {open && (
        <div className="pop" role="menu">
          <span className="pop-title">{label}</span>
          {options.map(([k, v]) => (
            <label key={k} className="pop-row">
              <input type="checkbox" checked={value.includes(k)} onChange={(e) => onChange(e.target.checked ? [...value, k] : value.filter((x) => x !== k))} />
              {v}
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

export type View = 'grid' | 'list'
export function useView(key: string): [View, (v: View) => void] {
  const [v, setV] = useState<View>(() => (localStorage.getItem(`view-${key}`) as View) || 'grid')
  return [v, (n) => { setV(n); localStorage.setItem(`view-${key}`, n) }]
}
export function ViewToggle({ value, onChange }: { value: View; onChange: (v: View) => void }) {
  return (
    <div className="view-toggle" role="radiogroup" aria-label="Layout">
      <button role="radio" aria-checked={value === 'grid'} aria-label="Grid" title="Grid" onClick={() => onChange('grid')}><Icon name="grid" /></button>
      <button role="radio" aria-checked={value === 'list'} aria-label="List" title="List" onClick={() => onChange('list')}><Icon name="list" /></button>
    </div>
  )
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="searchbox"><Icon name="search" /><input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} /></label>
  )
}

/* ---------- Activity ---------- */

export type Act = {
  id: string; type: string; timestamp: string; contactEmail?: string; contactId?: string
  metadata?: { subject?: string; from?: string; fromName?: string; replyTo?: string; sourceType?: string; campaignName?: string; campaignId?: string; emailId?: string; totalOpens?: number; eventName?: string; eventData?: Record<string, unknown> | null; workflowName?: string }
}

const KIND: Record<string, [string, string, string]> = {
  'email.sent': ['Sent', 'send', 'grey'],
  'email.delivered': ['Delivered', 'delivered', 'green'],
  'email.received': ['Received', 'inbox', 'grey'],
  'email.opened': ['Opened', 'eye', 'green'],
  'email.clicked': ['Clicked', 'click', 'blue'],
  'email.bounced': ['Bounced', 'bounce', 'red'],
  'email.complaint': ['Spam report', 'alert', 'red'],
  'contact.subscribed': ['Subscribed', 'userplus', 'green'],
  'contact.unsubscribed': ['Unsubscribed', 'userminus', 'amber'],
  'event.triggered': ['Event', 'bolt', 'violet'],
  'campaign.sent': ['Campaign sent', 'send', 'grey'],
  'campaign.scheduled': ['Scheduled', 'clock', 'grey'],
  'workflow.started': ['Automation started', 'flow', 'violet'],
  'workflow.completed': ['Automation done', 'flow', 'violet'],
  'workflow.email.scheduled': ['Email queued', 'clock', 'grey'],
  'transactional.scheduled': ['Email queued', 'clock', 'grey'],
}
export const kind = (t: string) => KIND[t] || [t.replace(/^[a-z]+\./, ''), 'pulse', 'grey']
const human = (s: string) => s.replace(/[-_.]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
export const actTitle = (a: Act) =>
  a.metadata?.subject || (a.metadata?.eventName && a.type === 'event.triggered' ? human(a.metadata.eventName) : '') || a.metadata?.workflowName || kind(a.type)[0]
const source = (m: Act['metadata']) =>
  m?.campaignName ? null : m?.sourceType === 'WORKFLOW' ? 'Automation' : m?.sourceType === 'TRANSACTIONAL' ? 'Transactional' : null

export const ActIcon = ({ type }: { type: string }) => { const [, ico, tone] = kind(type); return <span className={`act-ico ${tone}`}><Icon name={ico} /></span> }

const TYPE_GROUPS: [string, string][] = [['email', 'Emails'], ['event', 'Events'], ['contact', 'Subscriptions'], ['workflow', 'Workflows']]
const STATUSES: [string, string][] = [['email.sent', 'Sent'], ['email.delivered', 'Delivered'], ['email.opened', 'Opened'], ['email.clicked', 'Clicked'], ['email.bounced', 'Bounced'], ['email.complaint', 'Spam reports'], ['email.received', 'Received']]
const ALL_TYPES = Object.keys(KIND)

// Which types to ask Plunk for: picked statuses stand in for "Emails", other groups add all their types.
function typesFor(groups: string[], statuses: string[]) {
  if (!groups.length && !statuses.length) return ''
  const out = new Set(statuses)
  for (const g of groups) if (!(g === 'email' && statuses.length)) ALL_TYPES.filter((t) => t.startsWith(`${g}.`)).forEach((t) => out.add(t))
  if (groups.includes('event')) out.add('event.triggered')
  return [...out].join(',')
}

const dayLabel = (iso: string) => {
  const d = new Date(iso), now = new Date()
  const y = new Date(now); y.setDate(now.getDate() - 1)
  if (d.toDateString() === now.toDateString()) return 'Today'
  if (d.toDateString() === y.toDateString()) return 'Yesterday'
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
}
const whenLabel = (iso: string) => {
  const d = new Date(iso), s = (Date.now() - d.getTime()) / 1000
  if (d.toDateString() !== new Date().toDateString()) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  const h = Math.floor(s / 3600)
  return `${h} hour${h > 1 ? 's' : ''} ago`
}

export function Activity({ project }: { project: string }) {
  const [groups, setGroups] = useState<string[]>([])
  const [statuses, setStatuses] = useState<string[]>([])
  const [contact, setContact] = useState<{ id: string; email: string } | null>(null)
  const [items, setItems] = useState<Act[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [state, setState] = useState<'loading' | 'idle' | 'more' | string>('loading')
  const [openId, setOpenId] = useState<string | null>(null)
  const [preview, setPreview] = useState<Act | null>(null)

  const query = (c?: string | null) => {
    const q = new URLSearchParams({ limit: '40' })
    const t = typesFor(groups, statuses)
    if (t) q.set('types', t)
    if (contact) q.set('contactId', contact.id)
    if (c) q.set('cursor', c)
    return `/api/${project}/activity?${q}`
  }
  const load = (more: boolean) => {
    setState(more ? 'more' : 'loading')
    return fetch(query(more ? cursor : null)).then((r) => r.ok ? r.json() : Promise.reject(new Error(`Error ${r.status}`)))
  }
  useEffect(() => {
    let live = true
    load(false).then((r) => { if (!live) return; setItems(r.data); setCursor(r.hasMore ? r.cursor : null); setState('idle') })
      .catch((e) => live && setState(String(e.message)))
    return () => { live = false }
  }, [project, groups.join(), statuses.join(), contact?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const more = () => load(true).then((r) => { setItems((x) => [...x, ...r.data]); setCursor(r.hasMore ? r.cursor : null); setState('idle') }).catch((e) => setState(String(e.message)))

  const days: [string, Act[]][] = []
  for (const a of items) {
    const l = dayLabel(a.timestamp)
    if (days.at(-1)?.[0] === l) days.at(-1)![1].push(a); else days.push([l, [a]])
  }
  const filtered = groups.length || statuses.length || contact

  return (
    <>
      <Head title="Activity" sub="Every email, event and automation run for this brand, newest first. Open a row for the details." />
      <div className="filters">
        <FilterMenu label="Type" options={TYPE_GROUPS} value={groups} onChange={setGroups} />
        <FilterMenu label="Email status" options={STATUSES} value={statuses} onChange={setStatuses} />
        <ContactFilter project={project} value={contact} onChange={setContact} />
      </div>
      {state === 'loading' ? <Loading /> : state !== 'idle' && state !== 'more' ? <Failed error={state} /> : !items.length ? (
        <div className="card empty">{filtered ? 'Nothing matches these filters.' : 'No activity yet. Emails, opens, clicks and events show up here as they happen.'}</div>
      ) : (
        <section className="card flush act-list">
          {days.map(([day, list]) => (
            <div key={day}>
              <h3 className="act-day">{day}</h3>
              <ul>
                {list.map((a) => <ActRow key={a.id} a={a} open={openId === a.id} onToggle={() => setOpenId(openId === a.id ? null : a.id)} onPreview={() => setPreview(a)} />)}
              </ul>
            </div>
          ))}
          {cursor && <div className="act-more"><button className="ghost sm" onClick={more} disabled={state === 'more'}>{state === 'more' ? 'Loading…' : 'Show older activity'}</button></div>}
        </section>
      )}
      {preview && <EmailSheet project={project} a={preview} onClose={() => setPreview(null)} />}
    </>
  )
}

function ActRow({ a, open, onToggle, onPreview }: { a: Act; open: boolean; onToggle: () => void; onPreview: () => void }) {
  const m = a.metadata || {}
  const [name] = kind(a.type)
  const isEmail = a.type.startsWith('email.')
  const data = a.type === 'event.triggered' && m.eventData ? Object.entries(m.eventData) : []
  return (
    <li className={`act-row ${open ? 'open' : ''}`}>
      <button className="act-main" onClick={onToggle} aria-expanded={open}>
        <ActIcon type={a.type} />
        <span className="act-text">
          <span className="act-title"><b>{actTitle(a)}</b><span className="act-badge">{name}</span></span>
          <span className="act-sub">
            {a.contactEmail && <span>{a.contactEmail}</span>}
            {m.campaignName && <a href={`#campaigns/${m.campaignId}`} onClick={(e) => e.stopPropagation()}>Campaign: {m.campaignName}</a>}
            {source(m) && <span>{source(m)}</span>}
            {(m.totalOpens || 0) > 1 && <span>Opened {m.totalOpens} times</span>}
          </span>
        </span>
        <time dateTime={a.timestamp} title={new Date(a.timestamp).toLocaleString()}>{whenLabel(a.timestamp)}</time>
        <Icon name="chevron" />
      </button>
      {open && (
        <div className="act-detail">
          <dl>
            {isEmail && m.subject && <><dt>Subject</dt><dd>{m.subject}</dd></>}
            {isEmail && m.from && <><dt>From</dt><dd>{m.fromName ? `${m.fromName} <${m.from}>` : m.from}</dd></>}
            {a.contactEmail && <><dt>{isEmail ? 'To' : 'Contact'}</dt><dd>{a.contactEmail}</dd></>}
            {isEmail && m.replyTo && <><dt>Reply-to</dt><dd>{m.replyTo}</dd></>}
            {m.eventName && a.type === 'event.triggered' && <><dt>Event</dt><dd><code>{m.eventName}</code></dd></>}
            {data.map(([k, v]) => <span key={k} className="dl-pair"><dt>{k}</dt><dd>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd></span>)}
            <dt>When</dt><dd>{new Date(a.timestamp).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</dd>
          </dl>
          {m.emailId && <button className="ghost sm" onClick={onPreview}><Icon name="eye" />Preview email</button>}
        </div>
      )}
    </li>
  )
}

function EmailSheet({ project, a, onClose }: { project: string; a: Act; onClose: () => void }) {
  const { data, error } = useApi<{ body: string }>(`${project}/activity/emails/${a.metadata?.emailId}`)
  const ref = useOutside(true, onClose)
  return (
    <div className="sheet-back">
      <div className="sheet" ref={ref} role="dialog" aria-label="Email preview">
        <button className="icon-btn sheet-x" onClick={onClose} aria-label="Close preview"><Icon name="x" /></button>
        {error ? <Failed error={error} /> : !data ? <Loading /> : (
          <Preview title={a.metadata?.subject || 'Email'} sub={<>From {a.metadata?.fromName || a.metadata?.from}, to {a.contactEmail}</>} html={data.body} />
        )}
      </div>
    </div>
  )
}

function ContactFilter({ project, value, onChange }: { project: string; value: { id: string; email: string } | null; onChange: (v: { id: string; email: string } | null) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 250); return () => clearTimeout(t) }, [q])
  const ref = useOutside(open, () => setOpen(false))
  const res = useApi<{ data: { id: string; email: string }[] }>(open && debounced ? `${project}/contacts?search=${encodeURIComponent(debounced)}&limit=8` : null)
  return (
    <div className="filter" ref={ref}>
      <button className={`filter-chip ${value ? 'set' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon name="pluscircle" />Contact{value && <><span className="filter-sep" /><b>{value.email}</b></>}
      </button>
      {value && <button className="filter-clear" onClick={() => onChange(null)} aria-label="Clear contact"><Icon name="x" /></button>}
      {open && (
        <div className="pop wide">
          <label className="pop-search"><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by email" autoFocus /></label>
          {!debounced ? <p className="pop-note">Type part of an email address.</p>
            : res.loading ? <p className="pop-note">Searching…</p>
            : !res.data?.data.length ? <p className="pop-note">No contact matches.</p>
            : res.data.data.map((c) => <button key={c.id} className="pop-row" onClick={() => { onChange(c); setOpen(false) }}>{c.email}</button>)}
        </div>
      )}
    </div>
  )
}

/* ---------- Analytics ---------- */

type Rates = { sent: number; delivered: number; opened: number; clicked: number; bounced: number; complained: number; unsubscribed: number; deliveryRate: number; openRate: number; clickRate: number; clickToOpenRate: number; bounceRate: number; complaintRate: number; unsubscribeRate: number }
type Bucket = { bucket: string; sent: number; delivered: number; opened: number; clicked: number; bounced: number; complained: number; unsubscribed: number }
type Range = { key: string; from: Date; to: Date }
const DAY = 86400000

const startOfDay = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }
// Stable day bounds (midnight to midnight), so repeat loads hit Plunk's cache.
function preset(key: string): Range {
  const to = new Date(startOfDay(new Date()).getTime() + DAY)
  const days = key === 'today' ? 1 : Number(key)
  return { key, from: new Date(to.getTime() - days * DAY), to }
}

const METRICS: { k: keyof Rates; label: string; rate: boolean; series: (b: Bucket) => number; good: 'up' | 'down' }[] = [
  { k: 'sent', label: 'Sent', rate: false, series: (b) => b.sent, good: 'up' },
  { k: 'deliveryRate', label: 'Delivery rate', rate: true, series: (b) => r(b.delivered, b.sent), good: 'up' },
  { k: 'openRate', label: 'Open rate', rate: true, series: (b) => r(b.opened, b.delivered), good: 'up' },
  { k: 'clickRate', label: 'Click rate', rate: true, series: (b) => r(b.clicked, b.delivered), good: 'up' },
  { k: 'clickToOpenRate', label: 'Click-to-open', rate: true, series: (b) => r(b.clicked, b.opened), good: 'up' },
  { k: 'bounceRate', label: 'Bounce rate', rate: true, series: (b) => r(b.bounced, b.sent), good: 'down' },
  { k: 'complaintRate', label: 'Spam rate', rate: true, series: (b) => r(b.complained, b.delivered), good: 'down' },
  { k: 'unsubscribeRate', label: 'Unsubscribe rate', rate: true, series: (b) => r(b.unsubscribed, b.delivered), good: 'down' },
]
const r = (n: number, d: number) => (d ? (n / d) * 100 : 0)
const STREAMS: [string, string][] = [['TRANSACTIONAL', 'Transactional'], ['CAMPAIGN', 'Campaigns'], ['WORKFLOW', 'Automations']]

export function Analytics({ project }: { project: string }) {
  const [tab, setTab] = useState<'overview' | 'deliverability' | 'engagement' | 'audience'>('overview')
  const [range, setRange] = useState<Range>(() => preset('30'))
  const [stream, setStream] = useState<string[]>([])
  const days = Math.round((range.to.getTime() - range.from.getTime()) / DAY)
  const q = `from=${range.from.toISOString()}&to=${range.to.toISOString()}&tz=${encodeURIComponent(TZ)}${stream.length === 1 ? `&stream=${stream[0]}` : ''}`
  const lastDay = new Date(Math.min(range.to.getTime() - DAY, Date.now()))
  const fmtLong = (d: Date) => d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
  const span = days === 1 ? `${fmtLong(range.from)}, ${range.from.getFullYear()}, compared with the day before.`
    : `${fmtLong(range.from)} to ${fmtLong(lastDay)}, ${lastDay.getFullYear()}, compared with the ${days} days before.`

  return (
    <>
      <Head title="Analytics" sub={span} />
      <div className="filters">
        <div className="tabs flat" role="tablist">
          {(['overview', 'deliverability', 'engagement', 'audience'] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>
          ))}
        </div>
        <span className="grow" />
        <FilterMenu label="Stream" options={STREAMS} value={stream} onChange={(v) => setStream(v.slice(-1))} />
        <div className="seg-group" role="radiogroup" aria-label="Period">
          {[['today', 'Today'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days']].map(([k, l]) => (
            <button key={k} role="radio" aria-checked={range.key === k} onClick={() => setRange(preset(k))}>{l}</button>
          ))}
        </div>
        <RangePicker range={range} onApply={setRange} />
      </div>
      {tab === 'overview' && <OverviewTab project={project} q={q} onStream={(s) => setStream([s])} />}
      {tab === 'deliverability' && <DeliverabilityTab project={project} q={q} />}
      {tab === 'engagement' && <EngagementTab project={project} q={q} />}
      {tab === 'audience' && <AudienceTab project={project} q={q} />}
    </>
  )
}

const fmtV = (v: number, rate: boolean) => (rate ? fmtPct(v) : fmtNum(Math.round(v)))
function Delta({ now, prev, rate, good, hasPrev }: { now: number; prev: number; rate: boolean; good: 'up' | 'down'; hasPrev: boolean }) {
  if (!hasPrev) return <span className="delta none">No earlier data</span>
  const d = rate ? now - prev : prev ? ((now - prev) / prev) * 100 : 0
  if (Math.abs(d) < 0.05) return <span className="delta none">Same as before</span>
  const better = (d > 0) === (good === 'up')
  return <span className={`delta ${better ? 'good' : 'bad'}`}>{d > 0 ? '+' : '−'}{rate ? `${Math.abs(d).toFixed(1)} pts` : `${Math.round(Math.abs(d))}%`}</span>
}

function OverviewTab({ project, q, onStream }: { project: string; q: string; onStream: (s: string) => void }) {
  const ov = useApi<{ current: Rates; previous: Rates; streams: (Rates & { stream: string })[] }>(`${project}/analytics/overview?${q}`)
  const ts = useApi<{ granularity: string; current: Bucket[]; previous: Bucket[] }>(`${project}/analytics/timeseries?${q}`)
  const [pick, setPick] = useState(0)
  if (ov.error) return <Failed error={ov.error} />
  if (!ov.data) return <Loading />
  const { current: c, previous: p, streams } = ov.data
  const m = METRICS[pick]
  return (
    <>
      <section className="card flush">
        <div className="metric-strip" role="tablist" aria-label="Metric">
          {METRICS.map((x, i) => (
            <button key={x.k} role="tab" aria-selected={pick === i} onClick={() => setPick(i)}>
              <span>{x.label}</span>
              <b>{fmtV(c[x.k], x.rate)}</b>
              <Delta now={c[x.k]} prev={p[x.k]} rate={x.rate} good={x.good} hasPrev={p.sent > 0} />
            </button>
          ))}
        </div>
        <div className="chart-box">
          <div className="card-head"><h2>{m.label} by {ts.data?.granularity === 'hour' ? 'hour' : 'day'}</h2><span className="legend"><i className="k-line" />This period<i className="k-dash" />Previous period</span></div>
          {ts.error ? <Failed error={ts.error} /> : !ts.data ? <Loading /> : (
            <LineChart labels={ts.data.current.map((b) => b.bucket)} hourly={ts.data.granularity === 'hour'}
              current={ts.data.current.map(m.series)} previous={ts.data.previous?.map(m.series)} fmt={(v) => fmtV(v, m.rate)} rate={m.rate} />
          )}
        </div>
      </section>
      <section className="card flush">
        <div className="card-pad"><h2>By stream</h2><p className="faint small">App emails like receipts and trial notices should sit well above campaigns on every line. Click a stream to see only it.</p></div>
        <table className="table">
          <thead><tr><th>Stream</th><th className="r">Sent</th><th className="r">Delivered</th><th className="r">Opened</th><th className="r">Clicked</th><th className="r">Bounced</th><th className="r">Spam reports</th><th className="r">Unsubscribed</th></tr></thead>
          <tbody>
            {STREAMS.map(([k, l]) => {
              const s = streams.find((x) => x.stream === k)
              const v = (n?: number) => (s?.sent ? fmtPct(n || 0) : '–')
              return (
                <tr key={k} onClick={() => onStream(k)}>
                  <td><b>{l}</b></td><td className="r num">{fmtNum(s?.sent || 0)}</td><td className="r num">{v(s?.deliveryRate)}</td><td className="r num">{v(s?.openRate)}</td>
                  <td className="r num">{v(s?.clickRate)}</td><td className="r num">{v(s?.bounceRate)}</td><td className="r num">{v(s?.complaintRate)}</td><td className="r num">{v(s?.unsubscribeRate)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>
    </>
  )
}

function DeliverabilityTab({ project, q }: { project: string; q: string }) {
  const dv = useApi<{ hardBounces: number; softBounces: number; complaints: number; providers: { domain: string; sent: number; deliveryRate: number; openRate: number; bounceRate: number; complaintRate: number }[] }>(`${project}/analytics/deliverability?${q}`)
  const ov = useApi<{ current: Rates }>(`${project}/analytics/overview?${q}`)
  if (dv.error) return <Failed error={dv.error} />
  if (!dv.data) return <Loading />
  const c = ov.data?.current
  const ok = c ? c.bounceRate < 2 && c.complaintRate < 0.05 : true
  return (
    <>
      <div className="stat-row">
        <Stat icon="delivered" label="Delivery rate" value={c ? fmtPct(c.deliveryRate) : '…'} note={ok ? 'Healthy' : 'Needs a look'} tone={ok ? 'good' : 'warn'} />
        <Stat icon="bounce" label="Hard bounces" value={fmtNum(dv.data.hardBounces)} note="Address doesn't exist. Stopped for good." />
        <Stat icon="clock" label="Soft bounces" value={fmtNum(dv.data.softBounces)} note="Full inbox or a busy server. Tried again." />
        <Stat icon="alert" label="Spam reports" value={fmtNum(dv.data.complaints)} note="Keep this under 0.1% of delivered." />
      </div>
      <section className="card flush">
        <div className="card-pad"><h2>Inbox providers</h2><p className="faint small">Where your emails landed, by the part after the @.</p></div>
        {!dv.data.providers.length ? <div className="empty">Nothing sent in this period.</div> : (
          <table className="table">
            <thead><tr><th>Provider</th><th className="r">Sent</th><th className="r">Delivered</th><th className="r">Opened</th><th className="r">Bounced</th><th className="r">Spam reports</th></tr></thead>
            <tbody>
              {dv.data.providers.map((v) => (
                <tr key={v.domain} className="static"><td><b>{v.domain}</b></td><td className="r num">{fmtNum(v.sent)}</td><td className="r num">{fmtPct(v.deliveryRate)}</td><td className="r num">{fmtPct(v.openRate)}</td><td className="r num">{fmtPct(v.bounceRate)}</td><td className="r num">{fmtPct(v.complaintRate)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}

function EngagementTab({ project, q }: { project: string; q: string }) {
  const [kindSel, setKind] = useState<'campaigns' | 'templates' | 'workflows'>('campaigns')
  const lb = useApi<{ rows: (Rates & { id: string; name: string; sentAt?: string })[] }>(`${project}/analytics/leaderboard?kind=${kindSel}&${q}`)
  const links = useApi<{ totalClicks: number; links: { url: string; clicks: number; uniqueClickers: number }[] }>(`${project}/analytics/links?${q}`)
  const heat = useApi<{ cells: { day: number; hour: number; opens: number; clicks: number }[] }>(`${project}/analytics/heatmap?${q}`)
  const maxClicks = Math.max(1, ...(links.data?.links.map((l) => l.clicks) || []))
  return (
    <>
      <section className="card flush">
        <div className="card-pad card-head">
          <div><h2>Performance</h2><p className="faint small">Everything that sent in this period, biggest first.</p></div>
          <div className="seg-toggle">{(['campaigns', 'templates', 'workflows'] as const).map((k) => <button key={k} className={kindSel === k ? 'on' : ''} onClick={() => setKind(k)}>{k === 'workflows' ? 'Automations' : k[0].toUpperCase() + k.slice(1)}</button>)}</div>
        </div>
        {lb.error ? <Failed error={lb.error} /> : !lb.data ? <Loading /> : !lb.data.rows.length ? <div className="empty">Nothing sent in this period.</div> : (
          <table className="table">
            <thead><tr><th>Name</th><th className="r">Sent</th><th className="r">Opened</th><th className="r">Clicked</th><th className="r">Click-to-open</th><th className="r">Bounced</th><th className="r">Unsubscribed</th></tr></thead>
            <tbody>
              {lb.data.rows.map((x) => (
                <tr key={x.id} className={kindSel === 'campaigns' ? '' : 'static'} onClick={() => { if (kindSel === 'campaigns') location.hash = `campaigns/${x.id}` }}>
                  <td><b>{x.name}</b>{x.sentAt && <small>{fmtDate(x.sentAt)}</small>}</td><td className="r num">{fmtNum(x.sent)}</td><td className="r num">{fmtPct(x.openRate)}</td><td className="r num">{fmtPct(x.clickRate)}</td>
                  <td className="r num">{fmtPct(x.clickToOpenRate)}</td><td className="r num">{fmtPct(x.bounceRate)}</td><td className="r num">{fmtPct(x.unsubscribeRate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <div className="grid-2 even">
        <section className="card">
          <div className="card-head"><div><h2>Most clicked links</h2><p className="faint small">{links.data ? `${fmtNum(links.data.totalClicks)} clicks in this period` : ' '}</p></div></div>
          {!links.data ? <Loading /> : !links.data.links.length ? <div className="empty">No clicks in this period.</div> : (
            <ul className="links">
              {links.data.links.slice(0, 10).map((l) => (
                <li key={l.url}>
                  <span className="link-url" title={l.url}>{l.url.replace(/^https?:\/\//, '')}<i style={{ transform: `scaleX(${l.clicks / maxClicks})` }} /></span>
                  <span className="num">{fmtNum(l.clicks)}<small>clicks</small></span>
                  <span className="num faint">{fmtNum(l.uniqueClickers)}<small>people</small></span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <Heatmap cells={heat.data?.cells} />
      </div>
    </>
  )
}

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
function Heatmap({ cells }: { cells?: { day: number; hour: number; opens: number; clicks: number }[] }) {
  const [by, setBy] = useState<'opens' | 'clicks'>('opens')
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0) as number[])
  for (const c of cells || []) grid[c.day][c.hour] = c[by]
  const max = Math.max(0, ...grid.flat())
  let best = [0, 0]
  grid.forEach((row, d) => row.forEach((v, h) => { if (v > grid[best[0]][best[1]]) best = [d, h] }))
  const hh = (h: number) => `${String(h).padStart(2, '0')}:00`
  return (
    <section className="card">
      <div className="card-head">
        <div><h2>When people engage</h2><p className="faint small">{max ? `Busiest: ${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][best[0]]} ${hh(best[1])} to ${hh(best[1] + 1)}, your time.` : 'No opens in this period yet.'}</p></div>
        <div className="seg-toggle"><button className={by === 'opens' ? 'on' : ''} onClick={() => setBy('opens')}>Opens</button><button className={by === 'clicks' ? 'on' : ''} onClick={() => setBy('clicks')}>Clicks</button></div>
      </div>
      {!cells ? <Loading /> : (
        <div className="heat">
          <span />{Array.from({ length: 24 }, (_, h) => <span key={h} className="heat-h">{h % 6 === 0 ? String(h).padStart(2, '0') : ''}</span>)}
          {grid.map((row, d) => [
            <span key={`d${d}`} className="heat-d">{WEEK[d]}</span>,
            ...row.map((v, h) => <i key={`${d}-${h}`} title={`${WEEK[d]} ${hh(h)}: ${v} ${by}`} style={{ opacity: v ? 0.18 + 0.82 * (v / max) : undefined }} className={v ? 'on' : ''} />),
          ])}
        </div>
      )}
      <p className="faint small heat-note">People open when you send, so read this as a hint for timing, not a rule.</p>
    </section>
  )
}

function AudienceTab({ project, q }: { project: string; q: string }) {
  const au = useApi<{ totalContacts: number; subscribedContacts: number; granularity: string; current: { bucket: string; newContacts: number; unsubscribed: number; suppressed: number }[]; previous?: { newContacts: number }[] }>(`${project}/analytics/audience?${q}`)
  const ev = useApi<{ events: { name: string; count: number; previousCount: number }[] }>(`${project}/analytics/events?${q}`)
  if (au.error) return <Failed error={au.error} />
  if (!au.data) return <Loading />
  const a = au.data
  const sum = (k: 'newContacts' | 'unsubscribed' | 'suppressed') => a.current.reduce((n, b) => n + b[k], 0)
  return (
    <>
      <div className="stat-row">
        <Stat icon="users" label="Total contacts" value={fmtNum(a.totalContacts)} />
        <Stat icon="delivered" label="Subscribed" value={fmtNum(a.subscribedContacts)} note={`${fmtPct(r(a.subscribedContacts, a.totalContacts))} of all contacts`} />
        <Stat icon="userplus" label="New in this period" value={fmtNum(sum('newContacts'))} />
        <Stat icon="userminus" label="Unsubscribed" value={fmtNum(sum('unsubscribed'))} note={sum('suppressed') ? `${fmtNum(sum('suppressed'))} more stopped by bounces or spam reports` : undefined} />
      </div>
      <section className="card">
        <div className="card-head"><h2>New contacts</h2><span className="legend"><i className="k-line" />This period{a.previous && <><i className="k-dash" />Previous period</>}</span></div>
        <LineChart labels={a.current.map((b) => b.bucket)} hourly={a.granularity === 'hour'} current={a.current.map((b) => b.newContacts)} previous={a.previous?.map((b) => b.newContacts)} fmt={(v) => fmtNum(Math.round(v))} />
      </section>
      <section className="card flush">
        <div className="card-pad"><h2>Top events</h2><p className="faint small">Events your apps sent for contacts, like a signup or a purchase. These start automations.</p></div>
        {!ev.data ? <Loading /> : !ev.data.events.length ? <div className="empty">No events in this period.</div> : (
          <table className="table">
            <thead><tr><th>Event</th><th className="r">Count</th><th className="r">Period before</th></tr></thead>
            <tbody>{ev.data.events.map((e) => <tr key={e.name} className="static"><td><code>{e.name}</code></td><td className="r num">{fmtNum(e.count)}</td><td className="r num faint">{fmtNum(e.previousCount)}</td></tr>)}</tbody>
          </table>
        )}
      </section>
    </>
  )
}

function Stat({ icon, label, value, note, tone }: { icon: string; label: string; value: string; note?: string; tone?: string }) {
  return (
    <div className="stat">
      <div className="stat-top"><span>{label}</span><span className="stat-ico"><Icon name={icon} /></span></div>
      <b>{value}</b>
      {note && <span className={`stat-note ${tone || ''}`}>{tone && <i />}{note}</span>}
    </div>
  )
}

/* ---------- Charts ---------- */

const niceMax = (v: number) => {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v)), n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p
}

// One line for this period, a dashed one for the period before. Plain SVG, no chart library.
export function LineChart({ labels, current, previous, fmt, hourly, rate }: { labels: string[]; current: number[]; previous?: number[]; fmt: (v: number) => string; hourly?: boolean; rate?: boolean }) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 1000, H = 240, L = 44, B = 26, T = 10
  const top = rate ? Math.min(100, niceMax(Math.max(...current, ...(previous || []), 1))) : niceMax(Math.max(...current, ...(previous || []), 4))
  const n = Math.max(labels.length - 1, 1)
  const x = (i: number) => L + (i / n) * (W - L - 8)
  const y = (v: number) => T + (1 - v / top) * (H - T - B)
  const path = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * top)
  const step = Math.max(1, Math.ceil(labels.length / 8))
  const lab = (s: string) => (hourly ? s.slice(11, 16) : new Date(`${s.slice(0, 10)}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))
  const pos = (e: React.MouseEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - b.left) / b.width) * W
    setHover(Math.max(0, Math.min(labels.length - 1, Math.round(((px - L) / (W - L - 8)) * n))))
  }
  return (
    <div className="line-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Chart for this period and the one before" onMouseMove={pos} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => <g key={t}><line x1={L} x2={W} y1={y(t)} y2={y(t)} className="grid" /><text x={L - 8} y={y(t) + 4} className="tick" textAnchor="end">{fmt(t)}</text></g>)}
        {labels.map((s, i) => i % step === 0 && <text key={s} x={x(i)} y={H - 6} className="tick" textAnchor="middle">{lab(s)}</text>)}
        {previous && previous.length === current.length && <path d={path(previous)} className="ln-prev" />}
        <path d={`${path(current)}L${x(current.length - 1)},${y(0)}L${x(0)},${y(0)}Z`} className="ln-area" />
        <path d={path(current)} className="ln-now" />
        {hover !== null && <><line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="ln-hover" /><circle cx={x(hover)} cy={y(current[hover])} r="4.5" className="ln-dot" /></>}
      </svg>
      <div className="chart-note">
        {hover !== null ? <><b>{lab(labels[hover])}</b> {fmt(current[hover])}{previous?.[hover] !== undefined && <span className="faint">, period before {fmt(previous[hover])}</span>}</> : 'Point at the chart to see each day'}
      </div>
    </div>
  )
}

/* ---------- Custom range ---------- */

function RangePicker({ range, onApply }: { range: Range; onApply: (r: Range) => void }) {
  const [open, setOpen] = useState(false)
  const [a, setA] = useState<Date | null>(null)
  const [b, setB] = useState<Date | null>(null)
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() - 1, 1) })
  const ref = useOutside(open, () => setOpen(false))
  const today = startOfDay(new Date())
  const pickDay = (d: Date) => {
    if (!a || b) { setA(d); setB(null); return }
    const [s, e] = d < a ? [d, a] : [a, d]
    setA(s); setB(e)
  }
  const tooLong = a && b && (b.getTime() - a.getTime()) / DAY >= 90
  const label = range.key === 'custom' ? `${fmtDate(range.from.toISOString())} to ${fmtDate(new Date(range.to.getTime() - DAY).toISOString())}` : 'Custom'
  return (
    <div className="filter" ref={ref}>
      <button className={`ghost sm range-btn ${range.key === 'custom' ? 'on' : ''}`} onClick={() => { setOpen(!open); setA(null); setB(null) }} aria-expanded={open}><Icon name="calendar" />{label}</button>
      {open && (
        <div className="pop range-pop">
          <div className="months">
            {[0, 1].map((o) => {
              const m = new Date(month.getFullYear(), month.getMonth() + o, 1)
              return (
                <div key={o} className="month">
                  <div className="month-head">
                    {o === 0 ? <button className="icon-btn sm" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Previous month"><Icon name="left" /></button> : <span />}
                    <b>{m.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</b>
                    {o === 1 ? <button className="icon-btn sm" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Next month" disabled={m >= new Date(today.getFullYear(), today.getMonth(), 1)}><Icon name="right" /></button> : <span />}
                  </div>
                  <MonthGrid month={m} a={a} b={b} max={today} onPick={pickDay} />
                </div>
              )
            })}
          </div>
          <div className="range-foot">
            <span className={`small ${tooLong ? 'bad' : 'faint'}`}>{tooLong ? 'Pick 90 days or fewer.' : a && b ? `${fmtDate(a.toISOString())} to ${fmtDate(b.toISOString())}` : a ? 'Now pick the last day.' : 'Pick a first and last day, up to 90 days.'}</span>
            <button className="pill" disabled={!a || !b || !!tooLong} onClick={() => { onApply({ key: 'custom', from: a!, to: new Date(b!.getTime() + DAY) }); setOpen(false) }}>Apply</button>
          </div>
        </div>
      )}
    </div>
  )
}

function MonthGrid({ month, a, b, max, onPick }: { month: Date; a: Date | null; b: Date | null; max: Date; onPick: (d: Date) => void }) {
  const lead = (month.getDay() + 6) % 7
  const len = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const cells: ReactNode[] = WEEK.map((d) => <span key={d} className="dow">{d.slice(0, 2)}</span>)
  for (let i = 0; i < lead; i++) cells.push(<span key={`e${i}`} />)
  for (let d = 1; d <= len; d++) {
    const day = new Date(month.getFullYear(), month.getMonth(), d)
    const t = day.getTime()
    const ends = (a && t === a.getTime()) || (b && t === b.getTime())
    const inside = a && b && t > a.getTime() && t < b.getTime()
    cells.push(<button key={d} className={`day ${ends ? 'end' : ''} ${inside ? 'in' : ''}`} disabled={day > max} onClick={() => onPick(day)}>{d}</button>)
  }
  return <div className="month-grid">{cells}</div>
}
