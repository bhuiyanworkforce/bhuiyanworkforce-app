// ── Send-slot planner ─────────────────────────────────────────────────────────
// Picks a send time for each queued lead: Monday to Friday (Monday to Thursday
// where the weekend includes Friday), 09:00 to 10:45 in the employer's own time zone, one email per 15-minute slot, and never more
// than `perDay` emails in any rolling 24 hours (the same window the sender uses).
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
  canada: 'America/Toronto', 'united states': 'America/New_York', usa: 'America/New_York', us: 'America/New_York',
  australia: 'Australia/Sydney', 'new zealand': 'Pacific/Auckland',
}

// Where the weekend includes Friday, a Friday send lands on a day off, so those
// countries get Monday to Thursday. Everyone else gets Monday to Friday.
const FRIDAY_OFF_TZ = new Set([
  'Asia/Riyadh', 'Asia/Qatar', 'Asia/Kuwait', 'Asia/Muscat', 'Asia/Bahrain', 'Asia/Dubai',
  'Asia/Amman', 'Asia/Baghdad', 'Asia/Jerusalem', 'Africa/Cairo', 'Africa/Tripoli', 'Indian/Maldives',
])

function normalizeCountry(country) {
  return String(country ?? '').trim().toLowerCase()
    .replace(/\./g, '').replace(/[,()]/g, ' ').replace(/^the\s+/, '').replace(/\s+/g, ' ').trim()
}

export function timeZoneForCountry(country) {
  return COUNTRY_TZ[normalizeCountry(country)] ?? null
}

export function sendDaysFor(tz) {
  return FRIDAY_OFF_TZ.has(tz) ? new Set([1, 2, 3, 4]) : new Set([1, 2, 3, 4, 5])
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

const SLOT_MINUTES = [0, 15, 30, 45, 60, 75, 90, 105]   // 09:00 to 10:45 local
const DAY_MS = 24 * 60 * 60 * 1000

function candidateSlots(tz, nowMs, horizonDays) {
  const start = nowMs + 15 * 60 * 1000
  const today = localParts(nowMs, tz)
  const days = sendDaysFor(tz)
  const out = []
  for (let i = 0; i <= horizonDays + 1; i++) {
    const dt = new Date(Date.UTC(today.y, today.m - 1, today.d + i))
    if (!days.has(dt.getUTCDay())) continue
    for (const add of SLOT_MINUTES) {
      const t = localToUtc(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate(), 9, add, tz)
      if (t >= start && t <= nowMs + horizonDays * DAY_MS) out.push(t)
    }
  }
  return out
}

// True when no rolling 24h window ends on an item with more than `perDay` items.
function withinDailyCap(sortedMs, perDay) {
  let lo = 0
  for (let hi = 0; hi < sortedMs.length; hi++) {
    while (sortedMs[hi] - sortedMs[lo] >= DAY_MS) lo++
    if (hi - lo + 1 > perDay) return false
  }
  return true
}

function insertSorted(arr, v) {
  const copy = arr.slice()
  let i = copy.length
  while (i > 0 && copy[i - 1] > v) i--
  copy.splice(i, 0, v)
  return copy
}

export function describeLocal(utcMs, tz) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(utcMs))
}

/**
 * leads:    [{ id, company_name, country }] in the order they should be scheduled
 * taken:    UTC ms of emails already sent in the last 24h or already scheduled
 * returns:  { plan: [{ id, company_name, country, tz, sendAt (ms) }], unplaced: [{ id, company_name, reason }] }
 */
export function planSlots({ leads, taken = [], nowMs = Date.now(), perDay = 10, horizonDays = 30 }) {
  let all = taken.slice().sort((a, b) => a - b)
  const used = new Set(all)
  const plan = []
  const unplaced = []
  const slotCache = new Map()

  for (const lead of leads) {
    const tz = timeZoneForCountry(lead.country)
    if (!tz) { unplaced.push({ id: lead.id, company_name: lead.company_name, reason: `No time zone known for country "${lead.country ?? ''}". Add it to COUNTRY_TZ or schedule this one by hand.` }); continue }
    if (!slotCache.has(tz)) slotCache.set(tz, candidateSlots(tz, nowMs, horizonDays))
    let chosen = null
    for (const t of slotCache.get(tz)) {
      if (used.has(t)) continue
      const next = insertSorted(all, t)
      if (!withinDailyCap(next, perDay)) continue
      chosen = t
      all = next
      used.add(t)
      break
    }
    if (chosen == null) { unplaced.push({ id: lead.id, company_name: lead.company_name, reason: `No free slot in the next ${horizonDays} days at ${perDay} a day.` }); continue }
    plan.push({ id: lead.id, company_name: lead.company_name, country: lead.country, tz, sendAt: chosen })
  }
  return { plan, unplaced }
}
