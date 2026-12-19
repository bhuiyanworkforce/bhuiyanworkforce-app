// Turns the sheets of an Excel workbook into the plain row objects ({ header: value })
// that the importer's mapRow() reads.
//
// The cold-email workbooks have several sheets:
//   Overview  - one row per address: Email, Company (...), Language, ...   <- the lead list
//   Emails    - one row per address: To, Subject, Email (the full text)     <- the drafts
//   others    - "Same company", "Check before sending" ... (ignored)
// The lead list is always the first sheet. The drafts sheet is found by its headers
// (To + Subject + Email/Body) and joined to the first sheet by email address, so each
// lead keeps its own subject and text as the saved draft.

const norm = h => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
// Same, but a note in brackets is ignored: "Company (as far as you could tell)" -> "company".
export const bare = h => norm(String(h ?? '').replace(/\([^)]*\)/g, ''))
const emailOf = v => String(v ?? '').trim().toLowerCase()

function readDrafts(rows) {
  if (!rows?.length) return null
  const keys = Object.keys(rows[0])
  const toKey = keys.find(k => bare(k) === 'to')
  const subjectKey = keys.find(k => bare(k) === 'subject')
  const bodyKey = keys.find(k => ['email', 'emailbody', 'body'].includes(bare(k)))
  if (!toKey || !subjectKey || !bodyKey) return null
  const drafts = new Map()
  for (const r of rows) {
    const to = emailOf(r[toKey])
    if (to) drafts.set(to, { subject: String(r[subjectKey] ?? '').trim(), body: String(r[bodyKey] ?? '').trim() })
  }
  return drafts
}

/** sheets: [{ name, rows }] in workbook order. Returns the rows of the first sheet, with Subject and Body added from the drafts sheet. */
export function rowsFromSheets(sheets) {
  const base = sheets[0]?.rows ?? []
  if (base.length === 0) return base
  const emailKey = Object.keys(base[0]).find(k => bare(k) === 'email')
  if (!emailKey) return base
  for (const sheet of sheets.slice(1)) {
    const drafts = readDrafts(sheet.rows)
    if (!drafts) continue
    return base.map(row => {
      const d = drafts.get(emailOf(row[emailKey]))
      if (!d) return row
      return { ...row, Subject: row.Subject || d.subject, Body: row.Body || d.body }
    })
  }
  return base
}
