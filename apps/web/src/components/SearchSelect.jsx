import { useState } from 'react'
import PropTypes from 'prop-types'
import { ChevronDown } from 'lucide-react'

export default function SearchSelect({ id, label, value, onChange, groups, placeholder, className, disabled }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  // Ignore accents, so "cote" finds "Côte d’Ivoire".
  const plain = v => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const term = plain(q.trim())
  const shown = groups.map(g => ({ ...g, options: g.options.filter(o => plain(`${g.label} ${o.label} ${o.keywords || ''}`).includes(term)) })).filter(g => g.options.length)
  const current = groups.flatMap(g => g.options).find(o => o.value === value)
  const box = 'w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100 text-left focus:outline-none focus:border-indigo-500'
  const size = className || box
  const pick = v => { onChange(v); setOpen(false); setQ('') }
  return (
    <div>
      <button type="button" id={id} aria-label={label} aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)} className={`${size} flex items-center justify-between gap-2 text-left disabled:opacity-50`}>
        <span className="truncate">{current?.label || placeholder}</span>
        <ChevronDown size={14} aria-hidden="true" className="flex-none" />
      </button>
      {open && (
        <div className="mt-1 bg-slate-900 border border-slate-700 rounded-xl p-2">
          <input type="search" aria-label="Search" placeholder="Search…" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }} className={box} />
          <div className="max-h-60 overflow-y-auto">
            <button type="button" onClick={() => pick('')} className="w-full text-left px-2 py-2 text-sm text-slate-400">{placeholder}</button>
            {shown.map(g => (
              <div key={g.label}>
                {g.label && <p className="px-2 pt-2 text-[10px] font-bold uppercase text-slate-500">{g.label}</p>}
                {g.options.map(o => (
                  <button type="button" key={o.value} onClick={() => pick(o.value)} className={`w-full text-left px-2 py-2 text-sm ${o.value === value ? 'text-indigo-300 font-bold' : 'text-slate-200'}`}>{o.label}</button>
                ))}
              </div>
            ))}
            {shown.length === 0 && <p className="px-2 py-2 text-sm text-slate-500">No match found</p>}
          </div>
        </div>
      )}
    </div>
  )
}

SearchSelect.propTypes = {
  id: PropTypes.string, label: PropTypes.string, value: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired, groups: PropTypes.array.isRequired, placeholder: PropTypes.string.isRequired,
  className: PropTypes.string, disabled: PropTypes.bool,
}
