// Brand email styles. Plain text goes in, the brand's HTML comes out.
// Writing rules: a blank line starts a paragraph, [Text](https://link) is a link, and one at the end of a
// paragraph becomes the brand's button. A last paragraph that is exactly the style's signName becomes its signature.
// Used by OpenMail's editors and by email-platform/lifecycle/build-automations.mjs, so keep it plain JS.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const LINK = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g
const ENDS_WITH_LINK = /\s*\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)\s*$/
const pill = (bg, fg, pad) => (t, u) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 22px"><tr><td style="background:${bg};border-radius:999px"><a href="${u}" style="display:inline-block;padding:${pad};font-size:15px;font-weight:600;color:${fg};text-decoration:none">${esc(t)}</a></td></tr></table>`

// Each brand's look comes from data/email-styles.json (example: email-styles.example.json), loaded with setStyles().
// A style: p and a (paragraph and link CSS), button { background, color, padding }, page (the whole email HTML,
// with {{body}} and {{subject}} where they go), and optionally signName plus signature (HTML used when the last
// paragraph is exactly signName). Brands without a style get the plain look below.
let STYLES = {}
// Each brand's footer text (Settings), shown small under every email it writes, above the mail server's unsubscribe line.
let FOOTERS = {}
export function setFooters(footers) { FOOTERS = footers || {} }
const FOOTER = 'margin:28px 0 0;padding-top:16px;border-top:1px solid #e5e5ea;font:12px/1.6 -apple-system,Segoe UI,sans-serif;color:#86868b'
export function setStyles(styles) { STYLES = styles || {} }

// The plain look, for brands without a style.
const PLAIN = { p: 'margin:0 0 16px;font:15px/1.6 -apple-system,Segoe UI,sans-serif;color:#1d1d1f', a: 'color:#0a66ff', button: (t, u) => `<p style="margin:0 0 16px"><a href="${u}" style="color:#0a66ff;font-weight:600">${esc(t)}</a></p>` }

function inline(p, b) {
  const links = []
  return esc(p).replace(/\n/g, '<br>')
    .replace(LINK, (_, t, u) => `\u0000${links.push(`<a href="${u}" style="${b.a}">${t}</a>`) - 1}\u0000`)
    .replace(/https?:\/\/[^\s<\u0000]+/g, (u) => `<a href="${u}" style="${b.a}">${u}</a>`)
    .replace(/\u0000(\d+)\u0000/g, (_, i) => links[+i])
}

const MARK = /^<!--(?:openmail|mailroom):([^>]*)-->/

/** Plain text to the brand's full email HTML. The text rides along in a comment so the editor can reopen it as text. */
export function render(text, brand, subject = '') {
  const s = STYLES[brand]
  const b = s ? { ...s, button: pill(s.button?.background || '#111', s.button?.color || '#fff', s.button?.padding || '13px 26px') } : PLAIN
  const paras = text.trim().split(/\n{2,}/)
  const body = paras.map((p, i) => {
    if (b.signature && i === paras.length - 1 && p.trim() === b.signName) return b.signature
    const m = p.match(ENDS_WITH_LINK)
    if (!m) return `<p style="${b.p}">${inline(p, b)}</p>`
    const rest = p.slice(0, m.index).trim()
    return (rest ? `<p style="${b.p}">${inline(rest, b)}</p>` : '') + b.button(m[1], m[2])
  }).join('\n') + (FOOTERS[brand]?.trim() ? `\n<p style="${FOOTER}">${inline(FOOTERS[brand].trim(), { ...b, a: 'color:#86868b' })}</p>` : '')
  const mark = `<!--openmail:${encodeURIComponent(text.trim()).replace(/-/g, '%2D')}-->`
  return mark + (b.page ? b.page.replace('{{subject}}', () => esc(subject)).replace('{{body}}', () => body) : `<div>${body}</div>`)
}

/** The text an email was written from, or null when it's hand-written HTML. Reads OpenMail's older plain format too. */
export function sourceText(html) {
  const m = html.match(MARK)
  if (m) return decodeURIComponent(m[1])
  if (!/^<p style="margin:0 0 16px/.test(html)) return null
  return html.split('</p>').filter(Boolean).map((p) => p.replace(/<br>/g, '\n')
    .replace(/<a href="([^"]+)"[^>]*>([^<]*)<\/a>/g, (_, u, t) => (t === u ? u : `[${t.replace(/&lt;/g, '<').replace(/&amp;/g, '&')}](${u})`))
    .replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')).join('\n\n')
}

/** For the HTML editor: the email without the hidden text, so hand edits don't drift from it. */
export const stripMark = (html) => html.replace(MARK, '')
