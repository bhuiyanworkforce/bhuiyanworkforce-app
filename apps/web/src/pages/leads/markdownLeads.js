// Reads a Markdown file into plain row objects ({ header: value }) that the
// importer's mapRow() already understands. Two layouts are accepted:
//
// 1. Tables. A normal Markdown table, one lead per row, headers as column names.
//    A line break inside a cell is written as <br>.
//
// 2. Sections. One "## Company name" heading per lead, then "Field: value" lines
//    (bullets and **bold** are fine). A field can run over several lines, so an
//    email body is simply the lines after "Body:" until the next field.
//    A single "# Title" heading is ignored, so you can name the file.
//
// 3. Email sections. "## 1. name@company.com" headings with **To:**, **Subject:**
//    lines and the email text under them (the layout of the cold-email batches).
//    The company name and notes are taken from the summary table at the top, matched by email.
//    Notes after the email (such as "Meaning in English") and the closing
//    "Check before sending" section are left out.
//
// If the file has email sections, those are used. Otherwise tables, then sections.

const MAX_ROWS = 1000
const norm = h => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

function stripMdLink(v) {
  let s = String(v ?? '').trim()
  const link = /^\[([^\]]*)\]\(([^)]*)\)$/.exec(s)
  if (link) s = link[1] || link[2].replace(/^mailto:/i, '')
  const angle = /^<([^>]+)>$/.exec(s)
  if (angle) s = angle[1].replace(/^mailto:/i, '')
  return s.trim()
}

function splitRow(line) {
  let t = line.trim()
  if (t.startsWith('|')) t = t.slice(1)
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1)
  return t.split(/(?<!\\)\|/).map(c => c.replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n').trim())
}

const isSeparator = line => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.includes('-')
const isTableLine = line => line.includes('|')

function parseTables(lines) {
  const rows = []
  for (let i = 0; i < lines.length - 1; i++) {
    if (!isTableLine(lines[i]) || !isSeparator(lines[i + 1])) continue
    const headers = splitRow(lines[i])
    let j = i + 2
    while (j < lines.length && isTableLine(lines[j]) && lines[j].trim() !== '') {
      const cells = splitRow(lines[j])
      const row = {}
      headers.forEach((h, k) => { if (h) row[h] = stripMdLink(cells[k] ?? '') })
      rows.push(row)
      j += 1
    }
    i = j - 1
  }
  return rows
}

