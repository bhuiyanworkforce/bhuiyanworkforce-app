// ── Send-slot planner ─────────────────────────────────────────────────────────
// Picks a send time for each queued lead:
//   * 09:00 to 11:45 in the employer's own time zone, on a 15-minute grid
//   * only on that country's working days: Monday to Friday, or Sunday to Thursday where the weekend is
//     Friday and Saturday (owner decision, 21 Dec 2026: weekends are off; this replaces the earlier
//     "Arab countries and Georgia on Saturday and Sunday only" rule)
//   * never on a public holiday of that country (built-in list in holidays.js plus the dates the owner
//     adds in the app); the email simply moves to the next working day
//   * at most `perDay` emails per mailbox per Dhaka calendar day (Europe goes out from the primary mailbox,
//     every other country from the partners mailbox, see mailboxes.js), at most MAX_PER_INSTANT at the
//     same instant (the sender handles that many per run), and only once the single slots are full
//   * countries take turns, so a day mixes countries instead of finishing one first
// Pure functions, no I/O, so the plan can be previewed before anything is saved.

import { builtInHolidayDates, HOLIDAY_COUNTRIES, ISLAMIC_COUNTRIES, ISLAMIC_GROUP } from './holidays.js'
import { PRIMARY, MAX_PER_MAILBOX, mailboxForTz } from './mailboxes.js'

// One business time zone per country (the capital or main business hub where a
// country spans several). Keys are lower case; see normalizeCountry() for how
// names are matched.
const COUNTRY_TZ = {
  // EU and wider Europe
  armenia: 'Asia/Yerevan', poland: 'Europe/Warsaw', greece: 'Europe/Athens', portugal: 'Europe/Lisbon',
  'czech republic': 'Europe/Prague', czechia: 'Europe/Prague', slovakia: 'Europe/Bratislava',
  hungary: 'Europe/Budapest', romania: 'Europe/Bucharest', bulgaria: 'Europe/Sofia',
  croatia: 'Europe/Zagreb', slovenia: 'Europe/Ljubljana', cyprus: 'Asia/Nicosia', malta: 'Europe/Malta',
  lithuania: 'Europe/Vilnius', latvia: 'Europe/Riga', estonia: 'Europe/Tallinn',
  italy: 'Europe/Rome', spain: 'Europe/Madrid', germany: 'Europe/Berlin', france: 'Europe/Paris',
  netherlands: 'Europe/Amsterdam', belgium: 'Europe/Brussels', luxembourg: 'Europe/Luxembourg',
  austria: 'Europe/Vienna', switzerland: 'Europe/Zurich', denmark: 'Europe/Copenhagen',
  sweden: 'Europe/Stockholm', finland: 'Europe/Helsinki', norway: 'Europe/Oslo', ireland: 'Europe/Dublin',
  'united kingdom': 'Europe/London', uk: 'Europe/London', 'great britain': 'Europe/London', england: 'Europe/London',
  serbia: 'Europe/Belgrade', 'north macedonia': 'Europe/Skopje', macedonia: 'Europe/Skopje',
  albania: 'Europe/Tirane', montenegro: 'Europe/Podgorica', 'bosnia and herzegovina': 'Europe/Sarajevo', bosnia: 'Europe/Sarajevo',
  ukraine: 'Europe/Kyiv', moldova: 'Europe/Chisinau', belarus: 'Europe/Minsk', russia: 'Europe/Moscow',
  georgia: 'Asia/Tbilisi', azerbaijan: 'Asia/Baku', turkey: 'Europe/Istanbul', turkiye: 'Europe/Istanbul',
  // Gulf and wider Middle East
  'united arab emirates': 'Asia/Dubai', uae: 'Asia/Dubai', dubai: 'Asia/Dubai', 'abu dhabi': 'Asia/Dubai',
  'saudi arabia': 'Asia/Riyadh', ksa: 'Asia/Riyadh', qatar: 'Asia/Qatar', kuwait: 'Asia/Kuwait',
  oman: 'Asia/Muscat', bahrain: 'Asia/Bahrain', jordan: 'Asia/Amman', iraq: 'Asia/Baghdad',
  lebanon: 'Asia/Beirut', israel: 'Asia/Jerusalem', egypt: 'Africa/Cairo', libya: 'Africa/Tripoli',
  // Asia and others
  malaysia: 'Asia/Kuala_Lumpur', singapore: 'Asia/Singapore', brunei: 'Asia/Brunei',
  japan: 'Asia/Tokyo', 'south korea': 'Asia/Seoul', korea: 'Asia/Seoul', taiwan: 'Asia/Taipei',
  'hong kong': 'Asia/Hong_Kong', maldives: 'Indian/Maldives', 'sri lanka': 'Asia/Colombo',
  cambodia: 'Asia/Phnom_Penh', vietnam: 'Asia/Ho_Chi_Minh', thailand: 'Asia/Bangkok',
  philippines: 'Asia/Manila', indonesia: 'Asia/Jakarta', kazakhstan: 'Asia/Almaty',
  mauritius: 'Indian/Mauritius', seychelles: 'Indian/Mahe', 'south africa': 'Africa/Johannesburg',
  fiji: 'Pacific/Fiji', mongolia: 'Asia/Ulaanbaatar',
  yemen: 'Asia/Aden', syria: 'Asia/Damascus', algeria: 'Africa/Algiers',
  iceland: 'Atlantic/Reykjavik', monaco: 'Europe/Monaco', andorra: 'Europe/Andorra',
  liechtenstein: 'Europe/Vaduz', 'san marino': 'Europe/San_Marino',
  canada: 'America/Toronto', 'united states': 'America/New_York', usa: 'America/New_York', us: 'America/New_York',
  australia: 'Australia/Sydney', 'new zealand': 'Pacific/Auckland',
}

