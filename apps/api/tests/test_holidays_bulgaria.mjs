import { planSlots, buildBlocked, localParts, dhakaDateKey } from '../src/lib/sendSlots.js'
const now = Date.UTC(2026, 11, 21, 3, 0, 0)
const blocked = buildBlocked([], now)
const leads = Array.from({ length: 140 }, (_, i) => ({ id: i, company_name: 'b' + i, country: 'Bulgaria' }))
const { plan } = planSlots({ leads, nowMs: now, perDay: { primary: 20, partners: 5 }, horizonDays: 60, blocked })
const days = {}
for (const p of plan) { const lp = localParts(p.sendAt, p.tz); const d = `${lp.y}-${String(lp.m).padStart(2,'0')}-${String(lp.d).padStart(2,'0')}`; days[d] = (days[d] ?? 0) + 1 }
console.log(Object.entries(days).sort().map(([d, n]) => `${d}:${n}`).join('  '))
