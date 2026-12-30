// One place for how early an expiring passport is flagged.
export const EXPIRY_URGENT_MONTHS = 6
export const EXPIRY_WARN_MONTHS = 9

const iso = d => d.toLocaleDateString('en-CA') // YYYY-MM-DD, local date

export function monthsAhead(months, from = new Date()) {
  const d = new Date(from)
  d.setMonth(d.getMonth() + months)
  return iso(d)
}

/** 'expired' | 'urgent' (under 6 months) | 'soon' (under 9 months) | null */
export function expiryLevel(expiryDate, from = new Date()) {
  if (!expiryDate) return null
  const day = String(expiryDate).slice(0, 10)
  if (day < iso(from)) return 'expired'
  if (day <= monthsAhead(EXPIRY_URGENT_MONTHS, from)) return 'urgent'
  if (day <= monthsAhead(EXPIRY_WARN_MONTHS, from)) return 'soon'
  return null
}
