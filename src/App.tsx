import { useEffect, useRef, useState } from 'react'
import { useApi, post, fmtPct, type Project } from './api'
import { Overview, Campaigns, Audience } from './pages'
import { Automations } from './automations'
import { Inbox } from './inbox'
import { Activity, Analytics } from './insights'
import { Settings, useTheme } from './settings'
import { setStyles, setFooters } from './brandmail.mjs'

type Stats = { current: { bounceRate: number; complaintRate: number; deliveryRate: number; unsubscribeRate: number; sent: number } }

const NAV = [
  { group: 'Email', items: [{ id: 'overview', label: 'Overview', icon: 'grid' }, { id: 'inbox', label: 'Inbox', icon: 'inbox' }] },
  { group: 'Marketing', items: [{ id: 'campaigns', label: 'Campaigns', icon: 'send' }, { id: 'automations', label: 'Automations', icon: 'flow' }] },
  { group: 'People', items: [{ id: 'audience', label: 'Audience', icon: 'users' }] },
  { group: 'Insights', items: [{ id: 'activity', label: 'Activity', icon: 'pulse' }, { id: 'analytics', label: 'Analytics', icon: 'chart' }] },
] as const
type Page = (typeof NAV)[number]['items'][number]['id'] | 'settings'

export function Icon({ name }: { name: string }) {
  const d: Record<string, string> = {
    grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    mail: 'M4 6.5h16v11H4zM4.5 7l7.5 6 7.5-6',
    clock: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM12 8v4l2.5 2',
    split: 'M12 20v-6M12 14 6.5 8.5M12 14l5.5-5.5M4 4h5v5M20 4h-5v5',
    userplus: 'M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM3 20c.6-3.4 3.2-5.5 6.5-5.5 1.6 0 3 .5 4.1 1.4M18 13v6M15 16h6',
    send: 'M3.5 11.2 20.5 3.5l-7.7 17-2.6-6.7-6.7-2.6ZM10.2 13.8l4.3-4.3',
    flow: 'M13.5 2.5 4.5 13.5h7l-1 8 9-11h-7l1-8Z',
    users: 'M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 17.5V19M10 10.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM20 19v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.6a3 3 0 0 1 0 5.8',
    chevron: 'm8 10 4 4 4-4',
    pulse: 'M3 12h4l2.5-6 5 12 2.5-6H21',
    chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6Z',
    click: 'M9 9l11 4.2-4.6 1.8-1.8 4.6L9 9ZM5.5 2.5v3M2.5 5.5h3M4 13l2-2M13 4l-2 2',
    delivered: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM8 12.2l2.7 2.7L16 9.5',
    bounce: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM9 9l6 6M15 9l-6 6',
    alert: 'M12 3.5 21.5 20h-19L12 3.5ZM12 10v4.5M12 17.5h.01',
    bolt: 'M13.5 2.5 4.5 13.5h7l-1 8 9-11h-7l1-8Z',
    userminus: 'M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM3 20c.6-3.4 3.2-5.5 6.5-5.5 1.6 0 3 .5 4.1 1.4M15 16h6',
    trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
    shield: 'M12 3 4.5 6v5.5c0 4.6 3.2 8 7.5 9.5 4.3-1.5 7.5-4.9 7.5-9.5V6L12 3Z',
    plus: 'M12 5v14M5 12h14',
    pluscircle: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM12 8.5v7M8.5 12h7',
    list: 'M8.5 6h11.5M8.5 12h11.5M8.5 18h11.5M4 6h.01M4 12h.01M4 18h.01',
    search: 'M11 18.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15ZM20.5 20.5l-4.2-4.2',
    check: 'M5 12.5l4.5 4.5L19 7.5',
    calendar: 'M4.5 6h15v14h-15zM4.5 10.5h15M8.5 3.5v4M15.5 3.5v4',
    right: 'M10 7l5 5-5 5',
    left: 'M14 7l-5 5 5 5',
    x: 'M6 6l12 12M18 6 6 18',
    rocket: 'M12.5 15.5 8.5 11.5c1.7-4.4 5-7.6 10.5-8 .1 5.5-3.3 8.8-6.5 12ZM8.5 11.5 5 11l2.5-3.5h4M12.5 15.5l.5 3.5 3.5-2.5v-4M6.5 17.5c-1 .5-2 1.5-2 3 1.5 0 2.5-1 3-2',
    inbox: 'M3 13h5l1.5 2.5h5L16 13h5M5.5 5h13L21 13v5.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5V13l2.5-8Z',
    panel: 'M4 5h16v14H4zM9.5 5v14',
    sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4',
    out: 'M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14M10 8l-4 4 4 4M6 12h9',
    moon: 'M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z',
    gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z',
  }
  return <svg className="ico" viewBox="0 0 24 24" aria-hidden><path d={d[name]} /></svg>
}

