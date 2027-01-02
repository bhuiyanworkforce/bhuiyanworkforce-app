import PropTypes from 'prop-types'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { downloadTermsSheet, feeTotal } from '../../lib/termsPdf'
import { whatsappUrl } from '../../lib/utils'
import { qrDataUrl } from '../../lib/qr'
import { downloadQrCard } from '../../lib/qrDownload'
import CountryPicker from '../../components/CountryPicker'
import SearchSelect from '../../components/SearchSelect'
import { SHEET_KEYS, sheetFromDemand } from '../../lib/demandTerms'
import { countryKey, listCountry } from '../../lib/employerOptions'

const FIELDS = [
  ['job', 'Job (পদ)', true], ['employer', 'Employer', true], ['country', 'Country', true],
  ['salary', 'Monthly basic salary', true], ['currency', 'Salary currency', true],
  ['hours', 'Working hours a day', true], ['weekly_off', 'Weekly day off', true], ['months', 'Contract months', true],
  ['overtime', 'Overtime'], ['accommodation', 'Accommodation'], ['food', 'Food'], ['transport', 'Transport'],
  ['medical', 'Medical and insurance'], ['deductions', 'Deductions from salary'],
  ['employer_pays', 'Costs the employer pays'], ['refund', 'Refund if no visa', true],
]
const EMPTY_FEE = { label: '', to: '', amount: '' }
const input = 'w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-100'
const button = 'text-xs font-semibold px-3 py-2 rounded-xl bg-slate-800 text-slate-200 disabled:opacity-50'
const box = 'bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-3'

