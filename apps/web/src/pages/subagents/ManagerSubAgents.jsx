import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import Paged from '../../components/Paged'

const field = 'w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm text-slate-100'
const blank = { id: null, full_name: '', phone: '', email: '', company: '' }
const labels = { full_name: 'Name', phone: 'Phone', email: 'Email', company: 'Company' }

// Contact details only: commission and balance never reach the manager.
export default function ManagerSubAgents() {
  const [rows, setRows] = useState([])
  const [form, setForm] = useState(blank)
  const [error, setError] = useState('')

  async function load() {
    const { data, error: e } = await supabase.rpc('manager_sub_agents')
    if (e) setError(e.message)
    else setRows(data || [])
  }
  useEffect(() => { load() }, [])

  async function save(event) {
    event.preventDefault()
    const { error: e } = await supabase.rpc('manager_save_sub_agent', {
      p_id: form.id, p_name: form.full_name, p_phone: form.phone, p_email: form.email, p_company: form.company,
    })
    setError(e?.message || '')
    if (!e) { setForm(blank); load() }
  }

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-extrabold text-slate-100">Sub agents</h1>
      <form onSubmit={save} className="flex flex-col gap-2">
        {Object.keys(labels).map(k => (
          <input key={k} className={field} required={k === 'full_name'} aria-label={labels[k]} placeholder={labels[k]}
            value={form[k] ?? ''} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} />
        ))}
        <button className="bg-indigo-500 text-white font-bold py-3 rounded-xl">{form.id ? 'Save changes' : 'Add sub agent'}</button>
        {form.id && <button type="button" className="text-slate-400 text-sm" onClick={() => setForm(blank)}>Cancel</button>}
      </form>
      {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
      <Paged items={rows}>{page => (
        <ul className="divide-y divide-slate-800">
          {page.map(a => (
            <li key={a.id}>
              <button className="w-full text-left py-3" onClick={() => setForm(a)}>
                <span className="block text-slate-100 text-sm font-bold">{a.full_name}</span>
                <span className="block text-slate-500 text-xs">{a.phone}</span>
              </button>
            </li>
          ))}
        </ul>
      )}</Paged>
    </div>
  )
}
