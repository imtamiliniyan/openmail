import { useEffect, useRef, useState } from 'react'
import { useApi, fmtTime, type Project, post } from './api'

type Addr = { name?: string | null; email: string }
type Item = { id: string; mailbox: string; subject: string; from: Addr; to: Addr[]; receivedAt: string; unread: boolean; flagged: boolean; answered: boolean; preview: string; hasAttachment: boolean }
type Attachment = { blobId: string; name: string; type: string; size: number }
type Full = Item & { cc: Addr[]; text: string; html: string | null; attachments: Attachment[]; inline?: Record<string, { blobId: string; type: string; name: string }> }
type Counts = { address: string; folders: Record<string, { total: number; unread: number }> }[]
type Folder = 'inbox' | 'drafts' | 'sent' | 'junk' | 'trash'

const FOLDERS: { id: Folder; label: string; icon: string; show: 'unread' | 'total' }[] = [
  { id: 'inbox', label: 'Inbox', icon: 'M3 13h5l1.5 2.5h5L16 13h5M5.5 5h13L21 13v5.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5V13l2.5-8Z', show: 'unread' },
  { id: 'drafts', label: 'Drafts', icon: 'M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4', show: 'total' },
  { id: 'sent', label: 'Sent', icon: 'M21 3 3 10.5l7 2.5 2.5 7L21 3ZM10 13l4.5-4.5', show: 'total' },
  { id: 'junk', label: 'Junk', icon: 'M8.2 3h7.6L21 8.2v7.6L15.8 21H8.2L3 15.8V8.2L8.2 3ZM12 8v4.5M12 16h.01', show: 'unread' },
  { id: 'trash', label: 'Trash', icon: 'M4 6.5h16M9.5 6.5V4.8c0-.4.4-.8.8-.8h3.4c.4 0 .8.4.8.8v1.7M6 6.5l.9 12.6c.1.8.7 1.4 1.5 1.4h7.2c.8 0 1.4-.6 1.5-1.4L18 6.5M10 10.5v6M14 10.5v6', show: 'total' },
]

const I = ({ d, title }: { d: string; title?: string }) => <svg className="ico" viewBox="0 0 24 24" aria-hidden={!title} aria-label={title}><path d={d} /></svg>
const ICON = {
  reply: 'M9.5 7 4.5 12l5 5M4.5 12h10a5 5 0 0 1 5 5v1.5',
  unread: 'M13.5 5.5h-8A1.5 1.5 0 0 0 4 7v10.5A1.5 1.5 0 0 0 5.5 19h13a1.5 1.5 0 0 0 1.5-1.5V11M4.5 7.5l7.5 5.5 3.5-2.6M18.5 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Z',
  flag: 'M5.5 20.5V4.5M5.5 15c1.6-1 3.4-1.3 5.5-.5s4.3.6 7.5-.8V4.3c-3.2 1.4-5.4 1.6-7.5.8s-3.9-.5-5.5.4',
  x: 'M7 7l10 10M17 7 7 17',
  junk: FOLDERS[3].icon,
  trash: FOLDERS[4].icon,
  restore: 'M4 12a8 8 0 1 0 2.5-5.8L4 8.5M4 4v4.5h4.5',
  refresh: 'M20 12a8 8 0 1 1-2.3-5.6L20 8.5M20 4v4.5h-4.5',
  clip: 'm20 11.5-7.8 7.8a5 5 0 0 1-7-7L13 4.5a3.3 3.3 0 0 1 4.7 4.7l-7.8 7.8a1.7 1.7 0 0 1-2.4-2.4L14.8 7.3',
  shield: 'M12 3 5 6v5.5c0 4.4 3 8.2 7 9.5 4-1.3 7-5.1 7-9.5V6l-7-3Z',
  down: 'M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14',
}

const QUICK = ['Thanks, I got it. I will look into this today.', 'Let me check and get back to you.', 'Thanks for writing in, this really helps.']

