import { useEffect, useRef, useState } from 'react'
import { BrandMark } from './App'
import { useApi, post, type Project } from './api'

type Choice = 'light' | 'dark' | 'system'
const media = matchMedia('(prefers-color-scheme: dark)')
const resolve = (c: Choice) => (c === 'system' ? (media.matches ? 'dark' : 'light') : c)

// Theme lives on <html data-theme>. index.html sets it before the first paint, this keeps it current.
export function useTheme() {
  const [choice, setChoice] = useState<Choice>(() => (localStorage.getItem('theme') as Choice) || 'system')
  const [dark, setDark] = useState(() => resolve(choice) === 'dark')
  useEffect(() => {
    const apply = () => {
      const t = resolve(choice)
      document.documentElement.dataset.theme = t
      setDark(t === 'dark')
    }
    apply()
    localStorage.setItem('theme', choice)
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [choice])
  const [accent, setAccent] = useState(() => localStorage.getItem('accent') || 'mono')
  useEffect(() => { document.documentElement.dataset.accent = accent; localStorage.setItem('accent', accent) }, [accent])
  return { choice, dark, set: setChoice, toggle: () => setChoice(dark ? 'light' : 'dark'), accent, setAccent }
}

// Accent themes: the colour of buttons, selection and the active page, with surfaces tinted to match.
export const ACCENTS: [string, string][] = [['mono', 'Mono'], ['ocean', 'Ocean'], ['indigo', 'Indigo'], ['forest', 'Forest'], ['amber', 'Amber'], ['rose', 'Rose'], ['grape', 'Grape']]
export type Theme = ReturnType<typeof useTheme>

type Counts = { address: string; folders: Record<string, { total: number; unread: number }> }[]

export function Settings({ projects, theme, onChange }: { projects: Project[]; theme: Theme; onChange: () => void }) {
  // #settings/add-domain (from the brand menu) opens the Add domain form straight away.
  const wantsAdd = () => location.hash === '#settings/add-domain'
  const [addingDomain, setAddingDomain] = useState(wantsAdd)
  const domainsRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const on = () => { if (!wantsAdd()) return; history.replaceState(null, '', '#settings'); setAddingDomain(true); domainsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
    on()
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const [openDns, setOpenDns] = useState('')
  const [images, setImages] = useState(() => localStorage.getItem('remoteImages') === 'on')
  return (
    <>
      <div className="head"><h1>Settings <span className="soft">for this Mac</span></h1></div>

      <section className="card settings-sec">
        <div>
          <h2>Appearance</h2>
          <p className="faint small">Light, dark, or follow your Mac, plus a colour theme. The button at the bottom of the sidebar switches light and dark too.</p>
          <div className="swatches" role="radiogroup" aria-label="Colour theme">
            {ACCENTS.map(([id, name]) => (
              <button key={id} role="radio" aria-checked={theme.accent === id} data-swatch={id} title={name} aria-label={name} onClick={() => theme.setAccent(id)} />
            ))}
            <span className="small faint">{ACCENTS.find(([id]) => id === theme.accent)?.[1]}</span>
          </div>
        </div>
        <div className="tabs" role="radiogroup" aria-label="Theme">
          {(['light', 'dark', 'system'] as Choice[]).map((c) => (
            <button key={c} role="radio" aria-checked={theme.choice === c} aria-selected={theme.choice === c} onClick={() => theme.set(c)}>
              {{ light: 'Light', dark: 'Dark', system: 'Match my Mac' }[c]}
            </button>
          ))}
        </div>
      </section>

      <section className="card settings-sec">
        <div>
          <h2>Images in emails</h2>
          <p className="faint small">Images from other websites can tell the sender you opened their email. Off: you click Show images on each email. Emails in Junk never load them on their own.</p>
        </div>
        <Toggle label="Load images automatically" on={images} onChange={(v) => { setImages(v); localStorage.setItem('remoteImages', v ? 'on' : 'off') }} />
      </section>

      <section className="card" ref={domainsRef}>
        <div className="card-head">
          <div>
            <h2>Domains and mailboxes</h2>
            <p className="faint small">Each domain sends email and has its own mailboxes.</p>
          </div>
          {!addingDomain && <button className="pill" onClick={() => setAddingDomain(true)}>Add domain</button>}
        </div>
        {addingDomain && <AddDomain onCancel={() => setAddingDomain(false)} onDone={(id) => { setAddingDomain(false); setOpenDns(id); onChange() }} />}
        <div className="domains">
          {projects.map((p) => <DomainRow key={p.id} project={p} onChange={onChange} dnsOpen={openDns === p.id} onDns={() => setOpenDns(openDns === p.id ? '' : p.id)} />)}
        </div>
      </section>

      <CloudflareCard />
      <AgentsCard projects={projects} onChange={onChange} />
    </>
  )
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="toggle">
      <span>{label}</span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}><i /></button>
    </label>
  )
}

