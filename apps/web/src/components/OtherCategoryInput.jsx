import PropTypes from 'prop-types'

export default function OtherCategoryInput({ id, value, onChange }) {
  return (
    <div>
      <label htmlFor={id} className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
        Exact job category
      </label>
      <input id={id} value={value} onChange={e => onChange(e.target.value)} maxLength={120}
        placeholder="e.g. Tile Fitter" autoComplete="off"
        className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500" />
    </div>
  )
}

OtherCategoryInput.propTypes = {
  id: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
}
