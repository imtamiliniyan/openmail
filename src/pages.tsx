import { useEffect, useRef, useState } from 'react'
import { render, sourceText, stripMark } from './brandmail.mjs'
import { SegmentEditor } from './segments'
import { useApi, post, type Project, pct, fmtPct, fmtNum, fmtDate, fmtTime } from './api'

type Rates = { sent: number; delivered: number; opened: number; clicked: number; bounced: number; complained: number; unsubscribed: number; deliveryRate: number; openRate: number; clickRate: number; bounceRate: number }
type Overview = { current: Rates; previous: Rates; streams: (Rates & { stream: string })[] }
type Bucket = { bucket: string; sent: number; delivered: number; opened: number; clicked: number }
type Activity = { id: string; type: string; timestamp: string; contactEmail: string; metadata?: { subject?: string; campaignName?: string } }
type Provider = { domain: string; sent: number; deliveryRate: number; openRate: number }
type Campaign = { id: string; name: string; subject: string; status: string; from: string; fromName: string; segment?: { name: string } | null; totalRecipients: number; sentCount: number; deliveredCount: number; openedCount: number; clickedCount: number; bouncedCount: number; complainedCount: number; unsubscribedCount: number; sentAt: string | null; scheduledFor: string | null; createdAt: string; body: string }
type Contact = { id: string; email: string; subscribed: boolean; data: Record<string, string> | null; createdAt: string }
type Filter = { field: string; operator: string; value?: string | number; unit?: string }
type Group = { filters: Filter[]; conditions?: Condition }
type Condition = { logic: string; groups: Group[] }
type Segment = { id: string; name: string; memberCount: number; type: string; condition: Condition | null; updatedAt: string }

export const Loading = () => <div className="empty">Loading…</div>
export const Failed = ({ error }: { error: string }) => <div className="empty">Couldn't load this. {error}</div>

export function Head({ title, soft, back, children }: { title: string; soft?: string; back?: { label: string; onClick: () => void }; children?: React.ReactNode }) {
  return (
    <div className="head">
      <div className="head-title">
        {back && <button className="crumb" onClick={back.onClick}><svg className="ico" viewBox="0 0 24 24" aria-hidden><path d="M14.5 6 8.5 12l6 6" /></svg>{back.label}</button>}
        <h1>{title}{soft && <> <span className="soft">{soft}</span></>}</h1>
      </div>
      {children}
    </div>
  )
}

/* ---------- Overview ---------- */

export function Overview({ project }: { project: string }) {
  const ov = useApi<Overview>(`${project}/analytics/overview`)
  const ts = useApi<{ current: Bucket[] }>(`${project}/analytics/timeseries`)
  const act = useApi<{ data: Activity[] }>(`${project}/activity?limit=12`)
  const dv = useApi<{ providers: Provider[] }>(`${project}/analytics/deliverability`)

  if (ov.error) return <Failed error={ov.error} />
  const c = ov.data?.current
  const p = ov.data?.previous

  return (
    <>
      <Head title="Overview" soft="the last 30 days" />
      {!c ? <Loading /> : (
        <div className="tiles">
          <Tile label="Sent" value={fmtNum(c.sent)} prev={p?.sent} now={c.sent} />
          <Tile label="Delivered" value={fmtPct(c.deliveryRate)} sub={`${fmtNum(c.delivered)} emails`} bar={c.deliveryRate} />
          <Tile label="Opened" value={fmtPct(c.openRate)} sub={`${fmtNum(c.opened)} people`} bar={c.openRate} />
          <Tile label="Clicked" value={fmtPct(c.clickRate)} sub={`${fmtNum(c.clicked)} people`} bar={c.clickRate} />
        </div>
      )}

      <div className="grid-2 even">
        <section className="card">
          <div className="card-head"><h2>Sending</h2><Legend /></div>
          {ts.data ? <Chart rows={ts.data.current} /> : <Loading />}
        </section>
        <section className="card">
          <div className="card-head"><h2>Where it went</h2></div>
          {ov.data && (
            <ul className="rows">
              {ov.data.streams.map((s) => (
                <li key={s.stream}>
                  <span>{{ CAMPAIGN: 'Campaigns', TRANSACTIONAL: 'App emails', WORKFLOW: 'Automations' }[s.stream] || s.stream}</span>
                  <span className="num">{fmtNum(s.sent)} sent</span>
                  <span className="num faint">{s.sent ? `${fmtPct(s.openRate)} opened` : ''}</span>
                </li>
              ))}
            </ul>
          )}
          <h3>Inbox providers</h3>
          {dv.data ? (
            <ul className="rows">
              {dv.data.providers.slice(0, 5).map((v) => (
                <li key={v.domain}>
                  <span>{v.domain}</span>
                  <span className="num">{fmtNum(v.sent)}</span>
                  <span className="num faint">{fmtPct(v.openRate)} opened</span>
                </li>
              ))}
            </ul>
          ) : <Loading />}
        </section>
      </div>

      <section className="card">
        <div className="card-head"><h2>Latest activity</h2></div>
        {act.data ? (
          <ul className="feed">
            {act.data.data.map((a) => (
              <li key={a.id}>
                <span className={`tag ${a.type.split('.')[1]}`}>{label(a.type)}</span>
                <span className="who">{a.contactEmail}</span>
                <span className="what">{a.metadata?.campaignName || a.metadata?.subject || ''}</span>
                <time>{fmtTime(a.timestamp)}</time>
              </li>
            ))}
          </ul>
        ) : <Loading />}
      </section>
    </>
  )
}

