import PropTypes from 'prop-types'
import { useState } from 'react'
import { COUNTRIES } from '../../lib/employerOptions'

// Own list instead of <datalist>, which did not open on Android.
export default function CountryPicker({ value, onChange, className }) {
  const [open, setOpen] = useState(false)
  // Show every country on opening; filter only once the person types.
  const [query, setQuery] = useState('')
  const matches = COUNTRIES.filter(c => c.toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <>
      <input value={value} placeholder="Type to search" autoComplete="off" className={className}
        onFocus={() => { setQuery(''); setOpen(true) }}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={e => { onChange(e.target.value); setQuery(e.target.value); setOpen(true) }} />
      {open && (
        <div className="max-h-48 overflow-y-auto bg-slate-900 border border-slate-700 rounded-xl mt-1">
          {matches.map(c => (
            <button type="button" key={c}
              onMouseDown={e => e.preventDefault()}
              onClick={e => { e.preventDefault(); onChange(c); setOpen(false) }}
              className="block w-full text-left px-3 py-2.5 text-sm text-slate-100 border-b border-slate-800">{c}</button>
          ))}
          {matches.length === 0 && <p className="px-3 py-2.5 text-sm text-slate-500">No country found</p>}
        </div>
      )}
    </>
  )
}
CountryPicker.propTypes = { value: PropTypes.string.isRequired, onChange: PropTypes.func.isRequired, className: PropTypes.string.isRequired }