export default function CandidateExtras({ candidate, role }) {
  const canMoney = role === 'owner' || role === 'manager'
  const canArrival = canMoney || role === 'assistant'
  const [sheets, setSheets] = useState([])
  const [link, setLink] = useState(null)
  const [sheetLink, setSheetLink] = useState(null)
  const [arrived, setArrived] = useState(candidate.arrived_on || '')
  const [form, setForm] = useState(null)
  const [employers, setEmployers] = useState([])
  const [assigned, setAssigned] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showQr, setShowQr] = useState(false)

  async function load() {
    const fresh = await supabase.from('candidates').select('arrived_on').eq('id', candidate.id).maybeSingle()
    if (fresh.data) setArrived(fresh.data.arrived_on || '')
    if (!canMoney) return
    const [s, l, e, v, q] = await Promise.all([
      supabase.from('candidate_terms').select('*').eq('candidate_id', candidate.id).order('created_at', { ascending: false }),
      supabase.from('candidate_status_links').select('*').eq('candidate_id', candidate.id).maybeSingle(),
      supabase.rpc('employer_options'),
      supabase.from('visa_applications').select('employer_id, employer_job_id, country').eq('candidate_id', candidate.id)
        .not('employer_id', 'is', null).not('status', 'in', '(rejected,cancelled)')
        .order('created_at', { ascending: false }).limit(1),
      supabase.from('candidate_terms_links').select('*').eq('candidate_id', candidate.id).maybeSingle(),
    ])
    const failed = [s, l, e, v].find(r => r.error)
    if (failed) { setError(failed.error.message); return }
    setEmployers(e.data || [])
    const visa = v.data?.[0]
    const match = visa && (e.data || []).find(x => x.id === visa.employer_id)
    let demand = null
    if (match && visa.employer_job_id) {
      const d = await supabase.from('employer_jobs').select('job_title, salary, contract_months, terms').eq('id', visa.employer_job_id).maybeSingle()
      if (d.error) { setError(d.error.message); return }
      demand = d.data
    }
    setAssigned(match ? { employer: match.company_name, country: listCountry(match.country || visa.country), ...sheetFromDemand(demand) } : null)
    setSheets(s.data || [])
    setLink(l.data)
    // Missing until the SQL is run; the rest of the sheet keeps working.
    setSheetLink(q.error ? null : q.data)
  }
  useEffect(() => { load() }, [candidate.id])

  async function run(fn) {
    setBusy(true)
    setError('')
    try {
      const res = await fn()
      if (res?.error) throw res.error
      await load()
      return true
    } catch (err) {
      setError(err.message)
      return false
    } finally {
      setBusy(false)
    }
  }

  const latest = sheets[0]

  function startSheet() {
    const base = latest ? { ...latest.details, fees: latest.details.fees.map(f => ({ ...f })) } : { fees: [{ ...EMPTY_FEE }] }
    // The current assignment wins over what an older sheet said. A demand letter or a
    // different employer also clears the old terms, so none carry over by mistake.
    if (assigned && (assigned.job || (base.employer && base.employer !== assigned.employer))) {
      SHEET_KEYS.forEach(key => delete base[key])
    }
    setForm({ ...base, ...assigned })
  }
  // Fill the form if the assignment arrives after it was opened.
  useEffect(() => {
    if (!assigned) return
    setForm(f => f && { ...f, ...Object.fromEntries(Object.entries(assigned).filter(([key]) => !f[key])) })
  }, [assigned])

  function pickEmployer(id) {
    const chosen = employers.find(x => x.id === id)
    setForm(f => ({ ...f, employer: chosen?.company_name || '', country: listCountry(chosen?.country) || f.country }))
  }
  // Changing the country clears an employer that is in another one.
  function pickCountry(country) {
    setForm(f => {
      const chosen = employers.find(x => x.company_name === f.employer)
      const clash = chosen?.country && countryKey(chosen.country) !== countryKey(country)
      return { ...f, country, employer: clash ? '' : f.employer }
    })
  }
  const setFee = (i, key, value) => setForm(f => ({ ...f, fees: f.fees.map((x, j) => j === i ? { ...x, [key]: value } : x) }))

  async function saveSheet(e) {
    e.preventDefault()
    if (!form.employer || !form.country) { setError('Choose the employer and country.'); return }
    const fees = form.fees.filter(f => f.label.trim())
    if (!fees.length || fees.some(f => f.amount === '' || Number(f.amount) < 0)) {
      setError('List every fee with its amount. If the worker pays nothing, add one line with 0.')
      return
    }
    if (await run(() => supabase.from('candidate_terms').insert({ candidate_id: candidate.id, details: { ...form, fees } }))) setForm(null)
  }

  // The code is created once and never replaced, so printed sheets keep working.
  async function sheetQrUrl() {
    const made = await supabase.from('candidate_terms_links')
      .upsert({ candidate_id: candidate.id }, { onConflict: 'candidate_id', ignoreDuplicates: true })
    if (made.error) throw made.error
    const { data, error: readError } = await supabase.from('candidate_terms_links')
      .select('token, enabled').eq('candidate_id', candidate.id).single()
    if (readError) throw readError
    return data.enabled ? `${window.location.origin}/sheet/${data.token}` : ''
  }
  const setSheetQr = values => run(() => supabase.from('candidate_terms_links').update(values).eq('candidate_id', candidate.id))

  async function print() {
    setBusy(true)
    setError('')
    try {
      const { data } = await supabase.from('passports').select('passport_no').eq('candidate_id', candidate.id).limit(1)
      let sheetUrl = ''
      let warning = ''
      if (!phoneOk) warning = 'Add the worker\u2019s phone number and download again.'
      else {
        try { sheetUrl = await sheetQrUrl() } catch (err) { warning = err.message }
      }
      await downloadTermsSheet({ candidate, passportNo: data?.[0]?.passport_no, sheet: latest, sheetUrl })
      await load()
      if (warning) setError(`PDF made without a QR code. ${warning}`)
    } catch (err) {
      setError(err.message || 'Could not create the PDF')
    } finally {
      setBusy(false)
    }
  }

  // A new token cancels the old QR and clears a lock.
  const newLink = () => run(() => supabase.from('candidate_status_links')
    .upsert({ candidate_id: candidate.id, token: crypto.randomUUID(), enabled: true, fail_count: 0 }))
  const phoneOk = String(candidate.phone || '').replace(/\D/g, '').length >= 4
  const statusUrl = link ? `${window.location.origin}/status/${link.token}` : ''

  if (!canArrival) return null

  // The sheet stores the employer's name; the drop-down works with ids.
  const picked = employers.find(x => x.company_name === form?.employer && countryKey(x.country) === countryKey(form?.country))
    || employers.find(x => x.company_name === form?.employer)
  const employerChoices = employers.map(x => ({ value: x.id, label: x.country ? `${x.company_name} (${x.country})` : x.company_name }))
  if (form?.employer && !picked) employerChoices.unshift({ value: 'saved', label: form.employer })

  const dropdown = (key, label) => (
    <div key={key} className="text-xs text-slate-500 flex flex-col gap-1">{label} *
      {key === 'employer' ? (
        <SearchSelect label={label} className={input} placeholder="Select employer"
          value={picked?.id || (form.employer ? 'saved' : '')} groups={[{ label: '', options: employerChoices }]}
          onChange={id => id !== 'saved' && pickEmployer(id)} />
      ) : <CountryPicker label={label} className={input} value={form.country || ''} onChange={pickCountry} />}
    </div>
  )

  return (
    <div className="flex flex-col gap-3">
      {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}

      {canMoney && (
        <section className={box}>
          <h2 className="text-slate-200 text-sm font-bold">Cost and contract sheet (Bengali)</h2>
          {latest && (
            <p className={`text-xs ${latest.signed_at ? 'text-emerald-400' : 'text-amber-400'}`}>
              Worker pays ৳{feeTotal(latest.details.fees).toLocaleString('en-IN')} ·{' '}
              {latest.signed_at ? `signed ${new Date(latest.signed_at).toLocaleDateString('en-GB')}` : 'not signed yet'}
            </p>
          )}
          {sheetLink && !form && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs text-slate-500 w-full">
                {sheetLink.enabled ? 'The QR on the PDF always opens the newest saved version. The worker enters the last 4 digits of their phone.' : 'The QR code on this worker\u2019s sheet is turned off.'}
              </p>
              {sheetLink.fail_count >= 5 && (
                <button type="button" className={button} disabled={busy} onClick={() => setSheetQr({ fail_count: 0 })}>Unlock QR (5 wrong tries)</button>
              )}
              <button type="button" className={button} disabled={busy} onClick={() => setSheetQr({ enabled: !sheetLink.enabled })}>
                {sheetLink.enabled ? 'Turn off QR' : 'Turn on QR'}
              </button>
            </div>
          )}
          {!form && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={button} onClick={startSheet}>{latest ? 'New version' : 'Make sheet'}</button>
              {latest && <button type="button" className={button} disabled={busy} onClick={print}>Download PDF</button>}
              {latest && !latest.signed_at && (
                <button type="button" className={button} disabled={busy}
                  onClick={() => window.confirm('Has the worker signed the printed copy? This cannot be undone.') &&
                    run(() => supabase.rpc('terms_mark_signed', { p_id: latest.id }))}>Mark signed</button>
              )}
            </div>
          )}
          {form && (
            <form onSubmit={saveSheet} className="flex flex-col gap-2">
              {!assigned?.job && <p className="text-amber-400 text-xs">No demand letter is linked. To fill this automatically, choose one in the worker&apos;s visa application.</p>}
              {FIELDS.map(([key, label, required]) => key === 'employer' || key === 'country' ? dropdown(key, label) : (
                <label key={key} className="text-xs text-slate-500 flex flex-col gap-1">{label}{required ? ' *' : ''}
                  <input className={input} required={required} value={form[key] || ''} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))} />
                </label>
              ))}
              <p className="text-xs text-slate-400 font-bold">Every fee the worker pays</p>
              {form.fees.map((f, i) => (
                <div key={i} className="flex gap-2">
                  <input className={input} aria-label="Fee name" placeholder="কিসের জন্য" value={f.label} onChange={e => setFee(i, 'label', e.target.value)} />
                  <input className={input} aria-label="Paid to" placeholder="কাকে" value={f.to} onChange={e => setFee(i, 'to', e.target.value)} />
                  <input className={input} aria-label="Amount in taka" type="number" min="0" placeholder="৳" value={f.amount} onChange={e => setFee(i, 'amount', e.target.value)} />
                </div>
              ))}
              <button type="button" className={button} onClick={() => setForm(f => ({ ...f, fees: [...f.fees, { ...EMPTY_FEE }] }))}>Add fee line</button>
              <div className="flex gap-2">
                <button type="button" className={button} onClick={() => setForm(null)}>Cancel</button>
                <button type="submit" disabled={busy} className="flex-1 text-sm font-semibold rounded-xl bg-indigo-600 text-white py-2 disabled:opacity-50">Save</button>
              </div>
            </form>
          )}
        </section>
      )}

      {canMoney && (
        <section className={box}>
          <h2 className="text-slate-200 text-sm font-bold">Worker status page</h2>
          <p className="text-slate-500 text-xs">The worker scans the code and enters the last 4 digits of their phone. It shows first name, country and stage. No money amounts.</p>
          {!phoneOk && <p className="text-amber-400 text-xs">Add the worker&apos;s phone number first.</p>}
          {link?.fail_count >= 5 && <p className="text-red-400 text-xs">Locked after 5 wrong tries. Make a new code.</p>}
          <div className="flex flex-wrap gap-2">
            {link?.enabled && whatsappUrl(candidate.phone) && (
              <a className={button} target="_blank" rel="noopener noreferrer"
                href={`${whatsappUrl(candidate.phone)}?text=${encodeURIComponent(`আপনার আবেদনের বর্তমান অবস্থা দেখুন: ${statusUrl}\nআপনার ফোন নম্বরের শেষ ৪টি সংখ্যা দিন। - Bhuiyan Workforce`)}`}>Send on WhatsApp</a>
            )}
            {link?.enabled && <button type="button" className={button} onClick={() => setShowQr(v => !v)}>{showQr ? 'Hide QR' : 'Show QR'}</button>}
            <button type="button" className={button} disabled={busy || !phoneOk} onClick={newLink}>{link ? 'New code' : 'Create code'}</button>
            {link?.enabled && (
              <button type="button" className={button} disabled={busy}
                onClick={() => run(() => supabase.from('candidate_status_links').update({ enabled: false }).eq('candidate_id', candidate.id))}>Turn off</button>
            )}
          </div>
          {showQr && link?.enabled && (
            <div className="flex flex-col items-center gap-2">
              <img src={qrDataUrl(statusUrl)} alt="QR code for the worker status page" className="w-48 h-48 rounded-lg bg-white" />
              <button type="button" className={button}
                onClick={() => downloadQrCard({
                  url: statusUrl, caption: candidate.full_name,
                  filename: `status-qr-${String(candidate.full_name || 'worker').replace(/[^\p{L}\p{M}\p{N}]+/gu, '_')}.png`,
                }).catch(err => setError(err.message))}>Download QR</button>
            </div>
          )}
        </section>
      )}

      <section className={box}>
        <label className="text-slate-200 text-sm font-bold flex flex-col gap-2">Arrived abroad on
          <input type="date" className={input} value={arrived} disabled={busy}
            onChange={e => {
              const value = e.target.value
              setArrived(value)
              run(() => supabase.rpc('set_arrived_on', { p_candidate: candidate.id, p_date: value || null }))
            }} />
        </label>
        <p className="text-slate-500 text-xs">Follow-up calls are due 7, 30 and 90 days after this date.</p>
      </section>
    </div>
  )
}

CandidateExtras.propTypes = {
  candidate: PropTypes.shape({ id: PropTypes.string, full_name: PropTypes.string, phone: PropTypes.string, arrived_on: PropTypes.string }).isRequired,
  role: PropTypes.string,
}