const pageFromHash = (): Page => {
  const h = location.hash.slice(1).split('/')[0]
  return (['overview', 'inbox', 'activity', 'analytics', 'campaigns', 'automations', 'audience', 'settings'] as Page[]).includes(h as Page) ? (h as Page) : 'overview'
}

export default function App() {
  const [rev, setRev] = useState(0)
  const projects = useApi<Project[]>('projects', rev)
  // Brand email looks (data/email-styles.json) for the editors and previews, set before they render.
  if (projects.data) setStyles(Object.fromEntries(projects.data.filter((p) => p.style).map((p) => [p.id, p.style])))
  if (projects.data) setFooters(Object.fromEntries(projects.data.map((p) => [p.id, p.footer])))
  const [projectId, setProjectId] = useState(() => localStorage.getItem('project') || '')
  const [page, setPage] = useState<Page>(pageFromHash)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('sidebar') === 'collapsed')
  const theme = useTheme()
  const session = useApi<{ signin: boolean }>('session')
  useEffect(() => { localStorage.setItem('sidebar', collapsed ? 'collapsed' : 'open') }, [collapsed])

  useEffect(() => {
    const on = () => setPage(pageFromHash())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])

  const list = projects.data || []
  const project = list.find((p) => p.id === projectId) || list[0]
  useEffect(() => { if (project) localStorage.setItem('project', project.id) }, [project])

  if (projects.error) return <div className="empty full">Can't reach the OpenMail server. {projects.error}</div>
  if (!project && projects.loading) return <div className="empty full">Loading…</div>
  // First run: no brands yet, so open straight on Settings, where the first one is added.
  if (!project) return (
    <main className="content settings-page">
      <p className="faint">Welcome to OpenMail. Add your first brand's domain to get started.</p>
      <Settings projects={[]} theme={theme} onChange={() => setRev((r) => r + 1)} />
    </main>
  )

  return (
    <div className={`shell ${collapsed ? 'collapsed' : ''}`}>
      <aside className="side">
        <div className="brand">
          {collapsed ? (
            // Collapsed: just the logo. Pointing at it turns it into the open-sidebar button.
            <button className="icon-btn expand" onClick={() => setCollapsed(false)} title="Open sidebar" aria-label="Open sidebar" aria-expanded={false}>
              <span className="logo" aria-hidden /><Icon name="panel" />
            </button>
          ) : <>
            <span className="logo" aria-hidden /><span className="label">OpenMail</span>
            <button className="icon-btn collapse" onClick={() => setCollapsed(true)} title="Collapse sidebar" aria-label="Collapse sidebar" aria-expanded><Icon name="panel" /></button>
          </>}
        </div>
        <ProjectMenu list={list} project={project} onPick={setProjectId} />
        <nav>
          {NAV.map((g) => (
            <div key={g.group} className="nav-group">
              <span className="nav-label">{g.group}</span>
              {g.items.map((i) => (
                <a key={i.id} href={`#${i.id}`} className={page === i.id ? 'on' : ''} title={collapsed ? i.label : undefined}><Icon name={i.icon} /><span className="label">{i.label}</span></a>
              ))}
            </div>
          ))}
        </nav>
        <div className="side-foot">
          <button onClick={theme.toggle} title={theme.dark ? 'Switch to light' : 'Switch to dark'} aria-label={theme.dark ? 'Switch to light mode' : 'Switch to dark mode'}>
            <Icon name={theme.dark ? 'sun' : 'moon'} /><span className="label">{theme.dark ? 'Light mode' : 'Dark mode'}</span>
          </button>
          <a href="#settings" className={page === 'settings' ? 'on' : ''} title={collapsed ? 'Settings' : undefined}><Icon name="gear" /><span className="label">Settings</span></a>
          {session.data?.signin && (
            <button onClick={() => post('logout').finally(() => location.replace('/login'))} title={collapsed ? 'Sign out' : undefined} aria-label="Sign out">
              <Icon name="out" /><span className="label">Sign out</span>
            </button>
          )}
        </div>
      </aside>
      <div className="main">
        <HealthBar key={project.id} project={project.id} />
        <main className={`content ${page}-page`} key={`${project.id}-${page}`}>
          {page === 'overview' && <Overview project={project} />}
          {page === 'inbox' && <Inbox project={project} />}
          {page === 'activity' && <Activity project={project.id} />}
          {page === 'analytics' && <Analytics project={project.id} />}
          {page === 'campaigns' && <Campaigns project={project.id} />}
          {page === 'automations' && <Automations project={project.id} />}
          {page === 'audience' && <Audience project={project.id} />}
          {page === 'settings' && <Settings projects={list} theme={theme} onChange={() => setRev((r) => r + 1)} />}
        </main>
      </div>
    </div>
  )
}

