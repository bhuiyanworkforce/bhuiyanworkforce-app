import PropTypes from 'prop-types'
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../hooks/useAuth'
import { agentScore, taka, todayInDhaka } from '../../lib/agentStats'
import { downloadVoucherPdf, voucherFromExpense } from '../../lib/voucherPdf'

const box = 'bg-slate-900 border border-slate-800 rounded-2xl p-4'
const title = 'text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2'
const input = 'w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500'
const button = 'bg-indigo-500 text-white font-bold px-4 py-2.5 rounded-xl text-sm disabled:opacity-50'

const emptyEntry = { employer_id: '', rate_per_worker: '', workers: '', due_date: '' }

// The expense row carries no agent name, so it is added here for the PDF only.
async function printVoucher(payoutId, agentName, paidBy) {
  try {
    const { data, error } = await supabase.from('expenses').select('*')
      .eq('source_type', 'agent_payout').eq('source_id', payoutId).maybeSingle()
    if (error || !data) throw new Error(error?.message || 'No voucher found for this payment yet.')
    await downloadVoucherPdf(voucherFromExpense({ ...data, payee_name: agentName }, paidBy))
  } catch (err) {
    alert(err.message || 'Could not create the voucher')
  }
}

export default function AgentMoney({ agent }) {
  const { profile } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [entry, setEntry] = useState(emptyEntry)
  const [pay, setPay] = useState({ id: '', amount: '', method: 'cash' })
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const employers = await supabase.from('employers').select('id, company_name, country').eq('agent_id', agent.id).order('company_name')
    const ids = (employers.data || []).map(e => e.id)
    const [jobs, visas, commissions] = await Promise.all([
      supabase.from('employer_jobs').select('employer_id, workers_needed').in('employer_id', ids),
      supabase.from('visa_applications').select('employer_id, status, step_key').in('employer_id', ids),
      supabase.from('agent_commissions').select('*, employers(company_name), agent_payouts(*)')
        .eq('agent_id', agent.id).order('due_date'),
    ])
    if (employers.error || jobs.error || visas.error || commissions.error) {
      setError('Could not load this agent\'s figures. Close and try again.')
      return
    }
    setData({ employers: employers.data || [], jobs: jobs.data || [], visas: visas.data || [], commissions: commissions.data || [] })
  }, [agent.id])

  useEffect(() => { load() }, [load])

  async function run(action) {
    setSaving(true)
    setError('')
    const { error: err } = await action
    setSaving(false)
    if (err) { setError(err.message); return false }
    await load()
    return true
  }

  async function addCommission() {
    const rate = Number(entry.rate_per_worker)
    const workers = Number(entry.workers)
    if (!entry.employer_id || !(rate > 0) || !(Number.isInteger(workers) && workers > 0) || !entry.due_date) {
      setError('Choose the employer, rate, number of workers and due date.')
      return
    }
    // agent_id is filled by the database from the employer.
    if (await run(supabase.from('agent_commissions').insert({
      employer_id: entry.employer_id, agent_id: agent.id,
      rate_per_worker: rate, workers, due_date: entry.due_date,
    }))) setEntry(emptyEntry)
  }

  async function addPayout() {
    const amount = Number(pay.amount)
    if (!(amount > 0)) { setError('Enter the amount paid.'); return }
    if (!window.confirm(`Record ${taka(amount)} paid to ${agent.name}? A recorded payment cannot be edited.`)) return
    if (await run(supabase.from('agent_payouts').insert({
      commission_id: pay.id, amount, payment_method: pay.method,
    }))) setPay({ id: '', amount: '', method: 'cash' })
  }

  if (!data) return <div className={box}><p className={error ? 'text-red-400 text-sm' : 'text-slate-500 text-sm'}>{error || 'Loading…'}</p></div>

  const today = todayInDhaka()
  const score = agentScore(data.jobs, data.visas, data.commissions, today)

  return (
    <>
      <div className={box}>
        <p className={title}>Scorecard</p>
        <div className="grid grid-cols-3 gap-3">
          {[
            ['Demanded', score.demanded], ['Deployed', score.deployed], ['Rejected', score.rejected],
            ['Commission', taka(score.total)], ['Unpaid', taka(score.unpaid)], ['Overdue', taka(score.overdue)],
          ].map(([label, value]) => (
            <div key={label}>
              <p className="text-slate-500 text-[11px]">{label}</p>
              <p className={`text-sm font-bold ${label === 'Overdue' && score.overdue > 0 ? 'text-red-400' : 'text-slate-200'}`}>{value}</p>
            </div>
          ))}
        </div>
      </div>

      <div className={box}>
        <p className={title}>Employers brought ({data.employers.length})</p>
        {data.employers.length === 0 && <p className="text-slate-500 text-sm">None linked yet. Link them from the Employers page.</p>}
        {data.employers.map(e => (
          <p key={e.id} className="text-slate-300 text-sm">• {[e.company_name, e.country].filter(Boolean).join(' · ')}</p>
        ))}
      </div>

      <div className={`${box} flex flex-col gap-3`}>
        <p className={title}>Commission</p>
        {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}

        {data.commissions.map(c => {
          const paid = c.agent_payouts.reduce((s, p) => s + Number(p.amount), 0)
          const left = Number(c.amount) - paid
          const late = left > 0 && c.due_date < today
          return (
            <div key={c.id} className="border border-slate-800 rounded-xl p-3 flex flex-col gap-2">
              <p className="text-slate-200 text-sm font-semibold">{c.employers?.company_name}</p>
              <p className="text-slate-500 text-xs">{c.workers} workers × {taka(c.rate_per_worker)} = {taka(c.amount)}</p>
              <p className={`text-xs ${late ? 'text-red-400 font-bold' : 'text-slate-500'}`}>
                Due {c.due_date} · {left > 0 ? `${taka(left)} unpaid${late ? ' (overdue)' : ''}` : 'Paid'}
              </p>
              {c.agent_payouts.map(p => (
                <div key={p.id} className="flex items-center justify-between">
                  <span className="text-emerald-400 text-xs">{taka(p.amount)} · {p.payment_method} · {p.paid_at.slice(0, 10)}</span>
                  <button type="button" onClick={() => printVoucher(p.id, agent.name, profile?.full_name || '')}
                    className="text-[11px] font-bold text-indigo-400 bg-indigo-500/10 px-2.5 py-1.5 rounded-lg">Voucher</button>
                </div>
              ))}
              {pay.id === c.id ? (
                <div className="flex flex-col gap-2">
                  <input type="number" min="0" aria-label="Amount paid" placeholder="Amount (৳)" value={pay.amount}
                    onChange={e => setPay(p => ({ ...p, amount: e.target.value }))} className={input} />
                  <select aria-label="Payment method" value={pay.method} onChange={e => setPay(p => ({ ...p, method: e.target.value }))} className={input}>
                    <option value="cash">Cash</option>
                    <option value="bank">Bank transfer</option>
                    <option value="mobile">Mobile banking</option>
                  </select>
                  <div className="flex gap-2">
                    <button type="button" onClick={addPayout} disabled={saving} className={button}>Save payment</button>
                    <button type="button" onClick={() => setPay({ id: '', amount: '', method: 'cash' })} className="text-slate-500 text-sm px-3">Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-3">
                  {left > 0 && (
                    <button type="button" onClick={() => setPay({ id: c.id, amount: String(left), method: 'cash' })}
                      className="text-xs font-bold text-emerald-400">Record payment</button>
                  )}
                  {c.agent_payouts.length === 0 && (
                    <button type="button" disabled={saving}
                      onClick={() => { if (window.confirm('Delete this commission entry?')) run(supabase.from('agent_commissions').delete().eq('id', c.id)) }}
                      className="text-xs text-slate-500">Delete</button>
                  )}
                </div>
              )}
            </div>
          )
        })}

        {data.employers.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-slate-500 text-xs font-semibold">Add commission</p>
            <select aria-label="Employer" value={entry.employer_id} onChange={e => setEntry(f => ({ ...f, employer_id: e.target.value }))} className={input}>
              <option value="">— Employer —</option>
              {data.employers.map(e => <option key={e.id} value={e.id}>{e.company_name}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" min="0" aria-label="Rate per worker" placeholder="Rate per worker (৳)" value={entry.rate_per_worker}
                onChange={e => setEntry(f => ({ ...f, rate_per_worker: e.target.value }))} className={input} />
              <input type="number" min="1" step="1" aria-label="Number of workers" placeholder="Workers" value={entry.workers}
                onChange={e => setEntry(f => ({ ...f, workers: e.target.value }))} className={input} />
            </div>
            <label className="text-slate-500 text-xs">Due date
              <input type="date" value={entry.due_date} onChange={e => setEntry(f => ({ ...f, due_date: e.target.value }))} className={input} />
            </label>
            <button type="button" onClick={addCommission} disabled={saving} className={button}>Add commission</button>
          </div>
        )}
      </div>
    </>
  )
}

AgentMoney.propTypes = {
  agent: PropTypes.shape({ id: PropTypes.string.isRequired, name: PropTypes.string.isRequired }).isRequired,
}
