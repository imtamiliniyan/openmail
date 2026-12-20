import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useApi, post, fmtNum, ago, useSub, type Project } from './api'
import { FilterMenu, ViewToggle, useView, SearchBox } from './insights'
import { Head, Loading, Failed, toHtml, fromHtml, Preview, BodyField } from './pages'
import { Icon } from './App'

type Tr = { id: string; toStepId: string; condition: { branch?: string } | null }
type Step = { id: string; type: string; name: string; config: Record<string, unknown>; templateId: string | null; outgoingTransitions: Tr[] }
type Flow = { id: string; name: string; enabled: boolean; updatedAt?: string; triggerConfig: { eventName?: string }; _count?: { steps: number; executions: number }; steps?: Step[] }
type Stats = { steps: { id: string; entered: number; yes: number; no: number }[]; emails: { id: string; sent: number; opened: number; clicked: number }[] }
type Tpl = { id: string; subject: string; body: string; from: string; fromName: string }
type Run = { id: string; status: string; startedAt: string; contact?: { email: string }; currentStep?: { name: string } }

const EVENT_LABEL: Record<string, string> = { 'contact.subscribed': 'Someone subscribes', 'contact.unsubscribed': 'Someone unsubscribes', purchase: 'Someone buys' }
// trial-started reads as "Trial started"; the events Plunk knows get a sentence.
const humanize = (e: string) => { const t = e.replace(/[-_.]+/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1) }
const label = (e?: string) => (e && (EVENT_LABEL[e] || humanize(e))) || 'an event'
const waitText = (c: Record<string, unknown>) => { const n = Number(c.amount || 0), u = String(c.unit || 'days'); return `Wait ${n} ${n === 1 ? u.replace(/s$/, '') : u}` }
const OPS: [string, string][] = [['equals', 'is'], ['notEquals', 'is not'], ['contains', 'contains'], ['greaterThan', 'is more than'], ['lessThan', 'is less than'], ['exists', 'is set'], ['notExists', 'is not set']]
const NO_VALUE = ['exists', 'notExists']
const fieldName = (f: unknown) => String(f || '').replace(/^(contact\.data\.|contact\.|event\.|data\.)/, '')
const opText = (c: Record<string, unknown>) => OPS.find((o) => o[0] === c.operator)?.[1] || String(c.operator)
const condText = (c: Record<string, unknown>) => `${fieldName(c.field)} ${OPS.find((o) => o[0] === c.operator)?.[1] || c.operator}${NO_VALUE.includes(String(c.operator)) ? '' : ` ${c.value}`}`
const pct = (n: number, of: number) => `${Math.round((n / of) * 100)}%`
const one = <T,>(r: { data?: T } | T) => ((r as { data?: T }).data ?? r) as T