const who = (a: Addr) => a.name || a.email
const initials = (a: Addr) => who(a).replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'
// Initials until the server finds a photo or logo for the sender; a miss keeps the initials.
function Av({ a, lg }: { a: Addr; lg?: boolean }) {
  const [ok, setOk] = useState(false)
  return (
    <span className={`av${lg ? ' lg' : ''}${ok ? ' pic' : ''}`} aria-hidden>
      {initials(a)}
      {a?.email && <img src={`/api/avatar?email=${encodeURIComponent(a.email)}`} alt="" loading="lazy" onLoad={() => setOk(true)} onError={(e) => { e.currentTarget.remove() }} style={ok ? undefined : { opacity: 0 }} />}
    </span>
  )
}
const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)
const remoteImages = (html: string) => (html.match(/<img\b[^>]*\bsrc\s*=\s*["']?\s*https?:/gi) || []).length

export function Inbox({ project }: { project: Project }) {
  const [box, setBox] = useState('all')
  const [folder, setFolder] = useState<Folder>('inbox')
  const [tick, setTick] = useState(0)
  const counts = useApi<Counts>(`inbox/${project.id}/folders?t=${tick}`)
  const list = useApi<Item[]>(`inbox/${project.id}?folder=${folder}&t=${tick}`)
  const [items, setItems] = useState<Item[]>([])
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [note, setNote] = useState('')

  useEffect(() => { if (list.data) setItems(list.data) }, [list.data])
  useEffect(() => { setOpenId(null) }, [folder, box])

  const boxes = project.mailboxes || []
  const inBox = (i: Item) => box === 'all' || i.mailbox === box
  const shown = items.filter((i) => inBox(i) && (!unreadOnly || i.unread || i.id === openId))
  const open = items.find((i) => i.id === openId)
  const count = (f: Folder, kind: 'unread' | 'total') =>
    (counts.data || []).filter((c) => box === 'all' || c.address === box).reduce((n, c) => n + (c.folders[f]?.[kind] || 0), 0)
  const boxUnread = (b: string) => (counts.data || []).filter((c) => b === 'all' || c.address === b).reduce((n, c) => n + (c.folders.inbox?.unread || 0), 0)

  const patch = (id: string, change: Partial<Item>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...change } : x)))
  const flash = (t: string) => { setNote(t); setTimeout(() => setNote(''), 2500) }

  const act = async (i: Item, kind: 'seen' | 'unseen' | 'flag' | 'unflag' | Folder) => {
    const path = `inbox/${project.id}/${i.mailbox}/${i.id}`
    try {
      if (kind === 'seen' || kind === 'unseen') { patch(i.id, { unread: kind === 'unseen' }); await post(`${path}/flags`, { seen: kind === 'seen' }) }
      else if (kind === 'flag' || kind === 'unflag') { patch(i.id, { flagged: kind === 'flag' }); await post(`${path}/flags`, { flagged: kind === 'flag' }) }
      else {
        if (kind === 'junk' && !confirm(`Move "${i.subject || 'this email'}" from ${i.from?.name || i.from?.email || 'this sender'} to Junk?`)) return
        await post(`${path}/move`, { folder: kind })
        setItems((xs) => xs.filter((x) => x.id !== i.id))
        setOpenId(null)
        flash(`Moved to ${FOLDERS.find((f) => f.id === kind)?.label}`)
      }
      if (kind !== 'flag' && kind !== 'unflag') setTick((t) => t + 1)
    } catch (e) {
      flash(String(e))
      setTick((t) => t + 1)
    }
  }

  const openItem = (i: Item) => {
    setOpenId(i.id)
    if (i.unread) act(i, 'seen')
  }

  const f = FOLDERS.find((x) => x.id === folder)!
  const total = items.filter(inBox).length
  const unread = items.filter((i) => inBox(i) && i.unread).length

  return (
    <div className="mail">
      <aside className="card flush boxes">
        <div className="who-tabs" role="tablist" aria-label="Mailbox">
          {['all', ...boxes].map((b) => (
            <button key={b} role="tab" aria-selected={box === b} onClick={() => setBox(b)} title={b === 'all' ? 'All mailboxes' : b}>
              {b === 'all' ? 'All' : b.split('@')[0] + '@'}
              {boxUnread(b) > 0 && <i className="pip" aria-label={`${boxUnread(b)} unread`} />}
            </button>
          ))}
        </div>
        <nav className="folders" aria-label="Folders">
          {FOLDERS.map((x) => {
            const n = count(x.id, x.show)
            return (
              <button key={x.id} className={folder === x.id ? 'on' : ''} onClick={() => setFolder(x.id)}>
                <I d={x.icon} /><span>{x.label}</span>{n > 0 && <b className="num">{n}</b>}
              </button>
            )
          })}
        </nav>
        <p className="boxes-foot">{box === 'all' ? `${boxes.length} ${boxes.length === 1 ? 'mailbox' : 'mailboxes'} on ${project.domain}` : box}</p>
      </aside>

      <section className="card flush msgs" aria-label="Messages">
        <header className="msgs-head">
          <div>
            <h2>{f.label}</h2>
            <span className="faint small">{total} {total === 1 ? 'message' : 'messages'}{unread ? `, ${unread} unread` : ''}</span>
          </div>
          <div className="msgs-tools">
            <button className={`seg ${unreadOnly ? 'on' : ''}`} onClick={() => setUnreadOnly((u) => !u)} aria-pressed={unreadOnly}>Unread</button>
            <button className={`icon-btn ${list.loading ? 'spin' : ''}`} onClick={() => setTick((t) => t + 1)} title="Check for new mail" aria-label="Check for new mail"><I d={ICON.refresh} /></button>
          </div>
        </header>
        <div className="msgs-list">
          {list.error ? <div className="empty">{list.error}</div> : !list.data ? <div className="empty">Loading…</div> : !shown.length ? <div className="empty">Nothing in {f.label}.</div> : shown.map((i) => (
            <button key={i.id} className={`msg ${i.id === openId ? 'on' : ''} ${i.unread ? 'new' : ''}`} onClick={() => openItem(i)}>
              {i.unread && <i className="unread-dot" aria-label="Unread" />}
              <Av a={folder === 'sent' || folder === 'drafts' ? i.to[0] || i.from : i.from} />
              <span className="msg-main">
                <span className="msg-top">
                  <b>{folder === 'sent' || folder === 'drafts' ? `To ${i.to.map(who).join(', ')}` : who(i.from)}</b>
                  <span className="msg-icons">
                    {i.hasAttachment && <I d={ICON.clip} title="Has attachment" />}
                    {i.flagged && <I d={ICON.flag} title="Flagged" />}
                    <time>{fmtTime(i.receivedAt)}</time>
                  </span>
                </span>
                <span className="msg-subj">{i.subject}</span>
                <span className="msg-prev">{i.preview}</span>
                {(box === 'all' || i.answered) && (
                  <span className="msg-meta">
                    {box === 'all' && <span className="chip">{i.mailbox.split('@')[0]}@</span>}
                    {i.answered && <span className="chip">Replied</span>}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="card flush reader">
        {open
          ? <Reader key={open.id} project={project.id} item={open} folder={folder} act={(k) => act(open, k)} onReplied={() => patch(open.id, { answered: true })} />
          : <div className="empty reader-empty">{note || 'Pick an email to read it.'}</div>}
        {open && note && <div className="toast" role="status">{note}</div>}
      </section>
    </div>
  )
}

function Reader({ project, item, folder, act, onReplied }: {
  project: string; item: Item; folder: Folder
  act: (k: 'seen' | 'unseen' | 'flag' | 'unflag' | Folder) => void; onReplied: () => void
}) {
  const { data, error } = useApi<Full>(`inbox/${project}/${item.mailbox}/${item.id}`)
  // Settings, Images in emails: load them straight away, except in Junk.
  const [images, setImages] = useState(() => folder !== 'junk' && localStorage.getItem('remoteImages') === 'on')
  const [draft, setDraft] = useState('')
  const [state, setState] = useState<{ sending?: boolean; sent?: string; error?: string }>({})
  const [files, setFiles] = useState<File[]>([])
  const [drag, setDrag] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const total = files.reduce((n, f) => n + f.size, 0)
  const addFiles = (list: FileList | null) => {
    const next = [...files, ...Array.from(list || [])].slice(0, 10)
    if (next.reduce((n, f) => n + f.size, 0) > MAX_ATTACH) return setState({ error: 'Attachments can add up to 20 MB.' })
    setFiles(next); setState({})
  }
  const blocked = data?.html ? remoteImages(data.html) : 0
  const canReply = folder === 'inbox' || folder === 'junk'

  const send = async () => {
    setState({ sending: true })
    try {
      const r = await post<{ to: string[] }>(`inbox/${project}/${item.mailbox}/${item.id}/reply`, { text: draft, files: await Promise.all(files.map(encode)) })
      setState({ sent: `Sent to ${r.to.join(', ')}` })
      setDraft(''); setFiles([])
      onReplied()
    } catch (e) {
      setState({ error: String(e) })
    }
  }

  return (
    <div className="read">
      <div className="toolbar" role="toolbar" aria-label="Email actions">
        {canReply && <button className="icon-btn" onClick={() => box.current?.focus()} title="Reply" aria-label="Reply"><I d={ICON.reply} /></button>}
        <span className="tool-group">
          <button className="icon-btn" onClick={() => act('unseen')} title="Mark as unread" aria-label="Mark as unread"><I d={ICON.unread} /></button>
          <button className={`icon-btn ${item.flagged ? 'on' : ''}`} onClick={() => act(item.flagged ? 'unflag' : 'flag')} title={item.flagged ? 'Remove flag' : 'Flag'} aria-label={item.flagged ? 'Remove flag' : 'Flag'} aria-pressed={item.flagged}><I d={ICON.flag} /></button>
        </span>
        <span className="tool-group">
          {folder === 'junk' || folder === 'trash'
            ? <button className="text-btn" onClick={() => act('inbox')}><I d={ICON.restore} />Move to Inbox</button>
            : <>
                {folder === 'inbox' && <button className="icon-btn" onClick={() => act('junk')} title="Move to Junk" aria-label="Move to Junk"><I d={ICON.junk} /></button>}
                <button className="icon-btn" onClick={() => act('trash')} title="Move to Trash" aria-label="Move to Trash"><I d={ICON.trash} /></button>
              </>}
        </span>
        <span className="tool-note faint small">{item.mailbox}</span>
      </div>

      <div className="read-scroll">
        <header className="read-head">
          <h1>{item.subject}</h1>
          <div className="sender">
            <Av a={item.from} lg />
            <div className="sender-main">
              <b>{who(item.from)}</b> <span className="faint">&lt;{item.from.email}&gt;</span>
              <span className="faint small">To {(data?.to.length ? data.to : [{ email: item.mailbox }]).map(who).join(', ')}{data?.cc.length ? `, cc ${data.cc.map(who).join(', ')}` : ''}</span>
            </div>
            <time className="faint small">{new Date(item.receivedAt).toLocaleString('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</time>
          </div>
          {data && (
            <div className="privacy">
              <span className="faint small"><I d={ICON.shield} />
                {!data.html || !blocked ? 'No remote images, nothing can tell the sender you opened this'
                  : images ? `Showing ${blocked} remote ${blocked === 1 ? 'image' : 'images'}`
                  : `${blocked} remote ${blocked === 1 ? 'image' : 'images'} blocked, so the sender can't see you opened this`}
              </span>
              {!!blocked && !images && <button className="ghost sm" onClick={() => setImages(true)}>Show images</button>}
            </div>
          )}
          {!!data?.attachments.length && (
            <div className="atts">
              <span className="faint small">{data.attachments.length} {data.attachments.length === 1 ? 'attachment' : 'attachments'}</span>
              <div className="att-list">
                {data.attachments.map((a) => (
                  <a key={a.blobId} className="att" href={`/api/inbox/${project}/${item.mailbox}/blob/${a.blobId}?${new URLSearchParams({ name: a.name, type: a.type })}`} download={a.name}>
                    <I d={ICON.clip} /><span><b>{a.name}</b><small>{size(a.size)}</small></span><I d={ICON.down} />
                  </a>
                ))}
              </div>
            </div>
          )}
        </header>
        <div className="read-body">
          {error ? <div className="empty">{error}</div> : !data ? <div className="empty">Loading…</div>
            : data.html ? <Html html={withInline(data.html, data.inline, `/api/inbox/${project}/${item.mailbox}/blob`)} images={images} />
            : <pre className="plain">{data.text}</pre>}
        </div>
      </div>

      {canReply && (
        <form className={`reply ${drag ? 'drop' : ''}`} onSubmit={(e) => { e.preventDefault(); if ((draft.trim() || files.length) && !state.sending) send() }}
          onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files) }}>
          {!draft && !state.sent && (
            <div className="quick">
              {QUICK.map((q) => <button type="button" key={q} className="chip-btn" onClick={() => { setDraft(q); box.current?.focus() }}>{q}</button>)}
            </div>
          )}
          <textarea
            ref={box} placeholder={`Reply to ${who(item.from)}…`} value={draft} rows={draft ? 5 : 2}
            onChange={(e) => { setDraft(e.target.value); setState({}) }}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit() }}
            aria-label="Reply"
          />
          {!!files.length && (
            <div className="att-list">
              {files.map((f, n) => (
                <span key={n} className="att">
                  <I d={ICON.clip} /><span><b>{f.name}</b><small>{size(f.size)}</small></span>
                  <button type="button" className="icon-btn sm" onClick={() => setFiles(files.filter((_, k) => k !== n))} aria-label={`Remove ${f.name}`} title="Remove"><I d={ICON.x} /></button>
                </span>
              ))}
            </div>
          )}
          <div className="reply-bar">
            <button type="button" className="icon-btn" onClick={() => picker.current?.click()} title="Attach files" aria-label="Attach files"><I d={ICON.clip} /></button>
            <input ref={picker} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
            <span className={`small grow ${state.error ? 'bad' : 'faint'}`}>{state.error || state.sent || (files.length ? `${files.length} ${files.length === 1 ? 'file' : 'files'}, ${size(total)}. ⌘ Enter sends.` : `From ${item.mailbox}. ⌘ Enter sends.`)}</span>
            <button className="pill" disabled={(!draft.trim() && !files.length) || state.sending}>{state.sending ? 'Sending…' : 'Send'}</button>
          </div>
        </form>
      )}
    </div>
  )
}

// Email HTML in a locked-down frame: no scripts, and no remote images (tracking pixels) until asked.
// The frame grows to its content so the whole reader scrolls as one page. allow-same-origin is only
// there to measure that height: without allow-scripts and with the CSP above, nothing in it can run.
// Pictures inside the email point at its own parts (cid:). They come from our server, so they show without "Show images".
const withInline = (html: string, inline: Full['inline'], base: string) =>
  html.replace(/(["'(])cid:([^"')\s>]+)/gi, (m, q: string, cid: string) => {
    const p = inline?.[decodeURIComponent(cid)]
    return p ? `${q}${location.origin}${base}/${p.blobId}?${new URLSearchParams({ name: p.name, type: p.type, inline: '1' })}` : m
  })

const MAX_ATTACH = 20 * 1024 * 1024
const encode = (f: File) => new Promise<{ name: string; type: string; data: string }>((ok, fail) => {
  const r = new FileReader()
  r.onload = () => ok({ name: f.name, type: f.type, data: String(r.result).split(',')[1] || '' })
  r.onerror = () => fail(new Error(`Couldn't read ${f.name}`))
  r.readAsDataURL(f)
})

function Html({ html, images }: { html: string; images: boolean }) {
  const ref = useRef<HTMLIFrameElement>(null)
  const [h, setH] = useState(400)
  const csp = `default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data: ${location.origin}${images ? ' https: http:' : ''}`
  const doc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>html,body{margin:0}body{padding:20px 24px;font:14px/1.55 -apple-system,sans-serif;color:#1d1d1f;word-wrap:break-word}img{max-width:100%;height:auto}</style>${html}`
  return (
    <iframe
      ref={ref} title="Email" style={{ height: h }}
      sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin" srcDoc={doc}
      onLoad={() => { const b = ref.current?.contentDocument?.documentElement; if (b) setH(b.scrollHeight + 8) }}
    />
  )
}
