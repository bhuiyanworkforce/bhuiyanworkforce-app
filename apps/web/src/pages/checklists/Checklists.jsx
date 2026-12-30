import SearchSelect from '../../components/SearchSelect'
import { categoryOptions } from '../../lib/jobGroups'
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { PREFERRED_COUNTRIES } from '../../lib/constants'
import { visaProcess } from '../../lib/visaProcesses'
import { sameCountry } from '../../lib/checklist'

const EMPTY = { name: '', country: '', job_category_id: '', needed_by: '' }
const card = 'bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-2'
const input = 'w-full bg-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100'

// Steps an item can be tied to. "All countries" offers only the steps every process has.
function stepChoices(country) {
  if (country) return visaProcess(country).steps.filter(s => s.status !== 'draft')
  return [{ key: 'bmet', label: 'BMET Clearance' }, { key: 'departed', label: 'Departure' }]
}

export default function Checklists() {
  const { profile } = useAuth()
  const canEdit = ['owner', 'manager'].includes(profile?.role)
  const [items, setItems] = useState([])
  const [trades, setTrades] = useState([])
  const [country, setCountry] = useState('')
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const [i, t] = await Promise.all([
      supabase.from('checklist_items').select('*').eq('active', true).order('sort_order').order('name'),
      supabase.from('job_categories').select('*').order('sort_order'),
    ])
    if (i.error || t.error) { setError((i.error || t.error).message); return }
    setItems(i.data); setTrades(t.data)
  }, [])
  useEffect(() => { load() }, [load])

  async function add(e) {
    e.preventDefault()
    if (!form.name.trim()) { setError('Item name is required'); return }
    const { error: err } = await supabase.from('checklist_items').insert({
      name: form.name.trim(), country: country || null,
      job_category_id: form.job_category_id || null, needed_by: form.needed_by || null,
    })
    if (err) { setError(err.code === '23505' ? 'That item is already on this list.' : err.message); return }
    setForm(EMPTY); setError(''); load()
  }

  // Items are switched off, not deleted, so what was recorded for workers is kept.
  async function remove(item) {
    const where = item.country || 'all countries'
    if (!window.confirm(`Remove "${item.name}" from ${where}?`)) return
    const { data, error: err } = await supabase.from('checklist_items').update({ active: false }).eq('id', item.id).select('id')
    if (err || !data?.length) setError(err?.message || 'Not removed. You do not have permission.')
    load()
  }

  // A country's list is the shared items plus its own.
  const shown = items.filter(i => !i.country || (country && sameCountry(i.country, country)))
  const tradeName = id => trades.find(t => t.id === id)?.name
  const stepLabel = item => stepChoices(item.country).find(s => s.key === item.needed_by)?.label

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold text-slate-100">Checklists</h1>
      <label className="text-xs text-slate-500">Country
        <select value={country} onChange={e => { setCountry(e.target.value); setForm(EMPTY) }} className={input}>
          <option value="">All countries</option>
          {PREFERRED_COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
      <div className={card}>
        {shown.length === 0 && <p className="text-slate-500 text-sm">No items yet</p>}
        {shown.map(item => (
          <div key={item.id} className="flex justify-between gap-2 border-t border-slate-800 pt-2 first:border-0 first:pt-0">
            <div>
              <p className="text-sm font-semibold text-slate-200">{item.name}</p>
              <p className="text-xs text-slate-500">
                {[item.country || 'All countries', tradeName(item.job_category_id) || 'All trades',
                  stepLabel(item) && `needed by ${stepLabel(item)}`].filter(Boolean).join(' · ')}
              </p>
            </div>
            {canEdit && <button type="button" onClick={() => remove(item)} className="text-red-400 text-xs">Remove</button>}
          </div>
        ))}
      </div>
      {canEdit && (
        <form onSubmit={add} className={card}>
          <p className="text-xs font-bold text-slate-400 uppercase">Add to {country || 'all countries'}</p>
          <input aria-label="Item name" placeholder="Item name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className={input} />
          <SearchSelect label="Trade" placeholder="All trades" value={form.job_category_id}
            onChange={v => setForm(f => ({ ...f, job_category_id: v }))} groups={categoryOptions(trades)} />
          <select aria-label="Needed by step" value={form.needed_by} onChange={e => setForm(f => ({ ...f, needed_by: e.target.value }))} className={input}>
            <option value="">Needed from the start</option>
            {stepChoices(country).map(s => <option key={s.key} value={s.key}>Needed by {s.label}</option>)}
          </select>
          <button type="submit" className="bg-emerald-600 text-white rounded-xl py-2.5 text-sm font-bold">Add item</button>
        </form>
      )}
    </div>
  )
}
