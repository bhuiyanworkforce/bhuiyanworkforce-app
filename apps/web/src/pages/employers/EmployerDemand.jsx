import PropTypes from 'prop-types'
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { TERM_FIELDS } from '../../lib/demandTerms'
import { visaStepLabel } from '../../lib/visaProcesses'

const EMPTY = { job_title: '', workers_needed: '', salary: '', contract_months: '', deadline: '',
  ...Object.fromEntries(TERM_FIELDS.map(([key]) => [key, ''])) }
const FIELDS = [['job_title', 'Job title', 'text'], ['workers_needed', 'Workers needed', 'number'],
  ['salary', 'Salary', 'text'], ['contract_months', 'Contract (months)', 'number'], ['deadline', 'Deadline', 'date'],
  ...TERM_FIELDS.map(([key, label]) => [key, label, 'text'])]
const card = 'bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-2'

export default function EmployerDemand({ employerId }) {
  const [jobs, setJobs] = useState([])
  const [workers, setWorkers] = useState([])
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)

  const load = useCallback(async () => {
    const [j, w] = await Promise.all([
      supabase.from('employer_jobs').select('*').eq('employer_id', employerId).order('created_at'),
      supabase.from('visa_applications').select('id,country,status,step_key,candidates(full_name)').eq('employer_id', employerId),
    ])
    if (j.error || w.error) { setError((j.error || w.error).message); return }
    setJobs(j.data); setWorkers(w.data)
  }, [employerId])
  useEffect(() => { load() }, [load])

  const stop = () => { setEditing(null); setForm(EMPTY); setError('') }

  function edit(job) {
    setEditing(job.id)
    setForm(Object.fromEntries(Object.keys(EMPTY).map(key => [key, String(job[key] ?? job.terms?.[key] ?? '')])))
  }

  async function save() {
    if (!form.job_title.trim() || !(Number(form.workers_needed) > 0)) { setError('Job title and workers needed are required'); return }
    const row = {
      job_title: form.job_title.trim(), workers_needed: Number(form.workers_needed),
      salary: form.salary || null, contract_months: Number(form.contract_months) || null, deadline: form.deadline || null,
      terms: Object.fromEntries(TERM_FIELDS.map(([key]) => [key, form[key].trim()]).filter(([, v]) => v)),
    }
    // Ask for the row back: a blocked update returns no error and no row.
    const query = editing
      ? supabase.from('employer_jobs').update(row).eq('id', editing)
      : supabase.from('employer_jobs').insert({ ...row, employer_id: employerId })
    const { data, error: err } = await query.select('id')
    if (err || !data?.length) { setError(err?.message || 'Not saved. You do not have permission.'); return }
    stop(); load()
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
            <span className="flex gap-3 flex-none">
              <button type="button" onClick={() => edit(j)} className="text-indigo-400 text-xs">Edit</button>
              <button type="button" onClick={() => remove(j.id)} className="text-red-400 text-xs">Delete</button>
            </span>
          </div>
        ))}
        <p className="text-xs font-bold text-slate-400 pt-2">{editing ? 'Edit demand letter' : 'New demand letter'}</p>
        {FIELDS.map(([key, label, type]) => (
          <label key={key} className="text-xs text-slate-500">{label}
            <input type={type} value={form[key]} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
              className="w-full bg-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100" />
          </label>
        ))}
        <button type="button" onClick={save} className="bg-emerald-600 text-white rounded-xl py-2 text-sm font-bold">{editing ? 'Save changes' : 'Add demand'}</button>
        {editing && <button type="button" onClick={stop} className="text-slate-400 text-xs py-1">Cancel</button>}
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
