import PropTypes from 'prop-types'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

export default function EmployerSelect({ value, onChange }) {
  const [options, setOptions] = useState([])
  const [error, setError] = useState('')
  useEffect(() => {
    supabase.rpc('employer_options').then(({ data, error: err }) => {
      if (err) setError('Could not load employers.')
      else setOptions(data || [])
    })
  }, [])
  const chosen = options.find(o => o.id === value)
  return (
    <label className="flex flex-col gap-1 text-xs text-slate-500 font-semibold">Employer
      <select value={value} onChange={e => onChange(e.target.value)} className="bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100">
        <option value="">— Not assigned —</option>
        {options.map(o => <option key={o.id} value={o.id}>{o.company_name}{o.country ? ` (${o.country})` : ''}</option>)}
      </select>
      {error && <span className="text-red-400">{error}</span>}
      {chosen && Number(chosen.needed) > 0 && Number(chosen.assigned) >= Number(chosen.needed) &&
        <span className="text-amber-400">Demand is already full: {chosen.assigned} of {chosen.needed} assigned.</span>}
    </label>
  )
}

EmployerSelect.propTypes = { value: PropTypes.string.isRequired, onChange: PropTypes.func.isRequired }
