import PropTypes from 'prop-types'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { countryKey } from '../../lib/employerOptions'
import { visaProcess } from '../../lib/visaProcesses'

// "UAE" and "United Arab Emirates" share one process; countries without their own compare by name.
function sameCountry(a, b) {
  const clean = countryKey
  if (!clean(a) || !clean(b)) return false
  const process = visaProcess(a)
  return clean(a) === clean(b) || (process === visaProcess(b) && process !== visaProcess(''))
}

export default function EmployerSelect({ value, onChange, country, demand, onDemandChange }) {
  const [demands, setDemands] = useState([])
  const [options, setOptions] = useState([])
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    supabase.rpc('employer_demands').then(({ data, error: err }) => {
      if (err) setError('Could not load demand letters.')
      else setDemands(data || [])
    })
    supabase.rpc('employer_options').then(({ data, error: err }) => {
      if (err) setError('Could not load employers.')
      else { setOptions(data || []); setLoaded(true) }
    })
  }, [])
  const matching = options.filter(o => sameCountry(o.country, country))
  const mismatch = loaded && Boolean(value) && !matching.some(o => o.id === value)
  // Drop a chosen employer when the country changes.
  useEffect(() => { if (mismatch) onChange('') }, [mismatch, onChange])
  const chosen = options.find(o => o.id === value)
  const letters = demands.filter(d => d.employer_id === value)
  // Pick the only demand letter; drop one that belongs to another employer.
  useEffect(() => {
    if (!demands.length) return
    const own = demands.filter(d => d.employer_id === value)
    if (demand && !own.some(d => d.id === demand)) onDemandChange('')
    else if (!demand && own.length === 1) onDemandChange(own[0].id)
  }, [demands, value, demand, onDemandChange])
  return (
    <div className="flex flex-col gap-3">
    <label className="flex flex-col gap-1 text-xs text-slate-500 font-semibold">Employer
      <select value={value} onChange={e => onChange(e.target.value)} className="bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100">
        <option value="">— Not assigned —</option>
        {matching.map(o => <option key={o.id} value={o.id}>{o.company_name}{o.country ? ` (${o.country})` : ''}</option>)}
      </select>
      {!country && <span>Choose a country first.</span>}
      {country && loaded && matching.length === 0 && <span>No employers in {country} yet.</span>}
      {error && <span className="text-red-400">{error}</span>}
      {chosen && Number(chosen.needed) > 0 && Number(chosen.assigned) >= Number(chosen.needed) &&
        <span className="text-amber-400">Demand is already full: {chosen.assigned} of {chosen.needed} assigned.</span>}
    </label>
    {letters.length > 0 && (
      <label className="flex flex-col gap-1 text-xs text-slate-500 font-semibold">Demand letter
        <select value={demand} onChange={e => onDemandChange(e.target.value)} className="bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100">
          <option value="">— Choose the job —</option>
          {letters.map(d => <option key={d.id} value={d.id}>{d.job_title} ({d.workers_needed} needed)</option>)}
        </select>
      </label>
    )}
    </div>
  )
}

EmployerSelect.propTypes = { value: PropTypes.string.isRequired, onChange: PropTypes.func.isRequired, country: PropTypes.string.isRequired, demand: PropTypes.string.isRequired, onDemandChange: PropTypes.func.isRequired }
