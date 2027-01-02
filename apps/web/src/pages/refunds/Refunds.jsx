import { useAuth } from '../../hooks/useAuth'
import Paged from '../../components/Paged'
import PropTypes from 'prop-types'
import { useState, useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { Plus, X, ChevronRight, AlertTriangle, RefreshCw } from 'lucide-react'
import { ListSkeleton } from '../../components/Skeleton'
import VoucherButton from '../../components/VoucherButton'
import { allRows } from '../../lib/fetchAll'

const STATUS_COLOR = {
  pending:  'bg-amber-500/15 text-amber-400',
  approved: 'bg-indigo-500/15 text-indigo-400',
  paid:     'bg-emerald-500/15 text-emerald-400',
}

function AddRefundModal({ onClose, onSaved }) {
  const [candidates, setCandidates] = useState([])
  const [invoices, setInvoices] = useState([])
  const [form, setForm] = useState({
    candidate_id: '', invoice_id: '', amount: '', reason: '',
    refund_date: new Date().toLocaleDateString('en-CA'),
    payment_method: 'cash'
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const set = (k, v) => setForm(p => ({ ...p, [k]: v }))

  // FIX: Escape key closes the modal (WCAG 2.1 SC 1.4.13)
  useEffect(() => {
    function handleKey(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  useEffect(() => {
    allRows(() => supabase.from('candidates').select('id, full_name').is('archived_at', null).order('full_name'))
      .then(({ data }) => setCandidates(data || []))
  }, [])

  // Only the selected candidate's invoices (with money received) can be refunded.
  useEffect(() => {
    setInvoices([])
    if (!form.candidate_id) return
    let cancelled = false
    supabase.from('invoices').select('id, invoice_no, total, status')
      .eq('candidate_id', form.candidate_id)
      .in('status', ['paid', 'partial'])
      .order('issued_at', { ascending: false })
      .then(({ data }) => { if (!cancelled) setInvoices(data || []) })
    return () => { cancelled = true }
  }, [form.candidate_id])

  async function handleSave() {
    if (!form.amount || !form.reason) { setError('Amount and reason required'); return }
    if (form.invoice_id && !form.candidate_id) { setError('Select the candidate first'); return }
    setLoading(true); setError('')
    const { error: err } = await supabase.from('refunds').insert({
      amount: Number.parseFloat(form.amount),
      reason: form.reason,
      refund_date: form.refund_date,
      payment_method: form.payment_method,
      status: 'pending',
      candidate_id: form.candidate_id || null,
      invoice_id: form.invoice_id || null,
    })
    if (err) { setError(err.message); setLoading(false); return }
    // Fix: the refund above is already saved successfully by this point —
    // this only sends a notification. If the session expired in the
    // background, `user.id` would throw here and leave the success modal
    // stuck instead of closing, even though the refund itself is fine.
    // Skip the notification rather than crash the flow.
    const { data: { session } } = await supabase.auth.getSession()
    const user = session?.user
    if (user) {
      await supabase.from('notifications').insert({
        user_id: user.id,
        title: 'Refund Created',
        message: `৳${Number.parseFloat(form.amount).toLocaleString()} refund — ${form.reason}`,
        type: 'info', is_read: false,
      })
    }
    onSaved()
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center">
      <div className="bg-[#0D1626] border border-slate-800 rounded-t-2xl w-full max-w-lg max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 sticky top-0 bg-[#0D1626]">
          <h2 className="text-slate-100 font-bold text-lg">New Refund</h2>
          <button onClick={onClose}><X size={20} className="text-slate-400"/></button>
        </div>
        <div className="p-5 pb-24 flex flex-col gap-4">
          {error && <p className="text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">{error}</p>}
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Candidate</span>
            <select value={form.candidate_id} onChange={e => setForm(p => ({ ...p, candidate_id: e.target.value, invoice_id: '' }))} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500">
              <option value="">— Select candidate —</option>
              {candidates.map(c => <option key={c.id} value={c.id}>{c.full_name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Invoice (optional)</span>
            <select value={form.invoice_id} onChange={e => set('invoice_id', e.target.value)} disabled={!form.candidate_id} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500">
              <option value="">{!form.candidate_id ? '— Select a candidate first —' : invoices.length ? '— No invoice —' : '— No paid invoices for this candidate —'}</option>
              {invoices.map(inv => <option key={inv.id} value={inv.id}>{inv.invoice_no} — ৳{Number.parseFloat(inv.total||0).toLocaleString()}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Amount (৳) *</span>
            <input type="number" min="0" value={form.amount} onChange={e => set('amount', e.target.value)} placeholder="0" className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500"/>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Reason *</span>
            <input value={form.reason} onChange={e => set('reason', e.target.value)} placeholder="Reason for refund" className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500"/>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Date</span>
            <input type="date" value={form.refund_date} onChange={e => set('refund_date', e.target.value)} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500"/>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Payment Method</span>
            <select value={form.payment_method} onChange={e => set('payment_method', e.target.value)} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500">
              <option value="cash">Cash</option>
              <option value="bank">Bank Transfer</option>
              <option value="mobile_banking">Mobile Banking</option>
              <option value="cheque">Cheque</option>
            </select>
          </label>
          <button onClick={handleSave} disabled={loading} className="w-full bg-gradient-to-r from-red-500 to-rose-600 text-white py-3 rounded-xl font-bold text-sm disabled:opacity-50">
            {loading ? 'Saving…' : 'Create Refund'}
          </button>
        </div>
      </div>
    </div>
  )
}

AddRefundModal.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSaved: PropTypes.func.isRequired,
}

function RefundDetail({ refund: initial, onClose, onUpdated }) {
  const canPay = useAuth().profile?.role === 'owner'
  const [refund, setRefund] = useState(initial)
  const [updating, setUpdating] = useState(false)
  const [updateError, setUpdateError] = useState('')

  // FIX: Escape key closes the modal (WCAG 2.1 SC 1.4.13)
  useEffect(() => {
    function handleKey(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  async function updateStatus(status) {
    setUpdating(true)
    setUpdateError('')
    // On 'paid' the database issues the refund voucher number and checks the
    // amount against what was received on the invoice.
    const { data, error } = await supabase.from('refunds').update({ status }).eq('id', refund.id)
      .select('status, voucher_no, paid_at').single()
    if (error) { setUpdateError(error.message); setUpdating(false); return }
    setRefund(prev => ({ ...prev, ...data }))
    onUpdated()
    setUpdating(false)
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#050D1A] overflow-y-auto">
      <div className="sticky top-0 z-10 bg-[#080F1E] border-b border-slate-800 px-4 py-3 flex items-center gap-3">
        <button onClick={onClose} className="text-slate-400 hover:text-slate-200"><X size={22}/></button>
        <div className="flex-1 min-w-0">
          <p className="text-slate-100 font-bold text-sm">{refund.candidates?.full_name || 'Refund'}</p>
          <p className="text-slate-500 text-xs">{new Date(refund.refund_date).toLocaleDateString()}</p>
        </div>
        <span className={`text-xs font-bold uppercase px-3 py-1 rounded-full ${STATUS_COLOR[refund.status] || 'bg-slate-700 text-slate-300'}`}>{refund.status}</span>
      </div>
      <div className="p-4 flex flex-col gap-4">
        {updateError && <p className="text-red-400 text-sm bg-red-500/10 px-4 py-3 rounded-xl">{updateError}</p>}
        <div className="bg-red-500/10 border border-red-500/20 rounded-2xl p-4 text-center">
          <p className="text-xs text-slate-500 mb-1">Refund Amount</p>
          <p className="text-3xl font-extrabold text-red-400">৳{Number.parseFloat(refund.amount||0).toLocaleString()}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-3">
          <div>
            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">Reason</p>
            <p className="text-slate-200 text-sm">{refund.reason}</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">Payment Method</p>
              <p className="text-slate-200 text-sm font-semibold capitalize">{refund.payment_method?.replaceAll('_', ' ') || '—'}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">Invoice</p>
              <p className="text-slate-200 text-sm font-semibold">{refund.invoices?.invoice_no || '—'}</p>
            </div>
          </div>
        </div>
        {canPay && refund.status === 'pending' && (
          <div className="flex flex-col gap-3">
            <button onClick={() => updateStatus('approved')} disabled={updating} className="w-full bg-gradient-to-r from-indigo-500 to-violet-600 text-white font-bold py-3.5 rounded-2xl disabled:opacity-50">✓ Approve Refund</button>
            <button onClick={() => updateStatus('paid')} disabled={updating} className="w-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold py-3 rounded-2xl disabled:opacity-50">Mark as Paid</button>
          </div>
        )}
        {canPay && refund.status === 'approved' && (
          <button onClick={() => updateStatus('paid')} disabled={updating} className="w-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold py-3.5 rounded-2xl disabled:opacity-50">✓ Mark as Paid</button>
        )}
        {refund.status === 'paid' && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 text-center">
            <p className="text-emerald-400 font-bold">✓ Refund Paid</p>
            {refund.voucher_no && <p className="text-slate-500 text-xs mt-1 font-mono">{refund.voucher_no}</p>}
          </div>
        )}
        {refund.status === 'paid' && refund.voucher_no && <VoucherButton refund={refund} />}
      </div>
    </div>
  )
}

RefundDetail.propTypes = {
  refund: PropTypes.shape({
    id: PropTypes.string,
    amount: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    reason: PropTypes.string,
    refund_date: PropTypes.string,
    status: PropTypes.string,
    payment_method: PropTypes.string,
    candidates: PropTypes.shape({ full_name: PropTypes.string }),
    invoices: PropTypes.shape({ invoice_no: PropTypes.string }),
  }).isRequired,
  onClose: PropTypes.func.isRequired,
  onUpdated: PropTypes.func.isRequired,
}

export default function Refunds() {
  const [refunds, setRefunds] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [filter, setFilter] = useState('all')
  const [showAdd, setShowAdd] = useState(false)
  const [selected, setSelected] = useState(null)

  useEffect(() => { fetchRefunds() }, [])

  async function fetchRefunds() {
    setError(null)
    try {
      const { data, error: err } = await allRows(() => supabase
        .from('refunds')
        .select('*, candidates(full_name), invoices(invoice_no, total)')
        .order('refund_date', { ascending: false }))
      if (err) throw err
      setRefunds(data || [])
    } catch {
      setError('Failed to load refunds. Tap refresh to try again.')
    } finally {
      setLoading(false)
    }
  }

  async function handleRefresh() {
    setRefreshing(true)
    await fetchRefunds()
    setRefreshing(false)
  }

  const filtered = filter === 'all' ? refunds : refunds.filter(r => r.status === filter)
  const total = refunds.reduce((s, r) => s + Number.parseFloat(r.amount || 0), 0)
  const pending = refunds.filter(r => r.status === 'pending').reduce((s, r) => s + Number.parseFloat(r.amount || 0), 0)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-100">Refunds</h1>
          <p className="text-slate-500 text-sm">{refunds.length} refunds</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={handleRefresh} disabled={refreshing} className="p-2 rounded-xl bg-slate-800 text-slate-400 disabled:opacity-50">
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
          </button>
          <button onClick={() => setShowAdd(true)} className="flex items-center gap-2 bg-gradient-to-r from-red-500 to-rose-600 text-white px-4 py-2.5 rounded-xl text-sm font-bold shadow-lg">
            <Plus size={16}/> Add
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="bg-red-500/10 border border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500 font-semibold uppercase tracking-wider mb-1">Total Refunded</p>
          <p className="text-xl font-extrabold text-red-400">৳{total.toLocaleString()}</p>
        </div>
        <div className="bg-amber-500/10 border border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500 font-semibold uppercase tracking-wider mb-1">Pending</p>
          <p className="text-xl font-extrabold text-amber-400">৳{pending.toLocaleString()}</p>
        </div>
      </div>

      <div className="flex gap-2">
        {['all', 'pending', 'approved', 'paid'].map(s => (
          <button key={s} onClick={() => setFilter(s)} className={`px-4 py-1.5 rounded-full text-xs font-bold capitalize transition-colors ${filter === s ? 'bg-indigo-500 text-white' : 'bg-slate-800 text-slate-400'}`}>{s}</button>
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
          {filtered.length === 0 ? (
            <p className="text-center text-slate-600 py-12 text-sm">No refunds found</p>
          ) : (
            <Paged items={filtered}>{pageRows => (
<ul>
              {pageRows.map((r, i) => (
                <li key={r.id} className={`${i < filtered.length - 1 ? 'border-b border-slate-800' : ''}`}>
                  <button type="button" onClick={() => setSelected(r)} className="w-full flex items-center gap-3 px-4 py-4 active:bg-slate-800 transition-colors text-left">
                    <div className="flex-1 min-w-0">
                      <p className="text-slate-200 text-sm font-semibold truncate">{r.candidates?.full_name || '—'}</p>
                      <p className="text-slate-500 text-xs truncate">{r.reason}</p>
                      <p className="text-slate-600 text-xs">{new Date(r.refund_date).toLocaleDateString()}{r.invoices?.invoice_no ? ' · ' + r.invoices.invoice_no : ''}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 flex-none">
                      <p className="text-red-400 font-bold text-sm">৳{Number.parseFloat(r.amount||0).toLocaleString()}</p>
                      <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${STATUS_COLOR[r.status] || 'bg-slate-700 text-slate-300'}`}>{r.status}</span>
                    </div>
                    <ChevronRight size={16} className="text-slate-600 flex-none"/>
                  </button>
                </li>
              ))}
            </ul>
)}</Paged>
          )}
        </div>
      )}

      {showAdd && <AddRefundModal onClose={() => setShowAdd(false)} onSaved={() => { setShowAdd(false); fetchRefunds() }}/>}
      {selected && <RefundDetail refund={selected} onClose={() => setSelected(null)} onUpdated={fetchRefunds}/>}
    </div>
  )
}
