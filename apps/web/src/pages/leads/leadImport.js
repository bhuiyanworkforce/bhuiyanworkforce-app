// Row mapping and sorting for the Import Leads window. Kept apart from the window itself so the
// rules can be tested without a browser.

// Header aliases, matched after lowercasing and stripping non-letters/digits.
export const ALIASES = {
  company_name:  ['company', 'companyname', 'businessname', 'employer', 'organisation', 'organization'],
  country:       ['country'],
  industry:      ['industry', 'sector'],
  website:       ['website', 'web', 'site', 'url'],
  contact_name:  ['contactname', 'contactperson', 'person'],
  contact_role:  ['contactrole', 'role', 'title', 'position', 'jobtitle'],
  contact_email: ['email', 'contactemail', 'emailaddress', 'sendtoemail', 'sendto'],
  cc_email:      ['ccemail', 'cc', 'ccaddress', 'secondemail'],
  contact_phone: ['phone', 'contactphone', 'mobile', 'phonenumber', 'whatsapp', 'phonefromsheet'],
  roles_needed:  ['rolesneeded', 'roles', 'vacancies', 'positions'],
  source_url:    ['sourceurl', 'source', 'sourcelink', 'link'],
  notes:         ['notes', 'note', 'remarks', 'whattheopeninglineisbasedon'],
  draft_subject: ['subjectgreek', 'subject', 'emailsubject', 'draftsubject'],
  draft_body:    ['emailgreek', 'emailbody', 'draftbody', 'body', 'message'],
}

export const KNOWN_KEYS = new Set(Object.values(ALIASES).flat())

export function norm(h) { return String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '') }
export function clean(v) { const s = String(v ?? '').trim(); return s || null }
export function keyOf(name, country) { return `${String(name).trim().toLowerCase()}|${String(country ?? '').trim().toLowerCase()}` }
export function looksLikeEmail(v) { const s = String(v ?? ''); const at = s.indexOf('@'); return at > 0 && s.lastIndexOf('.') > at + 1 && !/[\s,;]/.test(s) }

export function mapRow(raw) {
  const byHeader = {}
  for (const [h, v] of Object.entries(raw)) byHeader[norm(h)] = v
  // A note in brackets is ignored, so "Company (as far as you could tell)" counts as "Company".
  for (const [h, v] of Object.entries(raw)) {
    const bare = norm(String(h).replace(/\([^)]*\)/g, ''))
    if (bare && byHeader[bare] === undefined) byHeader[bare] = v
  }
  const out = {}
  for (const [field, names] of Object.entries(ALIASES)) {
    const hit = names.find(n => byHeader[n] !== undefined && String(byHeader[n]).trim() !== '')
    out[field] = hit ? clean(byHeader[hit]) : null
  }
  // A cell can hold several numbers ("+30 123; +30 456"). Keep the first one.
  if (out.contact_phone) out.contact_phone = clean(out.contact_phone.split(/[;,/]/)[0])
  return out
}

/**
 * rows: mapped rows. existing: Set of keyOf() for companies already in Leads or Employers.
 * Returns one entry per row: { r, status: 'new' | 'cc' | 'dup' | 'skip', reason }.
 * 'cc' means the row is a second address at a company already in this file: it becomes the CC of that
 * company's lead (one CC per lead), so it is not added as a lead of its own.
 */
export function classifyRows(rows, { existing, defaultCountry, defaultSource }) {
  const firstOf = new Map()   // company key -> the 'new' entry
  return rows.map(r => {
    if (!r.company_name) return { r, status: 'skip', reason: 'no company name' }
    const country = r.country || clean(defaultCountry)
    const key = keyOf(r.company_name, country)
    // Duplicates are checked first, so a company you already added is reported as a
    // duplicate even when this file gives it no source.
    if (existing.has(key)) return { r, status: 'dup', reason: 'already in leads or employers' }
    if (firstOf.has(key)) {
      const first = firstOf.get(key)
      const extra = String(r.contact_email ?? '').trim()
      const mainAddr = String(first.r.contact_email ?? '').trim().toLowerCase()
      if (!first.r.cc_email && looksLikeEmail(extra) && looksLikeEmail(mainAddr) && extra.toLowerCase() !== mainAddr) {
        first.r.cc_email = extra
        return { r, status: 'cc', reason: 'second address added as CC' }
      }
      return { r, status: 'dup', reason: 'repeated in this file' }
    }
    const source_url = r.source_url || clean(defaultSource)
    if (!source_url) return { r, status: 'skip', reason: 'no source' }
    const entry = { r: { ...r, source_url, country }, status: 'new', reason: '' }
    firstOf.set(key, entry)
    return entry
  })
}