function DomainRow({ project, onChange, dnsOpen, onDns }: { project: Project; onChange: () => void; dnsOpen: boolean; onDns: () => void }) {
  const { data, error } = useApi<Counts>(`inbox/${project.id}/folders`, project.mailboxes?.length)
  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState('')
  const [footerOpen, setFooterOpen] = useState(false)
  const status = (address: string) => (error ? 'error' : !data ? 'checking' : data.some((c) => c.address === address) ? 'ok' : 'error')
  return (
    <div className="domain">
      <div className="domain-head">
        <LogoPicker project={project} onChange={onChange} />
        <div className="domain-name"><b>{project.name}</b>
          <small className="faint">{project.domain}{project.logo && <> · <button className="link-btn" onClick={() => post('settings/logo', { project: project.id, image: null }).then(onChange)}>Remove logo</button></>}</small>
        </div>
        <span className="pill-s sent">Sending connected</span>
        <button className={`ghost sm ${dnsOpen ? 'on' : ''}`} onClick={onDns} aria-expanded={dnsOpen}>DNS</button>
        <button className={`ghost sm ${footerOpen ? 'on' : ''}`} onClick={() => setFooterOpen(!footerOpen)} aria-expanded={footerOpen}>Footer</button>
        {!adding && <button className="ghost sm" onClick={() => { setAdding(true); setAdded('') }}>Add mailbox</button>}
      </div>
      {dnsOpen && <DnsPanel project={project} />}
      {footerOpen && <FooterEditor project={project} onSaved={() => { setFooterOpen(false); onChange() }} />}
      {adding && <AddMailbox project={project} onCancel={() => setAdding(false)} onDone={(a) => { setAdding(false); setAdded(a); onChange() }} />}
      {added && <p className="add-note small">{added} is ready. OpenMail saved its password, so it's ready in Inbox. To add it to a mail app too, use IMAP and SMTP on your mail host.</p>}
      <ul className="rows">
        {(project.mailboxes || []).map((m) => {
          const s = status(m)
          const c = data?.find((x) => x.address === m)?.folders.inbox
          return (
            <li key={m}>
              <span>{m}</span>
              <span className="num faint">{c ? `${c.total} in Inbox` : ''}</span>
              <span className={`pill-s ${s === 'ok' ? 'sent' : s === 'error' ? 'cancelled' : ''}`}>{s === 'ok' ? 'Connected' : s === 'error' ? 'Can\u2019t log in' : 'Checking'}</span>
            </li>
          )
        })}
        {!project.mailboxes?.length && <li><span className="faint">No mailboxes connected</span><span /><span /></li>}
      </ul>
    </div>
  )
}

// The brand's footer: a few small lines under every campaign and automation email, like a postal address.
function FooterEditor({ project, onSaved }: { project: Project; onSaved: () => void }) {
  const [text, setText] = useState(project.footer || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { await post('settings/footer', { project: project.id, text }); onSaved() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <form className="add-domain footer-form" onSubmit={save}>
      <p className="small">Shown small at the bottom of every {project.name} campaign and automation email, above the unsubscribe link the mail server adds. Marketing email needs a postal address in many countries (US CAN-SPAM, for one). Links work as [label](https://...).</p>
      <textarea rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} disabled={busy} placeholder={`${project.name}, 123 Main Street, City, Country\nFollow us: [X](https://x.com/yourbrand)`} aria-label={`${project.name} email footer`} />
      <p className="faint small">Applies to emails written from now on, and to drafts and automations when you next save them. Emails already sent don't change.</p>
      {err && <p className="bad small">{err}</p>}
      <div className="add-actions"><button className="pill" disabled={busy}>{busy ? 'Saving…' : 'Save footer'}</button></div>
    </form>
  )
}

function AddMailbox({ project, onCancel, onDone }: { project: Project; onCancel: () => void; onDone: (address: string) => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError('')
    post<{ address: string }>('settings/mailboxes', { project: project.id, name })
      .then((r) => onDone(r.address))
      .catch((e) => { setError(String(e)); setBusy(false) })
  }
  return (
    <form className="add-box" onSubmit={submit}>
      <label className="addr-field">
        <span className="sr-only">Mailbox name</span>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value.toLowerCase())} placeholder="support"
          onKeyDown={(e) => e.key === 'Escape' && onCancel()} spellCheck={false} autoComplete="off" maxLength={64} disabled={busy} />
        <span className="faint">@{project.domain}</span>
      </label>
      <button className="pill" disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Create'}</button>
      <button type="button" className="ghost" onClick={onCancel} disabled={busy}>Cancel</button>
      {error && <p className="bad small add-err" role="alert">{error}</p>}
      <p className="faint small add-hint">OpenMail makes a strong password and saves it. Nobody needs to type it.</p>
    </form>
  )
}