export function Automations({ project }: { project: string }) {
  const [rev, setRev] = useState(0)
  const { data, error } = useApi<{ data: Flow[] }>(`${project}/workflows?pageSize=100`, rev)
  // The open automation lives in the address (#automations/<id>), so other pages can link straight to one.
  const open = useSub() || null
  const setOpen = (v: string | null) => { location.hash = v ? `#automations/${v}` : '#automations' }
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<string[]>([])
  const [view, setView] = useView('automations')
  if (error) return <Failed error={error} />
  const close = () => { setOpen(null); setRev((r) => r + 1) }
  if (open === 'new') return <NewFlow project={project} onDone={(id) => (id ? setOpen(id) : close())} />
  if (open) return <Canvas project={project} id={open} onClose={close} />
  const all = data?.data || []
  const needle = q.trim().toLowerCase()
  const list = all.filter((f) => (!status.length || status.includes(f.enabled ? 'on' : 'off')) && (!needle || f.name.toLowerCase().includes(needle)))
  return (
    <>
      <Head title="Automations" sub={`Emails that send themselves when a contact does something.${data ? ` ${all.length} in all.` : ''}`}><button className="pill" onClick={() => setOpen('new')}><Icon name="plus" />New automation</button></Head>
      <div className="filters">
        <SearchBox value={q} onChange={setQ} placeholder="Search automations" />
        <FilterMenu label="Status" options={[['on', 'Active'], ['off', 'Disabled']]} value={status} onChange={setStatus} />
        <ViewToggle value={view} onChange={setView} />
      </div>
      {!data ? <Loading /> : !all.length ? (
        <div className="card empty">No automations yet. Start with a welcome series: when someone subscribes, send a welcome email, then a tip a few days later.</div>
      ) : !list.length ? <div className="card empty">No automation matches.</div> : view === 'grid' ? (
        <div className="card-grid">
          {list.map((f) => (
            <button key={f.id} className="item-card" onClick={() => setOpen(f.id)}>
              <span className="item-top"><b>{f.name}</b><span className={`pill-s ${f.enabled ? 'sent' : 'off'}`}>{f.enabled ? 'Active' : 'Disabled'}</span></span>
              <span className="item-sub"><Icon name="bolt" />Starts when <code>{label(f.triggerConfig?.eventName)}</code></span>
              <span className="item-nums"><span><b>{f._count ? f._count.steps - 1 : 0}</b> steps</span><span><b>{fmtNum(f._count?.executions || 0)}</b> people through it</span></span>
              <span className="item-foot"><span>{f.enabled ? 'Running' : 'Switched off'}</span><span>Edited {ago(f.updatedAt)}</span></span>
            </button>
          ))}
        </div>
      ) : (
        <section className="card flush">
          <table className="table">
            <thead><tr><th>Automation</th><th>Starts when</th><th>Status</th><th className="r">Steps</th><th className="r">People through it</th><th className="r">Edited</th></tr></thead>
            <tbody>
              {list.map((f) => (
                <tr key={f.id} onClick={() => setOpen(f.id)}>
                  <td><b>{f.name}</b></td>
                  <td className="faint"><code>{label(f.triggerConfig?.eventName)}</code></td>
                  <td><span className={`pill-s ${f.enabled ? 'sent' : 'off'}`}>{f.enabled ? 'Active' : 'Disabled'}</span></td>
                  <td className="r num">{f._count ? f._count.steps - 1 : '–'}</td>
                  <td className="r num">{fmtNum(f._count?.executions || 0)}</td>
                  <td className="r faint">{ago(f.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  )
}

// The "Starts when" picker: events this brand's app has sent, plus new subscribers, plus any other name.
function EventPick({ project, value, onChange }: { project: string; value: string; onChange: (v: string) => void }) {
  const events = (useApi<{ eventNames: string[] }>(`${project}/events/names`).data?.eventNames || []).filter((e) => !e.startsWith('email.'))
  const known = [...new Set(['contact.subscribed', ...events])]
  const [custom, setCustom] = useState(!!value && !known.includes(value) && !!events.length)
  return (
    <label className="wide"><span>Starts when</span>
      <select value={custom ? '__other' : value} onChange={(e) => { const v = e.target.value; setCustom(v === '__other'); onChange(v === '__other' ? '' : v) }}>
        {!value && !custom && <option value="">Pick an event…</option>}
        {[...new Set([...known, ...(value && !custom ? [value] : [])])].map((e) => <option key={e} value={e}>{label(e)}</option>)}
        <option value="__other">Another event…</option>
      </select>
      {custom && <input value={value} onChange={(e) => onChange(e.target.value.trim())} placeholder="Event name your app will send, e.g. signup" autoFocus />}
      <small className="faint">{custom ? 'It starts when your app sends this event for a contact (README, section 4, Contacts).' : 'Events your app has sent so far, plus new subscribers.'}</small>
    </label>
  )
}

function NewFlow({ project, onDone }: { project: string; onDone: (id: string | null) => void }) {
  const [name, setName] = useState('')
  const [event, setEvent] = useState('contact.subscribed')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const create = async () => {
    setBusy(true); setErr('')
    try { const f = one(await post<Flow>(`${project}/workflows`, { name: name.trim(), eventName: event, enabled: false })); onDone(f.id) }
    catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  return (
    <>
      <Head title="New automation"><button className="ghost sm" onClick={() => onDone(null)}>Back to automations</button></Head>
      <section className="card cv-new">
        <div className="add-grid">
          <label className="wide"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Welcome series" autoFocus /></label>
          <EventPick project={project} value={event} onChange={setEvent} />
        </div>
        <p className="faint small">Next you add its emails, waits and conditions on the canvas. It stays off until you turn it on.</p>
        {err && <p className="bad small">{err}</p>}
        <div className="editor-actions"><span className="grow" /><button className="pill" onClick={create} disabled={busy || !name.trim() || !event}>{busy ? 'Creating…' : 'Create'}</button></div>
      </section>
    </>
  )
}

type At = { tr?: Tr; from?: string; branch?: string }

function Canvas({ project, id, onClose }: { project: string; id: string; onClose: () => void }) {
  const brand = useApi<Project[]>('projects').data?.find((p) => p.id === project)
  const [rev, setRev] = useState(0)
  const q = useApi<Flow | { data: Flow }>(`${project}/workflows/${id}`, rev)
  const stats = useApi<Stats>(`${project}/workflows/${id}/stats`, rev).data
  const [tpls, setTpls] = useState<Record<string, Tpl>>({})
  const [sel, setSel] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const flow = q.data ? one<Flow>(q.data) : undefined
  const steps = flow?.steps || []
  const reload = () => setRev((r) => r + 1)
  // A wide flow opens centred on its trigger instead of at the left edge.
  const board = useRef<HTMLDivElement>(null)
  const centred = useRef(false)
  useEffect(() => {
    const b = board.current
    if (!b || centred.current || !steps.length) return
    centred.current = true
    b.scrollLeft = (b.scrollWidth - b.clientWidth) / 2
  }, [steps.length])

  useEffect(() => {
    for (const s of steps) {
      if (s.templateId && !tpls[s.templateId]) {
        const tid = s.templateId
        fetch(`/api/${project}/templates/${tid}`).then((r) => r.json()).then((t) => setTpls((m) => ({ ...m, [tid]: one<Tpl>(t) }))).catch(() => {})
      }
    }
  }, [steps, project]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr('')
    try { await fn() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const base = `${project}/workflows/${id}`
  const sender = Object.values(tpls)[0]
  const add = (type: string, at: At) => run(async () => {
    setAdding(null)
    const step: Record<string, unknown> = { type, position: { x: 0, y: 0 } }
    if (type === 'SEND_EMAIL') {
      const t = one<Tpl>(await post(`${project}/templates`, { name: `${flow?.name}: new email`.slice(0, 100), subject: 'New email', body: toHtml('Write your email here.', project, 'New email'), from: sender?.from || `hello@${brand?.domain}`, fromName: sender?.fromName || brand?.name, type: 'MARKETING' }))
      Object.assign(step, { name: 'Email', templateId: t.id, config: { templateId: t.id, recipient: { type: 'CONTACT' } } })
    }
    if (type === 'DELAY') Object.assign(step, { name: 'Wait 1 day', config: { amount: 1, unit: 'days' } })
    if (type === 'CONDITION') Object.assign(step, { name: 'If subscribed', config: { field: 'contact.subscribed', operator: 'equals', value: true } })
    let made: Step
    if (at.tr) made = one<Step>(await post(`${base}/transitions/${at.tr.id}/insert-step`, step))
    else {
      made = one<Step>(await post(`${base}/steps`, { ...step, autoConnect: false }))
      await post(`${base}/transitions`, { fromStepId: at.from, toStepId: made.id, ...(at.branch ? { condition: { branch: at.branch } } : {}) })
    }
    setSel(made.id); reload()
  })
  const remove = (s: Step) => run(async () => {
    if (s.type === 'CONDITION' && !confirm('Remove this condition and every step under both of its branches?')) return
    await post(`${base}/steps/${s.id}${s.type === 'CONDITION' ? '' : '?splice=true'}`, {}, 'DELETE')
    if (s.templateId) await post(`${project}/templates/${s.templateId}`, {}, 'DELETE').catch(() => {})
    setSel(null); reload()
  })
  const toggle = () => run(async () => {
    const on = !flow?.enabled
    if (on && !confirm(`Turn on "${flow?.name}"? From now on, everyone who triggers "${label(flow?.triggerConfig?.eventName)}" goes through it.`)) return
    await post(base, { enabled: on }, 'PATCH'); reload()
  })
  const del = () => run(async () => {
    if (!confirm(`Delete "${flow?.name}" and its emails? People already in it stop getting them.`)) return
    await post(base, {}, 'DELETE')
    for (const s of steps) if (s.templateId) await post(`${project}/templates/${s.templateId}`, {}, 'DELETE').catch(() => {})
    onClose()
  })

  if (q.error) return <Failed error={q.error} />
  if (!flow) return <Loading />
  const by = new Map(steps.map((s) => [s.id, s]))
  const st = new Map(stats?.steps.map((x) => [x.id, x]))
  const em = new Map(stats?.emails.map((x) => [x.id, x]))
  const parent = new Map<string, Step>()
  for (const s of steps) for (const t of s.outgoingTransitions || []) parent.set(t.toStepId, s)
  const waited = (sid: string) => { for (let p = parent.get(sid), n = 0; p && n < 200; p = parent.get(p.id), n++) if (p.type === 'DELAY') return true; return false }
  // Number the emails in the order they run (Yes branch before No).
  const emailNos = new Map<string, number>()
  const walk = (sid: string, seen = new Set<string>()) => {
    const s = by.get(sid)
    if (!s || seen.has(sid)) return
    seen.add(sid)
    if (s.type === 'SEND_EMAIL') emailNos.set(sid, emailNos.size + 1)
    const next = s.type === 'CONDITION' ? ['yes', 'no'].map((b) => s.outgoingTransitions.find((x) => x.condition?.branch === b)) : s.outgoingTransitions?.slice(0, 1) || []
    for (const t of next) if (t) walk(t.toStepId, seen)
  }

  const plus = (at: At, end = false) => {
    const key = at.tr?.id || `${at.from}:${at.branch || ''}`
    return (
      <div className={`cv-link ${end ? 'end' : ''}`}>
        <button className="cv-plus" onClick={() => setAdding(adding === key ? null : key)} disabled={busy} aria-label="Add a step" title="Add a step">+</button>
        {adding === key && (
          <div className="cv-add">
            <button onClick={() => add('SEND_EMAIL', at)}><Icon name="mail" />Email</button>
            <button onClick={() => add('DELAY', at)}><Icon name="clock" />Wait</button>
            <button onClick={() => add('CONDITION', at)}><Icon name="split" />Condition</button>
          </div>
        )}
      </div>
    )
  }

  const card = (s: Step): ReactNode => {
    const on = sel === s.id ? 'on' : ''
    if (s.type === 'DELAY') return <button className={`cv-wait ${on}`} onClick={() => setSel(s.id)}><Icon name="clock" />{waitText(s.config)}</button>
    const stat = (n: ReactNode, l: string) => <span className="cv-stat"><b>{n}</b>{l}</span>
    let kind = 'other', icon = 'split', kicker = '', title: ReactNode = s.name, foot: ReactNode = null
    if (s.type === 'TRIGGER') {
      kind = 'trigger'; icon = 'userplus'; kicker = 'Starts when'; title = label(flow.triggerConfig?.eventName)
      foot = stat(fmtNum(st.get(s.id)?.entered || 0), 'entered')
    }
    if (s.type === 'SEND_EMAIL') {
      const e = em.get(s.id)
      kind = 'email'; icon = 'mail'; kicker = `Email ${emailNos.get(s.id)}${waited(s.id) ? '' : ', right away'}`; title = (s.templateId && tpls[s.templateId]?.subject) || 'Loading…'
      foot = e?.sent ? <>{stat(fmtNum(e.sent), 'sent')}{stat(pct(e.opened, e.sent), 'opened')}{stat(pct(e.clicked, e.sent), 'clicked')}</> : <span className="cv-stat">Not sent yet</span>
    }
    if (s.type === 'CONDITION') {
      const c = st.get(s.id), cf = s.config
      kind = 'cond'; kicker = 'If'
      title = <><span className="cv-tok">{fieldName(cf.field) || 'a field'}</span> {opText(cf)}{!NO_VALUE.includes(String(cf.operator)) && <> <span className="cv-tok">{String(cf.value ?? '')}</span></>}</>
      foot = <>{stat(fmtNum(c?.yes || 0), 'yes')}{stat(fmtNum(c?.no || 0), 'no')}</>
    }
    if (!['TRIGGER', 'SEND_EMAIL', 'CONDITION'].includes(s.type)) { kicker = humanize(s.type.toLowerCase()); foot = <span className="cv-stat">Edit this step in the Plunk dashboard</span> }
    return (
      <button className={`cv-card ${kind} ${on}`} onClick={() => setSel(s.id)}>
        <span className="cv-head"><span className="cv-ico"><Icon name={icon} /></span><span><small>{kicker}</small><b>{title}</b></span></span>
        {foot && <span className="cv-foot">{foot}</span>}
      </button>
    )
  }

  const seen = new Set<string>()
  const node = (sid: string): ReactNode => {
    const s = by.get(sid)
    if (!s || seen.has(sid)) return null
    seen.add(sid)
    if (s.type === 'CONDITION') {
      return <>{card(s)}<div className="cv-split">{(['yes', 'no'] as const).map((b) => {
        const t = s.outgoingTransitions.find((x) => x.condition?.branch === b)
        return <div className={`cv-branch ${b}`} key={b}><span className="cv-tag">{b === 'yes' ? 'Yes' : 'No'}</span>{t ? <>{plus({ tr: t })}{node(t.toStepId)}</> : <>{plus({ from: s.id, branch: b }, true)}<span className="cv-end">Ends here</span></>}</div>
      })}</div></>
    }
    const t = s.outgoingTransitions?.[0]
    return <>{card(s)}{t ? <>{plus({ tr: t })}{node(t.toStepId)}</> : s.type !== 'EXIT' && <>{plus({ from: s.id }, true)}<span className="cv-end">Ends here</span></>}</>
  }
  const trig = steps.find((s) => s.type === 'TRIGGER')
  if (trig) walk(trig.id)
  const tree = trig ? node(trig.id) : null
  const picked = sel && sel !== 'people' ? by.get(sel) : undefined

  return (
    <>
      <Head title={flow.name} back={{ label: 'Automations', onClick: onClose }}>
        <span className="cv-actions">
          <span className={`pill-s ${flow.enabled ? 'sent' : 'draft'}`}>{flow.enabled ? 'On' : 'Off'}</span>
          <button className={`ghost sm ${sel === 'people' ? 'on' : ''}`} onClick={() => setSel(sel === 'people' ? null : 'people')} aria-pressed={sel === 'people'}><Icon name="users" />People</button>
          <button className={flow.enabled ? 'ghost sm' : 'pill sm-pill'} onClick={toggle} disabled={busy}>{flow.enabled ? 'Turn off' : 'Turn on'}</button>
        </span>
      </Head>
      {err && <p className="bad small">{err}</p>}
      <div className="cv">
        <div className="cv-board" ref={board}><div className="cv-col">{tree}</div></div>
        <aside className="card cv-panel editor">
          {sel === 'people' ? <People project={project} id={id} /> : picked ? (
            <StepPanel key={`${picked.id}${rev}${picked.templateId && tpls[picked.templateId] ? 't' : ''}`} project={project} flow={flow} step={picked} tpl={picked.templateId ? tpls[picked.templateId] : undefined} no={emailNos.get(picked.id)}
              onSaved={(t) => { if (t) setTpls((m) => ({ ...m, [t.id]: t })); reload() }} onRemove={() => remove(picked)} busy={busy} brand={brand} />
          ) : (
            <>
              <h2>How it works</h2>
              <p className="small faint">Click a step to edit it. Use + between steps to add an email, a wait or a condition. A condition splits people into Yes and No, and each side gets its own steps.</p>
              <p className="small faint">Numbers on the cards count everyone who went through since it was created.</p>
              <div className="editor-actions"><button className="ghost sm danger" onClick={del} disabled={busy}>Delete automation</button></div>
            </>
          )}
        </aside>
      </div>
    </>
  )
}

function People({ project, id }: { project: string; id: string }) {
  const { data, error } = useApi<{ executions: Run[]; total: number }>(`${project}/workflows/${id}/executions?pageSize=50`)
  return (
    <>
      <h2>People <span className="soft">{data ? fmtNum(data.total) : ''}</span></h2>
      {error ? <p className="small bad">{error}</p> : !data ? <Loading /> : !data.executions.length ? <p className="small faint">Nobody has gone through it yet.</p> : (
        <ul className="cv-people">
          {data.executions.map((r) => (
            <li key={r.id}><b>{r.contact?.email || 'Deleted contact'}</b><small className="faint">{r.status === 'COMPLETED' ? 'Finished' : r.status === 'WAITING' ? `Waiting at ${r.currentStep?.name || 'a step'}` : r.status.toLowerCase()}</small></li>
          ))}
        </ul>
      )}
    </>
  )
}

function StepPanel({ project, flow, step, tpl, no, brand, busy, onSaved, onRemove }: {
  project: string; flow: Flow; step: Step; tpl?: Tpl; no?: number; brand?: Project; busy: boolean; onSaved: (t?: Tpl) => void; onRemove: () => void
}) {
  const c = step.config
  const [name, setName] = useState(flow.name)
  const [event, setEvent] = useState(flow.triggerConfig?.eventName || '')
  const [subject, setSubject] = useState(tpl?.subject || '')
  const [text, setText] = useState(tpl ? fromHtml(tpl.body || '') : '')
  const [from, setFrom] = useState({ name: tpl?.fromName || '', email: tpl?.from || '' })
  const [amount, setAmount] = useState(Number(c.amount || 1))
  const [unit, setUnit] = useState(String(c.unit || 'days'))
  const [field, setField] = useState(String(c.field || ''))
  const [op, setOp] = useState(String(c.operator || 'equals'))
  const [value, setValue] = useState(c.value === undefined ? '' : String(c.value))
  const fields = useApi<{ fields: string[] }>(step.type === 'CONDITION' ? `${project}/workflows/fields?eventName=${encodeURIComponent(flow.triggerConfig?.eventName || '')}` : null).data?.fields || []
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  const base = `${project}/workflows/${flow.id}`
  const save = async () => {
    setSaving(true); setErr('')
    try {
      if (step.type === 'TRIGGER') {
        const moved = event !== flow.triggerConfig?.eventName
        await post(base, { name: name.trim(), ...(moved ? { triggerConfig: { eventName: event } } : {}) }, 'PATCH')
        if (moved) await post(`${base}/steps/${step.id}`, { config: { eventName: event }, name: `Trigger: ${event}` }, 'PATCH')
        onSaved()
      }
      if (step.type === 'SEND_EMAIL' && tpl) {
        const t = { subject: subject.trim(), body: toHtml(text, project, subject.trim()), from: from.email || tpl.from, fromName: from.name || brand?.name || '' }
        await post(`${project}/templates/${tpl.id}`, t, 'PATCH')
        onSaved({ ...tpl, ...t })
      }
      if (step.type === 'DELAY') {
        const config = { amount, unit }
        await post(`${base}/steps/${step.id}`, { config, name: waitText(config) }, 'PATCH'); onSaved()
      }
      if (step.type === 'CONDITION') {
        const v = value === 'true' ? true : value === 'false' ? false : value
        const config = { field, operator: op, ...(NO_VALUE.includes(op) ? {} : { value: v }) }
        await post(`${base}/steps/${step.id}`, { config, name: `If ${condText(config)}`.slice(0, 100) }, 'PATCH'); onSaved()
      }
    } catch (e) { setErr((e as Error).message) } finally { setSaving(false) }
  }

  let body: ReactNode = null, ready = true
  if (step.type === 'TRIGGER') {
    ready = !!name.trim() && !!event
    body = <><h2>Starts when</h2><div className="add-grid"><label className="wide"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} /></label><EventPick project={project} value={event} onChange={setEvent} /></div></>
  } else if (step.type === 'SEND_EMAIL') {
    ready = !!subject.trim() && !!text.trim()
    const fromEmail = from.email || tpl?.from || ''
    body = !tpl ? <Loading /> : <>
      <h2>Email {no}</h2>
      <div className="add-grid">
        <label className="wide"><span>Subject</span><input value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
        <label className="wide"><span>From name</span><input value={from.name} onChange={(e) => setFrom({ ...from, name: e.target.value })} placeholder={brand?.name} /></label>
        <label className="wide"><span>From address</span><select value={fromEmail} onChange={(e) => setFrom({ ...from, email: e.target.value })}>{[...new Set([fromEmail, ...(brand?.mailboxes || [])])].filter(Boolean).map((m) => <option key={m}>{m}</option>)}</select></label>
        <label className="wide"><BodyField value={text} onChange={setText} brand={project} subject={subject} rows={8} /></label>
      </div>
      <Preview title={subject || 'Untitled'} sub={<>From {from.name || brand?.name} &lt;{fromEmail}&gt;</>} html={toHtml(text, project, subject)} />
    </>
  } else if (step.type === 'DELAY') {
    const presets: [number, string, string][] = [[1, 'hours', '1 hour'], [1, 'days', '1 day'], [3, 'days', '3 days'], [7, 'days', '1 week'], [14, 'days', '2 weeks']]
    body = <><h2>Wait</h2>
      <div className="cv-row">
        <input type="number" inputMode="numeric" min={1} max={365} value={amount} aria-label="How long" onChange={(e) => setAmount(Math.max(1, Math.min(365, Number(e.target.value) || 1)))} />
        <select value={unit} aria-label="Unit" onChange={(e) => setUnit(e.target.value)}>{['minutes', 'hours', 'days'].map((u) => <option key={u}>{u}</option>)}</select>
        <span className="small faint">then carry on</span>
      </div>
      <div className="cv-presets">{presets.map(([n, u, l]) => <button key={l} type="button" className={`chip-btn ${amount === n && unit === u ? 'on' : ''}`} onClick={() => { setAmount(n); setUnit(u) }}>{l}</button>)}</div>
    </>
  } else if (step.type === 'CONDITION') {
    ready = !!field && (NO_VALUE.includes(op) || value !== '')
    body = <><h2>If they</h2><div className="add-grid">
      <label className="wide"><span>Field</span><select value={field} onChange={(e) => setField(e.target.value)}>{[...new Set([field, ...fields])].filter(Boolean).map((f) => <option key={f} value={f}>{fieldName(f)}{f.startsWith('event.') ? ' (from the event)' : ''}</option>)}</select></label>
      <label><span>Check</span><select value={op} onChange={(e) => setOp(e.target.value)}>{OPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      {!NO_VALUE.includes(op) && <label><span>Value</span><input value={value} onChange={(e) => setValue(e.target.value)} placeholder="yes" /></label>}
    </div><p className="small faint">People who match go down Yes, everyone else down No. Use true or false for yes/no fields like subscribed.</p></>
  } else {
    body = <><h2>{step.name}</h2><p className="small faint">OpenMail can't edit this kind of step yet. Change it in the Plunk dashboard.</p></>
  }

  const editable = ['TRIGGER', 'SEND_EMAIL', 'DELAY', 'CONDITION'].includes(step.type)
  return (
    <>
      {body}
      {err && <p className="bad small">{err}</p>}
      <div className="editor-actions">
        {step.type !== 'TRIGGER' && <button className="ghost sm danger" onClick={onRemove} disabled={busy || saving}>Remove step</button>}
        <span className="grow" />
        {editable && <button className="pill" onClick={save} disabled={busy || saving || !ready}>{saving ? 'Saving…' : 'Save'}</button>}
      </div>
    </>
  )
}