const label = (t: string) =>
  ({ 'email.sent': 'Sent', 'email.delivered': 'Delivered', 'email.opened': 'Opened', 'email.clicked': 'Clicked', 'email.bounced': 'Bounced', 'email.complained': 'Complaint', 'contact.subscribed': 'Subscribed', 'contact.unsubscribed': 'Unsubscribed' }[t] || t.replace(/^[a-z]+\./, ''))

function Tile({ label, value, sub, bar, prev, now }: { label: string; value: string; sub?: string; bar?: number; prev?: number; now?: number }) {
  const diff = prev !== undefined && now !== undefined && prev > 0 ? Math.round(((now - prev) / prev) * 100) : null
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <b>{value}</b>
      {sub && <span className="tile-sub">{sub}</span>}
      {diff !== null && <span className="tile-sub">{diff >= 0 ? '+' : ''}{diff}% on the 30 days before</span>}
      {prev === 0 && <span className="tile-sub">Nothing sent the 30 days before</span>}
      {bar !== undefined && <span className="meter"><i style={{ transform: `scaleX(${Math.min(bar, 100) / 100})` }} /></span>}
    </div>
  )
}

const Legend = () => (
  <span className="legend"><i className="k-sent" />Delivered<i className="k-open" />Opened</span>
)

// Bars for delivered per day, a darker inner bar for opens. Hand-drawn SVG, no chart library.
function Chart({ rows }: { rows: Bucket[] }) {
  const max = Math.max(1, ...rows.map((r) => r.delivered || r.sent))
  const W = 720, H = 200, gap = 4, bw = (W - gap * (rows.length - 1)) / rows.length
  const [hover, setHover] = useState<number | null>(null)
  const h = hover !== null ? rows[hover] : null
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Emails delivered and opened per day" onMouseLeave={() => setHover(null)}>
        {[0.5, 1].map((f) => <line key={f} x1="0" x2={W} y1={H - H * f} y2={H - H * f} className="grid" vectorEffect="non-scaling-stroke" />)}
        {rows.map((r, i) => {
          const x = i * (bw + gap)
          const dh = ((r.delivered || r.sent) / max) * H
          const oh = (r.opened / max) * H
          return (
            <g key={r.bucket} onMouseEnter={() => setHover(i)}>
              <rect x={x} y={0} width={bw} height={H} fill="transparent" />
              <rect x={x} y={H - Math.max(dh, 2)} width={bw} height={Math.max(dh, 2)} rx="3" className={`b-sent ${hover === i ? 'hl' : ''}`} />
              {oh > 0 && <rect x={x} y={H - oh} width={bw} height={oh} rx="3" className="b-open" />}
            </g>
          )
        })}
      </svg>
      <div className="axis-row"><span>{fmtDate(rows[0]?.bucket)}</span><span>{fmtDate(rows.at(-1)?.bucket)}</span></div>
      <div className="chart-note">
        {h ? <><b>{fmtDate(h.bucket)}</b> {fmtNum(h.delivered)} delivered, {fmtNum(h.opened)} opened, {fmtNum(h.clicked)} clicked</> : 'Point at a day to see its numbers'}
      </div>
    </div>
  )
}

/* ---------- Campaigns ---------- */

const STATUS: Record<string, string> = { SENT: 'Sent', SENDING: 'Sending', DRAFT: 'Draft', SCHEDULED: 'Scheduled', CANCELLED: 'Cancelled' }