// Square-crops and shrinks the picked image to 128px in the browser, so only a small PNG is stored.
async function toLogo(file: File) {
  const img = await createImageBitmap(file)
  const side = Math.min(img.width, img.height)
  const c = document.createElement('canvas')
  c.width = c.height = 128
  c.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 128, 128)
  return c.toDataURL('image/png')
}

function LogoPicker({ project, onChange }: { project: Project; onChange: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const save = (image: string | null) => post('settings/logo', { project: project.id, image }).then(() => { setError(''); onChange() }).catch((e) => setError(String(e)))
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    try { await save(await toLogo(f)) } catch { setError('That image could not be read') }
  }
  return (
    <div className="logo-pick">
      <button className="logo-btn" onClick={() => input.current?.click()} title={`Choose a logo or photo for ${project.name}`} aria-label={`Choose a logo or photo for ${project.name}`}>
        <BrandMark project={project} />
        <span className="logo-edit" aria-hidden>Edit</span>
      </button>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/heic" hidden onChange={pick} />
      {error && <span className="bad small" role="alert">{error}</span>}
    </div>
  )
}

function AddDomain({ onCancel, onDone }: { onCancel: () => void; onDone: (id: string) => void }) {
  const [f, setF] = useState({ name: '', domain: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError('')
    post<{ id: string }>('settings/domains', f)
      .then((p) => onDone(p.id))
      .catch((e) => { setError(String(e)); setBusy(false) })
  }
  return (
    <form className="add-domain" onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <div className="add-grid">
        <label><span>Brand name</span><input autoFocus value={f.name} onChange={set('name')} placeholder="My App" maxLength={40} disabled={busy} autoComplete="off" /></label>
        <label><span>Domain</span><input value={f.domain} onChange={set('domain')} placeholder="myapp.com" disabled={busy} autoComplete="off" spellCheck={false} autoCapitalize="off" /></label>
      </div>
      <p className="faint small">{busy ? 'Setting up sending and mailboxes. This takes a few seconds…' : 'OpenMail sets up sending and mailboxes for this domain, then shows the DNS records to add.'}</p>
      {error && <p className="bad small" role="alert">{error}</p>}
      <div className="add-actions">
        <button type="button" className="ghost" onClick={onCancel} disabled={busy}>Cancel</button>
        <button className="pill" disabled={busy || !f.name.trim() || !f.domain.trim()}>{busy ? 'Adding…' : 'Add domain'}</button>
      </div>
    </form>
  )
}

type Cf = { connected: boolean; zones?: string[]; error?: string }

function CloudflareCard() {
  const [rev, setRev] = useState(0)
  const { data } = useApi<Cf>('settings/cloudflare', rev)
  const [editing, setEditing] = useState(false)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { await post('settings/cloudflare', { token }); setToken(''); setEditing(false); setRev((r) => r + 1) }
    catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const form = !data?.connected || editing
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Cloudflare</h2>
          <p className="faint small">{data?.connected
            ? <>Connected. OpenMail can add DNS records for {data.zones?.join(', ')}.</>
            : 'Connect Cloudflare and OpenMail adds each domain\'s DNS records for you.'}</p>
        </div>
        {data?.connected && !editing && <button className="ghost sm" onClick={() => setEditing(true)}>Change token</button>}
      </div>
      {form && data && (
        <form className="add-domain" onSubmit={save}>
          <ol className="steps small">
            <li>Open <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noreferrer">Cloudflare API tokens</a> and press Create Token.</li>
            <li>Pick the <b>Edit zone DNS</b> template, set Zone Resources to <b>All zones</b>, then create it.</li>
            <li>Copy the token and paste it here.</li>
          </ol>
          <div className="add-grid">
            <label className="wide"><span>API token</span><input type="password" value={token} onChange={(e) => setToken(e.target.value)} disabled={busy} autoComplete="off" spellCheck={false} /></label>
          </div>
          {err && <p className="bad small">{err}</p>}
          <div className="add-actions">
            <button className="pill" disabled={busy || !token.trim()}>{busy ? 'Checking…' : 'Connect'}</button>
            {editing && <button type="button" className="ghost sm" onClick={() => { setEditing(false); setErr('') }}>Cancel</button>}
          </div>
          <p className="faint small">The token is saved with OpenMail's other secrets and never reaches this page again.</p>
        </form>
      )}
    </section>
  )
}

