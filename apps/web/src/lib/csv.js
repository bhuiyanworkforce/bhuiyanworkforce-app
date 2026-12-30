// Quotes every value, so commas, quotes and line breaks stay inside one cell.
function cell(value) {
  let s = value === null || value === undefined ? '' : String(value)
  // Stop spreadsheet apps from running a value as a formula. Phone numbers such as +880… stay as they are.
  if (/^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[+-][\d\s().-]*$/.test(s))) s = `'${s}`
  return `"${s.replaceAll('"', '""')}"`
}

export function toCSV(rows) {
  const headers = Object.keys(rows[0])
  return [headers, ...rows.map(r => headers.map(h => r[h]))].map(line => line.map(cell).join(',')).join('\r\n')
}

export function downloadFile(content, filename, type) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
