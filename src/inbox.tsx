import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useApi, useSub, fmtNum, fmtTime, type Project, post } from './api'

type Addr = { name?: string | null; email: string }
type Track = { opens: number; at: string[] } | null
type Item = { track?: Track; id: string; threadId: string; mailbox: string; subject: string; from: Addr; to: Addr[]; receivedAt: string; unread: boolean; flagged: boolean; answered: boolean; preview: string; hasAttachment: boolean }
type Attachment = { blobId: string; name: string; type: string; size: number }
type Full = Item & { cc: Addr[]; text: string; html: string | null; attachments: Attachment[]; inline?: Record<string, { blobId: string; type: string; name: string }>; mine: boolean; via?: { type: string; name: string | null } }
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
  pen: 'M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4',
  reply: 'M9.5 7 4.5 12l5 5M4.5 12h10a5 5 0 0 1 5 5v1.5',
  unread: 'M13.5 5.5h-8A1.5 1.5 0 0 0 4 7v10.5A1.5 1.5 0 0 0 5.5 19h13a1.5 1.5 0 0 0 1.5-1.5V11M4.5 7.5l7.5 5.5 3.5-2.6M18.5 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Z',
  flag: 'M5.5 20.5V4.5M5.5 15c1.6-1 3.4-1.3 5.5-.5s4.3.6 7.5-.8V4.3c-3.2 1.4-5.4 1.6-7.5.8s-3.9-.5-5.5.4',
  x: 'M7 7l10 10M17 7 7 17',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z',
  back: 'M14.5 6.5 9 12l5.5 5.5',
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
function Av({ a }: { a: Addr }) {
  const [ok, setOk] = useState(false)
  return (
    <span className={`av${ok ? ' pic' : ''}`} aria-hidden>
      {initials(a)}
      {a?.email && <img src={`/api/avatar?email=${encodeURIComponent(a.email)}`} alt="" loading="lazy" onLoad={() => setOk(true)} onError={(e) => { e.currentTarget.remove() }} style={ok ? undefined : { opacity: 0 }} />}
    </span>
  )
}
// One tick: sent. Two: opened. Hovering lists when, in a popup on the page itself, since the lists around it cut off what sticks out.
const stamp = (iso: string) => new Date(iso).toLocaleString('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
// Clicking one opens that email's tracking page. It sits inside a row that is a button itself, so it can't be a link:
// the Tracking button in the open email is the way in from the keyboard.
const trackHash = (i: Item) => `inbox/${encodeURIComponent(`${i.mailbox}~${i.id}`)}`
function Ticks({ of }: { of: Item }) {
  const t = of.track
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null)
  useEffect(() => {
    if (!pos) return
    const hide = () => setPos(null)
    addEventListener('scroll', hide, true)
    return () => removeEventListener('scroll', hide, true)
  }, [pos])
  const head = !t ? 'Sent, opens not tracked' : !t.opens ? 'Sent, not opened yet' : `Opened ${t.opens === 1 ? 'once' : `${t.opens} times`}`
  const at = t?.at || []
  return (
    <span className="ticks" onClick={(e) => { e.stopPropagation(); location.hash = trackHash(of) }} onMouseLeave={() => setPos(null)} onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPos({ top: r.bottom + 6, right: Math.max(8, innerWidth - r.right - 12) }) }}>
      <I d={t?.opens ? 'M2 12.5 6.5 17 16 7.5M11 16l1 1 9.5-9.5' : 'M5 12.5 9.5 17 19 7.5'} title={[head, ...at.map(stamp)].join(', ')} />
      {pos && createPortal(
        <div className="ticks-pop" style={pos} aria-hidden>
          <b>{head}</b>
          {at.map((x) => <span key={x}>{stamp(x)}</span>)}
          {!!t && t.opens > at.length && <span>and {t.opens - at.length} earlier</span>}
        </div>, document.body)}
    </span>
  )
}
const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)
const remoteImages = (html: string) => (html.match(/<img\b[^>]*\bsrc\s*=\s*["']?\s*https?:/gi) || []).length

export function Inbox({ project }: { project: Project }) {
  const [box, setBox] = useState('all')
  const [folder, setFolder] = useState<Folder>(() => (location.hash.split('/')[1] ? 'sent' : 'inbox')) // a tracking page opened directly goes back to Sent
  const [tick, setTick] = useState(0)
  const counts = useApi<Counts>(`inbox/${project.id}/folders?t=${tick}`)
  const list = useApi<Item[]>(`inbox/${project.id}?folder=${folder}&t=${tick}`)
  const [items, setItems] = useState<Item[]>([])
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [note, setNote] = useState('')
  // The New email window: a fresh one, or a saved draft
  const [composing, setComposing] = useState<{ draft?: Item } | null>(null)

  useEffect(() => { if (list.data) setItems(list.data) }, [list.data])
  useEffect(() => { setOpenId(null); setComposing(null) }, [folder, box])

  const boxes = project.mailboxes || []
  const inBox = (i: Item) => box === 'all' || i.mailbox === box
  // Sent and drafts are never unread, so the Unread filter doesn't apply there: it would hide everything.
  const canFilter = folder !== 'sent' && folder !== 'drafts'
  const filtered = unreadOnly && canFilter
  const shown = items.filter((i) => inBox(i) && (!filtered || i.unread || i.id === openId))
  const open = items.find((i) => i.id === openId)
  // One row per conversation: the newest email stands for it, and actions apply to all of its emails in this folder.
  const thread = (i: Item) => items.filter((x) => x.threadId === i.threadId && x.mailbox === i.mailbox)
  const rows = shown.filter((i, n) => shown.findIndex((x) => x.threadId === i.threadId && x.mailbox === i.mailbox) === n)
  const count = (f: Folder, kind: 'unread' | 'total') =>
    (counts.data || []).filter((c) => box === 'all' || c.address === box).reduce((n, c) => n + (c.folders[f]?.[kind] || 0), 0)
  const boxUnread = (b: string) => (counts.data || []).filter((c) => b === 'all' || c.address === b).reduce((n, c) => n + (c.folders.inbox?.unread || 0), 0)

  const patch = (id: string, change: Partial<Item>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...change } : x)))
  const noteTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const flash = (t: string) => { setNote(t); clearTimeout(noteTimer.current); noteTimer.current = setTimeout(() => setNote(''), 2500) }

  const act = async (i: Item, kind: 'seen' | 'unseen' | 'flag' | 'unflag' | Folder) => {
    const all = thread(i)
    const each = (action: string, body: object, of = all) => Promise.all(of.map((x) => post(`inbox/${project.id}/${x.mailbox}/${x.id}/${action}`, body)))
    try {
      if (kind === 'seen') { const of = all.filter((x) => x.unread); of.forEach((x) => patch(x.id, { unread: false })); await each('flags', { seen: true }, of) }
      else if (kind === 'unseen') { patch(i.id, { unread: true }); await each('flags', { seen: false }, [i]) }
      else if (kind === 'flag') { patch(i.id, { flagged: true }); await each('flags', { flagged: true }, [i]) }
      else if (kind === 'unflag') { const of = all.filter((x) => x.flagged); of.forEach((x) => patch(x.id, { flagged: false })); await each('flags', { flagged: false }, of) }
      else {
        if (kind === 'junk' && !confirm(`Move "${i.subject || 'this email'}" from ${i.from?.name || i.from?.email || 'this sender'} to Junk?`)) return
        await each('move', { folder: kind })
        setItems((xs) => xs.filter((x) => !all.some((y) => y.id === x.id)))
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
    if (folder === 'drafts') { setOpenId(i.id); return setComposing({ draft: i }) }
    setComposing(null)
    setOpenId(i.id)
    if (thread(i).some((x) => x.unread)) act(i, 'seen')
  }

  const [trackBox, trackId] = useSub().split('~')
  if (trackId && boxes.includes(trackBox)) return <Tracking key={trackId} project={project.id} mailbox={trackBox} id={trackId} back={FOLDERS.find((x) => x.id === folder)!.label} />

  const f = FOLDERS.find((x) => x.id === folder)!
  const total = items.filter(inBox).length
  const unread = items.filter((i) => inBox(i) && i.unread).length

  return (
    <div className="mail">
      <aside className="card flush boxes">
        {!!boxes.length && <button className="pill new-mail" onClick={() => { setOpenId(null); setComposing({}) }}><I d={ICON.pen} />New email</button>}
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
              <button key={x.id} className={folder === x.id ? 'on' : ''} onClick={() => { setFolder(x.id); setUnreadOnly(false) }}>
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
            {canFilter && <button className={`seg ${unreadOnly ? 'on' : ''}`} onClick={() => setUnreadOnly((u) => !u)} aria-pressed={unreadOnly}>Unread</button>}
            <button className={`icon-btn ${list.loading ? 'spin' : ''}`} onClick={() => setTick((t) => t + 1)} title="Check for new mail" aria-label="Check for new mail"><I d={ICON.refresh} /></button>
          </div>
        </header>
        <div className="msgs-list">
          {list.error ? <div className="empty">{list.error}</div> : !list.data ? <div className="empty">Loading…</div> : !rows.length ? <div className="empty">{filtered ? `No unread emails in ${f.label}.` : `Nothing in ${f.label}.`}</div> : rows.map((i) => { const all = thread(i), fresh = all.some((x) => x.unread); return (
            <button key={i.id} className={`msg ${all.some((x) => x.id === openId) ? 'on' : ''} ${fresh ? 'new' : ''}`} onClick={() => openItem(i)}>
              {fresh && <i className="unread-dot" aria-label="Unread" />}
              <Av a={folder === 'sent' || folder === 'drafts' ? i.to[0] || i.from : i.from} />
              <span className="msg-main">
                <span className="msg-top">
                  <b>{folder === 'sent' || folder === 'drafts' ? `To ${i.to.map(who).join(', ')}` : who(i.from)}</b>
                  <span className="msg-icons">
                    {i.hasAttachment && <I d={ICON.clip} title="Has attachment" />}
                    {all.length > 1 && <span className="msg-n" title={`${all.length} emails in this conversation`}>{all.length}</span>}
                    {all.some((x) => x.flagged) && <I d={ICON.flag} title="Flagged" />}
                    {folder === 'sent' && <Ticks of={i} />}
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
          ) })}
        </div>
      </section>

      <section className="card flush reader">
        {composing
          ? <Compose key={composing.draft?.id || 'new'} project={project.id} boxes={boxes} from={boxes.includes(box) ? box : boxes[0]} item={composing.draft}
              onClose={() => { setComposing(null); setOpenId(null) }} onDone={(say) => { flash(say); setTick((t) => t + 1) }} />
          : open
          ? <Reader key={`${open.mailbox}/${open.threadId}`} project={project.id} item={thread(open)[0]} flagged={thread(open).some((x) => x.flagged)} folder={folder} rev={tick} act={(k) => act(thread(open)[0], k)} onReplied={() => { patch(thread(open)[0].id, { answered: true }); setTick((t) => t + 1) }} />
          : <div className="empty reader-empty">{note || 'Pick an email to read it.'}</div>}
        {open && note && <div className="toast" role="status">{note}</div>}
      </section>
    </div>
  )
}

function Reader({ project, item, flagged, folder, rev, act, onReplied }: {
  project: string; item: Item; flagged: boolean; folder: Folder; rev: number
  act: (k: 'seen' | 'unseen' | 'flag' | 'unflag' | Folder) => void; onReplied: () => void
}) {
  const { data, error } = useApi<Full[]>(`inbox/${project}/${item.mailbox}/${item.id}/thread`, rev)
  // Campaign and automation emails this conversation answers. They take a second to find, so they join once they're here.
  const sent = useApi<Full[]>(`inbox/${project}/${item.mailbox}/${item.id}/answered`).data
  const all = data && [...(sent || []), ...data].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))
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
    const next = withFiles(files, list)
    if (!next) return setState({ error: TOO_BIG })
    setFiles(next); setState({})
  }
  const blocked = (data || []).reduce((n, m) => n + (m.html ? remoteImages(m.html) : 0), 0)
  // Emails take a moment to reach their full height, so stay at the newest one until the person scrolls.
  const scroller = useRef<HTMLDivElement>(null)
  const last = useRef<HTMLElement>(null)
  const count = data?.length || 0
  const shownCount = all?.length || 0
  const moved = useRef(false)
  const settle = () => { if (!moved.current && shownCount > 1 && last.current && scroller.current) scroller.current.scrollTop = last.current.offsetTop - 12 }
  useEffect(() => { moved.current = false; settle() }, [count]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { settle() }, [shownCount]) // eslint-disable-line react-hooks/exhaustive-deps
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
          <button className={`icon-btn ${flagged ? 'on' : ''}`} onClick={() => act(flagged ? 'unflag' : 'flag')} title={flagged ? 'Remove flag' : 'Flag'} aria-label={flagged ? 'Remove flag' : 'Flag'} aria-pressed={flagged}><I d={ICON.flag} /></button>
        </span>
        <span className="tool-group">
          {folder === 'junk' || folder === 'trash'
            ? <button className="text-btn" onClick={() => act('inbox')}><I d={ICON.restore} />Move to Inbox</button>
            : <>
                {folder === 'inbox' && <button className="icon-btn" onClick={() => act('junk')} title="Move to Junk" aria-label="Move to Junk"><I d={ICON.junk} /></button>}
                <button className="icon-btn" onClick={() => act('trash')} title="Move to Trash" aria-label="Move to Trash"><I d={ICON.trash} /></button>
              </>}
        </span>
        {folder === 'sent' && <span className="tool-group"><button className="text-btn" onClick={() => { location.hash = trackHash(item) }}><I d={ICON.eye} />Tracking</button></span>}
        <span className="tool-note faint small">{item.mailbox}</span>
      </div>

      <div className="read-scroll" ref={scroller} onWheel={() => { moved.current = true }} onTouchMove={() => { moved.current = true }} onPointerDown={() => { moved.current = true }}>
        <header className="read-head">
          <h1>{item.subject}{shownCount > 1 && <span className="read-n">{shownCount} emails</span>}</h1>
          {data && (
            <div className="privacy">
              <span className="faint small"><I d={ICON.shield} />
                {!blocked ? 'No remote images, nothing can tell the sender you opened this'
                  : images ? `Showing ${blocked} remote ${blocked === 1 ? 'image' : 'images'}`
                  : `${blocked} remote ${blocked === 1 ? 'image' : 'images'} blocked, so the sender can't see you opened this`}
              </span>
              {!!blocked && !images && <button className="ghost sm" onClick={() => setImages(true)}>Show images</button>}
            </div>
          )}
        </header>
        {error && !all ? <div className="empty">{error}</div> : !all ? <div className="empty">Loading…</div>
          : all.map((m, n) => <Message key={m.id} ref={n === shownCount - 1 ? last : undefined} m={m} project={project} images={images || !!m.via} first={n === 0} start={n >= shownCount - 2 || m.id === item.id} onSize={settle} />)}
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
          <Attached files={files} onChange={setFiles} />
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

