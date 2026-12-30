import Paged from '../../components/Paged'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { fetchAll } from '../../lib/fetchAll'
import { whatsappUrl } from '../../lib/utils'
import { useAuth } from '../../context/AuthContext'
import { ListSkeleton } from '../../components/Skeleton'

const DAYS = [7, 30, 90]
const EMPTY = { outcome: 'ok', salary: 'not_due', contract_same: 'yes', has_passport: 'yes', note: '' }
const input = 'w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-100'
const since = date => Math.floor((Date.now() - new Date(`${date}T00:00:00`).getTime()) / 86400000)

// The latest checkpoint reached and not yet answered. Earlier missed ones are covered by that call.
function dueList(people, calls) {
  return people.filter(p => !p.archived_at).map(p => {
    const age = since(p.arrived_on)
    const day = [...DAYS].reverse().find(d => age >= d)
    const mine = calls.filter(c => c.candidate_id === p.id)
    if (!day || mine.some(c => c.day >= day && c.outcome !== 'no_answer')) return null
    return { ...p, day, age, tries: mine.filter(c => c.day === day).length }
  }).filter(Boolean).sort((a, b) => b.age - a.age)
}

const problemText = c => [
  c.salary === 'no' && 'salary not paid', c.contract_same === 'no' && 'job or contract differs',
  c.has_passport === 'no' && 'does not have passport', c.note,
].filter(Boolean).join(' · ')

export default function FollowUps() {
  const { profile } = useAuth()
  const canResolve = ['owner', 'manager'].includes(profile?.role)
  const [people, setPeople] = useState([])
  const [calls, setCalls] = useState([])
  const [open, setOpen] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    try {
      const [p, c] = await Promise.all([
        fetchAll((from, to) => supabase.from('candidates').select('id, full_name, phone, arrived_on, archived_at')
          .not('arrived_on', 'is', null).order('id').range(from, to)),
        fetchAll((from, to) => supabase.from('arrival_followups').select('*').order('id').range(from, to)),
      ])
      setPeople(p)
      setCalls(c)
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [])

  const due = dueList(people, calls)
  const problems = calls.filter(c => c.outcome === 'problem' && !c.resolved_at)
  const nameOf = id => people.find(p => p.id === id)?.full_name || 'Worker'

  async function save(person) {
    const answered = form.outcome !== 'no_answer'
    const bad = answered && (form.salary === 'no' || form.contract_same === 'no' || form.has_passport === 'no')
    if (answered && (bad || form.outcome === 'problem') && !form.note.trim()) { setError('Write what the worker said.'); return }
    setBusy(true)
    const { error: err } = await supabase.from('arrival_followups').insert({
      candidate_id: person.id, day: person.day, note: form.note.trim() || null,
      outcome: bad ? 'problem' : form.outcome,
      ...(answered ? { salary: form.salary, contract_same: form.contract_same, has_passport: form.has_passport } : {}),
    })
    setBusy(false)
    if (err) { setError(err.message); return }
    setOpen(null)
    load()
  }

  async function resolve(id) {
    if (!window.confirm('Is this problem solved?')) return
    const { error: err } = await supabase.from('arrival_followups').update({ resolved_at: new Date().toISOString() }).eq('id', id)
    if (err) setError(err.message)
    else load()
  }

  const select = (key, label, options) => (
    <label className="text-xs text-slate-500 flex flex-col gap-1">{label}
      <select className={input} value={form[key]} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}>
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  )

  return (
    <Paged items={problems}>{pageRows => (
<div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-100">Follow-ups</h1>
        <p className="text-slate-500 text-sm">Calls at day 7, 30 and 90 after arrival</p>
      </div>
      {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
      {loading && <ListSkeleton rows={4} hasSearch={false} hasTabs={false} />}

      {problems.length > 0 && (
        <section className="bg-red-500/10 border border-red-500/30 rounded-2xl p-4 flex flex-col gap-3">
          <h2 className="text-red-400 text-sm font-bold">Open problems ({problems.length})</h2>
          {pageRows.map(c => (
            <div key={c.id} className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-slate-200 text-sm font-semibold">{nameOf(c.candidate_id)}</p>
                <p className="text-slate-400 text-xs">{problemText(c)}</p>
              </div>
              {canResolve && <button type="button" onClick={() => resolve(c.id)} className="flex-none text-xs font-semibold text-emerald-400">Solved</button>}
            </div>
          ))}
        </section>
      )}

      {!loading && (
        <Paged items={due}>{pageRows => (
<ul className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          {!due.length && <li className="text-center text-slate-600 py-10 text-sm">No calls due</li>}
          {pageRows.map(p => (
            <li key={p.id} className="border-b border-slate-800 last:border-0 px-4 py-3 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-slate-200 text-sm font-semibold truncate">{p.full_name}</p>
                  <p className="text-slate-500 text-xs">Day {p.day} call · arrived {p.age} days ago{p.tries ? ` · ${p.tries} unanswered` : ''}</p>
                  {p.phone && (whatsappUrl(p.phone)
                    ? <a href={whatsappUrl(p.phone)} target="_blank" rel="noopener noreferrer" className="text-emerald-400 text-xs underline">{p.phone} (WhatsApp)</a>
                    : <p className="text-slate-500 text-xs">{p.phone}</p>)}
                </div>
                <button type="button" onClick={() => { setOpen(open === p.id ? null : p.id); setForm(EMPTY); setError('') }}
                  className="flex-none text-xs font-semibold px-3 py-2 rounded-xl bg-slate-800 text-slate-200">Record</button>
              </div>
              {open === p.id && (
                <div className="flex flex-col gap-2">
                  {select('outcome', 'Result', [['ok', 'Spoke, all fine'], ['problem', 'Spoke, there is a problem'], ['no_answer', 'No answer']])}
                  {form.outcome !== 'no_answer' && (
                    <>
                      {select('salary', 'Salary paid on time?', [['not_due', 'Not due yet'], ['yes', 'Yes'], ['no', 'No']])}
                      {select('contract_same', 'Job and pay as agreed?', [['yes', 'Yes'], ['no', 'No']])}
                      {select('has_passport', 'Worker has own passport?', [['yes', 'Yes'], ['no', 'No']])}
                    </>
                  )}
                  <textarea className={input} rows={2} aria-label="Note" placeholder="What did they say?" value={form.note} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} />
                  <button type="button" disabled={busy} onClick={() => save(p)} className="text-sm font-semibold rounded-xl bg-indigo-600 text-white py-2 disabled:opacity-50">Save</button>
                </div>
              )}
            </li>
          ))}
        </ul>
)}</Paged>
      )}
    </div>
)}</Paged>
  )
}
