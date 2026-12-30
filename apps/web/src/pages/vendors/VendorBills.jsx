import ReceiptField from '../../components/ReceiptField'
import { uploadReceipt } from '../../lib/receipts'
import Paged from '../../components/Paged'
import { useAuth } from '../../hooks/useAuth'
import PropTypes from 'prop-types'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { MANUAL_EXPENSE_CATEGORIES } from '../../lib/constants'

const INPUT = 'bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500'
const BUTTON = 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white py-2.5 px-4 rounded-xl font-bold text-sm disabled:opacity-50'
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
const money = n => '৳' + Number(n || 0).toLocaleString()
const emptyBill = { bill_date: today(), category: 'medical', description: '', amount: '', bill_no: '' }

export default function VendorBills({ vendorId, onPaid }) {
  const [bills, setBills] = useState([])
  const [bill, setBill] = useState(null)   // new bill form
  const [pay, setPay] = useState(null)     // { id, amount, method, receipt }
  const { profile } = useAuth()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    const { data, error: err } = await supabase.from('vendor_bill_balances').select('*')
      .eq('vendor_id', vendorId).order('bill_date', { ascending: false })
    if (err) { setError('Could not load bills: ' + err.message); return }
    setBills(data || [])
  }
  useEffect(() => { load() }, [vendorId])

  async function save(request, done) {
    setSaving(true); setError('')
    const { error: err } = await request
    setSaving(false)
    if (err) { setError(err.message); return }
    done()
    load()
  }

  function addBill() {
    if (!bill.description.trim() || !(Number(bill.amount) > 0)) { setError('Description and amount required'); return }
    save(supabase.from('vendor_bills').insert({ ...bill, vendor_id: vendorId, amount: Number(bill.amount), bill_no: bill.bill_no || null }), () => setBill(null))
  }

  async function payBill(b) {
    if (!(Number(pay.amount) > 0)) { setError('Enter the amount paid'); return }
    if (profile?.role !== 'owner' && !pay.receipt) { setError('Attach the receipt'); return }
    setSaving(true); setError('')
    const up = await uploadReceipt(pay.receipt)
    if (up.error) { setSaving(false); setError(up.error); return }
    save(supabase.from('expenses').insert({
      receipt_path: up.path,
      date: today(), category: b.category, vendor_id: vendorId, bill_id: b.id,
      description: `Bill payment - ${b.description}`, amount: Number(pay.amount), payment_method: pay.method,
    }), () => { setPay(null); onPaid() })
  }

  const totalDue = bills.reduce((s, b) => s + Number(b.due), 0)
  const set = (k, v) => setBill(p => ({ ...p, [k]: v }))

  return (
    <Paged items={bills}>{pageRows => (
<div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-slate-300">Bills · Due <span className="text-rose-400">{money(totalDue)}</span></h3>
        <button type="button" onClick={() => setBill(bill ? null : emptyBill)} className="text-cyan-400 text-sm font-bold">{bill ? 'Cancel' : '+ Add bill'}</button>
      </div>
      {error && <p className="text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">{error}</p>}
      {bill && (
        <div className="flex flex-col gap-2">
          <input type="date" aria-label="Bill date" value={bill.bill_date} onChange={e => set('bill_date', e.target.value)} className={INPUT} />
          <select aria-label="Category" value={bill.category} onChange={e => set('category', e.target.value)} className={INPUT}>
            {MANUAL_EXPENSE_CATEGORIES.map(c => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}
          </select>
          <input placeholder="What is this bill for? *" value={bill.description} onChange={e => set('description', e.target.value)} className={INPUT} />
          <input type="number" min="0" placeholder="Amount (৳) *" value={bill.amount} onChange={e => set('amount', e.target.value)} className={INPUT} />
          <input placeholder="Vendor's bill no. (optional)" value={bill.bill_no} onChange={e => set('bill_no', e.target.value)} className={INPUT} />
          <button type="button" onClick={addBill} disabled={saving} className={BUTTON}>Save bill</button>
        </div>
      )}
      {bills.length === 0 && !bill && <p className="text-slate-600 text-sm">No bills recorded</p>}
      {pageRows.map(b => (
        <div key={b.id} className="border-t border-slate-800 pt-3 flex flex-col gap-2">
          <div className="flex justify-between gap-3">
            <div className="min-w-0">
              <p className="text-slate-200 text-sm font-semibold">{b.description}</p>
              <p className="text-slate-500 text-xs">{new Date(b.bill_date).toLocaleDateString()} · {money(b.amount)} · paid {money(b.paid)}</p>
            </div>
            {Number(b.due) > 0
              ? <button type="button" onClick={() => setPay({ id: b.id, amount: String(b.due), method: 'cash' })} className="text-rose-400 text-sm font-bold flex-none">Pay {money(b.due)}</button>
              : <span className="text-emerald-400 text-sm font-bold flex-none">Paid</span>}
          </div>
          {pay?.id === b.id && (
            <div className="flex flex-wrap gap-2">
              <input type="number" min="0" aria-label="Amount paid" value={pay.amount} onChange={e => setPay({ ...pay, amount: e.target.value })} className={INPUT + ' w-full min-w-0'} />
              <select aria-label="Payment method" value={pay.method} onChange={e => setPay({ ...pay, method: e.target.value })} className={INPUT}>
                <option value="cash">Cash</option>
                <option value="bank">Bank Transfer</option>
                <option value="mobile">Mobile Banking</option>
              </select>
              <ReceiptField onChange={file => setPay(p => ({ ...p, receipt: file }))} />
              <button type="button" onClick={() => payBill(b)} disabled={saving} className={BUTTON}>Save</button>
            </div>
          )}
        </div>
      ))}
    </div>
)}</Paged>
  )
}

VendorBills.propTypes = {
  vendorId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
  onPaid: PropTypes.func.isRequired,
}