// Setup for AI agents (Claude, Cursor and others) through OpenMail's MCP server, mcp.mjs.
function AgentsCard({ projects, onChange }: { projects: Project[]; onChange: () => void }) {
  const [busy, setBusy] = useState('')
  const allow = async (m: string, on: boolean) => { setBusy(m); try { await post('settings/agent-access', { address: m, allowed: on }); onChange() } finally { setBusy('') } }
  const server = useApi<{ path: string }>('settings/mcp').data
  const [tab, setTab] = useState<'code' | 'json'>('code')
  const [copied, setCopied] = useState(false)
  const local = ['localhost', '127.0.0.1'].includes(location.hostname)
  // Hosted OpenMail: the agent runs mcp.mjs from a copy of OpenMail on the user's computer and signs in to this address.
  const path = local ? server?.path || 'mcp.mjs' : '/path/to/openmail/mcp.mjs'
  const env: Record<string, string> = local ? {} : { OPENMAIL_URL: location.origin, OPENMAIL_USER: 'your username', OPENMAIL_PASSWORD: 'your password' }
  const q = (v: string) => (/[\s']/.test(v) ? `'${v}'` : v)
  const text = tab === 'code'
    ? ['claude mcp add openmail', ...Object.entries(env).map(([k, v]) => `-e ${k}=${q(v)}`), '--', 'node', q(path)].join(' ')
    : JSON.stringify({ mcpServers: { openmail: { command: 'node', args: [path], ...(local ? {} : { env }) } } }, null, 2)
  const copy = () => navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200) })
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>AI agents</h2>
          <p className="faint small">Let Claude, Cursor or any agent that supports MCP draft campaigns and automations for you, and read mail only in the mailboxes you tick below. Agents only make drafts: sending, scheduling, test emails and turning an automation on stay here, with you. They can't read private mailboxes or change settings.</p>
        </div>
      </div>
      <div className="tabs" role="tablist" aria-label="Agent">
        <button role="tab" aria-selected={tab === 'code'} onClick={() => setTab('code')}>Claude Code</button>
        <button role="tab" aria-selected={tab === 'json'} onClick={() => setTab('json')}>Claude Desktop, Cursor and others</button>
      </div>
      <p className="faint small">{tab === 'code' ? 'Run this in a terminal:' : 'Add this to the app\'s MCP settings file (in Claude Desktop: Settings, Developer, Edit Config), then restart the app:'}</p>
      <div className="code-block">
        <pre>{text}</pre>
        <button className="ghost sm" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
      {!local && <p className="faint small">This OpenMail is online, so the agent needs a copy of OpenMail on your computer (for mcp.mjs) and your OpenMail login. Replace the path and the username and password above.</p>}
      <h3 className="sub-h">Mailboxes agents can read</h3>
      <p className="faint small">All mailboxes are private to agents until you tick them. Personal mail can stay unticked.</p>
      <div className="agent-boxes">
        {projects.flatMap((p) => (p.mailboxes || []).map((m) => (
          <label key={m} className="check small">
            <input type="checkbox" checked={!!p.agentMailboxes?.includes(m)} disabled={busy === m} onChange={(e) => allow(m, e.target.checked)} /> {m}
          </label>
        )))}
      </div>
      <p className="faint small">Then ask your agent things like "Draft a campaign for Kiiwi about the new release, to the Buyers segment" or "Make a 3-email welcome series that starts on signup".</p>
    </section>
  )
}

