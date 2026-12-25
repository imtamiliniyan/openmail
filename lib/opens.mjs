// Who opened the emails we wrote by hand. Each one carries a 1x1 picture with its own random address on this server;
// loading it is an open. Kept in data/opens.json for 180 days.
import { randomBytes } from 'node:crypto'
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { join } from 'node:path'

const DIR = join(import.meta.dirname, '..', 'data')
const FILE = join(DIR, 'opens.json')
const MIN = 60e3, DAY = 864e5
export const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')

const sent = JSON.parse(await readFile(FILE, 'utf8').catch(() => '{}')) // token -> { mid, from, to, subject, at, opens, told }
let writing = Promise.resolve()
// One write at a time, swapped in whole, so a restart can't leave half a file.
const save = () => (writing = writing.catch(() => {}).then(async () => {
  await mkdir(DIR, { recursive: true })
  await writeFile(`${FILE}.new`, JSON.stringify(sent), { mode: 0o600 })
  await rename(`${FILE}.new`, FILE)
}))

export const newToken = () => randomBytes(16).toString('hex')
export const pixel = (site, token) => `<img src="${site}/o/${token}.gif" width="1" height="1" alt="" style="display:block;border:0">`

export function track(token, { mid, from, to, subject }, now = Date.now()) {
  for (const [t, e] of Object.entries(sent)) if (now - e.at > 180 * DAY) delete sent[t]
  sent[token] = { mid, from, to, subject, at: now, opens: [] }
  return save()
}

/** For the ticks: how often it was opened, and when for the newest `max`. Null when the email wasn't tracked. */
export function status(mid, max = 10) {
  const e = mid && Object.values(sent).find((x) => x.mid === mid)
  return e ? { opens: e.opens.length, at: e.opens.slice(-max).reverse().map((t) => new Date(t).toISOString()) } : null
}

/**
 * Counts one open. Returns the alert to deliver, or null. An alert is due when the email is opened two days or more after
 * it was sent, or opened again, and at most once a day per email.
 */
export async function opened(token, agent = '', now = Date.now()) {
  const e = Object.hasOwn(sent, token) && sent[token]
  if (!e) return null
  // Apple's Mail Privacy Protection loads every picture on its own, read or not. It says only "Mozilla/5.0".
  if (agent.trim() === 'Mozilla/5.0') return null
  // A scanner on the way in, or the same look at the email loading the picture twice
  if (now - e.at < 10e3 || (e.opens.length && now - e.opens.at(-1) < MIN)) return null
  e.opens.push(now)
  if (e.opens.length > 200) e.opens.splice(1, 1)
  const n = e.opens.length, days = Math.floor((now - e.at) / DAY)
  const due = (n > 1 || days >= 2) && (!e.told || now - e.told >= DAY)
  if (due) e.told = now
  await save()
  if (!due) return null
  const who = e.to.length === 1 ? e.to[0] : `Someone you wrote to (${e.to.join(', ')})`
  const when = days ? `${days} ${days === 1 ? 'day' : 'days'} after you sent it` : 'the day you sent it'
  return { address: e.from, subject: `${n > 1 ? `Opened ${n} times` : 'Opened'}: ${e.subject}`,
    text: `${who} opened your email "${e.subject}" ${n > 1 ? 'again, ' : ''}${when}.\n\nOpened ${n} ${n === 1 ? 'time' : 'times'} so far. You'll hear about this email at most once a day.\n` }
}
