// ─── Number helpers ────────────────────────────────────────────────────────────

/** Safely parse a value to float, returning 0 for null/undefined/NaN */
export function safeFloat(value) {
  return Number.parseFloat(value || 0) || 0
}

// ─── Payroll calculation helpers ───────────────────────────────────────────────
// Single source of truth — used by both the DB insert and the live preview
// so the two can never drift out of sync.

export function calcSubAgentNet({ base_amount, commission_amount, allowance, overtime, bonus, deductions }) {
  return (
    safeFloat(base_amount) +
    safeFloat(commission_amount) +
    safeFloat(allowance) +
    safeFloat(overtime) +
    safeFloat(bonus) -
    safeFloat(deductions)
  )
}

export function calcEmpNet({ basic_salary, bonus, deduction }) {
  return safeFloat(basic_salary) + safeFloat(bonus) - safeFloat(deduction)
}

// ─── Currency formatter ────────────────────────────────────────────────────────

/** Format a number as BDT — e.g. formatBDT(1234.5) → "৳1,235" */
export function formatBDT(value, decimals = 0) {
  return `৳${safeFloat(value).toLocaleString('en-BD', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`
}

// ─── Date helpers ──────────────────────────────────────────────────────────────

/** Today's date as a yyyy-mm-dd string (for date input default values) */
export function todayISO() {
  return new Date().toLocaleDateString('en-CA')
}

// ─── Safe delete helper ────────────────────────────────────────────────────────
//
// Every hand-written delete in this app used to look like:
//   await supabase.from('table').delete().eq('id', id)
// with the result never checked. That has two silent failure modes:
//   1. RLS blocks it — Postgres/PostgREST does NOT return an error when a
//      delete matches zero rows because of RLS, it just reports success
//      with an empty result. An unchecked delete looks identical to a
//      real one.
//   2. A foreign-key constraint blocks it (this row is still referenced
//      by another table) — this DOES return an error, but if nobody
//      checks `error`, it's swallowed and the UI proceeds as if nothing
//      went wrong.
// Both were confirmed happening in production (a candidate that silently
// "deleted" while an RLS-restricted role was logged in, and separately a
// candidate blocked by an attached refund that surfaced as a raw
// Postgres error before this helper existed).
//
// `safeDelete` forces `.select()` so a silent RLS no-op becomes
// detectable (empty array instead of a lie), and turns any foreign-key
// violation (Postgres code 23503) into a plain-English message naming
// the table that's still pointing at this row — without needing every
// call site to know in advance which related tables might block it.
//
// Returns `{ ok: true }` on success, or `{ ok: false, message }` on any
// failure — callers should always check `.ok` before treating a delete
// as done.
export async function safeDelete(supabase, table, column, value) {
  try {
    const { data, error } = await supabase.from(table).delete().eq(column, value).select()

    if (error) {
      if (error.code === '23503') {
        const match = error.message.match(/on table "([^"]+)"/)
        const blockingTable = match ? match[1].replace(/_/g, ' ') : 'another record'
        return { ok: false, message: `Can't delete — this is still linked to ${blockingTable}. Remove or reassign that first.` }
      }
      return { ok: false, message: error.message }
    }
    if (!data || data.length === 0) {
      return { ok: false, message: "Delete didn't go through — your account may not have permission to do this. Ask an owner/manager." }
    }
    return { ok: true }
  } catch (err) {
    return { ok: false, message: err.message || 'Something went wrong deleting this record.' }
  }
}

// wa.me needs the country code and digits only. Local Bangladeshi numbers (01XXXXXXXXX) get 880.
export function whatsappUrl(phone) {
  let n = String(phone ?? '')
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .replace(/\D/g, '')
  if (n.startsWith('00')) n = n.slice(2)
  if (/^01\d{9}$/.test(n)) n = `88${n}`
  return n.length >= 8 ? `https://wa.me/${n}` : null
}

// ── Contact search (email + mobile number) ───────────────────────────────────
// Numbers are saved in many shapes (01712-345678, +880 1712 345678, ০১৭১২…).
// Everything is reduced to digits, and only the last 10 are compared, which
// matches the candidates.phone_key column.

/** Digits only, with Bengali digits converted. */
export function phoneDigits(value) {
  return String(value ?? '')
    .replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d))
    .replace(/\D/g, '')
}

/**
 * A number-shaped search ('01712 345', '+8801712345678') becomes a short digit
 * key that can be matched anywhere inside a stored number. Anything that does
 * not look like a phone number, or is too short to be useful, returns ''.
 */
export function phoneSearchKey(term) {
  const raw = String(term ?? '').trim()
  if (!raw || !/^[+()\d\s.\-০-৯]+$/.test(raw)) return ''
  let d = phoneDigits(raw)
  if (d.length > 10) d = d.slice(-10)
  d = d.replace(/^0+/, '')
  return d.length >= 3 ? d : ''
}

/** Client-side check for lists already loaded in the page. */
export function matchesEmailOrPhone(term, email, phone) {
  const t = String(term ?? '').trim().toLowerCase()
  if (!t) return false
  if (email && String(email).toLowerCase().includes(t)) return true
  if (phone && String(phone).toLowerCase().includes(t)) return true
  const key = phoneSearchKey(t)
  return !!key && phoneDigits(phone).includes(key)
}

/**
 * Extra PostgREST .or() clauses for the candidates table: email, phone as
 * typed, and the normalised phone_key. `term` must already be free of
 * commas, brackets and quotes (callers strip them before building the or()).
 */
export function candidateContactClauses(term) {
  const clauses = [`email.ilike.%${term}%`, `phone.ilike.%${term}%`]
  const key = phoneSearchKey(term)
  if (key) clauses.push(`phone_key.ilike.%${key}%`)
  return clauses
}
