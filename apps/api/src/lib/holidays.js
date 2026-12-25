// ── Public holidays ───────────────────────────────────────────────────────────
// No emails go to a country on its public holidays; the emails move to the next working day.
//
// Built in here: holidays with a FIXED date, plus the ones worked out from Easter (Catholic and
// Protestant Easter, or Orthodox Easter), plus a few "Nth Monday" ones (UK, Ireland, Malaysia).
// NOT built in, because the dates move every year and are only confirmed shortly before:
//   Islamic holidays (Eid al-Fitr, Eid al-Adha, Hijri New Year, Mawlid ...), Chinese New Year,
//   Deepavali, Vesak and the Jewish holidays. The owner adds those in the app (Holidays button)
//   once the date is confirmed. "All Islamic countries" adds one date to every country in ISLAMIC_COUNTRIES.
// Limits: a holiday that falls on a weekend is not moved to a substitute weekday, and regional holidays
// inside one country are not modelled. Countries with no entry have no built-in holidays (weekends still apply).
// Keys are the canonical lower-case country names used in sendSlots.js (COUNTRY_TZ).
//
// Pure functions, no I/O.

// Tokens: "M/D" is one day, "M/D-D2" is a run of days in the same month.
// e: 'w' = Easter of the Western churches, 'o' = Orthodox Easter, 'wo' = both.
// off: days from Easter Sunday (-2 Good Friday, -1 Holy Saturday, 0 Easter Sunday, 1 Easter Monday,
//      2 Easter Tuesday, 39 Ascension, 49 Pentecost, 50 Whit Monday, 60 Corpus Christi, -3 Maundy Thursday,
//      -48 Clean/Green Monday).
// mondays: [month, n] the nth Monday of the month (n = -1 means the last one).
// midsummer: the Friday between 19 and 25 June (Midsummer Eve).
const HOLIDAYS = {
  // Countries that had no entry: New Year and Christmas at least.
  'andorra': { f: '1/1 12/25' },
  'australia': { f: '1/1 12/25' },
  'belarus': { f: '1/1 12/25' },
  'canada': { f: '1/1 12/25' },
  'fiji': { f: '1/1 12/25' },
  'hong kong': { f: '1/1 12/25' },
  'iceland': { f: '1/1 12/25' },
  'indonesia': { f: '1/1 12/25' },
  'liechtenstein': { f: '1/1 12/25' },
  'moldova': { f: '1/1 12/25' },
  'monaco': { f: '1/1 12/25' },
  'new zealand': { f: '1/1 12/25' },
  'philippines': { f: '1/1 12/25' },
  'san marino': { f: '1/1 12/25' },
  'south africa': { f: '1/1 12/25' },
  'south korea': { f: '1/1 12/25' },
  'sri lanka': { f: '1/1 12/25' },
  'united states': { f: '1/1 12/25' },
  // ── Europe ──
  poland: { f: '1/1 1/6 5/1 5/3 8/15 11/1 11/11 12/24 12/25 12/26', e: 'w', off: [0, 1, 49, 60] },
  greece: { f: '1/1 1/6 3/25 5/1 8/15 10/28 12/25 12/26', e: 'o', off: [-48, -2, 1, 50] },
  portugal: { f: '1/1 4/25 5/1 6/10 8/15 10/5 11/1 12/1 12/8 12/25', e: 'w', off: [-2, 0, 60] },
  'czech republic': { f: '1/1 5/1 5/8 7/5 7/6 9/28 10/28 11/17 12/24 12/25 12/26', e: 'w', off: [-2, 1] },
  slovakia: { f: '1/1 1/6 5/1 5/8 7/5 8/29 9/1 9/15 11/1 11/17 12/24 12/25 12/26', e: 'w', off: [-2, 1] },
  hungary: { f: '1/1 3/15 5/1 8/20 10/23 11/1 12/24 12/25 12/26', e: 'w', off: [-2, 1, 50] },
  romania: { f: '1/1 1/2 1/6 1/7 1/24 5/1 6/1 8/15 11/30 12/1 12/25 12/26', e: 'o', off: [-2, 0, 1, 49, 50] },
  bulgaria: { f: '1/1 3/3 5/1 5/6 5/24 9/6 9/22 12/24 12/25 12/26', e: 'o', off: [-2, -1, 0, 1] },
  croatia: { f: '1/1 1/6 5/1 5/30 6/22 8/5 8/15 11/1 11/18 12/25 12/26', e: 'w', off: [0, 1, 60] },
  slovenia: { f: '1/1 1/2 2/8 4/27 5/1 5/2 6/25 8/15 10/31 11/1 12/25 12/26', e: 'w', off: [0, 1, 49] },
  cyprus: { f: '1/1 1/6 3/25 4/1 5/1 8/15 10/1 10/28 12/25 12/26', e: 'o', off: [-48, -2, 1, 2, 50] },
  malta: { f: '1/1 2/10 3/19 3/31 5/1 6/7 6/29 8/15 9/8 9/21 12/8 12/13 12/25', e: 'w', off: [-2] },
  lithuania: { f: '1/1 2/16 3/11 5/1 6/24 7/6 8/15 11/1 11/2 12/24 12/25 12/26', e: 'w', off: [0, 1] },
  latvia: { f: '1/1 5/1 5/4 6/23 6/24 11/18 12/24 12/25 12/26 12/31', e: 'w', off: [-2, 0, 1] },
  estonia: { f: '1/1 2/24 5/1 6/23 6/24 8/20 12/24 12/25 12/26', e: 'w', off: [-2, 0, 49] },
  italy: { f: '1/1 1/6 4/25 5/1 6/2 8/15 11/1 12/8 12/25 12/26', e: 'w', off: [1] },
  spain: { f: '1/1 1/6 5/1 8/15 10/12 11/1 12/6 12/8 12/25', e: 'w', off: [-2] },
  germany: { f: '1/1 5/1 10/3 12/25 12/26', e: 'w', off: [-2, 1, 39, 50] },
  france: { f: '1/1 5/1 5/8 7/14 8/15 11/1 11/11 12/25', e: 'w', off: [1, 39, 50] },
  netherlands: { f: '1/1 4/27 12/25 12/26', e: 'w', off: [-2, 0, 1, 39, 50] },
  belgium: { f: '1/1 5/1 7/21 8/15 11/1 11/11 12/25', e: 'w', off: [1, 39, 50] },
  luxembourg: { f: '1/1 5/1 5/9 6/23 8/15 11/1 12/25 12/26', e: 'w', off: [1, 39, 50] },
  austria: { f: '1/1 1/6 5/1 8/15 10/26 11/1 12/8 12/25 12/26', e: 'w', off: [1, 39, 50, 60] },
  switzerland: { f: '1/1 8/1 12/25 12/26', e: 'w', off: [-2, 1, 39, 50] },
  denmark: { f: '1/1 12/25 12/26', e: 'w', off: [-3, -2, 0, 1, 39, 49, 50] },
  sweden: { f: '1/1 1/6 5/1 6/6 12/24 12/25 12/26', e: 'w', off: [-2, 1, 39], midsummer: true },
  finland: { f: '1/1 1/6 5/1 12/6 12/24 12/25 12/26', e: 'w', off: [-2, 1, 39], midsummer: true },
  norway: { f: '1/1 5/1 5/17 12/25 12/26', e: 'w', off: [-3, -2, 1, 39, 50] },
  ireland: { f: '1/1 3/17 12/25 12/26', e: 'w', off: [1], mondays: [[2, 1], [5, 1], [6, 1], [8, 1], [10, -1]] },
  'united kingdom': { f: '1/1 12/25 12/26', e: 'w', off: [-2, 1], mondays: [[5, 1], [5, -1], [8, -1]] },
  serbia: { f: '1/1 1/2 1/7 2/15 2/16 5/1 5/2 11/11', e: 'o', off: [-2, 1] },
  'north macedonia': { f: '1/1 1/7 5/1 5/24 8/2 9/8 10/11 10/23 12/8', e: 'o', off: [1] },
  albania: { f: '1/1 1/2 3/14 3/22 5/1 10/19 11/28 11/29 12/8 12/25', e: 'wo', off: [1] },
  'bosnia and herzegovina': { f: '1/1 1/2 5/1 5/2 11/25' },
  // Ukraine, Moldova and Belarus have no built-in holidays (Ukraine: public holidays are not days off under martial law).
  // ── Europe / Asia border ──
  russia: { f: '1/1-8 2/23 3/8 5/1 5/9 6/12 11/4' },
  turkey: { f: '1/1 4/23 5/1 5/19 7/15 8/30 10/29' },
  armenia: { f: '1/1 1/2 1/6 3/8 4/24 5/1 5/9 5/28 7/5 9/21 12/31' },
  georgia: { f: '1/1 1/2 1/7 1/19 3/3 3/8 4/9 5/9 5/12 5/26 8/28 10/14 11/23', e: 'o', off: [-2, -1, 0, 1] },
  azerbaijan: { f: '1/1 1/2 1/20 3/8 5/9 5/28 6/15 6/26 11/8 11/9 12/31' },
  // ── Middle East and Africa (non-Islamic-calendar holidays only) ──
  'united arab emirates': { f: '1/1 12/2 12/3' },
  'saudi arabia': { f: '2/22 9/23' },
  qatar: { f: '12/18' },
  kuwait: { f: '1/1 2/25 2/26' },
  oman: { f: '7/23 11/18 11/19' },
  bahrain: { f: '1/1 5/1 12/16 12/17' },
  jordan: { f: '1/1 5/1 5/25 12/25' },
  iraq: { f: '1/1 1/6 5/1 7/14 10/3' },
  lebanon: { f: '1/1 2/9 3/25 5/1 5/25 8/15 11/1 11/22 12/25', e: 'wo', off: [-2] },
  egypt: { f: '1/7 1/25 4/25 5/1 6/30 7/23 10/6', e: 'o', off: [1] },
  // ── Asia and Indian Ocean ──
  malaysia: { f: '1/1 2/1 5/1 8/31 9/16 12/25', mondays: [[6, 1]] },
  singapore: { f: '1/1 5/1 8/9 12/25', e: 'w', off: [-2] },
  brunei: { f: '1/1 2/23 5/31 7/15 12/25' },
  maldives: { f: '5/1 7/26 7/27 11/3 11/11' },
  seychelles: { f: '1/1 1/2 5/1 6/18 6/29 8/15 11/1 12/8 12/25', e: 'w', off: [-2, -1, 1, 60] },
  mauritius: { f: '1/1 1/2 2/1 3/12 5/1 8/15 11/1 11/2 12/25' },
}