export const BrandMark = ({ project }: { project: Project }) => (
  <span className={`switch-mark ${project.logo ? 'img' : ''}`} aria-hidden>{project.logo ? <img src={project.logo} alt="" /> : project.name[0]}</span>
)

// Project switcher: our own menu instead of the native one, same look as the rest of the app.
function ProjectMenu({ list, project, onPick }: { list: Project[]; project: Project; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    setActive(Math.max(0, list.findIndex((p) => p.id === project.id)))
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    addEventListener('pointerdown', away)
    return () => removeEventListener('pointerdown', away)
  }, [open, list, project.id])

  const pick = (id: string) => { onPick(id); setOpen(false); btn.current?.focus() }
  // The last row of the menu is "Add domain", which opens the form in Settings.
  const addDomain = () => { setOpen(false); location.hash = '#settings/add-domain' }
  const rows = list.length + 1
  const choose = (i: number) => (i === list.length ? addDomain() : pick(list[i].id))
  const onKey = (e: React.KeyboardEvent) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setOpen(true); return }
    if (!open) return
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); btn.current?.focus() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (i + 1) % rows) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i - 1 + rows) % rows) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(active) }
  }

  return (
    <div className="switch-wrap" ref={root} onKeyDown={onKey}>
      <button ref={btn} className="switch" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open} title={`${project.name} (${project.domain})`}>
        <BrandMark project={project} />
        <span className="switch-text"><b>{project.name}</b><small>{project.domain}</small></span>
        <Icon name="chevron" />
      </button>
      {open && (
        <ul className="menu" role="listbox" aria-label="Project" aria-activedescendant={active === list.length ? 'proj-add' : `proj-${list[active]?.id}`}>
          {list.map((p, i) => (
            <li key={p.id} id={`proj-${p.id}`} role="option" aria-selected={p.id === project.id}
              className={i === active ? 'active' : ''} onPointerEnter={() => setActive(i)} onClick={() => pick(p.id)}>
              <BrandMark project={p} />
              <span className="switch-text"><b>{p.name}</b><small>{p.domain}</small></span>
              {p.id === project.id && <svg className="ico check" viewBox="0 0 24 24" aria-hidden><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>}
            </li>
          ))}
          <li id="proj-add" role="option" aria-selected={false} className={`menu-add ${active === list.length ? 'active' : ''}`}
            onPointerEnter={() => setActive(list.length)} onClick={addDomain}>
            <span className="switch-mark"><svg className="ico" viewBox="0 0 24 24" aria-hidden><path d="M12 5v14M5 12h14" /></svg></span>
            <span className="switch-text"><b>Add domain</b></span>
          </li>
        </ul>
      )}
    </div>
  )
}

// Amazon reviews an account at 5% bounces or 0.1% complaints, so warn well before that.
function HealthBar({ project }: { project: string }) {
  const { data } = useApi<Stats>(`${project}/analytics/overview`)
  const c = data?.current
  const ok = c ? c.bounceRate < 2 && c.complaintRate < 0.05 : true
  return (
    <header className="bar">
      <span className={`dot ${ok ? 'good' : 'warn'}`} />
      <b>{c ? (ok ? 'Healthy' : 'Needs a look') : '…'}</b>
      {c && <>
        <span className="sep" /><span>Delivered <b>{fmtPct(c.deliveryRate)}</b></span>
        <span className="sep" /><span>Bounces <b>{fmtPct(c.bounceRate)}</b></span>
        <span className="sep" /><span>Complaints <b>{fmtPct(c.complaintRate)}</b></span>
        <span className="sep" /><span>Unsubscribes <b>{fmtPct(c.unsubscribeRate)}</b></span>
        <span className="bar-note">Last 30 days</span>
      </>}
    </header>
  )
}