const FIELD_LINE = /^\s*(?:[-*+]\s+)?(?:\*\*|__)?\s*([^:*_|#]{1,40}?)\s*:\s*(?:\*\*|__)?\s*(.*)$/

function parseSections(lines, knownKeys) {
  const rows = []
  let row = null
  let field = null
  let inFence = false

  const finish = () => {
    if (row) {
      for (const k of Object.keys(row)) row[k] = stripMdLink(String(row[k]).replace(/\n{3,}/g, '\n\n').trim())
      rows.push(row)
    }
    row = null
    field = null
  }

  for (const line of lines) {
    const heading = /^(#{2,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (!inFence && heading) {
      finish()
      row = { Company: heading[2].replace(/[*_`]/g, '').trim() }
      continue
    }
    if (!row) continue
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue }   // fence lines are dropped, content kept
    const m = !inFence ? FIELD_LINE.exec(line) : null
    if (m && knownKeys.has(norm(m[1]))) {
      field = m[1].trim()
      row[field] = m[2]
      continue
    }
    if (field) row[field] += `\n${line}`
  }
  finish()
  return rows
}

const EMAIL_HEADING = /^##\s+\d+\.\s+(\S+@\S+)\s*$/
const BODY_STOP = /^\s*(\*\*\s*(meaning|translation|note)|---+\s*$)/i

function parseEmailSections(lines) {
  // Summary table: email -> company text and "opening line is based on" text.
  const info = new Map()
  for (const row of parseTables(lines)) {
    const keys = Object.keys(row)
    const emailKey = keys.find(k => norm(k) === 'email')
    const companyKey = keys.find(k => norm(k).startsWith('company'))
    const basedKey = keys.find(k => /basedon|openingline/.test(norm(k)))
    if (emailKey && row[emailKey]) info.set(row[emailKey].toLowerCase(), { company: companyKey ? row[companyKey] : '', based: basedKey ? row[basedKey] : '' })
  }

  const rows = []
  let i = 0
  while (i < lines.length) {
    const h = EMAIL_HEADING.exec(lines[i])
    if (!h) { i += 1; continue }
    let j = i + 1
    while (j < lines.length && !/^##\s/.test(lines[j])) j += 1
    const block = lines.slice(i + 1, j)
    i = j

    const toLine = block.map(l => /^\*\*To:\*\*\s*(.*)$/i.exec(l)).find(Boolean)
    const email = stripMdLink(toLine ? toLine[1] : h[1])
    const subjIdx = block.findIndex(l => /^\*\*Subject:\*\*/i.test(l))
    if (subjIdx < 0) continue
    const subject = block[subjIdx].replace(/^\*\*Subject:\*\*\s*/i, '').trim()
    const bodyLines = []
    for (const l of block.slice(subjIdx + 1)) {
      if (BODY_STOP.test(l)) break
      bodyLines.push(l)
    }
    const body = bodyLines.join('\n').trim()

    const meta = info.get(email.toLowerCase()) ?? { company: '', based: '' }
    const m = /^(.*?)\s*\((.*)\)\s*$/.exec(meta.company)
    const name = (m ? m[1] : meta.company).trim() || email.split('@')[1]
    const notes = [m ? m[2].trim() : '', meta.based ? `Opening line based on: ${meta.based}` : ''].filter(Boolean).join('. ')
    rows.push({ Company: name, Email: email, Subject: subject, Body: body, Notes: notes })
  }
  return rows
}

export function parseMarkdownLeads(text, knownKeys) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
  let rows = lines.some(l => EMAIL_HEADING.test(l)) ? parseEmailSections(lines) : []
  if (rows.length === 0) rows = parseTables(lines)
  if (rows.length === 0) rows = parseSections(lines, knownKeys)
  if (rows.length === 0) throw new Error('No leads found. Use a Markdown table, or a "## Company name" heading per lead with "Email:" and "Body:" lines.')
  if (rows.length > MAX_ROWS) throw new Error(`Import up to ${MAX_ROWS} rows at a time`)
  return rows
}

// Suggests the country from a file name such as "serbia_cold_emails.md".
const FILE_COUNTRIES = [
  ['north macedonia', 'North Macedonia'], ['czech', 'Czech Republic'], ['czechia', 'Czech Republic'],
  ['bosnia', 'Bosnia and Herzegovina'], ['saudi', 'Saudi Arabia'], ['uae', 'United Arab Emirates'],
  ['emirates', 'United Arab Emirates'], ['armenia', 'Armenia'], ['poland', 'Poland'], ['portugal', 'Portugal'],
  ['greece', 'Greece'], ['romania', 'Romania'], ['hungary', 'Hungary'], ['croatia', 'Croatia'],
  ['lithuania', 'Lithuania'], ['latvia', 'Latvia'], ['estonia', 'Estonia'], ['bulgaria', 'Bulgaria'],
  ['cyprus', 'Cyprus'], ['slovakia', 'Slovakia'], ['slovenia', 'Slovenia'], ['serbia', 'Serbia'],
  ['montenegro', 'Montenegro'], ['georgia', 'Georgia'], ['italy', 'Italy'], ['malta', 'Malta'],
  ['moldova', 'Moldova'], ['malaysia', 'Malaysia'], ['singapore', 'Singapore'], ['maldives', 'Maldives'],
  ['seychelles', 'Seychelles'], ['mauritius', 'Mauritius'], ['qatar', 'Qatar'], ['kuwait', 'Kuwait'],
  ['oman', 'Oman'], ['bahrain', 'Bahrain'], ['jordan', 'Jordan'],
  ['fiji', 'Fiji'], ['mongolia', 'Mongolia'],
]

export function guessCountryFromFileName(fileName) {
  const t = ` ${String(fileName ?? '').toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z]+/g, ' ')} `
  const hit = FILE_COUNTRIES.find(([key]) => t.includes(` ${key} `) || t.includes(` ${key}`))
  return hit ? hit[1] : ''
}
