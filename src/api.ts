import { useEffect, useState } from 'react'

export type Project = { id: string; name: string; domain: string; mailboxes?: string[]; logo?: string; style?: object; footer?: string; agentMailboxes?: string[] }

// Fetch JSON from our own server, which adds the Plunk key for the project.
export function useApi<T>(path: string | null, rev = 0) {
  const [state, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true })
  useEffect(() => {
    if (!path) return
    let live = true
    set((s) => ({ ...s, loading: true }))
    fetch(`/api/${path}`)
      .then(async (r) => (r.ok ? r.json() : Promise.reject((await r.json().catch(() => ({}))).error || `Error ${r.status}`)))
      .then((data) => live && set({ data, loading: false }))
      .catch((e) => live && set({ error: String(e), loading: false }))
    return () => { live = false }
  }, [path, rev])
  return state
}

export const post = <T = unknown>(path: string, body: object = {}, method = 'POST'): Promise<T> =>
  fetch(`/api/${path}`, { method, headers: { 'content-type': 'application/json' }, body: method === 'DELETE' ? undefined : JSON.stringify(body) })
    .then(async (r) => {
      const j = await r.json().catch(() => ({}))
      if (r.ok) return j
      const e = j.error?.message || j.error || j.message || `Error ${r.status}`
      throw new Error(typeof e === 'string' ? e : JSON.stringify(e))
    })

export const pct = (n: number, d: number) => (d ? (n / d) * 100 : 0)
// Just under 100 keeps a decimal, so a few bounces never read as 100% delivered.
export const fmtPct = (v: number) => `${v > 99 && v < 100 ? Math.min(v, 99.9).toFixed(1) : v >= 10 || v === 0 ? Math.round(v) : v.toFixed(1)}%`
export const fmtNum = (n: number) => n.toLocaleString('en-US')
export const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''
export const fmtTime = (iso: string) => {
  const d = new Date(iso)
  const today = new Date().toDateString() === d.toDateString()
  return today ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : fmtDate(iso)
}


// The part of the address after the page, e.g. #campaigns/<id> gives <id>.
export function useSub() {
  const read = () => decodeURIComponent(location.hash.slice(1).split('/')[1] || '')
  const [sub, setSub] = useState(read)
  useEffect(() => {
    const on = () => setSub(read())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return sub
}

export const ago = (iso?: string | null) => {
  if (!iso) return ''
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) { const h = Math.floor(s / 3600); return `${h} hour${h > 1 ? 's' : ''} ago` }
  const d = Math.floor(s / 86400)
  return d === 1 ? 'a day ago' : d < 30 ? `${d} days ago` : fmtDate(iso)
}

// The browser's time zone, so day buckets and the heatmap match the clock on the wall.
export const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone
