// ── Send-slot planner ─────────────────────────────────────────────────────────
// Picks a send time for each queued lead:
//   * 09:00 to 11:45 in the employer's own time zone, on a 15-minute grid
//   * Monday to Friday (Sunday to Thursday where the weekend is Friday and Saturday)
//   * Arab countries and Georgia: Saturday and Sunday ONLY (owner decision, 19 Dec 2026)
//   * at most `perDay` emails per Dhaka calendar day, at most MAX_PER_INSTANT at the same
//     instant (the sender handles that many per run), and only once the single slots are full
//   * countries take turns, so a day mixes countries instead of finishing one first
// Pure functions, no I/O, so the plan can be previewed before anything is saved.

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
  canada: 'America/Toronto', 'united states': 'America/New_York', usa: 'America/New_York', us: 'America/New_York',
  australia: 'Australia/Sydney', 'new zealand': 'Pacific/Auckland',
}

// Where the weekend is Friday and Saturday, the working week is Sunday to Thursday.
// The UAE moved to a Saturday and Sunday weekend in 2022, so it is not in this list.
const FRI_SAT_WEEKEND_TZ = new Set([
  'Asia/Riyadh', 'Asia/Qatar', 'Asia/Kuwait', 'Asia/Muscat', 'Asia/Bahrain',
  'Asia/Amman', 'Asia/Baghdad', 'Asia/Jerusalem', 'Africa/Cairo', 'Africa/Tripoli', 'Indian/Maldives',
])

// Arab countries, and Georgia (added by the owner), send on Saturday and Sunday only, whatever their
// own working week. Keyed by time zone, which is how every country in COUNTRY_TZ above is resolved.
const ARAB_TZ = new Set([
  'Asia/Tbilisi', 'Asia/Dubai', 'Asia/Riyadh', 'Asia/Qatar', 'Asia/Kuwait', 'Asia/Muscat', 'Asia/Bahrain',
  'Asia/Amman', 'Asia/Baghdad', 'Asia/Beirut', 'Africa/Cairo', 'Africa/Tripoli',
])

function normalizeCountry(country) {
  return String(country ?? '').trim().toLowerCase()
    .replace(/\./g, '').replace(/[,()]/g, ' ').replace(/^the\s+/, '').replace(/\s+/g, ' ').trim()
}

export function timeZoneForCountry(country) {
  return COUNTRY_TZ[normalizeCountry(country)] ?? null
}

export function isArabTz(tz) { return ARAB_TZ.has(tz) }
export function isArabCountry(country) { return ARAB_TZ.has(timeZoneForCountry(country)) }

// Day numbers as in Date#getUTCDay(): 0 = Sunday ... 6 = Saturday.
export function sendDaysFor(tz) {
  if (ARAB_TZ.has(tz)) return new Set([6, 0])
  return FRI_SAT_WEEKEND_TZ.has(tz) ? new Set([0, 1, 2, 3, 4]) : new Set([1, 2, 3, 4, 5])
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

// Is `ms` exactly one of the allowed send moments for this time zone?
export function isValidSlot(tz, ms) {
  const p = localParts(ms, tz)
  const dow = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()
  const sinceNine = p.h * 60 + p.mi - 9 * 60
  return p.s === 0 && sinceNine >= 0 && sinceNine <= 165 && p.mi % 15 === 0 && sendDaysFor(tz).has(dow)
}

/**
 * leads:  [{ id, company_name, country }] in the order they should be scheduled
 * taken:  UTC ms of emails already sent today or already scheduled
 * returns { plan: [{ id, company_name, country, tz, sendAt (ms) }] sorted by time,
 *           unplaced: [{ id, company_name, reason }] }
 */
export function planSlots({ leads, taken = [], nowMs = Date.now(), perDay = 20, horizonDays = 60, extendToday = false }) {
  const used = new Map()            // instant -> emails already on it
  for (const t of taken) used.set(t, (used.get(t) ?? 0) + 1)
  const dayCount = new Map()
  for (const t of taken) dayCount.set(dhakaDateKey(t), (dayCount.get(dhakaDateKey(t)) ?? 0) + 1)

  const plan = []
  const unplaced = []
  const queues = new Map()          // country -> { tz, leads }
  for (const lead of leads) {
    const tz = timeZoneForCountry(lead.country)
    if (!tz) { unplaced.push({ id: lead.id, company_name: lead.company_name, reason: `No time zone known for country "${lead.country ?? ''}". Add it to COUNTRY_TZ or schedule this one by hand.` }); continue }
    const key = normalizeCountry(lead.country)
    if (!queues.has(key)) queues.set(key, { tz, leads: [] })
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
    const y = base.getUTCFullYear(), m = base.getUTCMonth() + 1, d = base.getUTCDate(), dow = base.getUTCDay()

    const open = new Map()
    for (const k of order) {
      const q = queues.get(k)
      if (!q.leads.length || !sendDaysFor(q.tz).has(dow)) continue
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
        const room = t => (dayCount.get(dhakaDateKey(t)) ?? 0) < perDay
        let idx = slots.findIndex(t => !used.has(t) && room(t))
        if (idx < 0) idx = slots.findIndex(t => used.get(t) < MAX_PER_INSTANT && room(t))
        if (idx < 0) { open.delete(k); continue }
        const t = slots[idx]
        const lead = q.leads.shift()
        used.set(t, (used.get(t) ?? 0) + 1)
        dayCount.set(dhakaDateKey(t), (dayCount.get(dhakaDateKey(t)) ?? 0) + 1)
        plan.push({ id: lead.id, company_name: lead.company_name, country: lead.country, tz: q.tz, sendAt: t })
        progressed = true
      }
      rotate = (rotate + 1) % Math.max(order.length, 1)
    }
  }

  for (const k of order) {
    for (const lead of queues.get(k).leads) {
      unplaced.push({ id: lead.id, company_name: lead.company_name, reason: `No free slot in the next ${horizonDays} days at ${perDay} a day.` })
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
