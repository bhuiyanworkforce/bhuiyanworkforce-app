import PropTypes from 'prop-types'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { ANY_COUNTRY, AVAILABILITY_OPTIONS, EXPERIENCE_OPTIONS } from '../../lib/constants'
import { COUNTRIES, countryKey, listCountry } from '../../lib/employerOptions'

const inputClass = 'w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500'
const day = (v) => (v ? new Date(v).toLocaleDateString() : null)

// Work details, availability and (owner/manager only) passport number.
export default function CandidateRegistration({ candidate, role, viewOnly, onChange }) {
  const canSeePassport = role === 'owner' || role === 'manager'
  const [passportNo, setPassportNo] = useState('')
  const [passportLoaded, setPassportLoaded] = useState(false)
  const [form, setForm] = useState(null) // non-null while editing
  const [countrySearch, setCountrySearch] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!canSeePassport) return
    let cancelled = false
    supabase.from('candidate_private').select('passport_no').eq('candidate_id', candidate.id).maybeSingle()
      .then(({ data, error: err }) => {
        if (cancelled) return
        if (err) { setError('Could not load the passport number.'); return }
        setPassportNo(data?.passport_no || '')
        setPassportLoaded(true)
      })
    return () => { cancelled = true }
  }, [candidate.id, canSeePassport])

  // .select() so a permission block (zero rows, no error) is reported instead of looking saved.
  async function save(patch) {
    setSaving(true)
    setError('')
    const { data, error: err } = await supabase.from('candidates').update(patch).eq('id', candidate.id).select('id')
    setSaving(false)
    if (err || !data?.length) {
      setError(err?.message || 'Not saved. Your account may not have permission to change this candidate.')
      return false
    }
    onChange(patch)
    return true
  }

  function startEdit() {
    setForm({
      specific_role: candidate.specific_role || '',
      experience: candidate.experience || '',
      preferred_countries: (candidate.preferred_countries || []).map(listCountry),
      passport_expiry: candidate.passport_expiry || '',
      passport_no: passportNo,
    })
  }

  async function saveDetails() {
    const ok = await save({
      specific_role: form.specific_role.trim() || null,
      experience: form.experience || null,
      preferred_countries: form.preferred_countries,
      passport_expiry: form.passport_expiry || null,
    })
    if (!ok) return
    if (canSeePassport && passportLoaded && form.passport_no !== passportNo) {
      const value = form.passport_no.replace(/\s+/g, '').toUpperCase()
      const { error: err } = await supabase.from('candidate_private')
        .upsert({ candidate_id: candidate.id, passport_no: value || null, updated_at: new Date().toISOString() })
      if (err) { setError(err.message); return }
      setPassportNo(value)
    }
    setForm(null)
  }

  const toggleCountry = (c) => setForm(f => ({
    ...f,
    preferred_countries: f.preferred_countries.includes(c)
      ? f.preferred_countries.filter(x => x !== c)
      : [...f.preferred_countries, c],
  }))

  const rows = [
    ['Trade', candidate.trade_category],
    ['Role', candidate.specific_role],
    ['Experience', candidate.experience],
    ['Countries', candidate.preferred_countries?.join(', ')],
    ...(canSeePassport ? [['Passport no.', passportNo]] : []),
    ['Passport expiry', day(candidate.passport_expiry)],
    ['Available from', day(candidate.available_from)],
    ['Email', candidate.email],
    ['Education', candidate.education],
    ['Languages', candidate.languages],
    ['Medical', candidate.medical_certificate],
    ['Trade test', candidate.trade_test],
    ['BMET card', candidate.bmet_card],
    ['Their note', candidate.registration_note],
    ['Tagged link', [candidate.utm_source, candidate.utm_medium, candidate.utm_campaign].filter(Boolean).join(' / ')],
    ['Heard from', candidate.heard_from],
    ['Registered', candidate.source === 'website' ? `Website, ${day(candidate.consent_at)}` : null],
  ].filter(([, v]) => v)

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-3">
      {candidate.needs_review && (
        <div className="bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs rounded-xl px-3 py-2 flex items-center justify-between gap-3">
          <span>{candidate.review_note || 'Needs review'}</span>
          {!viewOnly && (
            <button type="button" disabled={saving} onClick={() => save({ needs_review: false })} className="font-bold whitespace-nowrap">
              Mark reviewed
            </button>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <label htmlFor="cand-availability" className="text-xs font-bold text-slate-400 uppercase tracking-wider">Availability</label>
        <select id="cand-availability" className={inputClass} disabled={viewOnly || saving}
          value={candidate.availability || ''}
          onChange={e => save({ availability: e.target.value || null, last_confirmed_at: e.target.value ? new Date().toISOString() : null })}>
          <option value="">Not confirmed</option>
          {AVAILABILITY_OPTIONS.map(a => <option key={a.key} value={a.key}>{a.label}</option>)}
        </select>
        <div className="flex items-center justify-between gap-3">
          <p className="text-slate-500 text-xs">Last confirmed: {day(candidate.last_confirmed_at) || 'never'}</p>
          {!viewOnly && (
            <button type="button" disabled={saving}
              onClick={() => save({ availability: candidate.availability || 'available', last_confirmed_at: new Date().toISOString() })}
              className="text-xs font-bold text-emerald-400 disabled:opacity-50">
              Confirmed today
            </button>
          )}
        </div>
      </div>

      {error && <p role="alert" className="text-red-400 text-xs bg-red-500/10 px-3 py-2 rounded-xl">{error}</p>}

      {form ? (
        <div className="flex flex-col gap-3">
          <input aria-label="Specific role" placeholder="Specific role" className={inputClass} value={form.specific_role}
            onChange={e => setForm(f => ({ ...f, specific_role: e.target.value }))} />
          <select aria-label="Experience" className={inputClass} value={form.experience}
            onChange={e => setForm(f => ({ ...f, experience: e.target.value }))}>
            <option value="">Experience not given</option>
            {EXPERIENCE_OPTIONS.map(x => <option key={x} value={x}>{x}</option>)}
          </select>
          <fieldset>
            <legend className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Preferred countries</legend>
            <input type="search" aria-label="Search countries" placeholder="Search countries…" className={`${inputClass} mb-2`}
              value={countrySearch} onChange={e => setCountrySearch(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }} />
            {form.preferred_countries.length > 0 && <p className="text-xs text-indigo-300 mb-2">Selected: {form.preferred_countries.join(', ')}</p>}
            <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto">
              {[ANY_COUNTRY, ...COUNTRIES].filter(c => `${c} ${countryKey(c)}`.toLowerCase().includes(countryKey(countrySearch))).map(c => (
                <label key={c} className="flex items-center gap-2 text-xs text-slate-300">
                  <input type="checkbox" checked={form.preferred_countries.includes(c)} onChange={() => toggleCountry(c)} /> {c}
                </label>
              ))}
            </div>
          </fieldset>
          {canSeePassport && (
            <input aria-label="Passport number" placeholder="Passport number" className={inputClass} disabled={!passportLoaded}
              value={form.passport_no} onChange={e => setForm(f => ({ ...f, passport_no: e.target.value }))} />
          )}
          <label className="text-xs text-slate-400">Passport expiry
            <input type="date" className={`${inputClass} mt-1`} value={form.passport_expiry}
              onChange={e => setForm(f => ({ ...f, passport_expiry: e.target.value }))} />
          </label>
          <div className="flex gap-2">
            <button type="button" onClick={saveDetails} disabled={saving} className="bg-indigo-500 text-white text-xs font-bold px-4 py-2 rounded-xl disabled:opacity-50">
              {saving ? 'Saving...' : 'Save'}
            </button>
            <button type="button" onClick={() => setForm(null)} className="text-xs text-slate-500 px-3">Cancel</button>
          </div>
        </div>
      ) : (
        <>
          {rows.length > 0 && (
            <dl className="flex flex-col gap-1">
              {rows.map(([label, value]) => (
                <div key={label} className="flex gap-3 text-xs">
                  <dt className="w-28 flex-none text-slate-500">{label}</dt>
                  <dd className="text-slate-300 break-words min-w-0">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {!viewOnly && (
            <button type="button" onClick={startEdit} className="self-start text-xs font-bold text-indigo-400">Edit work details</button>
          )}
        </>
      )}
    </div>
  )
}

CandidateRegistration.propTypes = {
  candidate: PropTypes.object.isRequired,
  role: PropTypes.string,
  viewOnly: PropTypes.bool,
  onChange: PropTypes.func.isRequired,
}