export function Campaigns({ project }: { project: string }) {
  const [rev, setRev] = useState(0)
  const { data, error } = useApi<{ data: Campaign[]; total: number }>(`${project}/campaigns?limit=50`, rev)
  const [openId, setOpenId] = useState<string | null>(null)
  const [editing, setEditing] = useState<Campaign | 'new' | null>(null)
  if (error) return <Failed error={error} />
  const list = data?.data || []
  const open = list.find((c) => c.id === openId)
  const done = () => { setEditing(null); setOpenId(null); setRev((r) => r + 1) }

  if (editing) return <CampaignEditor project={project} draft={editing === 'new' ? null : editing} onClose={done} />
  return (
    <>
      <Head title="Campaigns" soft="one-off sends to a segment"><button className="pill" onClick={() => setEditing('new')}>New campaign</button></Head>
      {!data ? <Loading /> : !list.length ? <div className="card empty">No campaigns yet.</div> : (
        <section className="card flush">
          <table className="table">
            <thead>
              <tr><th>Campaign</th><th>Status</th><th>Audience</th><th className="r">Sent to</th><th className="r">Opened</th><th className="r">Clicked</th><th className="r">Date</th></tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id} className={openId === c.id ? 'on' : ''} onClick={() => setOpenId(openId === c.id ? null : c.id)}>
                  <td><b>{c.name}</b><small>{c.subject}</small></td>
                  <td><span className={`pill-s ${c.status.toLowerCase()}`}>{STATUS[c.status] || c.status}</span></td>
                  <td className="faint">{c.segment?.name || 'Everyone'}</td>
                  <td className="r num">{c.totalRecipients ? fmtNum(c.totalRecipients) : '–'}</td>
                  <td className="r num">{c.sentCount ? fmtPct(pct(c.openedCount, c.deliveredCount)) : '–'}</td>
                  <td className="r num">{c.sentCount ? fmtPct(pct(c.clickedCount, c.deliveredCount)) : '–'}</td>
                  <td className="r faint">{fmtDate(c.sentAt || c.scheduledFor || c.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {open && (open.status === 'DRAFT' || open.status === 'SCHEDULED'
        ? <div className="draft-bar"><span className="faint small">{open.status === 'DRAFT' ? 'This campaign is a draft.' : `Scheduled for ${fmtWhen(open.scheduledFor)}.`}</span>
            <button className="pill" onClick={() => setEditing(open)}>{open.status === 'DRAFT' ? 'Edit and send' : 'Edit or reschedule'}</button></div>
        : <CampaignDetail c={open} />)}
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
        <Preview title={f.subject || 'Subject'} sub={<>From {fromName} &lt;{from}&gt;</>} html={toHtml(f.text || '', project, f.subject)} />
      </div>
    </>
  )
}

function CampaignDetail({ c }: { c: Campaign }) {
  const steps = [
    { k: 'Delivered', n: c.deliveredCount, of: c.sentCount },
    { k: 'Opened', n: c.openedCount, of: c.deliveredCount },
    { k: 'Clicked', n: c.clickedCount, of: c.deliveredCount },
  ]
  const bad = [
    { k: 'Bounced', n: c.bouncedCount }, { k: 'Complaints', n: c.complainedCount }, { k: 'Unsubscribed', n: c.unsubscribedCount },
  ]
  return (
    <div className="grid-2 detail">
      <section className="card">
        <div className="card-head"><h2>{c.name}</h2></div>
        <p className="faint small">From {c.fromName} &lt;{c.from}&gt;{c.sentAt && `, sent ${new Date(c.sentAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`}</p>
        <div className="funnel">
          {steps.map((s) => (
            <div key={s.k}>
              <span>{s.k}</span>
              <span className="meter"><i style={{ transform: `scaleX(${pct(s.n, s.of) / 100})` }} /></span>
              <b className="num">{fmtNum(s.n)}</b>
              <span className="num faint">{fmtPct(pct(s.n, s.of))}</span>
            </div>
          ))}
        </div>
        <ul className="rows">
          {bad.map((b) => <li key={b.k}><span>{b.k}</span><span className="num">{fmtNum(b.n)}</span><span /></li>)}
        </ul>
      </section>
      <Preview title={c.subject} html={c.body} />
    </div>
  )
}

// Show Liquid tags the way a reader without a first name sees them.
export const preview = (html: string) => html.replace(/\{\{\s*\w+\s*\|\s*default:\s*"([^"]*)"\s*\}\}/g, '$1')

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