// Where the weekend is Friday and Saturday, the working week is Sunday to Thursday.
// The UAE moved to a Saturday and Sunday weekend in 2022, so it is not in this list.
const FRI_SAT_WEEKEND_TZ = new Set([
  'Asia/Riyadh', 'Asia/Qatar', 'Asia/Kuwait', 'Asia/Muscat', 'Asia/Bahrain',
  'Asia/Amman', 'Asia/Baghdad', 'Asia/Jerusalem', 'Africa/Cairo', 'Africa/Tripoli', 'Indian/Maldives',
  'Asia/Aden', 'Asia/Damascus', 'Africa/Algiers',
])

function normalizeCountry(country) {
  return String(country ?? '').trim().toLowerCase()
    .replace(/\./g, '').replace(/[,()]/g, ' ').replace(/^the\s+/, '').replace(/\s+/g, ' ').trim()
}

export function timeZoneForCountry(country) {
  return COUNTRY_TZ[normalizeCountry(country)] ?? null
}

// One canonical name per country: the first name listed for its time zone in COUNTRY_TZ, so "UAE", "Dubai" and
// "United Arab Emirates" are the same country when holidays are looked up.
const TZ_CANONICAL = {}
for (const [name, tz] of Object.entries(COUNTRY_TZ)) if (!TZ_CANONICAL[tz]) TZ_CANONICAL[tz] = name

export function canonicalCountry(country) {
  const tz = timeZoneForCountry(country)
  return tz ? TZ_CANONICAL[tz] : normalizeCountry(country)
}

// Which mailbox sends to this country (see mailboxes.js). A country with no known time zone stays on the primary one.
export function mailboxForCountry(country) { return mailboxForTz(timeZoneForCountry(country)) }

// Names the Holidays screen offers (countries with a time zone in this file).
export function knownCountryNames() {
  return [...new Set(Object.values(TZ_CANONICAL))].sort()
}

// Day numbers as in Date#getUTCDay(): 0 = Sunday ... 6 = Saturday.
export function sendDaysFor(tz) {
  return FRI_SAT_WEEKEND_TZ.has(tz) ? new Set([0, 1, 2, 3, 4]) : new Set([1, 2, 3, 4, 5])
}

const pad2 = n => String(n).padStart(2, '0')
export const holidayKey = (country, y, m, d) => `${canonicalCountry(country)}|${y}-${pad2(m)}-${pad2(d)}`

