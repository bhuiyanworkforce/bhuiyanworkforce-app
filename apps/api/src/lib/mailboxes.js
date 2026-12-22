// ── Sending mailboxes ─────────────────────────────────────────────────────────
// Employer emails go out from one of two Zoho mailboxes, chosen by the lead's country:
//   primary   partnerships@bhuiyanworkforce.com            Europe
//   partners  rezaul@partners.bhuiyanworkforce.com         every other country
// (Armenia, Georgia, Azerbaijan, Russia and Turkey count as "other"; Cyprus counts as Europe.)
// Each mailbox has its own Zoho credentials, its own daily limit and its own warm-up.
// Pure helpers, no I/O.

export const PRIMARY = 'primary'
export const PARTNERS = 'partners'
export const MAILBOX_KEYS = [PRIMARY, PARTNERS]

export const MAILBOXES = {
  [PRIMARY]:  { key: PRIMARY,  address: 'partnerships@bhuiyanworkforce.com',    envPrefix: 'ZOHO',  label: 'partnerships@ (Europe)' },
  [PARTNERS]: { key: PARTNERS, address: 'rezaul@partners.bhuiyanworkforce.com', envPrefix: 'ZOHO2', label: 'rezaul@partners (rest of the world)' },
}

export const MAX_PER_MAILBOX = 20            // hard ceiling per mailbox per Dhaka day; the variables below can only lower it
const PARTNERS_WARMUP_DEFAULT = 5            // a brand-new sending domain starts slowly until the owner raises it

// Time zones of Russia and Turkey are "Europe/..." in the database, but those two countries use the new mailbox.
const NOT_EUROPE_TZ = new Set(['Europe/Moscow', 'Europe/Istanbul'])
// Europe, but the time zone name does not start with "Europe/".
const EUROPE_EXTRA_TZ = new Set(['Asia/Nicosia', 'Atlantic/Reykjavik'])

export function isEuropeTz(tz) {
  if (!tz) return false
  return (tz.startsWith('Europe/') && !NOT_EUROPE_TZ.has(tz)) || EUROPE_EXTRA_TZ.has(tz)
}

// tz is null for a country the app has no time zone for; those stay on the primary mailbox.
export function mailboxForTz(tz) {
  return !tz || isEuropeTz(tz) ? PRIMARY : PARTNERS
}

// The address an email goes out from. ZOHO2_FROM_ADDRESS can override it (for example when the Zoho
// login that created the API client owns a different address than rezaul@partners...).
export function mailboxAddress(env, key) {
  const m = MAILBOXES[key] ?? MAILBOXES[PRIMARY]
  const override = key === PARTNERS ? String(env?.ZOHO2_FROM_ADDRESS ?? '').trim() : ''
  return override || m.address
}

function limitFrom(value, fallback) {
  const n = Number(value)
  return Math.min(Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback, MAX_PER_MAILBOX)
}

// First emails per Dhaka day, per mailbox.
export function dailyCaps(env) {
  return {
    [PRIMARY]: limitFrom(env?.LEADS_DAILY_EMAIL_LIMIT, MAX_PER_MAILBOX),
    [PARTNERS]: limitFrom(env?.LEADS_DAILY_EMAIL_LIMIT_PARTNERS, PARTNERS_WARMUP_DEFAULT),
  }
}

// Automatic follow-ups per Dhaka day, per mailbox (counted separately from first emails).
export function autoDailyCaps(env) {
  return {
    [PRIMARY]: limitFrom(env?.AUTO_FOLLOW_UP_DAILY_LIMIT, MAX_PER_MAILBOX),
    [PARTNERS]: limitFrom(env?.AUTO_FOLLOW_UP_DAILY_LIMIT_PARTNERS, PARTNERS_WARMUP_DEFAULT),
  }
}

// Drafts were written with the partnerships@ address in the signature. When the email goes out from
// another mailbox, the signature must show that mailbox instead.
export function applyMailboxSignature(text, address) {
  const primary = MAILBOXES[PRIMARY].address
  if (!address || address.toLowerCase() === primary) return text
  return String(text).replace(/partnerships@bhuiyanworkforce\.com/gi, address)
}