const after = (from: string, to: string) => {
  const min = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60e3))
  const [n, unit] = min < 1 ? [0, ''] : min < 60 ? [min, 'minute'] : min < 2880 ? [Math.round(min / 60), 'hour'] : [Math.floor(min / 1440), 'day']
  return n ? `${n} ${unit}${n === 1 ? '' : 's'} after sending` : 'Right after sending'
}

// One sent email and every time it was opened (#inbox/<mailbox>~<id>).
function Tracking({ project, mailbox, id, back }: { project: string; mailbox: string; id: string; back: string }) {
  const [rev, setRev] = useState(0)
  const { data: m, error, loading } = useApi<Full>(`inbox/${project}/${mailbox}/${id}`, rev)
  const t = m?.track, at = t?.at || []
  const first = at.at(-1), last = at[0]
  const cell = (label: string, value: string, note: string) => <div className="stat"><div className="stat-top"><span>{label}</span></div><b>{value}</b><span className="stat-note">{note}</span></div>
  const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  const time = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return (
    <div className="tracking">
      <div className="tracking-top">
        <a className="crumb" href="#inbox"><I d={ICON.back} />Back to {back}</a>
        <button className={`icon-btn ${loading ? 'spin' : ''}`} onClick={() => setRev((r) => r + 1)} title="Check for new opens" aria-label="Check for new opens"><I d={ICON.refresh} /></button>
      </div>
      {error ? <div className="card empty">{error}</div> : !m ? <div className="card empty">Loading…</div> : <>
        <div className="head"><div className="head-title">
          <h1>{m.subject}</h1>
          <p className="head-sub">To {m.to.map((a) => (a.name ? `${a.name} (${a.email})` : a.email)).join(', ')}, from {m.mailbox}</p>
        </div></div>
        <div className="stat-row">
          {cell('Sent', time(m.receivedAt), day(m.receivedAt))}
          {cell('First opened', first ? time(first) : '-', first ? day(first) : t ? 'Not opened yet' : 'Not tracked')}
          {cell('Last opened', last ? time(last) : '-', last ? day(last) : t ? 'Not opened yet' : 'Not tracked')}
          {cell('Total opens', t ? fmtNum(t.opens) : '-', t ? `Since ${day(m.receivedAt)}` : 'Not tracked')}
        </div>
        <section className="card">
          <h2>Every open</h2>
          {!t ? <p className="faint">Opens weren't tracked for this email. Only emails written in OpenMail are tracked.</p>
            : !at.length ? <p className="faint">Nobody has opened it yet. Some mail apps block images, so an email can be read without showing up here.</p>
            : <ul className="opens">{at.map((x) => <li key={x}><span>{stamp(x)}</span><span className="faint">{after(m.receivedAt, x)}</span></li>)}</ul>}
          {m.to.length > 1 && !!at.length && <p className="faint small">This went to {m.to.length} people, and an open can't tell which of them it was.</p>}
        </section>
        <section className="card">
          <h2>Email</h2>
          <pre className="plain">{m.text.trim()}</pre>
          {!!m.attachments.length && <p className="faint small">{m.attachments.length} {m.attachments.length === 1 ? 'attachment' : 'attachments'}: {m.attachments.map((a) => a.name).join(', ')}</p>}
        </section>
      </>}
    </div>
  )
}

function Attached<F extends { name: string; size?: number }>({ files, onChange }: { files: F[]; onChange: (f: F[]) => void }) {
  if (!files.length) return null
  return (
    <div className="att-list">
      {files.map((f, n) => (
        <span key={n} className="att">
          <I d={ICON.clip} /><span><b>{f.name}</b>{!!f.size && <small>{size(f.size)}</small>}</span>
          <button type="button" className="icon-btn sm" onClick={() => onChange(files.filter((_, k) => k !== n))} aria-label={`Remove ${f.name}`} title="Remove"><I d={ICON.x} /></button>
        </span>
      ))}
    </div>
  )
}

type Draft = { from: string; to: string; subject: string; text: string }
type Kept = { blobId: string; name: string; type: string; size?: number; box: string }
type Saved = { address: string; id: string }
const addr = (a: Addr) => (a.name ? `${a.name.replace(/[",;<>]/g, '')} <${a.email}>` : a.email)
// Drafts written in another mail app may only have an HTML body.
const draftText = (m: Full) => {
  if (!m.html || m.text !== m.html) return m.text.trim()
  const doc = new DOMParser().parseFromString(m.html.replace(/<br\s*\/?>|<\/(?:p|div|li|h\d|tr)>/gi, '$&\n'), 'text/html')
  doc.querySelectorAll('style,script,title').forEach((e) => e.remove())
  return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim()
}

// The New email window. Leaving it any way but Send or Discard keeps the email in Drafts, and a draft opens here to be finished.
function Compose({ project, boxes, from, item, onClose, onDone }: { project: string; boxes: string[]; from: string; item?: Item; onClose: () => void; onDone: (say: string) => void }) {
  const loaded = useApi<Full>(item ? `inbox/${project}/${item.mailbox}/${item.id}` : null)
  const [d, setD] = useState<Draft>({ from: item?.mailbox || from, to: '', subject: '', text: '' })
  const [files, setFiles] = useState<File[]>([])
  const [kept, setKept] = useState<Kept[]>([])
  const [state, setState] = useState<{ sending?: boolean; error?: string }>({})
  const picker = useRef<HTMLInputElement>(null)
  const pane = useRef<HTMLFormElement>(null)
  // What leaving has to save. A ref, because the window is already gone when that runs.
  const now = useRef({ d, files, kept, changed: false, closed: false, busy: false, saved: (item ? { address: item.mailbox, id: item.id } : undefined) as Saved | undefined })
  useEffect(() => { Object.assign(now.current, { d, files, kept }) }, [d, files, kept])
  const done = useRef(onDone)
  useEffect(() => { done.current = onDone }, [onDone])

  const full = loaded.data
  useEffect(() => {
    if (!full) return
    const next = { from: full.mailbox, to: [...full.to, ...full.cc].map(addr).join(', '), subject: full.subject === '(no subject)' ? '' : full.subject, text: draftText(full) }
    const files = full.attachments.map((a) => ({ ...a, box: full.mailbox }))
    setD(next); setKept(files)
    Object.assign(now.current, { d: next, kept: files })
  }, [full])

  // On a phone the panes stack, so bring this one into view.
  useEffect(() => { pane.current?.scrollIntoView({ block: 'nearest' }) }, [])

  useEffect(() => {
    const n = now.current
    const save = async (leavingPage: boolean) => {
      const { to, subject, text } = n.d
      if (!n.changed || n.busy || !(to.trim() || subject.trim() || text.trim() || n.files.length || n.kept.length)) return
      n.changed = false
      const body = async (added: File[]) => JSON.stringify({ to, subject, text, files: [...n.kept, ...await Promise.all(added.map(encode))], draft: n.saved })
      const url = `/api/inbox/${project}/${n.d.from}/draft`, headers = { 'content-type': 'application/json' }
      try {
        // A closing tab only gets a small request out, so files added since the last save are left behind then.
        const r = leavingPage
          ? await fetch(url, { method: 'POST', headers, keepalive: true, body: JSON.stringify({ to, subject, text, files: n.kept, draft: n.saved }) })
          : await fetch(url, { method: 'POST', headers, body: await body(n.files) })
        const j = await r.json()
        if (!r.ok) throw new Error(j.error || `Error ${r.status}`)
        n.saved = { address: j.address, id: j.id }
        done.current('Saved to Drafts')
      } catch (e) {
        n.changed = true
        done.current(`Couldn't save the draft: ${e instanceof Error ? e.message : e}`)
        // Never lose what was typed: hand it back to copy.
        if (!leavingPage) prompt("The draft couldn't be saved. Copy your message before closing this:", text)
      }
    }
    const hide = () => { save(true) }
    addEventListener('pagehide', hide)
    n.closed = false
    return () => { removeEventListener('pagehide', hide); n.closed = true; save(false) }
  }, [project])

  const edit = () => { now.current.changed = true; setState({}) }
  const set = (change: Partial<Draft>) => { setD((x) => ({ ...x, ...change })); Object.assign(now.current, { d: { ...now.current.d, ...change } }); edit() }
  const addFiles = (list: FileList | null) => {
    const next = withFiles(files, list)
    if (!next) return setState({ error: TOO_BIG })
    setFiles(next); edit()
  }
  const some = !!files.length || !!kept.length
  const loading = !!item && !full
  const ready = !loading && !!d.to.trim() && !!d.subject.trim() && (!!d.text.trim() || some)
  const discard = async () => {
    if ((d.to || d.subject || d.text || some) && !confirm(item ? 'Move this draft to Trash?' : 'Discard this email?')) return
    const { saved } = now.current
    now.current.changed = false
    try {
      if (saved) await post(`inbox/${project}/${saved.address}/${saved.id}/move`, { folder: 'trash' })
      onDone(saved ? 'Moved to Trash' : 'Discarded'); onClose()
    } catch (e) { setState({ error: e instanceof Error ? e.message : String(e) }) }
  }
  const submit = async () => {
    const n = now.current
    setState({ sending: true }); n.busy = true
    try {
      const r = await post<{ to: string[] }>(`inbox/${project}/${d.from}/compose`, { to: d.to, subject: d.subject, text: d.text, files: [...kept, ...await Promise.all(files.map(encode))], draft: n.saved })
      n.changed = false
      onDone(`Sent to ${r.to.join(', ')}`)
      if (!n.closed) onClose()
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e)
      n.busy = false; n.changed = true
      if (n.closed) alert(`"${d.subject}" wasn't sent: ${error}`)
      setState({ error })
    }
  }
  return (
    <form ref={pane} className="compose reply" aria-label="New email" onSubmit={(e) => { e.preventDefault(); if (ready && !state.sending) submit() }}
      onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.currentTarget.requestSubmit() } }}
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files) }}>
      <header className="compose-head">
        <h2>{item ? 'Draft' : 'New email'}</h2>
        <span>
          <button type="button" className="icon-btn" onClick={discard} disabled={state.sending || loading} title="Discard" aria-label="Discard this email"><I d={ICON.trash} /></button>
          <button type="button" className="icon-btn" onClick={onClose} disabled={state.sending} title="Close, keeps it in Drafts" aria-label="Close and keep in Drafts"><I d={ICON.x} /></button>
        </span>
      </header>
      <fieldset disabled={state.sending || loading}>
        <label><span>From</span>
          {boxes.length > 1 ? <select value={d.from} onChange={(e) => set({ from: e.target.value })}>{boxes.map((b) => <option key={b}>{b}</option>)}</select> : <output>{d.from}</output>}
        </label>
        <label><span>To</span><input type="text" inputMode="email" autoComplete="off" autoCapitalize="off" spellCheck={false} autoFocus={!item} value={d.to} onChange={(e) => set({ to: e.target.value })} placeholder="name@example.com" /></label>
        <label><span>Subject</span><input type="text" value={d.subject} maxLength={250} onChange={(e) => set({ subject: e.target.value })} /></label>
        <textarea value={d.text} onChange={(e) => set({ text: e.target.value })} placeholder={loading ? 'Loading…' : 'Write your message…'} aria-label="Message" />
      </fieldset>
      <Attached files={kept} onChange={(k) => { setKept(k); edit() }} />
      <Attached files={files} onChange={(f) => { setFiles(f); edit() }} />
      <div className="reply-bar">
        <button type="button" className="icon-btn" onClick={() => picker.current?.click()} title="Attach files" aria-label="Attach files"><I d={ICON.clip} /></button>
        <input ref={picker} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
        <span className={`small grow ${state.error || loaded.error ? 'bad' : 'faint'}`} role="status">{state.error || loaded.error || 'Separate people with a comma. ⌘ Enter sends.'}</span>
        <button className="pill" disabled={!ready || state.sending}>{state.sending ? 'Sending…' : 'Send'}</button>
      </div>
    </form>
  )
}