type Dns = { domain: string; verified: boolean; records: { purpose: string; type: string; name: string; value: string; priority?: number; status: 'ok' | 'missing' | 'elsewhere' | 'change'; note?: string }[] }
const STATUS = { ok: ['Live', 'sent'], missing: ['Add this', 'cancelled'], elsewhere: ['Points elsewhere', 'draft'], change: ['Edit this', 'draft'] } as const

function DnsPanel({ project }: { project: Project }) {
  const [rev, setRev] = useState(0)
  const { data, error, loading } = useApi<Dns>(`settings/dns/${project.id}`, rev)
  const [copied, setCopied] = useState('')
  const copy = (v: string) => navigator.clipboard.writeText(v).then(() => { setCopied(v); setTimeout(() => setCopied(''), 1200) })
  const todo = data?.records.filter((r) => r.status !== 'ok').length ?? 0
  const missing = data?.records.filter((r) => r.status === 'missing').length ?? 0
  const cf = useApi<Cf>('settings/cloudflare').data
  // Only domains whose DNS is on the connected Cloudflare account get the one-click button.
  const onCf = !!cf?.connected && !!cf.zones?.some((z) => project.domain === z || project.domain.endsWith(`.${z}`))
  const [adding, setAdding] = useState(false)
  const [msg, setMsg] = useState('')
  const addAll = async () => {
    setAdding(true); setMsg('')
    try {
      const r = await post<{ added: number; failed: string[] }>(`settings/dns/${project.id}/apply`, {})
      setMsg(r.failed.length ? `Added ${r.added}. Failed: ${r.failed.join('; ')}` : `Added ${r.added} ${r.added === 1 ? 'record' : 'records'}. They usually go live within a minute.`)
      setTimeout(() => setRev((x) => x + 1), 4000)
    } catch (e) { setMsg((e as Error).message) } finally { setAdding(false) }
  }
  return (
    <div className="dns">
      <div className="dns-head">
        <p className="small">
          {error ? <span className="bad">{error}</span> : !data ? 'Checking DNS…' : todo === 0
            ? <>All records are live{data.verified ? ' and sending is verified.' : '. Sending is verified within a few minutes.'}</>
            : <>{todo} {todo === 1 ? 'record needs' : 'records need'} adding where this domain's DNS is managed{onCf ? ' (Cloudflare, so OpenMail can add them)' : ', for example Porkbun, GoDaddy or Namecheap. Click a name or value to copy it'}.{onCf && <> Set them to <b>DNS only</b>, not proxied.</>}</>}
        </p>
        <button className={`icon-btn ${loading ? 'spin' : ''}`} onClick={() => setRev((r) => r + 1)} title="Check again" aria-label="Check DNS again">
          <svg className="ico" viewBox="0 0 24 24" aria-hidden><path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6" /></svg>
        </button>
      </div>
      {data && missing > 0 && onCf && (
        <div className="dns-apply">
          <button className="pill" onClick={addAll} disabled={adding}>{adding ? 'Adding…' : `Add ${missing} ${missing === 1 ? 'record' : 'records'} in Cloudflare`}</button>
          {todo > missing && <span className="faint small">Records marked Edit this or Points elsewhere stay as they are; change those yourself.</span>}
        </div>
      )}
      {msg && <p className="small">{msg}</p>}
      {data && (
        <ul className="dns-list">
          {data.records.map((r) => (
            <li key={r.type + r.name + r.value}>
              <div className="dns-what"><b>{r.purpose}</b><span className={`pill-s ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span></div>
              <div className="dns-rec">
                <span className="dns-type">{r.type}</span>
                <button className="dns-val" onClick={() => copy(r.name)} title="Copy name">{r.name}</button>
                <button className="dns-val" onClick={() => copy(r.value)} title="Copy value">{r.priority ? `${r.priority} ` : ''}{r.value}</button>
              </div>
              {r.note && <p className="faint small">{r.note}</p>}
              {(copied === r.name || copied === r.value) && <span className="copied small">Copied</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
