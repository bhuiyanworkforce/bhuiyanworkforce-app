import PropTypes from 'prop-types'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

const DATES = [['permit_submitted_on', 'Application submitted'], ['permit_issued_on', 'Permit issued'], ['permit_expires_on', 'Permit expires'],
  ['visa_submitted_on', 'Visa applied'], ['visa_issued_on', 'Visa issued'], ['visa_expires_on', 'Visa expires']]
const DOCS = ['Passport', 'Signed contract', 'Work permit', 'Visa', 'Police clearance', 'Medical report']
const card = 'bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-2'
const input = 'bg-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100'
const money = n => `৳${n.toLocaleString()}`

// Owner and manager only: invoice access rules hide this data from others.
function Payments({ candidateId }) {
  const [totals, setTotals] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    async function load() {
      const inv = await supabase.from('invoices').select('id,total').eq('candidate_id', candidateId).neq('status', 'cancelled')
      if (inv.error) { setError('Could not load payments.'); return }
      const pay = inv.data.length
        ? await supabase.from('payments').select('amount').in('invoice_id', inv.data.map(i => i.id))
        : { data: [] }
      if (pay.error) { setError('Could not load payments.'); return }
      const sum = (rows, key) => rows.reduce((n, r) => n + (Number(r[key]) || 0), 0)
      setTotals({ billed: sum(inv.data, 'total'), paid: sum(pay.data, 'amount') })
    }
    load()
  }, [candidateId])

  return (
    <div className={card}>
      <p className="text-xs font-bold text-slate-400 uppercase">Payments</p>
      {error && <p className="text-red-400 text-sm">{error}</p>}
      {totals && <p className="text-sm text-slate-200">Billed {money(totals.billed)} · Paid {money(totals.paid)} · Due {money(totals.billed - totals.paid)}</p>}
    </div>
  )
}
Payments.propTypes = { candidateId: PropTypes.string.isRequired }

export default function VisaExtras({ visa, onSave, showPayments }) {
  const [form, setForm] = useState(() => ({
    ...Object.fromEntries(DATES.map(([k]) => [k, visa[k] || ''])),
    documents: visa.documents || {},
  }))
  const [message, setMessage] = useState('')
  const change = patch => { setForm(f => ({ ...f, ...patch })); setMessage('') }
  const setDoc = (name, patch) => change({ documents: { ...form.documents, [name]: { ...form.documents[name], ...patch } } })

  async function save() {
    const dates = Object.fromEntries(DATES.map(([k]) => [k, form[k] || null]))
    if (await onSave({ ...dates, documents: form.documents })) setMessage('Saved')
  }

  return (
    <>
      {showPayments && visa.candidate_id && <Payments candidateId={visa.candidate_id} />}
      <div className={card}>
        <p className="text-xs font-bold text-slate-400 uppercase">Dates</p>
        <div className="grid grid-cols-2 gap-2">
          {DATES.map(([key, label]) => (
            <label key={key} className="text-xs text-slate-500 flex flex-col gap-1">{label}
              <input type="date" value={form[key]} onChange={e => change({ [key]: e.target.value })} className={input} />
            </label>
          ))}
        </div>
        <p className="text-xs font-bold text-slate-400 uppercase mt-2">Documents received</p>
        {DOCS.map(name => (
          <div key={name} className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-slate-200 w-40">
              <input type="checkbox" checked={Boolean(form.documents[name]?.received)} onChange={e => setDoc(name, { received: e.target.checked })} />
              {name}
            </label>
            <input aria-label={`${name} number`} placeholder="Number" value={form.documents[name]?.number || ''}
              onChange={e => setDoc(name, { number: e.target.value })} className={`${input} flex-1 min-w-0`} />
          </div>
        ))}
        <button type="button" onClick={save} className="bg-amber-600 text-white rounded-xl py-2 text-sm font-bold">Save</button>
        {message && <p className="text-emerald-400 text-sm">{message}</p>}
      </div>
    </>
  )
}
VisaExtras.propTypes = { visa: PropTypes.object.isRequired, onSave: PropTypes.func.isRequired, showPayments: PropTypes.bool.isRequired }
