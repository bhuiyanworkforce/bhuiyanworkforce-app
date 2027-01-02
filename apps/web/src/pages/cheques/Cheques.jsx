import ReceiptField from '../../components/ReceiptField'
import { uploadReceipt } from '../../lib/receipts'
import { useAuth } from '../../hooks/useAuth'
import Paged from '../../components/Paged'
import PropTypes from 'prop-types'
import { useState, useEffect } from 'react'
import { useSupabaseQuery } from '../../hooks/useSupabaseQuery'
import { supabase } from '../../lib/supabase'
import { safeDelete } from '../../lib/utils'
import { Plus, X, ChevronRight, AlertTriangle, RefreshCw, Trash2 } from 'lucide-react'
import { ListSkeleton } from '../../components/Skeleton'
import VoucherButton from '../../components/VoucherButton'
import { CHEQUE_REASONS } from '../../lib/constants'
import { allRows } from '../../lib/fetchAll'

const STATUS_COLOR = { pending:'bg-amber-500/15 text-amber-400', cleared:'bg-emerald-500/15 text-emerald-400', bounced:'bg-red-500/15 text-red-400', cancelled:'bg-slate-500/15 text-slate-400' }
const TYPE_COLOR   = { receivable:'bg-blue-500/15 text-blue-400', payable:'bg-rose-500/15 text-rose-400' }

function AddChequeModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ cheque_no:'', type:'receivable', party_name:'', bank_name:'', amount:'', issue_date:'', due_date: new Date().toLocaleDateString('en-CA'), notes:'', reason_category:'invoice', reason:'', invoice_id:'', linked_id:'', vendor_id:'', bill_id:'' })
  const [vendors, setVendors] = useState([])
  const [bills, setBills] = useState([])
  const [invoices, setInvoices] = useState([])
  const [targets, setTargets] = useState([])   // what a payable cheque will settle
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState(null)
  const set = (k,v) => setForm(p=>({...p,[k]:v}))
  const { profile } = useAuth()
  const canPay = profile?.role === 'owner'
  // Sub agent payments are the owner's alone.
  const reasons = CHEQUE_REASONS[form.type].filter(r => profile?.role === 'owner' || !['sub_agent', 'payroll'].includes(r.link))
  const reasonDef = reasons.find(r => r.key === form.reason_category) || reasons[0]
  const linkType = reasonDef.link

  // FIX: Escape key closes the modal (WCAG 2.1 SC 1.4.13)
  useEffect(() => {
    function handleKey(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  // Unpaid invoices a receivable cheque can pay
  useEffect(() => {
    supabase.from('invoices').select('id, invoice_no, total, status, candidates(full_name)')
      .in('status', ['unpaid', 'partial']).order('issued_at', { ascending: false })
      .then(({ data }) => setInvoices(data || []))
  }, [])

  useEffect(() => {
    supabase.from('vendors').select('id, name').order('name').then(({ data }) => setVendors(data || []))
    supabase.from('vendor_bill_balances').select('id, vendor_id, description, due').gt('due', 0)
      .then(({ data }) => setBills(data || []))
  }, [])

  // Vendor cheques: rent, fees, medical, travel and the like
  const isVendorCheque = form.type === 'payable' && !linkType
  const vendorRequired = isVendorCheque && ['embassy_fee', 'medical', 'travel'].includes(form.reason_category)

  // Pending items a payable cheque can settle
  useEffect(() => {
    setTargets([])
    if (linkType === 'employee_payroll') {
      supabase.from('employee_payroll').select('id, month, year, net_salary, employees(name)').eq('status', 'pending')
        .then(({ data }) => setTargets((data || []).map(r => ({ id: r.id, label: `${r.employees?.name || 'Employee'} ${r.month}/${r.year} · ৳${Number(r.net_salary).toLocaleString()}`, amount: r.net_salary, party: r.employees?.name }))))
    } else if (linkType === 'sub_agent') {
      supabase.from('sub_agents').select('id, full_name').order('full_name')
        .then(({ data }) => setTargets((data || []).map(r => ({ id: r.id, label: r.full_name, party: r.full_name }))))
    } else if (linkType === 'refund') {
      supabase.from('refunds').select('id, amount, reason, status, candidates(full_name)').in('status', ['pending', 'approved'])
        .then(({ data }) => setTargets((data || []).map(r => ({ id: r.id, label: `${r.candidates?.full_name || 'Refund'} · ৳${Number(r.amount).toLocaleString()}`, amount: r.amount, party: r.candidates?.full_name }))))
    }
  }, [linkType])

  function pickType(t) {
    setForm(p => ({ ...p, type: t, reason_category: CHEQUE_REASONS[t][0].key, invoice_id: '', linked_id: '' }))
  }
  function pickInvoice(id) {
    const inv = invoices.find(i => i.id === id)
    setForm(p => ({ ...p, invoice_id: id, party_name: p.party_name || inv?.candidates?.full_name || '', amount: p.amount || (inv ? String(inv.total) : ''), reason: p.reason || (inv ? `Payment of invoice ${inv.invoice_no}` : '') }))
  }
  function pickTarget(id) {
    const t = targets.find(x => x.id === id)
    setForm(p => ({ ...p, linked_id: id, party_name: p.party_name || t?.party || '', amount: p.amount || (t?.amount ? String(t.amount) : '') }))
  }

  async function handleSave() {
    if (!form.cheque_no || !form.party_name || !form.amount || !form.due_date) { setError('Cheque no, party, amount and due date required'); return }
    if (!form.reason.trim()) { setError('Say why this cheque is being ' + (form.type === 'payable' ? 'issued' : 'received')); return }
    if (linkType === 'invoice' && !form.invoice_id) { setError('Choose the invoice this cheque pays'); return }
    if (linkType && linkType !== 'invoice' && !form.linked_id) { setError('Choose what this cheque pays'); return }
    if (vendorRequired && !form.vendor_id) { setError('Choose the vendor this cheque pays'); return }
    if (profile?.role !== 'owner' && !receipt) { setError('Attach a photo of the cheque or receipt'); return }
    setSaving(true)
    const up = await uploadReceipt(receipt)
    if (up.error) { setError(up.error); setSaving(false); return }
    const { error: err } = await supabase.from('cheques').insert({
      receipt_path: up.path,
      cheque_no: form.cheque_no, type: form.type, party_name: form.party_name,
      amount: Number.parseFloat(form.amount), due_date: form.due_date,
      issue_date: form.issue_date||null, notes: form.notes||null, bank_name: form.bank_name||null,
      reason_category: form.reason_category, reason: form.reason.trim(),
      vendor_id: isVendorCheque ? form.vendor_id || null : null,
      bill_id: isVendorCheque ? form.bill_id || null : null,
      invoice_id: linkType === 'invoice' ? form.invoice_id : null,
      linked_type: linkType && linkType !== 'invoice' ? linkType : null,
      linked_id: linkType && linkType !== 'invoice' ? form.linked_id : null,
    })
    if (err) { setError(err.message); setSaving(false); return }
    onSaved()
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center">
      <div className="bg-[#0D1626] border border-slate-800 rounded-t-2xl w-full max-w-lg max-h-[82vh] overflow-y-auto mb-0">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 sticky top-0 bg-[#0D1626]">
          <h2 className="text-slate-100 font-bold text-lg">Add Cheque</h2>
          <button onClick={onClose}><X size={20} className="text-slate-400"/></button>
        </div>
        <div className="p-5 pb-24 flex flex-col gap-4">
          {error && <p className="text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">{error}</p>}
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Type</span>
            <div className="grid grid-cols-2 gap-2">
              {(canPay ? ['receivable','payable'] : ['receivable']).map(t=>(
                <button key={t} onClick={()=>pickType(t)} className={`py-2.5 rounded-xl text-sm font-bold capitalize transition-colors ${form.type===t?'bg-indigo-500 text-white':'bg-slate-800 text-slate-400'}`}>{t}</button>
              ))}
            </div>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">Cheque No. *</span>
              <input value={form.cheque_no} onChange={e=>set('cheque_no',e.target.value)} placeholder="123456" className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500"/>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">Bank Name</span>
              <input value={form.bank_name} onChange={e=>set('bank_name',e.target.value)} placeholder="Optional" className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500"/>
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Why is this cheque {form.type === 'payable' ? 'being issued' : 'coming in'}? *</span>
            <select value={form.reason_category} onChange={e=>setForm(p=>({...p, reason_category:e.target.value, invoice_id:'', linked_id:'', bill_id:''}))} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500">
              {reasons.map(r=><option key={r.key} value={r.key}>{r.label}</option>)}
            </select>
          </label>
          {linkType === 'invoice' && (
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">Invoice *</span>
              <select value={form.invoice_id} onChange={e=>pickInvoice(e.target.value)} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500">
                <option value="">Select an unpaid invoice</option>
                {invoices.map(i=><option key={i.id} value={i.id}>{i.invoice_no} · {i.candidates?.full_name || 'No candidate'} · ৳{Number(i.total).toLocaleString()}</option>)}
              </select>
            </label>
          )}
          {linkType && linkType !== 'invoice' && (
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">{linkType === 'sub_agent' ? 'Sub agent *' : linkType === 'refund' ? 'Refund *' : 'Payroll entry *'}</span>
              <select value={form.linked_id} onChange={e=>pickTarget(e.target.value)} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500">
                <option value="">{targets.length ? 'Select' : 'Nothing pending to pay'}</option>
                {targets.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </label>
          )}
          {isVendorCheque && (
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">{vendorRequired ? 'Vendor *' : 'Vendor (optional)'}</span>
              <select value={form.vendor_id} onChange={e=>setForm(p=>({...p, vendor_id:e.target.value, bill_id:''}))} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500">
                <option value="">{vendors.length ? 'Select a vendor' : 'Add one on the Vendors page first'}</option>
                {vendors.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </label>
          )}
          {isVendorCheque && bills.some(b => b.vendor_id === form.vendor_id) && (
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">Pays which bill?</span>
              <select value={form.bill_id} onChange={e=>{ const b = bills.find(x => x.id === e.target.value); setForm(p=>({...p, bill_id:e.target.value, amount: b ? String(b.due) : p.amount, party_name: p.party_name || vendors.find(v => v.id === p.vendor_id)?.name || ''})) }} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500">
                <option value="">Not against a bill</option>
                {bills.filter(b => b.vendor_id === form.vendor_id).map(b=><option key={b.id} value={b.id}>{b.description} · ৳{Number(b.due).toLocaleString()} due</option>)}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Reason in your words *</span>
            <input value={form.reason} onChange={e=>set('reason',e.target.value)} placeholder="e.g. October salary, office rent, final payment" className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Party Name *</span>
            <input value={form.party_name} onChange={e=>set('party_name',e.target.value)} placeholder="Payer / Payee name" className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500"/>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Amount (৳) *</span>
            <input type="number" min="0" value={form.amount} onChange={e=>set('amount',e.target.value)} placeholder="0" className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500"/>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">Issue Date</span>
              <input type="date" value={form.issue_date} onChange={e=>set('issue_date',e.target.value)} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500"/>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">Due Date *</span>
              <input type="date" value={form.due_date} onChange={e=>set('due_date',e.target.value)} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500"/>
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Notes</span>
            <input value={form.notes} onChange={e=>set('notes',e.target.value)} placeholder="Optional" className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500"/>
          </label>
          <ReceiptField onChange={setReceipt} />
          <button onClick={handleSave} disabled={saving} className="w-full bg-gradient-to-r from-indigo-500 to-violet-600 text-white py-3 rounded-xl font-bold text-sm mt-1 disabled:opacity-50">
            {saving ? 'Saving…' : 'Add Cheque'}
          </button>
        </div>
      </div>
    </div>
  )
}

AddChequeModal.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSaved: PropTypes.func.isRequired,
}

function ChequeDetail({ cheque: initial, onClose, onUpdated }) {
  const [cheque, setCheque] = useState(initial)
  const [updating, setUpdating] = useState(false)

  // FIX: Escape key closes the modal (WCAG 2.1 SC 1.4.13)
  useEffect(() => {
    function handleKey(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  // Clearing a cheque is handled by the database in one transaction:
  //   receivable -> adds a payment to the linked invoice (revenue)
  //   payable    -> pays the linked payroll / sub agent / refund, or books one expense
  // Nothing is written from here except the status, so nothing can count twice.
  async function updateStatus(status) {
    setUpdating(true)
    const { error: statusErr } = await supabase.from('cheques').update({ status }).eq('id', cheque.id)
    if (statusErr) {
      alert(`Could not update status: ${statusErr.message}`)
      setUpdating(false)
      return
    }
    setCheque(prev => ({ ...prev, status }))
    onUpdated()
    setUpdating(false)
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#050D1A] overflow-y-auto">
      <div className="sticky top-0 z-10 bg-[#080F1E] border-b border-slate-800 px-4 py-3 flex items-center gap-3">
        <button onClick={onClose} className="text-slate-400 hover:text-slate-200"><X size={22}/></button>
        <div className="flex-1 min-w-0">
          <p className="text-slate-100 font-bold text-sm">{cheque.party_name}</p>
          <p className="text-slate-500 text-xs font-mono">#{cheque.cheque_no}</p>
        </div>
        <span className={`text-xs px-2 py-1 rounded-full font-bold ${TYPE_COLOR[cheque.type]}`}>{cheque.type}</span>
      </div>
      <div className="p-4 flex flex-col gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div className="flex justify-between items-center mb-4">
            <span className={`text-xs font-bold uppercase px-3 py-1 rounded-full ${STATUS_COLOR[cheque.status]}`}>{cheque.status}</span>
            <p className="text-indigo-400 text-xl font-extrabold">৳{Number.parseFloat(cheque.amount).toLocaleString()}</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: 'Cheque No', value: cheque.cheque_no },
              { label: 'Bank', value: cheque.bank_name || '—' },
              { label: 'Issue Date', value: cheque.issue_date ? new Date(cheque.issue_date).toLocaleDateString() : '—' },
              { label: 'Due Date', value: cheque.due_date ? new Date(cheque.due_date).toLocaleDateString() : '—' },
            ].map(f => (
              <div key={f.label}>
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">{f.label}</p>
                <p className="text-slate-200 text-sm font-semibold">{f.value}</p>
              </div>
            ))}
            <div className="col-span-2">
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">Reason</p>
              <p className="text-slate-200 text-sm font-semibold">{cheque.reason || '—'}</p>
            </div>
            {cheque.notes && (
              <div className="col-span-2">
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">Notes</p>
                <p className="text-slate-400 text-sm">{cheque.notes}</p>
              </div>
            )}
          </div>
        </div>
        {cheque.status === 'pending' && (
          <div className="flex flex-col gap-3">
            <button onClick={() => updateStatus('cleared')} disabled={updating} className="w-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold py-3.5 rounded-2xl disabled:opacity-50">✓ Mark as Cleared</button>
            <button onClick={() => updateStatus('bounced')} disabled={updating} className="w-full bg-red-500/10 text-red-400 font-semibold py-3 rounded-2xl border border-red-500/20">Mark as Bounced</button>
            <button onClick={() => updateStatus('cancelled')} disabled={updating} className="w-full text-slate-500 font-semibold py-2 rounded-2xl">Cancel Cheque</button>
          </div>
        )}
        {cheque.status === 'cleared' && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 text-center">
            <p className="text-emerald-400 font-bold">✓ Cheque Cleared</p>
            <p className="text-slate-500 text-xs mt-1">{cheque.type === 'receivable' ? 'Added to the invoice as a payment.' : cheque.linked_type === 'refund' ? 'The refund was marked as paid.' : cheque.linked_type === 'sub_agent' ? 'Recorded as a commission payout.' : 'Recorded as an expense.'}</p>
          </div>
        )}
        {cheque.status === 'cleared' && cheque.type === 'payable' && (!cheque.linked_type || ['employee_payroll', 'payroll'].includes(cheque.linked_type)) && (
          <VoucherButton sourceType={cheque.linked_type || 'cheque'} sourceId={cheque.linked_id || cheque.id} />
        )}
        {cheque.status === 'bounced' && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-4 text-center">
            <p className="text-red-400 font-bold">✗ Cheque Bounced</p>
            <button type="button" onClick={() => updateStatus('pending')} className="text-xs text-slate-400 mt-2 underline">Reopen as Pending</button>
          </div>
        )}
      </div>
    </div>
  )
}

ChequeDetail.propTypes = {
  cheque: PropTypes.shape({
    id:         PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
    cheque_no:  PropTypes.string,
    party_name: PropTypes.string,
    bank_name:  PropTypes.string,
    amount:     PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    issue_date: PropTypes.string,
    due_date:   PropTypes.string,
    notes:      PropTypes.string,
    status:     PropTypes.string,
    type:       PropTypes.string,
  }).isRequired,
  onClose:   PropTypes.func.isRequired,
  onUpdated: PropTypes.func.isRequired,
}

export default function Cheques() {
  const { profile } = useAuth()
  const isOwner = profile?.role === 'owner'
  const [filter, setFilter] = useState('all')
  const [showAdd, setShowAdd] = useState(false)
  const [selected, setSelected] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(null)

  async function handleDelete(id) {
    const result = await safeDelete(supabase, 'cheques', 'id', id)
    setConfirmDelete(null)
    if (!result.ok) { alert(result.message); return }
    refresh()
  }
  const [refreshing, setRefreshing] = useState(false)

  const { data: cheques, loading, error, refresh } = useSupabaseQuery(
    () => allRows(() => supabase.from('cheques').select('*').order('due_date', { ascending: true })),
    [],
    { fallback: [] }
  )

  async function handleRefresh() {
    setRefreshing(true)
    await refresh()
    setRefreshing(false)
  }

  const filtered = filter === 'all' ? cheques : cheques.filter(c => c.status === filter || c.type === filter)
  const tabs = ['all','pending','cleared','bounced','receivable','payable']

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div><h1 className="text-2xl font-extrabold text-slate-100">Cheques</h1><p className="text-slate-500 text-sm">{cheques.length} cheques</p></div>
        <div className="flex items-center gap-2">
          <button onClick={handleRefresh} disabled={refreshing} className="p-2 rounded-xl bg-slate-800 text-slate-400 disabled:opacity-50">
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
          </button>
          <button onClick={()=>setShowAdd(true)} className="flex items-center gap-2 bg-gradient-to-r from-indigo-500 to-violet-600 text-white px-4 py-2.5 rounded-xl text-sm font-bold shadow-lg"><Plus size={16}/> Add</button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
          <p className="text-xs text-slate-500 font-semibold">Receivable</p>
          <p className="text-lg font-extrabold text-blue-400">৳{cheques.filter(c=>c.type==='receivable'&&c.status==='pending').reduce((s,c)=>s+Number.parseFloat(c.amount||0),0).toLocaleString()}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
          <p className="text-xs text-slate-500 font-semibold">Payable</p>
          <p className="text-lg font-extrabold text-rose-400">৳{cheques.filter(c=>c.type==='payable'&&c.status==='pending').reduce((s,c)=>s+Number.parseFloat(c.amount||0),0).toLocaleString()}</p>
        </div>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {tabs.map(t=>(
          <button key={t} onClick={()=>setFilter(t)} className={`flex-none px-3 py-1.5 rounded-full text-xs font-bold capitalize transition-colors ${filter===t?'bg-indigo-500 text-white':'bg-slate-800 text-slate-400'}`}>{t}</button>
        ))}
      </div>

      {error ? (
        <div className="flex flex-col items-center justify-center py-12 gap-3">
          <AlertTriangle size={28} className="text-red-400" />
          <p className="text-red-400 text-sm text-center">{error}</p>
          <button onClick={handleRefresh} className="bg-indigo-500 text-white font-bold px-5 py-2.5 rounded-xl text-sm">Retry</button>
        </div>
      ) : loading ? (
        <ListSkeleton rows={6} hasSearch={false} hasTabs={true} />
      ) : (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          {filtered.length === 0 ? <p className="text-center text-slate-600 py-12 text-sm">No cheques found</p> : (
            <Paged items={filtered}>{pageRows => (
<ul>{pageRows.map((c,i)=>(
              <li key={c.id} className={`flex items-start gap-2 px-4 py-4 transition-colors ${i<filtered.length-1?'border-b border-slate-800':''}`}>
                <button type="button" onClick={()=>setSelected(c)} className="flex items-start gap-2 flex-1 min-w-0 text-left active:bg-slate-800">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${TYPE_COLOR[c.type]}`}>{c.type}</span>
                      <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${STATUS_COLOR[c.status]}`}>{c.status}</span>
                    </div>
                    <p className="text-slate-200 text-sm font-semibold">{c.party_name}</p>
                    <p className="text-slate-500 text-xs font-mono">#{c.cheque_no} {c.bank_name?'· '+c.bank_name:''}</p>
                    <p className="text-slate-500 text-xs">Due: {new Date(c.due_date).toLocaleDateString()}</p>
                  </div>
                  <div className="flex flex-col items-end gap-2 flex-none">
                    <p className="text-white font-bold text-sm">৳{Number.parseFloat(c.amount).toLocaleString()}</p>
                  </div>
                </button>
                <div className="flex flex-col items-center gap-1 flex-none pt-1">
                  {!isOwner ? null : confirmDelete === c.id ? (
                    <div className="flex flex-col items-end gap-1">
                      <button onClick={() => handleDelete(c.id)} className="text-xs bg-red-500/20 text-red-400 px-2 py-0.5 rounded-full font-semibold">Delete</button>
                      <button onClick={() => setConfirmDelete(null)} className="text-xs text-slate-600 px-2 py-0.5">Cancel</button>
                    </div>
                  ) : (
                    <button onClick={() => setConfirmDelete(c.id)} className="text-slate-600 hover:text-red-400 transition-colors p-1">
                      <Trash2 size={15}/>
                    </button>
                  )}
                </div>
              </li>
            ))}</ul>
)}</Paged>
          )}
        </div>
      )}
      {showAdd && <AddChequeModal onClose={()=>setShowAdd(false)} onSaved={()=>{setShowAdd(false);refresh()}}/>}
      {selected && <ChequeDetail cheque={selected} onClose={()=>setSelected(null)} onUpdated={refresh}/>}
    </div>
  )
}
