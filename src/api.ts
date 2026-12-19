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
export const fmtPct = (v: number) => `${v >= 10 || v === 0 ? Math.round(v) : v.toFixed(1)}%`
export const fmtNum = (n: number) => n.toLocaleString('en-US')
export const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''
export const fmtTime = (iso: string) => {
  const d = new Date(iso)
  const today = new Date().toDateString() === d.toDateString()
  return today ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : fmtDate(iso)
}

