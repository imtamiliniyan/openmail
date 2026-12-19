import { useState } from 'react'
import { useApi, post } from './api'

// Segment rules as flat rows joined by one AND/OR. Plunk stores a tree; rows map to one group each,
// and "is not" on a contact field becomes (missing OR not equal), which is what people mean by it.
type F = { field: string; operator: string; value?: string | number | boolean; unit?: string }
type G = { filters: F[]; conditions?: { logic: string; groups: G[] } }
export type Cond = { logic: string; groups: G[] }
type Row = { field: string; operator: string; value: string }

const ACTIVITY: [string, string][] = [['triggered', 'ever'], ['triggeredWithin', 'in the last'], ['notTriggered', 'never'], ['notTriggeredWithin', 'not in the last']]
const OPS: Record<string, [string, string][]> = {
  data: [['equals', 'is'], ['notEquals', 'is not'], ['contains', 'contains'], ['greaterThan', 'more than'], ['lessThan', 'less than'], ['exists', 'is set'], ['notExists', 'is empty']],
  email: [['equals', 'is'], ['contains', 'contains'], ['notContains', "doesn't contain"]],
  subscribed: [['equals', 'is']],
  createdAt: [['within', 'in the last'], ['olderThan', 'more than']],
  activity: ACTIVITY,
  segment: [['memberOfSegment', 'is in'], ['notMemberOfSegment', 'is not in']],
}
const kind = (f: string) => f.startsWith('data.') ? 'data' : f.startsWith('email.') || f.startsWith('event.') ? 'activity' : f.startsWith('segment.') ? 'segment' : f
const needsDays = (op: string) => ['within', 'olderThan', 'triggeredWithin', 'notTriggeredWithin'].includes(op)
const needsValue = (k: string, op: string) => (k === 'data' || k === 'email' || k === 'subscribed') && !['exists', 'notExists'].includes(op)

// Rows from Plunk's tree, or null when the tree is nested in a way rows can't show.
export function toRows(c: Cond | null): { logic: string; rows: Row[] } | null {
  if (!c) return { logic: 'AND', rows: [] }
  const rows: Row[] = []
  const one = (f: F) => rows.push({ field: f.field, operator: f.operator, value: f.value === undefined ? '' : String(f.value) })
  for (const g of c.groups) {
    const n = g.conditions
    if (!g.conditions && g.filters.length === 1) one(g.filters[0])
    else if (!g.conditions && g.filters.length > 1 && c.logic === 'AND') g.filters.forEach(one)
    else if (n && !g.filters.length && n.logic === 'OR' && n.groups.length === 2 && n.groups.every((x) => x.filters.length === 1 && !x.conditions)) {
      const [a, b] = n.groups.map((x) => x.filters[0])
      const [miss, ne] = a.operator === 'notExists' ? [a, b] : [b, a]
      if (miss.operator !== 'notExists' || ne.operator !== 'notEquals' || miss.field !== ne.field) return null
      one(ne)
    } else return null
  }
  return { logic: c.logic, rows }
}

export function toCond(logic: string, rows: Row[]): Cond {
  return {
    logic,
    groups: rows.map((r) => {
      const k = kind(r.field)
      const f: F = { field: r.field, operator: r.operator }
      if (needsDays(r.operator)) { f.value = Number(r.value) || 1; f.unit = 'days' }
      else if (k === 'subscribed') f.value = r.value === 'true'
      else if (needsValue(k, r.operator)) f.value = ['greaterThan', 'lessThan'].includes(r.operator) && r.value.trim() !== '' && !isNaN(+r.value) ? +r.value : r.value.trim()
      if (k === 'data' && r.operator === 'notEquals') {
        return { filters: [], conditions: { logic: 'OR', groups: [{ filters: [{ field: r.field, operator: 'notExists' }] }, { filters: [f] }] } }
      }
      return { filters: [f] }
    }),
  }
}

type Seg = { id: string; name: string; condition: Cond | null }

export function SegmentEditor({ project, seg, others, onDone }: { project: string; seg: Seg | null; others: Seg[]; onDone: (id?: string) => void }) {
  const start = toRows(seg?.condition ?? null)
  const [name, setName] = useState(seg?.name || '')
  const [logic, setLogic] = useState(start?.logic || 'AND')
  const [rows, setRows] = useState<Row[]>(start?.rows.length ? start.rows : [{ field: 'data.', operator: 'equals', value: '' }])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const events = (useApi<{ eventNames: string[] }>(`${project}/events/names`).data?.eventNames || []).filter((e) => !e.startsWith('email.'))
  const sample = useApi<{ data: { data: Record<string, unknown> | null }[] }>(`${project}/contacts?limit=100`).data?.data || []
  const keys = [...new Set([...sample.flatMap((c) => Object.keys(c.data || {})), ...rows.filter((r) => r.field.startsWith('data.') && r.field.length > 5).map((r) => r.field.slice(5))])].sort()

  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const pickField = (i: number, field: string) => {
    const ops = OPS[kind(field)] || OPS.data
    set(i, { field, operator: ops[0][0], value: kind(field) === 'subscribed' ? 'true' : needsDays(ops[0][0]) ? '30' : '' })
  }
  const bad = rows.some((r) => r.field === 'data.' || (needsValue(kind(r.field), r.operator) && !r.value.trim()) || (needsDays(r.operator) && !(+r.value > 0)))

  const save = async () => {
    setBusy(true); setErr('')
    try {
      const body = { name: name.trim(), condition: toCond(logic, rows) }
      if (seg) { await post(`${project}/segments/${seg.id}`, body, 'PATCH'); onDone(seg.id) }
      else { const s = await post<{ id: string }>(`${project}/segments`, { ...body, type: 'DYNAMIC' }); onDone(s.id) }
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const remove = async () => {
    if (!seg || !confirm(`Delete the segment "${seg.name}"? Contacts stay; only the segment goes.`)) return
    setBusy(true)
    try { await post(`${project}/segments/${seg.id}`, {}, 'DELETE'); onDone() } catch (e) { setErr((e as Error).message); setBusy(false) }
  }

  if (!start) return <p className="small bad">This segment's rules are nested deeper than OpenMail can edit. Make a new segment instead.</p>

  return (
    <div className="seg-edit">
      <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Trial users who opened" /></label>
      <div className="seg-logic">People who match
        <select value={logic} onChange={(e) => setLogic(e.target.value)}><option value="AND">all</option><option value="OR">any</option></select>
        of these rules:</div>
      {rows.map((r, i) => {
        const k = kind(r.field)
        const known = r.field === 'data.' || keys.includes(r.field.slice(5)) || !r.field.startsWith('data.')
        return (
          <div className="seg-row" key={i}>
            <select value={known ? r.field : '__other'} onChange={(e) => pickField(i, e.target.value === '__other' ? 'data.' : e.target.value)} aria-label="Field">
              {r.field === 'data.' && <option value="data.">Pick a field…</option>}
              <optgroup label="Contact">
                {keys.map((x) => <option key={x} value={`data.${x}`}>{x}</option>)}
                <option value="email">email address</option>
                <option value="subscribed">subscribed</option>
                <option value="createdAt">added</option>
                <option value="__other">Another field…</option>
              </optgroup>
              <optgroup label="Email activity">
                <option value="email.sent">was sent an email</option><option value="email.opened">opened an email</option><option value="email.clicked">clicked an email</option>
              </optgroup>
              {events.length > 0 && <optgroup label="Events your app sent">{events.map((e) => <option key={e} value={`event.${e}`}>{e}</option>)}</optgroup>}
              {others.length > 0 && <optgroup label="Other segments">{others.map((s) => <option key={s.id} value={`segment.${s.id}`}>in {s.name}</option>)}</optgroup>}
            </select>
            {(!known || r.field === 'data.') && <input value={r.field.slice(5)} onChange={(e) => set(i, { field: `data.${e.target.value.replace(/\s/g, '')}` })} placeholder="field name, e.g. plan" aria-label="Field name" />}
            <select value={r.operator} onChange={(e) => set(i, { operator: e.target.value, value: needsDays(e.target.value) && !(+r.value > 0) ? '30' : r.value })} aria-label="Condition">
              {(OPS[k] || OPS.data).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            {k === 'subscribed' ? (
              <select value={r.value} onChange={(e) => set(i, { value: e.target.value })} aria-label="Value"><option value="true">yes</option><option value="false">no</option></select>
            ) : needsDays(r.operator) ? (
              <span className="seg-days"><input type="number" min={1} value={r.value} onChange={(e) => set(i, { value: e.target.value })} aria-label="Days" /> days{r.operator === 'olderThan' ? ' ago' : ''}</span>
            ) : needsValue(k, r.operator) ? (
              <input value={r.value} onChange={(e) => set(i, { value: e.target.value })} placeholder="value" aria-label="Value" />
            ) : <span />}
            <button className="icon-btn" onClick={() => setRows(rows.filter((_, j) => j !== i))} disabled={rows.length === 1} aria-label="Remove rule">×</button>
          </div>
        )
      })}
      <button className="ghost sm" onClick={() => setRows([...rows, { field: 'data.', operator: 'equals', value: '' }])}>Add rule</button>
      {err && <p className="small bad">{err}</p>}
      <div className="add-actions">
        <button className="pill" onClick={save} disabled={busy || !name.trim() || bad}>{busy ? 'Saving…' : seg ? 'Save segment' : 'Create segment'}</button>
        <button className="ghost" onClick={() => onDone(seg?.id)} disabled={busy}>Cancel</button>
        {seg && <button className="ghost danger" style={{ marginRight: 'auto' }} onClick={remove} disabled={busy}>Delete</button>}
      </div>
    </div>
  )
}
