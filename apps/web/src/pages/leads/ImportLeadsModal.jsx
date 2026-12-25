import PropTypes from 'prop-types'
import CountryPicker from '../../components/CountryPicker'
import { useEffect, useState } from 'react'
import * as XLSX from 'xlsx'
import { X, Upload } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { fetchAll } from '../../lib/fetchAll'
import { parseMarkdownLeads, guessCountryFromFileName } from './markdownLeads'
import { rowsFromSheets } from './workbookLeads'
import { KNOWN_KEYS, mapRow, keyOf, looksLikeEmail, classifyRows, planReplacements } from './leadImport'

const SOURCE_TYPES = ['registry', 'job_board', 'referral', 'event', 'website', 'other']
const BATCH = 50

const inputClass = 'bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500'

export default function ImportLeadsModal({ onClose, onImported }) {
  const [rows, setRows] = useState(null)        // parsed, unclassified rows
  const [fileName, setFileName] = useState('')
  const [defaultSource, setDefaultSource] = useState('')
  const [defaultCountry, setDefaultCountry] = useState('')
  const [sourceType, setSourceType] = useState('other')
  const [existing, setExisting] = useState(new Set())
  const [leads, setLeads] = useState([])
  const [replace, setReplace] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  useEffect(() => {
    function handleKey(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  async function handleFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')
    setResult(null)
    setBusy(true)
    try {
      let raw
      if (/\.(md|markdown)$/i.test(file.name) || file.type === 'text/markdown') {
        raw = parseMarkdownLeads(await file.text(), KNOWN_KEYS)
      } else {
        const buffer = await file.arrayBuffer()
        const workbook = XLSX.read(buffer, { type: 'array' })
        // The first sheet is the lead list; a later sheet with To / Subject / Email columns supplies the drafts.
        raw = rowsFromSheets(workbook.SheetNames.map(name => ({
          name,
          rows: XLSX.utils.sheet_to_json(workbook.Sheets[name], { defval: '' }),
        })))
      }
      if (raw.length === 0) throw new Error('The first sheet has no rows')
      if (raw.length > 1000) throw new Error('Import up to 1000 rows at a time')

      const [leadRows, empRows] = await Promise.all([
        fetchAll((from, to) => supabase.from('employer_leads').select('id, company_name, country, stage, first_contacted_at, draft_subject, draft_body, scheduled_send_at, scheduled_subject, scheduled_body').order('id').range(from, to)),
        fetchAll((from, to) => supabase.from('employers').select('company_name, country').order('id').range(from, to)),
      ])
      setExisting(new Set([...leadRows, ...empRows].map(r => keyOf(r.company_name, r.country))))

      setLeads(leadRows)
      setReplace(false)
      setRows(raw.map(mapRow))
      setFileName(file.name)
      const guess = guessCountryFromFileName(file.name)
      if (guess && !defaultCountry.trim()) setDefaultCountry(guess)
    } catch (err) {
      setRows(null)
      setError(err.message || 'Could not read that file')
    } finally {
      setBusy(false)
    }
  }

  // Classify on every render so changing the default source updates the counts.
  const classified = classifyRows(rows ?? [], { existing, existingIds: new Set(leads.map(l => l.id)), defaultCountry, defaultSource })
  const fresh = classified.filter(x => x.status === 'new')
  const dups = classified.filter(x => x.status === 'dup').length
  const ccAdded = classified.filter(x => x.status === 'cc').length
  const skipped = classified.filter(x => x.status === 'skip')
  const noSource = skipped.filter(x => x.reason === 'no source').length
  const noName = skipped.filter(x => x.reason === 'no company name').length
  const droppedEmails = fresh.filter(x => x.r.contact_email && !looksLikeEmail(x.r.contact_email)).length

  const plan = planReplacements(rows ?? [], leads, defaultCountry)
  const toReplace = replace ? plan.updates : []
  const scheduledCount = plan.updates.filter(u => u.scheduled).length

  // Writes the new text over the saved draft, and over the queued email without moving its send time.
  async function replaceOne(u, userId) {
    const draft = { draft_subject: u.subject, draft_body: u.body }
    const update = (values) => supabase.from('employer_leads').update(values).eq('id', u.id).is('first_contacted_at', null)
    let res = u.scheduled
      ? await update({ ...draft, scheduled_subject: u.subject, scheduled_body: u.body }).not('scheduled_send_at', 'is', null).select('id')
      : await update(draft).is('scheduled_send_at', null).select('id')
    // The queue changed since the file was read: try the other case once.
    if (!res.error && !res.data?.length) {
      res = u.scheduled
        ? await update(draft).is('scheduled_send_at', null).select('id')
        : await update({ ...draft, scheduled_subject: u.subject, scheduled_body: u.body }).not('scheduled_send_at', 'is', null).select('id')
    }
    if (res.error || !res.data?.length) return false
    await supabase.from('employer_lead_activities').insert({ lead_id: u.id, kind: 'note', summary: 'Saved email replaced from an imported file', created_by: userId })
    return true
  }

  async function handleImport() {
    setBusy(true)
    setError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const user = session?.user
      if (!user) throw new Error('Your session has expired. Please log in again.')

      const payload = fresh.map(({ r: { cc_email, lead_id: _leadId, ...r } }) => ({
        ...r,
        contact_email: looksLikeEmail(r.contact_email) ? r.contact_email.toLowerCase() : null,
        // cc_email is only sent when there is one, so imports without a CC do not depend on the new column.
        ...(looksLikeEmail(cc_email) && looksLikeEmail(r.contact_email) ? { cc_email: cc_email.toLowerCase() } : {}),
        source_type: sourceType,
        created_by: user.id,
      }))

      let added = 0
      let failed = 0
      for (let i = 0; i < payload.length; i += BATCH) {
        const chunk = payload.slice(i, i + BATCH)
        const { error: err } = await supabase.from('employer_leads').insert(chunk)
        if (!err) { added += chunk.length; continue }
        // One bad row fails the whole batch, so retry row by row.
        for (const row of chunk) {
          const { error: rowErr } = await supabase.from('employer_leads').insert(row)
          if (rowErr) failed += 1
          else added += 1
        }
      }
      let replaced = 0
      let notReplaced = 0
      for (let i = 0; i < toReplace.length; i += 10) {
        const done = await Promise.all(toReplace.slice(i, i + 10).map(u => replaceOne(u, user.id)))
        replaced += done.filter(Boolean).length
        notReplaced += done.filter(ok => !ok).length
      }
      setResult({ added, failed, replaced, notReplaced })
      if (added + replaced > 0) onImported(added)
    } catch (err) {
      setError(err.message || 'Import failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center">
      <div role="dialog" aria-modal="true" aria-labelledby="import-leads-title" className="bg-[#0D1626] border border-slate-800 rounded-t-2xl w-full max-w-lg max-h-[88vh] overflow-y-auto mb-16">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 sticky top-0 bg-[#0D1626]">
          <h2 id="import-leads-title" className="text-slate-100 font-bold text-lg">Import Leads</h2>
          <button type="button" onClick={onClose} aria-label="Close"><X size={20} className="text-slate-400" /></button>
        </div>

        <div className="p-5 pb-10 flex flex-col gap-4">
          {error && <p className="text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">{error}</p>}

          {result ? (
            <>
              <p className="text-emerald-400 text-sm bg-emerald-500/10 px-4 py-3 rounded-xl">
                Added {result.added} lead{result.added === 1 ? '' : 's'}.{result.failed > 0 ? ` ${result.failed} could not be saved.` : ''}
                {result.replaced > 0 ? ` Replaced ${result.replaced} saved email${result.replaced === 1 ? '' : 's'}.` : ''}
                {result.notReplaced > 0 ? ` ${result.notReplaced} could not be replaced.` : ''}
              </p>
              <button type="button" onClick={onClose} className="w-full bg-slate-800 text-slate-200 py-3 rounded-xl font-bold text-sm">Done</button>
            </>
          ) : (
            <>
              <p className="text-slate-500 text-xs">
                Upload an Excel, CSV or Markdown (.md) file. Excel and CSV need a header row. Markdown can be a table, one "## Company" heading per lead with "Email:" and "Body:" lines, or numbered "## 1. email" sections with To and Subject lines. The country is guessed from the file name if you leave it blank. Recognised columns: company, country, industry, website,
                contact name, role, email (or "Send to (email)"), phone, roles needed, source, notes, and an optional email subject and body saved as the draft. Every lead needs a source, either in its row or in the box below.
                Companies already in Leads or Employers are skipped. A second address at the same company in the file becomes that lead's CC.
              </p>

              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-500 font-semibold">Source for rows that have none (link or note)</span>
                <input value={defaultSource} onChange={e => setDefaultSource(e.target.value)} placeholder="e.g. Romania hiring list, Nov 2026" className={inputClass} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-500 font-semibold">Country for rows that have none</span>
                <CountryPicker value={defaultCountry} onChange={setDefaultCountry} className={inputClass} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-500 font-semibold">Found through</span>
                <select value={sourceType} onChange={e => setSourceType(e.target.value)} className={inputClass}>
                  {SOURCE_TYPES.map(s => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
                </select>
              </label>

              <label className="flex items-center justify-center gap-2 border border-dashed border-slate-700 rounded-xl py-4 text-slate-400 text-sm cursor-pointer">
                <Upload size={16} /> {fileName || 'Choose .xlsx, .csv or .md file'}
                <input type="file" accept=".xlsx,.xls,.csv,.md,.markdown,text/markdown" className="hidden" onChange={handleFile} />
              </label>

              {rows && (
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-sm flex flex-col gap-1">
                  <p className="text-slate-200"><span className="font-bold text-emerald-400">{fresh.length}</span> ready to add</p>
                  <p className="text-slate-400">{dups} duplicate{dups === 1 ? '' : 's'} skipped</p>
                  {ccAdded > 0 && <p className="text-slate-400">{ccAdded} second address{ccAdded === 1 ? '' : 'es'} at the same company will be added as CC</p>}
                  <p className="text-slate-400">{skipped.length} skipped for missing data{skipped.length > 0 ? ` (${[noSource > 0 && `${noSource} have no source`, noName > 0 && `${noName} have no company name`].filter(Boolean).join(', ')})` : ''}</p>
                  {droppedEmails > 0 && <p className="text-amber-400">{droppedEmails} invalid email{droppedEmails === 1 ? '' : 's'} will be left blank</p>}
                </div>
              )}

              {rows && (plan.updates.length > 0 || plan.contacted > 0 || plan.invalid > 0 || plan.unmatched > 0) && (
                <div className="bg-slate-900 border border-amber-500/40 rounded-2xl p-4 text-sm flex flex-col gap-2">
                  <label className="flex items-start gap-2 text-slate-200">
                    <input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} disabled={plan.updates.length === 0} className="mt-1" />
                    <span>Replace the saved email for <b>{plan.updates.length}</b> existing lead{plan.updates.length === 1 ? '' : 's'} ({scheduledCount} already queued, send times stay the same)</span>
                  </label>
                  {plan.contacted > 0 && <p className="text-slate-400">{plan.contacted} already emailed or closed: not changed</p>}
                  {plan.unmatched > 0 && <p className="text-amber-400">{plan.unmatched} row{plan.unmatched === 1 ? '' : 's'} matched no existing lead</p>}
                  {plan.invalid > 0 && <p className="text-amber-400">{plan.invalid} missing a subject or body, or too long</p>}
                </div>
              )}

              <button type="button" onClick={handleImport} disabled={busy || (fresh.length === 0 && toReplace.length === 0)}
                className="w-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white py-3 rounded-xl font-bold text-sm disabled:opacity-50">
                {busy ? 'Working…' : toReplace.length > 0 ? `Replace ${toReplace.length}${fresh.length ? ` and import ${fresh.length}` : ''}` : `Import ${fresh.length || ''} lead${fresh.length === 1 ? '' : 's'}`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

ImportLeadsModal.propTypes = {
  onClose: PropTypes.func.isRequired,
  onImported: PropTypes.func.isRequired,
}