// The set of blocked "country|date" strings: the built-in holidays for the years around `nowMs`, plus the dates
// the owner added (rows of country_holidays: { country, holiday_date }). country "@islamic" means every
// country in ISLAMIC_COUNTRIES.
export function buildBlocked(rows = [], nowMs = Date.now()) {
  const set = new Set()
  const y0 = new Date(nowMs).getUTCFullYear()
  for (const canon of HOLIDAY_COUNTRIES) {
    for (let y = y0 - 1; y <= y0 + 2; y++) for (const d of builtInHolidayDates(canon, y)) set.add(`${canon}|${d}`)
  }
  for (const r of rows ?? []) {
    const date = String(r?.holiday_date ?? '').slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    if (r.country === ISLAMIC_GROUP) for (const c of ISLAMIC_COUNTRIES) set.add(`${c}|${date}`)
    else set.add(`${canonicalCountry(r.country)}|${date}`)
  }
  return set
}

// Is this local calendar date a working day for the country (not its weekend, not a holiday)?
export function isWorkingDay(country, y, m, d, blocked = null) {
  const tz = timeZoneForCountry(country)
  if (!tz) return false
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  if (!sendDaysFor(tz).has(dow)) return false
  return !(blocked && blocked.has(holidayKey(country, y, m, d)))
}

const formatters = new Map()
function partsFormatter(tz) {
  if (!formatters.has(tz)) {
    formatters.set(tz, new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }))
  }
  return formatters.get(tz)
}

export function localParts(utcMs, tz) {
  const o = {}
  for (const p of partsFormatter(tz).formatToParts(new Date(utcMs))) o[p.type] = p.value
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, mi: +o.minute, s: +o.second }
}

function offsetMs(utcMs, tz) {
  const p = localParts(utcMs, tz)
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(utcMs / 1000) * 1000
}

// Local wall-clock time in `tz` -> UTC milliseconds. Handles daylight saving.
export function localToUtc(y, m, d, h, mi, tz) {
  const guess = Date.UTC(y, m - 1, d, h, mi)
  let t = guess - offsetMs(guess, tz)
  const off2 = offsetMs(t, tz)
  if (off2 !== offsetMs(guess, tz)) t = guess - off2
  return t
}

const SLOT_MINUTES = [0, 15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165]   // 09:00 to 11:45 local
// Same-day catch-up only: when today is short of its daily number and the morning window has
// already passed, emails may go until 15:45 local (still inside the employer's office hours).
const LATE_SLOT_MINUTES = Array.from({ length: 28 }, (_, i) => i * 15)     // 09:00 to 15:45 local
export const MAX_PER_INSTANT = 2
const DAY_MS = 24 * 60 * 60 * 1000
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000

export const dhakaDateKey = ms => new Date(ms + DHAKA_OFFSET_MS).toISOString().slice(0, 10)
export const dhakaDayStartMs = ms => Date.parse(`${dhakaDateKey(ms)}T00:00:00Z`) - DHAKA_OFFSET_MS

// Is `ms` exactly one of the allowed send moments for this time zone? Pass the country and the blocked set to
// also rule out its public holidays.
export function isValidSlot(tz, ms, country = null, blocked = null) {
  const p = localParts(ms, tz)
  const dow = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()
  const sinceNine = p.h * 60 + p.mi - 9 * 60
  const holiday = !!(country && blocked && blocked.has(holidayKey(country, p.y, p.m, p.d)))
  return p.s === 0 && sinceNine >= 0 && sinceNine <= 165 && p.mi % 15 === 0 && sendDaysFor(tz).has(dow) && !holiday
}

/**
 * leads:  [{ id, company_name, country }] in the order they should be scheduled
 * taken:  emails already sent today or already scheduled: UTC ms, or { t: UTC ms, mb: mailbox key }
 *         (a plain number counts for the primary mailbox)
 * perDay: emails per mailbox per Dhaka day: one number for both mailboxes, or { primary: n, partners: n }
 * blocked: set from buildBlocked(): countries' holidays, so those days are skipped
 * returns { plan: [{ id, company_name, country, tz, mailbox, sendAt (ms) }] sorted by time,
 *           unplaced: [{ id, company_name, reason }] }
 */
