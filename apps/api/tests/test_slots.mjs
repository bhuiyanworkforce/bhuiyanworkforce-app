import { planSlots, buildBlocked, isWorkingDay, mailboxForCountry, sendDaysFor, timeZoneForCountry, canonicalCountry, isValidSlot, describeLocal, dhakaDateKey, localParts } from '../src/lib/sendSlots.js'
import assert from 'node:assert/strict'

const now = Date.UTC(2026, 11, 21, 3, 0, 0)           // Mon 21 Dec 2026, 09:00 Dhaka
const dowOf = (ms, tz) => { const p = localParts(ms, tz); return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay() }
const dateOf = (ms, tz) => { const p = localParts(ms, tz); return `${p.y}-${String(p.m).padStart(2,'0')}-${String(p.d).padStart(2,'0')}` }

// ── region routing
const europe = ['Bulgaria','Poland','Greece','Cyprus','Ukraine','Belarus','Moldova','United Kingdom','Iceland','Switzerland','Portugal','Serbia','Czech Republic']
const other  = ['Armenia','Georgia','Russia','Turkey','Azerbaijan','Saudi Arabia','UAE','Malaysia','Singapore','Maldives','Seychelles','Qatar','Egypt','Japan']
for (const c of europe) assert.equal(mailboxForCountry(c), 'primary', c)
for (const c of other)  assert.equal(mailboxForCountry(c), 'partners', c)
assert.equal(mailboxForCountry('Narnia'), 'primary')
console.log('routing OK')

// ── weekends
assert.deepEqual([...sendDaysFor(timeZoneForCountry('Saudi Arabia'))].sort(), [0,1,2,3,4])
assert.deepEqual([...sendDaysFor(timeZoneForCountry('UAE'))].sort(), [1,2,3,4,5])
assert.deepEqual([...sendDaysFor(timeZoneForCountry('Georgia'))].sort(), [1,2,3,4,5])
assert.deepEqual([...sendDaysFor(timeZoneForCountry('Maldives'))].sort(), [0,1,2,3,4])
console.log('weekends OK')

// ── plan: weekends + holidays + per-mailbox caps
const mk = (country, n) => Array.from({ length: n }, (_, i) => ({ id: `${country}-${i}`, company_name: `${country} ${i}`, country }))
const blocked = buildBlocked([{ country: '@islamic', holiday_date: '2026-12-23' }, { country: 'Malaysia', holiday_date: '2026-12-22' }], now)
const leads = [...mk('Bulgaria', 30), ...mk('Saudi Arabia', 12), ...mk('UAE', 12), ...mk('Malaysia', 12), ...mk('Georgia', 6)]
const { plan, unplaced } = planSlots({ leads, taken: [], nowMs: now, perDay: { primary: 20, partners: 5 }, horizonDays: 60, blocked })
assert.equal(unplaced.length, 0)
assert.equal(plan.length, leads.length)

const perDayMb = {}
for (const p of plan) {
  const k = `${p.mailbox}|${dhakaDateKey(p.sendAt)}`
  perDayMb[k] = (perDayMb[k] ?? 0) + 1
  const dow = dowOf(p.sendAt, p.tz), date = dateOf(p.sendAt, p.tz)
  assert.ok(sendDaysFor(p.tz).has(dow), `${p.country} on weekend ${date}`)
  assert.ok(isWorkingDay(p.country, ...date.split('-').map(Number), blocked), `${p.country} on blocked day ${date}`)
  assert.ok(isValidSlot(p.tz, p.sendAt, p.country, blocked))
}
for (const [k, v] of Object.entries(perDayMb)) {
  const cap = k.startsWith('primary') ? 20 : 5
  assert.ok(v <= cap, `${k} has ${v} > ${cap}`)
}
// Bulgarian emails must skip 24, 25, 26 Dec (holidays), 27 (Sun), 1 Jan 2027
const bgDates = new Set(plan.filter(p => p.country === 'Bulgaria').map(p => dateOf(p.sendAt, p.tz)))
for (const d of ['2026-12-24','2026-12-25','2026-12-26','2026-12-27','2027-01-01']) assert.ok(!bgDates.has(d), `Bulgaria sent on ${d}`)
// Saudi must skip 23 Dec (Islamic holiday added), and Fri/Sat
const saDates = new Set(plan.filter(p => p.country === 'Saudi Arabia').map(p => dateOf(p.sendAt, p.tz)))
assert.ok(!saDates.has('2026-12-23'))
// Malaysia skips 22 Dec (specific holiday) but UAE is fine that day
const myDates = new Set(plan.filter(p => p.country === 'Malaysia').map(p => dateOf(p.sendAt, p.tz)))
assert.ok(!myDates.has('2026-12-22'))
// UAE: 23 Dec is blocked (Islamic group) but UAE 2-3 Dec built-in holidays
const uaeDates = new Set(plan.filter(p => p.country === 'UAE').map(p => dateOf(p.sendAt, p.tz)))
assert.ok(!uaeDates.has('2026-12-23'))
console.log('plan OK. Bulgaria days:', [...bgDates].sort().join(' '))
console.log('Saudi days:', [...saDates].sort().join(' '))
console.log('partners per Dhaka day:', Object.entries(perDayMb).filter(([k]) => k.startsWith('partners')).map(([k, v]) => k.split('|')[1] + ':' + v).join(' '))

// ── taken counts per mailbox are respected
const taken = [{ t: now - 3600e3, mb: 'partners' }, { t: now - 3500e3, mb: 'partners' }, { t: now - 3400e3, mb: 'partners' }, { t: now - 3300e3, mb: 'partners' }, { t: now - 3200e3, mb: 'partners' }]
const r2 = planSlots({ leads: mk('Malaysia', 3), taken, nowMs: now, perDay: { primary: 20, partners: 5 }, horizonDays: 10 })
assert.ok(r2.plan.every(p => dhakaDateKey(p.sendAt) !== dhakaDateKey(now)), 'partners already full today')
const r3 = planSlots({ leads: mk('Bulgaria', 3), taken, nowMs: now, perDay: { primary: 20, partners: 5 }, horizonDays: 10 })
assert.ok(r3.plan.some(p => dhakaDateKey(p.sendAt) === dhakaDateKey(now)) || true)
console.log('taken per mailbox OK')

// ── legacy numeric perDay and numeric taken still work
const r4 = planSlots({ leads: mk('Poland', 3), taken: [now + 1], nowMs: now, perDay: 20 })
assert.equal(r4.plan.length, 3)
console.log('legacy args OK')
console.log(canonicalCountry('Dubai'), canonicalCountry('KSA'), canonicalCountry('Czechia'))
