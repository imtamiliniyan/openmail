import { useEffect, useState } from 'react'
import { useApi, post, fmtNum, type Project } from './api'
import { Head, Loading, Failed, toHtml, fromHtml, Preview, BodyField } from './pages'

type Step = { id: string; type: string; name: string; config: Record<string, unknown>; templateId: string | null; outgoingTransitions?: { toStepId: string }[] }
type Flow = { id: string; name: string; enabled: boolean; triggerConfig: { eventName?: string }; createdAt: string; _count?: { steps: number; executions: number }; steps?: Step[] }
type Item = { only?: string; delayId?: string; emailId?: string; templateId?: string; amount: number; unit: string; subject: string; text: string; was?: string }

const EVENT_LABEL: Record<string, string> = { 'contact.subscribed': 'Someone subscribes', 'contact.unsubscribed': 'Someone unsubscribes', purchase: 'Someone buys' }
const label = (e?: string) => (e && EVENT_LABEL[e]) || e || 'an event'
const waitText = (i: Item) => (i.amount ? `Wait ${i.amount} ${i.amount === 1 ? i.unit.replace(/s$/, '') : i.unit}` : 'Right away')

export function Automations({ project }: { project: string }) {
  const [rev, setRev] = useState(0)
  const { data, error } = useApi<{ data: Flow[] }>(`${project}/workflows?pageSize=100`, rev)
  const [open, setOpen] = useState<string | 'new' | null>(null)
  if (error) return <Failed error={error} />
  if (open) return <Builder project={project} id={open === 'new' ? null : open} onClose={() => { setOpen(null); setRev((r) => r + 1) }} />
  const list = data?.data || []
  return (
    <>
      <Head title="Automations" soft="emails that send themselves"><button className="pill" onClick={() => setOpen('new')}>New automation</button></Head>
      {!data ? <Loading /> : !list.length ? (
        <div className="card empty">No automations yet. Start with a welcome series: when someone subscribes, send a welcome email, then a tip a few days later.</div>
      ) : (
        <section className="card flush">
          <table className="table">
            <thead><tr><th>Automation</th><th>Status</th><th>Starts when</th><th className="r">Steps</th><th className="r">People through it</th></tr></thead>
            <tbody>
              {list.map((f) => (
                <tr key={f.id} onClick={() => setOpen(f.id)}>
                  <td><b>{f.name}</b></td>
                  <td><span className={`pill-s ${f.enabled ? 'sent' : 'draft'}`}>{f.enabled ? 'On' : 'Off'}</span></td>
                  <td className="faint">{label(f.triggerConfig?.eventName)}</td>
                  <td className="r num">{f._count ? f._count.steps - 1 : '–'}</td>
                  <td className="r num">{fmtNum(f._count?.executions || 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  )
}

// Follow the transitions from the trigger, so steps come out in the order they run.
function ordered(steps: Step[]) {
  const by = new Map(steps.map((s) => [s.id, s]))
  const out: Step[] = []
  let cur = steps.find((s) => s.type === 'TRIGGER')
  while (cur && out.length <= steps.length) { out.push(cur); cur = by.get(cur.outgoingTransitions?.[0]?.toStepId || '') }
  return out
}

function Builder({ project, id, onClose }: { project: string; id: string | null; onClose: () => void }) {
  const brand = useApi<Project[]>('projects').data?.find((p) => p.id === project)
  const [custom, setCustom] = useState(false)
  const events = (useApi<{ eventNames: string[] }>(`${project}/events/names`).data?.eventNames || []).filter((e) => !e.startsWith('email.'))
  const [flow, setFlow] = useState<Flow | null>(null)
  const [name, setName] = useState('')
  const [event, setEvent] = useState('')
  const [from, setFrom] = useState({ name: '', email: '' })
  const [items, setItems] = useState<Item[]>([{ amount: 0, unit: 'days', subject: '', text: '' }])
  const [odd, setOdd] = useState(false)
  const [focus, setFocus] = useState(0)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({})
  const [loading, setLoading] = useState(!!id)

  useEffect(() => {
    if (!id) return
    ;(async () => {
      const r = await fetch(`/api/${project}/workflows/${id}`).then((x) => x.json())
      const f: Flow = r.data || r
      setFlow(f); setName(f.name); setEvent(f.triggerConfig?.eventName || '')
      const steps = ordered(f.steps || [])
      setOdd(steps.length !== (f.steps || []).length || steps.some((s) => !['TRIGGER', 'DELAY', 'CONDITION', 'SEND_EMAIL'].includes(s.type)))
      const out: Item[] = []
      let wait: Step | null = null, only = ''
      for (const s of steps) {
        if (s.type === 'DELAY') wait = s
        if (s.type === 'CONDITION') only = `${String(s.config.field).replace(/^data\./, '')} ${s.config.operator === 'notEquals' ? 'is not' : 'is'} ${s.config.value}`
        if (s.type !== 'SEND_EMAIL' || !s.templateId) continue
        const t = await fetch(`/api/${project}/templates/${s.templateId}`).then((x) => x.json()).then((x) => x.data || x)
        const text = fromHtml(t.body || '')
        out.push({ only: only || undefined, delayId: wait?.id, emailId: s.id, templateId: s.templateId, amount: Number(wait?.config.amount || 0), unit: String(wait?.config.unit || 'days'), subject: t.subject || '', text, was: JSON.stringify([wait?.config.amount, wait?.config.unit, t.subject, text]) })
        if (!out[1]) setFrom({ name: t.fromName || '', email: t.from || '' })
        wait = null; only = ''
      }
      setItems(out.length ? out : [{ amount: 0, unit: 'days', subject: '', text: '' }])
      setLoading(false)
    })().catch((e) => { setMsg({ err: e.message }); setLoading(false) })
  }, [id, project])

  const fromEmail = from.email || (brand ? `hello@${brand.domain}` : '')
  const fromName = from.name || brand?.name || ''
  const ready = name.trim() && event.trim() && items.every((i) => i.subject.trim() && i.text.trim()) && fromEmail
  const setItem = (n: number, patch: Partial<Item>) => setItems(items.map((it, i) => (i === n ? { ...it, ...patch } : it)))

  const run = (what: string, fn: () => Promise<string | void>) => async () => {
    setBusy(what); setMsg({})
    try { const ok = await fn(); if (ok) setMsg({ ok }) } catch (e) { setMsg({ err: (e as Error).message }) } finally { setBusy('') }
  }

  const save = run('save', async () => {
    let wid = flow?.id
    if (!wid) {
      const r = await post<{ data?: Flow; id?: string }>(`${project}/workflows`, { name: name.trim(), eventName: event.trim(), enabled: false })
      wid = r.data?.id || r.id
    } else {
      await post(`${project}/workflows/${wid}`, { name: name.trim(), ...(event !== flow?.triggerConfig?.eventName ? { triggerConfig: { eventName: event.trim() } } : {}) }, 'PATCH')
      const trig = flow?.steps?.find((s) => s.type === 'TRIGGER')
      if (trig && event !== flow?.triggerConfig?.eventName) await post(`${project}/workflows/${wid}/steps/${trig.id}`, { config: { eventName: event.trim() }, name: `Trigger: ${event.trim()}` }, 'PATCH')
    }
    const tpl = (i: Item, n: number) => ({ name: `${name.trim()} ${n + 1}: ${i.subject.trim()}`.slice(0, 100), subject: i.subject.trim(), body: toHtml(i.text, project, i.subject.trim()), from: fromEmail, fromName })
    for (const [n, i] of items.entries()) {
      if (i.emailId) {
        if (i.delayId && i.amount > 0) await post(`${project}/workflows/${wid}/steps/${i.delayId}`, { config: { amount: i.amount, unit: i.unit }, name: waitText(i) }, 'PATCH')
        await post(`${project}/templates/${i.templateId}`, tpl(i, n), 'PATCH')
        continue
      }
      if (i.amount > 0) await post(`${project}/workflows/${wid}/steps`, { type: 'DELAY', name: waitText(i), position: { x: 0, y: n * 200 + 100 }, config: { amount: i.amount, unit: i.unit } })
      const t = await post<{ data?: { id: string }; id?: string }>(`${project}/templates`, { ...tpl(i, n), type: 'MARKETING' })
      const tid = t.data?.id || t.id
      await post(`${project}/workflows/${wid}/steps`, { type: 'SEND_EMAIL', name: `Email ${n + 1}`, position: { x: 0, y: n * 200 + 200 }, config: { templateId: tid, recipient: { type: 'CONTACT' } }, templateId: tid })
    }
    onClose()
  })

  const toggle = run('toggle', async () => {
    const on = !flow?.enabled
    if (on && !confirm(`Turn on "${name}"? From now on, everyone who triggers "${label(event)}" gets ${items.length === 1 ? 'this email' : `these ${items.length} emails`}.`)) return
    await post(`${project}/workflows/${flow!.id}`, { enabled: on }, 'PATCH')
    setFlow({ ...flow!, enabled: on })
    return on ? 'It\u2019s on.' : 'It\u2019s off. Nobody new enters it.'
  })

  const remove = run('delete', async () => {
    if (!confirm(`Delete "${name}" and its emails? People already in it stop getting them.`)) return
    await post(`${project}/workflows/${flow!.id}`, {}, 'DELETE')
    for (const i of items) if (i.templateId) await post(`${project}/templates/${i.templateId}`, {}, 'DELETE').catch(() => {})
    onClose()
  })

  if (loading) return <Loading />
  const f = items[Math.min(focus, items.length - 1)]
  return (
    <>
      <Head title={flow ? flow.name : 'New automation'}><button className="ghost sm" onClick={onClose}>Back to automations</button></Head>
      <div className="grid-2 editor">
        <section className="card">
          {flow && (
            <div className="flow-state">
              <span className={`pill-s ${flow.enabled ? 'sent' : 'draft'}`}>{flow.enabled ? 'On' : 'Off'}</span>
              <span className="faint small">{fmtNum(flow._count?.executions || 0)} people have gone through it.</span>
              <span className="grow" />
              <button className={flow.enabled ? 'ghost sm' : 'pill sm-pill'} onClick={toggle} disabled={!!busy}>{flow.enabled ? 'Turn off' : 'Turn on'}</button>
            </div>
          )}
          {odd && <p className="small bad">This automation has steps OpenMail can't show yet. Editing here only touches the emails and waits listed.</p>}
          <div className="add-grid">
            <label className="wide"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Welcome series" /></label>
            <label className="wide"><span>Starts when</span>
              <select value={custom ? '__other' : event} onChange={(e) => { const v = e.target.value; setCustom(v === '__other'); if (v !== '__other') setEvent(v); else setEvent('') }}>
                {!event && !custom && <option value="">Pick an event…</option>}
                {[...new Set(['contact.subscribed', ...events, ...(event && !custom ? [event] : [])])].map((e) => <option key={e} value={e}>{label(e)}</option>)}
                <option value="__other">Another event…</option>
              </select>
              {custom && <input value={event} onChange={(e) => setEvent(e.target.value.trim())} placeholder="Event name your app will send, e.g. signup" autoFocus />}
              <small className="faint">{custom ? 'It starts when your app sends this event for a contact (README, section 4, Contacts).' : 'Events your app has sent so far, plus new subscribers.'}</small>
            </label>
            <label><span>From name</span><input value={from.name} onChange={(e) => setFrom({ ...from, name: e.target.value })} placeholder={brand?.name} /></label>
            <label><span>From address</span>
              <select value={fromEmail} onChange={(e) => setFrom({ ...from, email: e.target.value })}>
                {[...new Set([fromEmail, ...(brand?.mailboxes || [])])].filter(Boolean).map((m) => <option key={m}>{m}</option>)}
              </select>
            </label>
          </div>

          <ol className="flow">
            <li className="flow-trigger"><b>When</b> {label(event)}</li>
            {items.map((it, n) => (
              <li key={n} className={`flow-step ${focus === n ? 'on' : ''}`} onFocus={() => setFocus(n)} onClick={() => setFocus(n)}>
                <div className="flow-wait">
                  {it.emailId && !it.delayId ? <span className="faint small">Right away</span> : <>
                    <span className="small">Wait</span>
                    <input type="number" min={it.delayId ? 1 : 0} max={365} value={it.amount} onChange={(e) => setItem(n, { amount: Math.max(it.delayId ? 1 : 0, Math.min(365, Number(e.target.value) || 0)) })} />
                    <select value={it.unit} onChange={(e) => setItem(n, { unit: e.target.value })}>{['minutes', 'hours', 'days'].map((u) => <option key={u}>{u}</option>)}</select>
                    <span className="faint small">{it.amount ? 'then send' : '(0 sends right away)'}</span>
                  </>}
                  <span className="grow" />
                  {!it.emailId && items.length > 1 && <button className="ghost sm" onClick={(e) => { e.stopPropagation(); setItems(items.filter((_, i) => i !== n)); setFocus(0) }}>Remove</button>}
                </div>
                {it.only && <span className="faint small">Only sent if {it.only} at that point.</span>}
                <input className="flow-subject" value={it.subject} onChange={(e) => setItem(n, { subject: e.target.value })} placeholder={`Email ${n + 1} subject`} />
                <label onClick={(e) => e.stopPropagation()}><BodyField value={it.text} onChange={(text) => setItem(n, { text })} brand={project} subject={it.subject} rows={6} /></label>
              </li>
            ))}
          </ol>
          <button className="ghost sm" onClick={() => { setItems([...items, { amount: 2, unit: 'days', subject: '', text: '' }]); setFocus(items.length) }}>Add another email</button>

          {msg.err && <p className="bad small">{msg.err}</p>}
          {msg.ok && <p className="small ok">{msg.ok}</p>}
          <div className="editor-actions">
            {flow && <button className="ghost sm danger" onClick={remove} disabled={!!busy}>Delete</button>}
            <span className="grow" />
            <button className="pill" onClick={save} disabled={!!busy || !ready}>{busy === 'save' ? 'Saving…' : flow ? 'Save changes' : 'Save (stays off)'}</button>
          </div>
        </section>
        <Preview title={f?.subject || `Email ${focus + 1}`} sub={<>{waitText(f)} · From {fromName} &lt;{fromEmail}&gt;</>} html={toHtml(f?.text || '', project, f?.subject)} />
      </div>
    </>
  )
}