export function planSlots({ leads, taken = [], nowMs = Date.now(), perDay = MAX_PER_MAILBOX, horizonDays = 60, extendToday = false, blocked = null }) {
  const capFor = mb => (typeof perDay === 'number' ? perDay : (perDay?.[mb] ?? MAX_PER_MAILBOX))
  const dayKey = (mb, t) => `${mb}|${dhakaDateKey(t)}`
  const used = new Map()            // instant -> emails already on it
  const dayCount = new Map()        // mailbox|Dhaka day -> emails already on it
  for (const x of taken) {
    const t = typeof x === 'number' ? x : x.t
    const mb = typeof x === 'number' ? PRIMARY : (x.mb ?? PRIMARY)
    used.set(t, (used.get(t) ?? 0) + 1)
    dayCount.set(dayKey(mb, t), (dayCount.get(dayKey(mb, t)) ?? 0) + 1)
  }

  const plan = []
  const unplaced = []
  const queues = new Map()          // country -> { tz, mb, country, leads }
  for (const lead of leads) {
    const tz = timeZoneForCountry(lead.country)
    if (!tz) { unplaced.push({ id: lead.id, company_name: lead.company_name, reason: `No time zone known for country "${lead.country ?? ''}". Add it to COUNTRY_TZ or schedule this one by hand.` }); continue }
    const key = normalizeCountry(lead.country)
    if (!queues.has(key)) queues.set(key, { tz, mb: mailboxForTz(tz), country: lead.country, leads: [] })
    queues.get(key).leads.push(lead)
  }

  const order = [...queues.keys()]
  const startMs = nowMs + 15 * 60 * 1000
  const endMs = nowMs + horizonDays * DAY_MS
  const todayStart = Date.parse(`${dhakaDateKey(nowMs)}T00:00:00Z`)
  let rotate = 0

  for (let dayOff = 0; dayOff <= horizonDays + 1; dayOff++) {
    if (!order.some(k => queues.get(k).leads.length)) break
    const base = new Date(todayStart + dayOff * DAY_MS)
    const y = base.getUTCFullYear(), m = base.getUTCMonth() + 1, d = base.getUTCDate()

    const open = new Map()
    for (const k of order) {
      const q = queues.get(k)
      if (!q.leads.length || !isWorkingDay(q.country, y, m, d, blocked)) continue
      const minutes = extendToday && dayOff === 0 ? LATE_SLOT_MINUTES : SLOT_MINUTES
      open.set(k, minutes.map(add => localToUtc(y, m, d, 9, add, q.tz)).filter(t => t >= startMs && t <= endMs))
    }

    let progressed = true
    while (progressed) {
      progressed = false
      for (let n = 0; n < order.length; n++) {
        const k = order[(rotate + n) % order.length]
        const slots = open.get(k)
        const q = queues.get(k)
        if (!slots || !q.leads.length) continue
        const room = t => (dayCount.get(dayKey(q.mb, t)) ?? 0) < capFor(q.mb)
        let idx = slots.findIndex(t => !used.has(t) && room(t))
        if (idx < 0) idx = slots.findIndex(t => used.get(t) < MAX_PER_INSTANT && room(t))
        if (idx < 0) { open.delete(k); continue }
        const t = slots[idx]
        const lead = q.leads.shift()
        used.set(t, (used.get(t) ?? 0) + 1)
        dayCount.set(dayKey(q.mb, t), (dayCount.get(dayKey(q.mb, t)) ?? 0) + 1)
        plan.push({ id: lead.id, company_name: lead.company_name, country: lead.country, tz: q.tz, mailbox: q.mb, sendAt: t })
        progressed = true
      }
      rotate = (rotate + 1) % Math.max(order.length, 1)
    }
  }

  for (const k of order) {
    for (const lead of queues.get(k).leads) {
      unplaced.push({ id: lead.id, company_name: lead.company_name, reason: `No free slot in the next ${horizonDays} days at ${capFor(queues.get(k).mb)} a day.` })
    }
  }
  plan.sort((a, b) => a.sendAt - b.sendAt)
  return { plan, unplaced }
}

export function describeDhaka(utcMs) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(utcMs))
}

export function describeLocal(utcMs, tz) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(utcMs))
}
