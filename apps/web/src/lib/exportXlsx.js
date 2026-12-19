// Downloads rows as one Excel workbook (one file, one sheet per list). Works on any page:
//   await downloadWorkbook('Leads_Bounced_2026-12-20.xlsx', [{ name: 'Leads', columns: ['Company', 'Email'], rows: [{ Company: 'A', Email: 'a@a.com' }] }])
// Every sheet keeps its header row even when it has no rows.

const MAX_CELL = 32000                 // Excel allows 32,767 characters in a cell
const MAX_WIDTH = 60

function safeSheetName(name, used) {
  const base = String(name || 'Sheet').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet'
  let out = base
  for (let n = 2; used.has(out.toLowerCase()); n++) out = `${base.slice(0, 28)} ${n}`
  used.add(out.toLowerCase())
  return out
}

function cell(v) {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number' || typeof v === 'boolean') return v
  const s = String(v)
  return s.length > MAX_CELL ? `${s.slice(0, MAX_CELL)} [cut: too long for one cell]` : s
}

/** Pure part, so it can be tested without a browser: names, header order, trimmed cells and column widths. */
export function buildSheets(sheets) {
  const used = new Set()
  return sheets.map(s => {
    const rows = s.rows.map(r => Object.fromEntries(s.columns.map(c => [c, cell(r[c])])))
    const widths = s.columns.map(c => {
      const longest = rows.slice(0, 200).reduce((m, r) => Math.max(m, String(r[c]).split('\n')[0].length), String(c).length)
      return { wch: Math.min(MAX_WIDTH, Math.max(8, longest + 2)) }
    })
    return { name: safeSheetName(s.name, used), columns: s.columns, rows, widths }
  })
}

export async function downloadWorkbook(filename, sheets) {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  for (const s of buildSheets(sheets)) {
    const ws = XLSX.utils.json_to_sheet(s.rows, { header: s.columns })
    ws['!cols'] = s.widths
    XLSX.utils.book_append_sheet(wb, ws, s.name)
  }
  XLSX.writeFile(wb, filename)
}