// Splits a plain-text reply from the older email quoted under it.
const QUOTED = /\n\s*(?:On [^\n]+(?:\n[^\n>]+)?wrote:\s*\n)?(?:>[^\n]*(?:\n|$)\s*)+$/
const hasQuote = (m: Full) => (m.html ? /<blockquote[^>]*type=["']?cite|class=["'][^"']*gmail_quote/i.test(m.html) : QUOTED.test(m.text))

const VIA: Record<string, string> = { CAMPAIGN: 'Campaign', WORKFLOW: 'Automation' }

// One email of the conversation. Older ones start folded to a line, and text quoted from earlier emails stays hidden until asked,
// except in the first email, where the quote may be the only copy of what they're answering.
function Message({ m, project, images, first, start, onSize, ref }: { m: Full; project: string; images: boolean; first: boolean; start: boolean; onSize: () => void; ref?: React.Ref<HTMLElement> }) {
  const [open, setOpen] = useState(start)
  const [picked, setQuote] = useState<boolean>()
  const quote = picked ?? first
  const when = new Date(m.receivedAt).toLocaleString('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
  return (
    <article ref={ref} className={`tm${m.mine ? ' mine' : ''}${open ? '' : ' shut'}`} aria-label={`${m.mine ? 'You' : who(m.from)}, ${when}`}>
      <button type="button" className="sender" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Av a={m.from} />
        <span className="sender-main">
          <span><b>{m.mine ? 'You' : who(m.from)}</b> {m.via && <span className="chip">{VIA[m.via.type] || 'App email'}{m.via.name ? `: ${m.via.name}` : ''}</span>} {open && <span className="faint">&lt;{m.from.email}&gt;</span>}</span>
          <span className="faint small">{open ? `To ${(m.to.length ? m.to : [{ email: m.mailbox }]).map(who).join(', ')}${m.cc.length ? `, cc ${m.cc.map(who).join(', ')}` : ''}` : m.preview}</span>
        </span>
        {m.mine && <Ticks of={m} />}
        <time className="faint small">{when}</time>
      </button>
      {open && <>
        {m.html ? <Html html={withInline(m.html, m.inline, `/api/inbox/${project}/${m.mailbox}/blob`)} images={images} quote={quote} onSize={onSize} />
          : <pre className="plain">{quote ? m.text.trim() : m.text.replace(QUOTED, '').trim()}</pre>}
        {!first && hasQuote(m) && <button type="button" className="quote-btn" onClick={() => setQuote(!quote)} aria-expanded={quote}>{quote ? 'Hide quoted text' : 'Show quoted text'}</button>}
        {!!m.attachments.length && (
          <div className="atts">
            <span className="faint small">{m.attachments.length} {m.attachments.length === 1 ? 'attachment' : 'attachments'}</span>
            <div className="att-list">
              {m.attachments.map((a) => (
                <a key={a.blobId} className="att" href={`/api/inbox/${project}/${m.mailbox}/blob/${a.blobId}?${new URLSearchParams({ name: a.name, type: a.type })}`} download={a.name}>
                  <I d={ICON.clip} /><span><b>{a.name}</b><small>{size(a.size)}</small></span><I d={ICON.down} />
                </a>
              ))}
            </div>
          </div>
        )}
      </>}
    </article>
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
const TOO_BIG = 'Attachments can add up to 20 MB.'
const withFiles = (files: File[], list: FileList | null) => {
  const next = [...files, ...Array.from(list || [])].slice(0, 10)
  return next.reduce((n, f) => n + f.size, 0) > MAX_ATTACH ? null : next
}
const encode = (f: File) => new Promise<{ name: string; type: string; data: string }>((ok, fail) => {
  const r = new FileReader()
  r.onload = () => ok({ name: f.name, type: f.type, data: String(r.result).split(',')[1] || '' })
  r.onerror = () => fail(new Error(`Couldn't read ${f.name}`))
  r.readAsDataURL(f)
})

function Html({ html, images, quote, onSize }: { html: string; images: boolean; quote: boolean; onSize: () => void }) {
  const ref = useRef<HTMLIFrameElement>(null)
  const [h, setH] = useState(60)
  const fit = () => {
    // Shrink first: a page never reports itself shorter than its frame.
    const f = ref.current, b = f?.contentDocument?.documentElement
    if (!f || !b) return
    f.style.height = '0'
    const n = b.scrollHeight + 8
    f.style.height = `${n}px`
    setH(n); onSize()
  }
  // Lines wrap differently at another width.
  useEffect(() => { addEventListener('resize', fit); return () => removeEventListener('resize', fit) })
  const csp = `default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data: ${location.origin}${images ? ' https: http:' : ''}`
  const doc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>html,body{margin:0}body{padding:12px 20px 16px;font:14px/1.55 -apple-system,sans-serif;color:#1d1d1f;word-wrap:break-word}img{max-width:100%;height:auto}${quote ? '' : 'blockquote[type=cite],.gmail_quote,.gmail_quote_container{display:none!important}'}</style>${html}`
  return (
    <iframe
      ref={ref} title="Email" style={{ height: h }}
      sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin" srcDoc={doc}
      onLoad={fit}
    />
  )
}
