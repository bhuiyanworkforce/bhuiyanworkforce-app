import PropTypes from 'prop-types'
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { visaStepLabel } from '../../lib/visaProcesses'

const EMPTY = { job_title: '', workers_needed: '', salary: '', contract_months: '', deadline: '' }
const FIELDS = [['job_title', 'Job title', 'text'], ['workers_needed', 'Workers needed', 'number'],
  ['salary', 'Salary', 'text'], ['contract_months', 'Contract (months)', 'number'], ['deadline', 'Deadline', 'date']]
const card = 'bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-2'

export default function EmployerDemand({ employerId }) {
  const [jobs, setJobs] = useState([])
  const [workers, setWorkers] = useState([])
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const [j, w] = await Promise.all([
      supabase.from('employer_jobs').select('*').eq('employer_id', employerId).order('created_at'),
      supabase.from('visa_applications').select('id,country,status,step_key,candidates(full_name)').eq('employer_id', employerId),
    ])
    if (j.error || w.error) { setError((j.error || w.error).message); return }
    setJobs(j.data); setWorkers(w.data)
  }, [employerId])
  useEffect(() => { load() }, [load])

  async function add() {
    if (!form.job_title.trim() || !(Number(form.workers_needed) > 0)) { setError('Job title and workers needed are required'); return }
    const { error: err } = await supabase.from('employer_jobs').insert({
      employer_id: employerId, job_title: form.job_title.trim(), workers_needed: Number(form.workers_needed),
      salary: form.salary || null, contract_months: Number(form.contract_months) || null, deadline: form.deadline || null,
    })
    if (err) { setError(err.message); return }
    setForm(EMPTY); setError(''); load()
  }

  async function remove(id) {
    if (!window.confirm('Delete this job demand?')) return
    const { error: err } = await supabase.from('employer_jobs').delete().eq('id', id)
    if (err) setError(err.message)
    load()
  }

  const needed = jobs.reduce((n, j) => n + j.workers_needed, 0)
  const assigned = workers.filter(w => w.status !== 'rejected').length

  return (
    <>
      {error && <p className="text-red-400 text-sm">{error}</p>}
      <div className={card}>
        <p className="text-xs font-bold text-slate-400 uppercase">Job demand · {assigned} of {needed} assigned</p>
        {jobs.map(j => (
          <div key={j.id} className="flex justify-between gap-2 text-sm text-slate-200">
            <span>{[j.job_title, `${j.workers_needed} needed`, j.salary, j.contract_months && `${j.contract_months} months`, j.deadline].filter(Boolean).join(' · ')}</span>
            <button type="button" onClick={() => remove(j.id)} className="text-red-400 text-xs">Delete</button>
          </div>
        ))}
        {FIELDS.map(([key, label, type]) => (
          <label key={key} className="text-xs text-slate-500">{label}
            <input type={type} value={form[key]} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
              className="w-full bg-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100" />
          </label>
        ))}
        <button type="button" onClick={add} className="bg-emerald-600 text-white rounded-xl py-2 text-sm font-bold">Add demand</button>
      </div>
      <div className={card}>
        <p className="text-xs font-bold text-slate-400 uppercase">Workers</p>
        {workers.length === 0 && <p className="text-slate-500 text-sm">No workers assigned yet</p>}
        {workers.map(w => (
          <div key={w.id} className="flex justify-between text-sm">
            <span className="text-slate-200">{w.candidates?.full_name}</span>
            <span className="text-slate-400">{visaStepLabel(w)}</span>
          </div>
        ))}
      </div>
    </>
  )
}

EmployerDemand.propTypes = { employerId: PropTypes.string.isRequired }