// Countries whose official calendar contains Islamic-calendar holidays. "All Islamic countries" in the app
// adds a date to every one of these. A country can also be added on its own.
export const ISLAMIC_COUNTRIES = [
  'saudi arabia', 'united arab emirates', 'qatar', 'kuwait', 'oman', 'bahrain', 'jordan', 'iraq', 'lebanon',
  'egypt', 'libya', 'yemen', 'syria', 'algeria', 'turkey', 'azerbaijan', 'malaysia', 'brunei', 'maldives',
  'indonesia', 'kazakhstan', 'albania', 'north macedonia', 'singapore', 'mauritius',
]
export const ISLAMIC_GROUP = '@islamic'
export const HOLIDAY_COUNTRIES = Object.keys(HOLIDAYS)

const DAY_MS = 24 * 60 * 60 * 1000
const pad = n => String(n).padStart(2, '0')
const iso = ms => new Date(ms).toISOString().slice(0, 10)

// Easter Sunday of the Western churches (Gregorian calendar), as UTC midnight.
export function westernEaster(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return Date.UTC(y, month - 1, day)
}

// Orthodox Easter Sunday on the Gregorian calendar (valid for the years 1900 to 2099), as UTC midnight.
export function orthodoxEaster(y) {
  const a = y % 4, b = y % 7, c = y % 19
  const d = (19 * c + 15) % 30
  const e = (2 * a + 4 * b - d + 34) % 7
  const month = Math.floor((d + e + 114) / 31)
  const day = ((d + e + 114) % 31) + 1
  return Date.UTC(y, month - 1, day) + 13 * DAY_MS       // Julian date + 13 days
}

