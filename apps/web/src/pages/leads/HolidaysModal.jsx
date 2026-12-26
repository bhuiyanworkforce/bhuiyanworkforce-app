import PropTypes from 'prop-types'
import { useCallback, useEffect, useState } from 'react'
import { X, Trash2 } from 'lucide-react'

const inputClass = 'bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500'
const titleCase = s => String(s).replace(/\b\w/g, c => c.toUpperCase())

// Holidays the owner adds by hand (Islamic holidays and other moving dates). Fixed holidays are built in.
// No emails go to a country on these days; its emails move to later days within the hour.
export default function HolidaysModal({ onClose, callApi }) {
  const [rows, setRows] = useState([])
  const [countries, setCountries] = useState([])
  const [group, setGroup] = useState('@islamic')
  const [groupCountries, setGroupCountries] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [selected, setSelected] = useState([])
  const [query, setQuery] = useState('')
  const [name, setName] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')

  useEffect(() => {
    function handleKey(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  const load = useCallback(async () => {
    setError('')
    try {
      const r = await callApi('/holidays-list', {}, { retries: 2 })
      setRows(r.rows ?? [])
      setCountries(r.countries ?? [])
      setGroup(r.islamic_group ?? '@islamic')
      setGroupCountries(r.islamic_countries ?? [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [callApi])

  useEffect(() => { load() }, [load])

  async function handleAdd(e) {
    e.preventDefault()
    if (busy) return
    setError('')
    setMessage('')
    if (selected.length === 0) { setError('Pick at least one country'); return }
    if (!startDate) { setError('Pick the first day of the holiday'); return }
    setBusy(true)
    try {
      const r = await callApi('/holidays-add', { countries: selected, name, start_date: startDate, end_date: endDate || startDate })
      const days = r.days ?? r.added
      const places = r.countries ?? 1
      setMessage(`Added ${days} day${days === 1 ? '' : 's'} for ${places} selection${places === 1 ? '' : 's'}. Emails already scheduled on those days move to later days within the hour.`)
      setName(''); setStartDate(''); setEndDate(''); setSelected([]); setQuery('')
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleRemove(id) {
    if (busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await callApi('/holidays-remove', { id })
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const label = c => (c === group ? 'All Islamic countries' : titleCase(c))
  const toggle = c => setSelected(prev => (prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]))
  const matches = [group, ...countries].filter(c => label(c).toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center">
      <div role="dialog" aria-modal="true" aria-labelledby="holidays-title" className="bg-[#0D1626] border border-slate-800 rounded-t-2xl w-full max-w-lg max-h-[88vh] overflow-y-auto mb-16">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 sticky top-0 bg-[#0D1626]">
          <h2 id="holidays-title" className="text-slate-100 font-bold text-lg">Holidays</h2>
          <button type="button" onClick={onClose} aria-label="Close"><X size={20} className="text-slate-400" /></button>
        </div>

        <div className="p-5 pb-10 flex flex-col gap-4">
          <p className="text-slate-400 text-xs">
            Fixed national holidays are already built in. Add the ones that move each year (Eid, Hijri New Year, Chinese New Year and so on) once the date is confirmed. Weekends are skipped automatically.
          </p>
          {error && <p role="alert" className="text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">{error}</p>}
          {message && <p className="text-emerald-400 text-sm bg-emerald-500/10 px-4 py-2 rounded-xl">{message}</p>}

          <form onSubmit={handleAdd} className="flex flex-col gap-3">
            <fieldset className="flex flex-col gap-2">
              <legend className="text-xs text-slate-400 mb-1">Countries ({selected.length} selected)</legend>
              {selected.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {selected.map(c => (
                    <button type="button" key={c} onClick={() => toggle(c)} aria-label={`Remove ${label(c)}`} className="flex items-center gap-1 bg-indigo-500/15 text-indigo-300 rounded-full px-3 py-1.5 text-xs font-bold">
                      {label(c)} <X size={12} />
                    </button>
                  ))}
                </div>
              )}
              <input value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }} placeholder="Type to search" aria-label="Search countries" autoComplete="off" className={inputClass} />
              <div className="max-h-48 overflow-y-auto bg-slate-900 border border-slate-800 rounded-xl">
                {matches.map(c => (
                  <label key={c} className="flex items-center gap-3 px-3 py-2.5 text-sm text-slate-100 border-b border-slate-800">
                    <input type="checkbox" checked={selected.includes(c)} onChange={() => toggle(c)} />
                    {label(c)}
                  </label>
                ))}
                {matches.length === 0 && <p className="px-3 py-2.5 text-sm text-slate-500">No country found</p>}
              </div>
            </fieldset>
            {selected.includes(group) && groupCountries.length > 0 && (
              <p className="text-slate-500 text-xs">All Islamic countries means: {groupCountries.map(titleCase).join(', ')}.</p>
            )}
            <label className="flex flex-col gap-1 text-xs text-slate-400">
              Name (optional)
              <input value={name} onChange={e => setName(e.target.value)} maxLength={100} placeholder="Eid al-Fitr" className={inputClass} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-xs text-slate-400">
                First day
                <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className={inputClass} />
              </label>
              <label className="flex flex-col gap-1 text-xs text-slate-400">
                Last day (up to 14 days)
                <input type="date" value={endDate} min={startDate || undefined} onChange={e => setEndDate(e.target.value)} className={inputClass} />
              </label>
            </div>
            <button type="submit" disabled={busy} className="bg-gradient-to-r from-emerald-500 to-teal-600 text-white px-4 py-2.5 rounded-xl text-sm font-bold disabled:opacity-50">
              {busy ? 'Saving…' : 'Add holiday'}
            </button>
          </form>

          <div className="flex flex-col gap-2">
            <h3 className="text-slate-300 text-sm font-bold">Added dates</h3>
            {loading ? <p className="text-slate-500 text-sm">Loading…</p> : rows.length === 0 ? (
              <p className="text-slate-500 text-sm">Nothing added yet.</p>
            ) : rows.map(r => (
              <div key={r.id} className="flex items-center justify-between gap-3 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2">
                <div className="min-w-0">
                  <p className="text-slate-100 text-sm">{r.holiday_date} · {label(r.country)}</p>
                  {r.name && <p className="text-slate-500 text-xs truncate">{r.name}</p>}
                </div>
                <button type="button" onClick={() => handleRemove(r.id)} disabled={busy} aria-label={`Remove ${r.holiday_date} ${label(r.country)}`} className="p-2 text-slate-500 disabled:opacity-50">
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

HolidaysModal.propTypes = {
  onClose: PropTypes.func.isRequired,
  callApi: PropTypes.func.isRequired,
}
