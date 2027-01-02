import PropTypes from 'prop-types'
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { X } from 'lucide-react'
import CountryPicker from '../../components/CountryPicker'
import EmployerSelect from './EmployerSelect'
import { visaProcess } from '../../lib/visaProcesses'
import { allRows } from '../../lib/fetchAll'


const VISA_TYPES = ['Work Permit','Visit Visa','Student Visa','Business Visa','Tourist Visa','Other']

export default function AddVisaModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ candidate_id:'', passport_id:'', visa_type:'Work Permit', country:'', deadline:'', notes:'', employer_id:'', employer_job_id:'' })
  const [candidates, setCandidates] = useState([])
  const [search, setSearch] = useState('')
  const [passports, setPassports] = useState([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (k,v) => setForm(p=>({...p,[k]:v}))
  const setDemand = useCallback(v => setForm(p=>({...p, employer_job_id:v})), [])

  useEffect(() => {
    // Candidates with a live application are left out; refused or withdrawn ones come back.
    Promise.all([
      allRows(() => supabase.from('candidates').select('id,full_name').is('archived_at', null).order('full_name')),
      allRows(() => supabase.from('visa_applications').select('candidate_id').neq('status', 'rejected')),
    ]).then(([c, v]) => {
      if (c.error || v.error) { setError('Could not load candidates.'); return }
      const applied = new Set(v.data.map(row => row.candidate_id))
      setCandidates(c.data.filter(row => !applied.has(row.id)))
    })
  }, [])

  useEffect(() => {
    if (!form.candidate_id) { setPassports([]); return }
    supabase.from('passports').select('id,passport_no').eq('candidate_id',form.candidate_id)
      .then(({data})=>{
        setPassports(data||[])
        // Also clears a passport left over from a previously selected candidate.
        setForm(p=>({...p, passport_id: data?.length === 1 ? data[0].id : ''}))
      })
  }, [form.candidate_id])

  // Fix: this never set created_by, unlike every other "create a record"
  // flow in the app. Left every visa application permanently unattributed
  // — no audit trail of who created it, and (once assistant permissions
  // are scoped to "your own records") it would have made every visa
  // application an assistant created immediately un-editable by them.
  const matches = candidates.filter(c => (c.full_name || '').toLowerCase().includes(search.trim().toLowerCase()))

  async function handleSave() {
    if (!form.candidate_id || !form.country) { setError('Candidate and country required'); return }
    setSaving(true)
    const { data: { session } } = await supabase.auth.getSession()
    const user = session?.user
    if (!user) {
      setError('Your session has expired. Please log in again.')
      setSaving(false)
      return
    }
    const { error: err } = await supabase.from('visa_applications').insert({
      candidate_id: form.candidate_id,
      passport_id: form.passport_id||null,
      visa_type: form.visa_type,
      country: form.country,
      deadline: form.deadline||null,
      notes: form.notes||null,
      status: 'draft',
      step_key: 'selected',
      employer_id: form.employer_id||null,
      employer_job_id: form.employer_job_id||null,
      created_by: user.id,
    })
    if (err) { setError(err.code === '23505' ? 'This worker already has an active employer.' : err.message); setSaving(false); return }
    onSaved()
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center">
      <div className="bg-[#0D1626] border border-slate-800 rounded-t-2xl w-full max-w-lg max-h-[82vh] overflow-y-auto mb-16">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 sticky top-0 bg-[#0D1626]">
          <h2 className="text-slate-100 font-bold text-lg">New Visa Application</h2>
          <button onClick={onClose}><X size={20} className="text-slate-400"/></button>
        </div>
        <div className="p-5 pb-10 flex flex-col gap-4">
          {error && <p className="text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">{error}</p>}
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Candidate *</span>
            <input type="search" value={search} placeholder="Search by name"
              onChange={e=>{ setSearch(e.target.value); set('candidate_id','') }}
              className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500" />
            {!form.candidate_id && (
              <div className="max-h-48 overflow-y-auto bg-slate-900 border border-slate-800 rounded-xl">
                {matches.map(c=>(
                  <button type="button" key={c.id} onClick={e=>{ e.preventDefault(); set('candidate_id',c.id); setSearch(c.full_name) }}
                    className="block w-full text-left px-3 py-2.5 text-sm text-slate-100 border-b border-slate-800">{c.full_name}</button>
                ))}
                {matches.length===0 && <p className="px-3 py-2.5 text-sm text-slate-500">No candidates found</p>}
              </div>
            )}
            {form.candidate_id && <span className="text-xs text-emerald-400">Selected</span>}
          </label>
          {passports.length > 0 && (
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">Passport</span>
              <select value={form.passport_id} onChange={e=>set('passport_id',e.target.value)} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500">
                <option value="">— Select Passport —</option>
                {passports.map(p=><option key={p.id} value={p.id}>{p.passport_no}</option>)}
              </select>
            </label>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">Visa Type</span>
              <select value={form.visa_type} onChange={e=>set('visa_type',e.target.value)} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500">
                {VISA_TYPES.map(t=><option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">Country *</span>
              <CountryPicker value={form.country} onChange={v=>set('country',v)} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100" />
            </div>
          </div>
          <EmployerSelect country={form.country} value={form.employer_id} onChange={v=>set('employer_id',v)} demand={form.employer_job_id} onDemandChange={setDemand} />
          {form.country && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-slate-400">
              <p className="font-semibold text-slate-300 mb-1">{visaProcess(form.country).name} process</p>
              <p>{visaProcess(form.country).steps.map(s=>s.label).join(' → ')}</p>
            </div>
          )}
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Target date</span>
            <input type="date" value={form.deadline} onChange={e=>set('deadline',e.target.value)} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500"/>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Notes</span>
            <textarea value={form.notes} onChange={e=>set('notes',e.target.value)} rows={2} placeholder="Optional" className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500 resize-none"/>
          </label>
          <button onClick={handleSave} disabled={saving} className="w-full bg-gradient-to-r from-amber-500 to-orange-600 text-white py-3 rounded-xl font-bold text-sm mt-1 disabled:opacity-50">
            {saving ? 'Saving…' : 'Create Application'}
          </button>
        </div>
      </div>
    </div>
  )
}

AddVisaModal.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSaved: PropTypes.func.isRequired,
}
