import PropTypes from 'prop-types'
import { useAuth } from '../hooks/useAuth'

export default function ReceiptField({ onChange }) {
  const { profile } = useAuth()
  const required = profile?.role !== 'owner'
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-slate-500 font-semibold">{required ? 'Receipt photo or PDF *' : 'Receipt (optional)'}</span>
      <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e => onChange(e.target.files?.[0] || null)}
        className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-300 w-full min-w-0" />
    </label>
  )
}

ReceiptField.propTypes = { onChange: PropTypes.func.isRequired }
