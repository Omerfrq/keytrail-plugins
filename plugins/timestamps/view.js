// A time stored as a number or written as a date, read three ways: your time, UTC, and how long ago.
// Numbers are read as seconds, milliseconds, microseconds or nanoseconds since 1970, by how many digits they have;
// a reading only counts if it lands between 1970 and 2200.

const UNITS = [
  { name: 'seconds', per: 1e3, digits: [9, 11] },
  { name: 'milliseconds', per: 1, digits: [12, 14] },
  { name: 'microseconds', per: 1e-3, digits: [15, 17] },
  { name: 'nanoseconds', per: 1e-6, digits: [18, 20] },
]
const MIN = Date.UTC(1970, 0, 1)
const MAX = Date.UTC(2200, 0, 1)

/** { ms, how, note? } or a sentence saying why it can't be read. */
function read(raw) {
  const s = raw.trim()
  if (/^\d+(\.\d+)?$/.test(s)) {
    const digits = s.split('.')[0].replace(/^0+/, '').length
    const unit = UNITS.find((u) => digits >= u.digits[0] && digits <= u.digits[1])
    const ms = unit ? Number(s) * unit.per : NaN
    if (!unit || !(ms >= MIN && ms < MAX))
      return 'This number doesn’t read as a time between 1970 and 2200, in seconds, milliseconds, microseconds or nanoseconds.'
    return { ms, how: `${unit.name} since 1970` }
  }
  const day = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (day) return { ms: Date.UTC(+day[1], +day[2] - 1, +day[3]), how: 'a date', dateOnly: true }
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(:\d{2}(\.\d+)?)?)\s*(Z|UTC|[+-]\d{2}(:?\d{2})?)?$/i)
  if (m) {
    let zone = m[5]
    const noZone = !zone
    if (!zone || /^utc$/i.test(zone)) zone = 'Z'
    else if (/^[+-]\d{2}$/.test(zone)) zone += ':00'
    else if (/^[+-]\d{4}$/.test(zone)) zone = zone.slice(0, 3) + ':' + zone.slice(3)
    const frac = m[4] ? m[4].slice(0, 4) : ''
    const ms = Date.parse(`${m[1]}T${m[2].slice(0, 8)}${frac}${zone}`)
    if (!Number.isNaN(ms)) return { ms, how: 'a date and time', note: noZone ? 'It’s written without a time zone, so it’s read as UTC.' : null }
  }
  return 'This doesn’t read as a time: it isn’t a number of seconds since 1970 or a date written like 2026-12-11 10:30.'
}

const here = Intl.DateTimeFormat().resolvedOptions().timeZone || 'your time zone'

// The Clock setting: 12h / 24h, or auto = how this computer writes times (its locale's hour cycle).
let clock = 'auto'
const twelve = () =>
  clock === '12h' ? true : clock === '24h' ? false : /h1[12]/.test(new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle || '')

const fmt = (ms, timeZone, withTime = true) => {
  const day = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(ms).replace(/,/g, '')
  if (!withTime) return day
  const time = twelve()
    ? new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }).format(ms)
    : new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(ms)
  return `${day} ${time}`
}

function ago(ms, dateOnly) {
  const diff = ms - Date.now()
  const a = Math.abs(diff) / 1000
  const say = (n, unit) => {
    const words = `${n} ${unit}${n === 1 ? '' : 's'}`
    return diff < 0 ? `${words} ago` : `in ${words}`
  }
  if (dateOnly) {
    // Calendar days: today in your time zone against the date as written.
    const now = new Date()
    const days = Math.round((ms - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000)
    if (days === 0) return 'today'
    if (Math.abs(days) < 60) return Math.abs(days) === 1 ? (days < 0 ? 'yesterday' : 'tomorrow') : say(Math.abs(days), 'day')
  }
  if (a < 45) return diff < 0 ? 'just now' : 'in a moment'
  if (a < 3600) return say(Math.round(a / 60), 'minute')
  if (a < 86400 * 2) return say(Math.round(a / 3600), 'hour')
  if (a < 86400 * 60) return say(Math.round(a / 86400), 'day')
  if (a < 86400 * 335) return say(Math.round(a / (86400 * 30.44)), 'month')
  return say(Math.round(a / (86400 * 365.25)), 'year')
}

const WEEKDAY = (ms, timeZone) => new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long' }).format(ms)

let timer = null

function render(t) {
  const root = document.getElementById('kt-root')
  root.textContent = ''
  const when = document.createElement('p')
  when.className = 'when'
  const b = document.createElement('b')
  const rel = ago(t.ms, t.dateOnly)
  b.textContent = rel.charAt(0).toUpperCase() + rel.slice(1)
  when.append(b, `, on a ${WEEKDAY(t.ms, t.dateOnly ? 'UTC' : here)}.`)
  const rows = t.dateOnly
    ? [['Date', fmt(t.ms, 'UTC', false)], ['ISO 8601', new Date(t.ms).toISOString().slice(0, 10)], ['Unix seconds', String(Math.floor(t.ms / 1000))], ['Read as', t.how]]
    : [
        ['Your time', fmt(t.ms, here), here],
        ...(here === 'UTC' || here === 'Etc/UTC' ? [] : [['UTC', fmt(t.ms, 'UTC')]]),
        ['ISO 8601', new Date(t.ms).toISOString()],
        ['Unix seconds', String(Math.floor(t.ms / 1000))],
        ['Read as', t.how],
      ]
  const dl = document.createElement('dl')
  for (const [k, v, aside] of rows) {
    const dt = document.createElement('dt')
    dt.textContent = k
    const dd = document.createElement('dd')
    dd.textContent = v
    if (aside) {
      const sm = document.createElement('small')
      sm.textContent = aside
      dd.append(sm)
    }
    dl.append(dt, dd)
  }
  root.append(when, dl)
  if (t.note) {
    const p = document.createElement('p')
    p.className = 'note'
    p.textContent = t.note
    root.append(p)
  }
  const row = document.createElement('div')
  row.className = 'row'
  const iso = document.createElement('button')
  iso.textContent = 'Copy ISO 8601'
  iso.onclick = () => keytrail.copy(t.dateOnly ? new Date(t.ms).toISOString().slice(0, 10) : new Date(t.ms).toISOString())
  const unix = document.createElement('button')
  unix.textContent = 'Copy Unix seconds'
  unix.onclick = () => keytrail.copy(String(Math.floor(t.ms / 1000)))
  row.append(iso, unix)
  root.append(row)
}

keytrail.onValue(({ value, settings }) => {
  clearInterval(timer)
  clock = (settings && settings.clock) || 'auto'
  if (value === null || value === undefined || String(value).trim() === '') return keytrail.show.problem('This cell is empty, so there’s no time to read.')
  const t = read(String(value))
  if (typeof t === 'string') return keytrail.show.problem(t)
  render(t)
  // "3 minutes ago" keeps up while the panel stays open.
  timer = setInterval(() => render(t), 30000)
})