function nthMonday(y, month, n) {
  if (n > 0) {
    const first = new Date(Date.UTC(y, month - 1, 1))
    const shift = (8 - first.getUTCDay()) % 7                 // days until the first Monday
    return Date.UTC(y, month - 1, 1 + shift + (n - 1) * 7)
  }
  const last = new Date(Date.UTC(y, month, 0))               // last day of the month
  const back = (last.getUTCDay() + 6) % 7                    // days since the last Monday
  return Date.UTC(y, month - 1, last.getUTCDate() - back)
}

function midsummerEve(y) {
  for (let d = 19; d <= 25; d++) if (new Date(Date.UTC(y, 5, d)).getUTCDay() === 5) return Date.UTC(y, 5, d)
  return null
}

const cache = new Map()

// All built-in holiday dates ('YYYY-MM-DD') of one country in one year.
export function builtInHolidayDates(canonical, year) {
  const key = `${canonical}|${year}`
  if (cache.has(key)) return cache.get(key)
  const out = new Set()
  const spec = HOLIDAYS[canonical]
  if (spec) {
    for (const tok of String(spec.f ?? '').split(/\s+/).filter(Boolean)) {
      const m = /^(\d+)\/(\d+)(?:-(\d+))?$/.exec(tok)
      if (!m) continue
      const from = +m[2], to = m[3] ? +m[3] : from
      for (let d = from; d <= to; d++) out.add(`${year}-${pad(+m[1])}-${pad(d)}`)
    }
    const easters = []
    if (spec.e?.includes('w')) easters.push(westernEaster(year))
    if (spec.e?.includes('o')) easters.push(orthodoxEaster(year))
    for (const easter of easters) for (const off of spec.off ?? []) out.add(iso(easter + off * DAY_MS))
    for (const [month, n] of spec.mondays ?? []) out.add(iso(nthMonday(year, month, n)))
    if (spec.midsummer) { const ms = midsummerEve(year); if (ms) out.add(iso(ms)) }
  }
  cache.set(key, out)
  return out
}
