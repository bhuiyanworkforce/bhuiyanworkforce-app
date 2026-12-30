import PropTypes from 'prop-types'
import { useState, useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { X, Download, CheckCircle, Pencil, XCircle, Plus } from 'lucide-react'
import { Spinner } from '../../components/Skeleton'
import { downloadInvoicePdf, printInvoiceFallback } from '../../lib/invoicePdf'
import { qrDataUrl } from '../../lib/qr'
import { verifyUrl } from '../../lib/verifyLink'

const PAYMENT_METHODS = ['cash', 'bank_transfer', 'cheque', 'bkash', 'nagad', 'other']

const STATUS_COLOR = {
  unpaid:    'bg-red-500/15 text-red-400',
  partial:   'bg-amber-500/15 text-amber-400',
  paid:      'bg-emerald-500/15 text-emerald-400',
  cancelled: 'bg-slate-500/15 text-slate-400',
}

export default function InvoiceDetail({ invoice: initialInvoice, onClose, onUpdated }) {
  const [invoice, setInvoice] = useState(initialInvoice)
  const [items, setItems] = useState([])
  const [payments, setPayments] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [showEdit, setShowEdit] = useState(false)
  const [showCancel, setShowCancel] = useState(false)
  const [showPayment, setShowPayment] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [editForm, setEditForm] = useState({ due_date: initialInvoice.due_date || '', notes: initialInvoice.notes || '' })
  const [editItems, setEditItems] = useState([])
  const [payForm, setPayForm] = useState({ amount: '', method: 'cash', notes: '' })
  const [paying, setPaying] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [people, setPeople] = useState({}) // profile id → { full_name, role }

  const [loadError, setLoadError] = useState('')
  const [unsigned, setUnsigned] = useState(false) // no signed cost sheet for this worker
  const [verifyToken, setVerifyToken] = useState(initialInvoice.verify_token || '')

  async function load() {
    try {
      const [itemRes, payRes] = await Promise.all([
        supabase.from('invoice_items').select('*').eq('invoice_id', invoice.id),
        supabase.from('payments').select('*').eq('invoice_id', invoice.id),
      ])
      // A failed read must never look like "nothing paid".
      if (itemRes.error || payRes.error) throw itemRes.error || payRes.error
      const pay = [...(payRes.data || [])].sort((x, y) => String(y.created_at || '').localeCompare(String(x.created_at || '')))
      setItems(itemRes.data || [])
      setPayments(pay)
      setLoadError('')

      // Token for the QR check page. Absent until its migration has run.
      const tok = await supabase.from('invoices').select('verify_token').eq('id', invoice.id).maybeSingle()
      if (tok.data?.verify_token) setVerifyToken(tok.data.verify_token)

      if (invoice.candidate_id) {
        const terms = await supabase.from('candidate_terms').select('signed_at')
          .eq('candidate_id', invoice.candidate_id).order('created_at', { ascending: false }).limit(1)
        setUnsigned(!terms.error && !terms.data?.[0]?.signed_at)
      }

      // Names for "Issued by" / "Received by". Best-effort: a failure here
      // must never block the invoice from opening.
      const ids = [...new Set([invoice.created_by, ...pay.map(p => p.received_by)].filter(Boolean))]
      if (ids.length) {
        const { data: profs } = await supabase.from('profiles').select('id, full_name, role').in('id', ids)
        setPeople(Object.fromEntries((profs || []).map(p => [p.id, p])))
      }
    } catch (err) {
      console.error('[InvoiceDetail] load failed:', err)
      setLoadError(err.message || 'Unknown error')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [])

  const totalPaid = payments.reduce((s, p) => s + (Number.parseFloat(p.amount) || 0), 0)
  const remaining = (Number.parseFloat(invoice.total) || 0) - totalPaid

  // Fix: this previously computed "remaining" and the new status entirely
  // from state fetched once when the modal opened, then wrote that status
  // back with a separate client-side update. Two staff recording payments
  // on the same invoice within a few seconds of each other could both read
  // the same stale "remaining," both pass the client-side overpayment
  // check, and both write a status computed from the same stale total —
  // an invoice could end up overpaid or stuck on "partial" after being
  // fully paid. That's now enforced atomically by a database trigger
  // (see migration 20260830000001_invoice_payment_integrity.sql) which
  // locks the invoice row, recomputes status from the real sum of
  // payments, and rejects the insert outright if it would overpay. This
  // function now just submits the payment and re-reads the authoritative
  // result instead of computing it locally.
  async function recordPayment() {
    const amount = Number.parseFloat(payForm.amount)
    if (!amount || amount <= 0) return alert('Enter a valid amount')
    if (amount > remaining + 0.01) return alert(`Max payable is ৳${remaining.toLocaleString()}`)
    setPaying(true)
    const { data: { session } } = await supabase.auth.getSession()
    const user = session?.user
    if (!user) {
      alert('Your session has expired. Please log in again.')
      setPaying(false)
      return
    }
    const { data: pay, error } = await supabase.from('payments').insert({
      invoice_id: invoice.id,
      amount,
      method: payForm.method,
      notes: payForm.notes || null,
      received_by: user.id,
    }).select('receipt_no').single()
    // A DB-level overpayment rejection (or any other insert failure)
    // surfaces here as `error` — nothing has been written.
    if (error) { alert(error.message); setPaying(false); return }

    // The trigger has already recalculated and written invoices.status —
    // re-fetch it so the UI reflects the real, server-computed state
    // rather than a value we guessed on the client.
    const { data: freshInvoice, error: fetchErr } = await supabase
      .from('invoices')
      .select('status, receipt_no')
      .eq('id', invoice.id)
      .single()

    const newStatus = fetchErr ? null : freshInvoice.status
    const receiptNo = pay?.receipt_no || freshInvoice?.receipt_no || null

    if (!fetchErr && receiptNo && receiptNo !== invoice.receipt_no) {
      await supabase.from('invoices').update({ receipt_no: receiptNo }).eq('id', invoice.id)
    }

    const remainingAfter = remaining - amount
    const partialMsg = newStatus === 'partial' ? `, ৳${remainingAfter.toLocaleString()} remaining` : ''
    await supabase.from('notifications').insert({
      user_id: user.id,
      title: newStatus === 'paid' ? 'Invoice Paid' : 'Partial Payment',
      message: `${invoice.invoice_no} — ৳${amount.toLocaleString()} received${partialMsg}`,
      type: 'success',
      is_read: false,
    })

    await load() // show what the database really holds
    setInvoice(prev => ({ ...prev, status: newStatus || prev.status, receipt_no: receiptNo || prev.receipt_no }))
    setShowPayment(false)
    setPayForm({ amount: '', method: 'cash', notes: '' })
    setPaying(false)
    onUpdated(newStatus || invoice.status, receiptNo)
  }

  // Fix: three problems here.
  //   1. The item delete/insert calls weren't checked for errors, so a
  //      failed insert after a successful delete could leave an invoice
  //      with its old total but zero line items.
  //   2. The invoice's `status` was never recalculated after the total
  //      changed. Editing a partially- or fully-paid invoice's items left
  //      the old status in place even if the new total no longer matched
  //      what had actually been paid.
  //   3. On any failure it just alert()'d and stopped, sometimes with the
  //      delete already applied — leaving items in a half-updated state.
  async function saveEdit() {
    setSaving(true)
    const { error } = await supabase.from('invoices').update(editForm).eq('id', invoice.id)
    if (error) { alert(error.message); setSaving(false); return }

    const { error: delErr } = await supabase.from('invoice_items').delete().eq('invoice_id', invoice.id)
    if (delErr) { alert(`Could not update line items (${delErr.message}). The invoice's other fields were saved, but items were left unchanged.`); setSaving(false); return }

    const newItems = editItems.filter(i => i.description && i.quantity && i.unit_price).map(i => ({
      invoice_id: invoice.id,
      description: i.description,
      quantity: Number.parseFloat(i.quantity),
      unit_price: Number.parseFloat(i.unit_price),
      total: Number.parseFloat(i.quantity) * Number.parseFloat(i.unit_price)
    }))

    if (newItems.length) {
      const { error: insErr } = await supabase.from('invoice_items').insert(newItems)
      if (insErr) { alert(`Could not save the new line items (${insErr.message}). This invoice currently has NO items — please reopen and re-enter them.`); setSaving(false); return }
    }

    const newTotal = newItems.reduce((s, i) => s + i.total, 0)
    // Recompute status against what's actually been paid so far, instead
    // of leaving a stale status from before the edit.
    const newStatus =
      invoice.status === 'cancelled' ? 'cancelled' :
      totalPaid <= 0.01 ? 'unpaid' :
      totalPaid >= newTotal - 0.01 ? 'paid' : 'partial'

    const { error: totalErr } = await supabase
      .from('invoices')
      .update({ total: newTotal, subtotal: newTotal, status: newStatus })
      .eq('id', invoice.id)
    if (totalErr) { alert(totalErr.message); setSaving(false); return }

    setItems(newItems)
    setInvoice(prev => ({ ...prev, ...editForm, total: newTotal, status: newStatus }))
    setShowEdit(false)
    setSaving(false)
    onUpdated(newStatus)
  }

  async function cancelInvoice() {
    if (!cancelReason.trim()) return alert('Please enter a reason')
    setSaving(true)
    const { error } = await supabase.from('invoices').update({
      status: 'cancelled',
      cancel_reason: cancelReason,
      cancelled_at: new Date().toISOString()
    }).eq('id', invoice.id)
    if (error) {
      alert(`Could not cancel invoice: ${error.message}`)
      setSaving(false)
      return
    }
    setInvoice(prev => ({ ...prev, status: 'cancelled', cancel_reason: cancelReason }))
    setShowCancel(false)
    setSaving(false)
    onUpdated('cancelled')
  }

  function addEditItem() {
    setEditItems(prev => [...prev, { description: '', quantity: '1', unit_price: '' }])
  }

  function removeEditItem(idx) {
    setEditItems(prev => prev.filter((_, i) => i !== idx))
  }

  function updateEditItem(idx, field, value) {
    setEditItems(prev => prev.map((it, i) => i === idx ? { ...it, [field]: value } : it))
  }

  function openPaymentModal() {
    setPayForm({ amount: String(remaining), method: 'cash', notes: '' })
    setShowPayment(true)
  }

  function openEditModal() {
    const mapped = items.map(i => ({
      description: i.description,
      quantity: String(i.quantity),
      unit_price: String(i.unit_price),
    }))
    setEditItems(mapped)
    setShowEdit(true)
  }

  // Builds a real PDF file and downloads it. If this browser can't render
  // it (rare), fall back to the print window so the user is never stuck.
  async function downloadPdf() {
    if (pdfBusy) return
    setPdfBusy(true)
    // A payment recorded in this session may be by someone we haven't loaded yet.
    const known = { ...people }
    const missing = [...new Set([invoice.created_by, ...payments.map(p => p.received_by)].filter(id => id && !known[id]))]
    if (missing.length) {
      const { data: profs } = await supabase.from('profiles').select('id, full_name, role').in('id', missing)
      for (const p of profs || []) known[p.id] = p
      setPeople(known)
    }
    const data = {
      invoice: { ...invoice, verify_token: verifyToken },
      items,
      payments: payments.map(p => ({ ...p, received_by_name: known[p.received_by]?.full_name || '' })),
      issuer: known[invoice.created_by] || null,
    }
    try {
      await downloadInvoicePdf(data)
    } catch (err) {
      console.error('[InvoiceDetail] PDF generation failed, using print fallback:', err)
      try { await printInvoiceFallback(data) } catch (e2) { alert(e2.message || 'Could not create the PDF.') }
    } finally {
      setPdfBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#050D1A] overflow-y-auto">
      <div className="sticky top-0 z-10 bg-[#080F1E] border-b border-slate-800 px-4 py-3 flex items-center gap-2">
        <button onClick={onClose} className="text-slate-400 hover:text-slate-200"><X size={22} /></button>
        <div className="flex-1 min-w-0">
          <p className="text-slate-100 font-bold text-sm">{invoice.invoice_no}</p>
          <p className="text-slate-500 text-xs">{invoice.candidates?.full_name}</p>
        </div>
        <button onClick={downloadPdf} disabled={loading || pdfBusy || !!loadError} className="flex items-center gap-1 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-300 px-3 py-2 rounded-xl text-xs font-semibold">
          <Download size={13} /> {pdfBusy ? 'Preparing…' : 'PDF'}
        </button>
        {!loadError && invoice.status !== 'cancelled' && invoice.status !== 'paid' && (
          <button onClick={openEditModal} className="flex items-center gap-1 bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-2 rounded-xl text-xs font-semibold">
            <Pencil size={13} /> Edit
          </button>
        )}
      </div>

      <div className="p-4 flex flex-col gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3">
            <span className={`text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full ${STATUS_COLOR[invoice.status] || 'bg-slate-700 text-slate-300'}`}>{invoice.status}</span>
            <p className="text-slate-500 text-xs">{new Date(invoice.issued_at).toLocaleDateString()}</p>
          </div>
          <div className="grid grid-cols-2 gap-3 mb-3">
            {invoice.due_date && (
              <div>
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">Due Date</p>
                <p className="text-slate-200 text-sm font-semibold">{new Date(invoice.due_date).toLocaleDateString()}</p>
              </div>
            )}
            <div>
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">Total</p>
              <p className="text-indigo-400 text-lg font-extrabold">৳{(Number.parseFloat(invoice.total)||0).toLocaleString()}</p>
            </div>
          </div>
          {loadError && (
            <p role="alert" className="text-red-400 text-sm bg-red-500/10 rounded-xl p-3">
              Could not load payments: {loadError}. Close this invoice and open it again before taking money.
            </p>
          )}
          {!loadError && invoice.status !== 'cancelled' && (
            <div className="mt-1">
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-emerald-400 font-semibold">Paid ৳{totalPaid.toLocaleString()}</span>
                <span className="text-slate-500">Remaining ৳{remaining.toLocaleString()}</span>
              </div>
              <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
                <div className="h-full bg-gradient-to-r from-emerald-500 to-teal-500 rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(100, (totalPaid / (Number.parseFloat(invoice.total) || 1)) * 100)}%` }} />
              </div>
            </div>
          )}
          {people[invoice.created_by]?.full_name && (
            <p className="text-slate-500 text-xs mb-3">Issued by <span className="text-slate-300 font-semibold">{people[invoice.created_by].full_name}</span></p>
          )}
          {invoice.cancel_reason && (
            <div className="mt-3 bg-red-500/10 rounded-xl p-3">
              <p className="text-xs text-red-400 font-semibold">Cancel Reason: {invoice.cancel_reason}</p>
            </div>
          )}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800">
            <h3 className="text-sm font-bold text-slate-300">Items</h3>
          </div>
          {loading ? (
            <Spinner size="w-6 h-6" />
          ) : (
            <ul>
              {items.map((item, i) => (
                <li key={item.id} className={`px-4 py-3 flex items-center justify-between ${i < items.length - 1 ? 'border-b border-slate-800' : ''}`}>
                  <div>
                    <p className="text-slate-200 text-sm font-semibold">{item.description}</p>
                    <p className="text-slate-500 text-xs">{item.quantity} × ৳{(Number.parseFloat(item.unit_price)||0).toLocaleString()}</p>
                  </div>
                  <p className="text-slate-100 text-sm font-bold">৳{(Number.parseFloat(item.total)||0).toLocaleString()}</p>
                </li>
              ))}
              <li className="px-4 py-3 flex items-center justify-between bg-indigo-500/10">
                <p className="text-indigo-300 text-sm font-bold">Total</p>
                <p className="text-indigo-400 text-base font-extrabold">৳{(Number.parseFloat(invoice.total)||0).toLocaleString()}</p>
              </li>
            </ul>
          )}
        </div>

        {invoice.notes && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Notes</p>
            <p className="text-slate-300 text-sm">{invoice.notes}</p>
          </div>
        )}

        {payments.length > 0 && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800">
              <h3 className="text-sm font-bold text-slate-300">Payments</h3>
            </div>
            <ul>
              {payments.map((p, i) => (
                <li key={p.id || `payment-${i}`} className={`flex items-center justify-between px-4 py-3 ${i < payments.length - 1 ? 'border-b border-slate-800' : ''}`}>
                  <div>
                    <p className="text-slate-200 text-sm font-semibold capitalize">{p.method?.replace('_', ' ')}</p>
                    <p className="text-slate-500 text-xs">{new Date(p.created_at).toLocaleDateString()}{p.receipt_no ? ` · ${p.receipt_no}` : ''}{people[p.received_by]?.full_name ? ` · by ${people[p.received_by].full_name}` : ''}</p>
                  </div>
                  <p className="text-emerald-400 font-bold text-sm">৳{(Number.parseFloat(p.amount)||0).toLocaleString()}</p>
                </li>
              ))}
            </ul>
          </div>
        )}

        {!loadError && invoice.status !== 'cancelled' && invoice.status !== 'paid' && (
          <div className="flex flex-col gap-3">
            <button onClick={openPaymentModal}
              className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold py-3.5 rounded-2xl shadow-lg shadow-emerald-500/20">
              <Plus size={18} /> Record Payment
            </button>
            <button onClick={() => setShowCancel(true)}
              className="w-full flex items-center justify-center gap-2 text-red-400 hover:bg-red-500/10 font-semibold py-3 rounded-2xl transition-colors">
              <XCircle size={16} /> Cancel Invoice
            </button>
          </div>
        )}

        {invoice.status === 'paid' && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 flex items-center gap-3">
            <CheckCircle size={24} className="text-emerald-400 flex-none" />
            <div>
              <p className="text-emerald-400 font-bold text-sm">Fully Paid</p>
              <p className="text-slate-500 text-xs mt-0.5">৳{(Number.parseFloat(invoice.total)||0).toLocaleString()} received</p>
            </div>
          </div>
        )}

        {!loadError && verifyToken && payments.length > 0 && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center gap-4">
            <img src={qrDataUrl(verifyUrl(verifyToken))} alt="QR code to check this invoice" className="w-28 h-28 rounded-lg bg-white" />
            <div className="min-w-0">
              <p className="text-slate-200 font-bold text-sm">Scan to check</p>
              <p className="text-slate-500 text-xs mt-0.5">Shows invoice number, date, amounts and status only.</p>
              <a href={verifyUrl(verifyToken)} target="_blank" rel="noopener noreferrer" className="text-indigo-400 text-xs font-semibold underline">Open the check page</a>
            </div>
          </div>
        )}

        {invoice.status === 'cancelled' && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-4 flex items-center gap-3">
            <XCircle size={24} className="text-red-400 flex-none" />
            <div>
              <p className="text-red-400 font-bold text-sm">Invoice Cancelled</p>
              <p className="text-slate-500 text-xs mt-0.5">{invoice.cancel_reason || 'No reason provided'}</p>
            </div>
          </div>
        )}
      </div>

      {/* Record Payment Modal */}
      {showPayment && (
        <div className="fixed inset-0 bg-black/70 flex items-end z-50">
          <div className="bg-[#0d1526] rounded-t-2xl w-full p-5 pb-24">
            <h2 className="text-lg font-bold text-slate-100 mb-1">Record Payment</h2>
            <p className="text-slate-500 text-xs mb-4">Remaining: ৳{remaining.toLocaleString()}</p>
            {unsigned && <p className="text-amber-400 text-xs mb-3">This worker has not signed a cost sheet yet. Get it signed before taking money.</p>}
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <label htmlFor="pay-amount" className="text-xs text-slate-500 font-semibold">Amount (৳) *</label>
                <input id="pay-amount" type="number" min="0" value={payForm.amount} onChange={e => setPayForm(p => ({...p, amount: e.target.value}))}
                  className="bg-slate-800 border border-slate-700 text-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-indigo-500"/>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="pay-method" className="text-xs text-slate-500 font-semibold">Method</label>
                <select id="pay-method" value={payForm.method} onChange={e => setPayForm(p => ({...p, method: e.target.value}))}
                  className="bg-slate-800 border border-slate-700 text-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-indigo-500">
                  {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m.replace('_', ' ')}</option>)}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="pay-notes" className="text-xs text-slate-500 font-semibold">Notes</label>
                <input id="pay-notes" value={payForm.notes} onChange={e => setPayForm(p => ({...p, notes: e.target.value}))} placeholder="Optional"
                  className="bg-slate-800 border border-slate-700 text-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-indigo-500"/>
              </div>
              <div className="flex gap-3 mt-1">
                <button onClick={() => setShowPayment(false)} className="flex-1 border border-slate-700 text-slate-300 rounded-xl py-2.5 text-sm font-semibold">Cancel</button>
                <button onClick={recordPayment} disabled={paying}
                  className="flex-1 bg-emerald-600 text-white rounded-xl py-2.5 text-sm font-bold disabled:opacity-50">
                  {paying ? 'Saving…' : 'Record'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {showEdit && (
        <div className="fixed inset-0 bg-black/70 flex items-end z-50">
          <div className="bg-[#0d1526] rounded-t-2xl w-full p-5 max-h-[82vh] overflow-y-auto pb-24">
            <h2 className="text-lg font-bold text-slate-100 mb-4">Edit Invoice</h2>
            <div className="mb-3">
              <label htmlFor="edit-due-date" className="text-sm text-slate-400">Due Date</label>
              <input id="edit-due-date" type="date" value={editForm.due_date} onChange={e => setEditForm({...editForm, due_date: e.target.value})}
                className="w-full bg-slate-800 border border-slate-700 text-slate-200 rounded-lg p-2 mt-1" />
            </div>
            <div className="mb-3">
              <label htmlFor="edit-notes" className="text-sm text-slate-400">Notes</label>
              <textarea id="edit-notes" value={editForm.notes} onChange={e => setEditForm({...editForm, notes: e.target.value})} rows={2}
                className="w-full bg-slate-800 border border-slate-700 text-slate-200 rounded-lg p-2 mt-1 resize-none" />
            </div>
            <div className="mb-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-slate-400">Items</span>
                <button onClick={addEditItem}
                  className="text-xs text-indigo-400 font-bold">+ Add Item</button>
              </div>
              {editItems.map((item, idx) => (
                <div key={item.id || `edit-item-${idx}`} className="flex flex-col gap-1 mb-3 bg-slate-800 rounded-xl p-3">
                  <input value={item.description} onChange={e => updateEditItem(idx, 'description', e.target.value)}
                    placeholder="Description" className="bg-slate-700 border border-slate-600 text-slate-200 rounded-lg p-2 text-sm" />
                  <div className="flex gap-2">
                    <input value={item.quantity} onChange={e => updateEditItem(idx, 'quantity', e.target.value)}
                      placeholder="Qty" type="number" min="0" className="bg-slate-700 border border-slate-600 text-slate-200 rounded-lg p-2 text-sm w-1/3" />
                    <input value={item.unit_price} onChange={e => updateEditItem(idx, 'unit_price', e.target.value)}
                      placeholder="Price" type="number" min="0" className="bg-slate-700 border border-slate-600 text-slate-200 rounded-lg p-2 text-sm w-1/3" />
                    <button onClick={() => removeEditItem(idx)}
                      className="text-red-400 text-sm w-1/3">Remove</button>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex gap-3 mt-4">
              <button onClick={() => setShowEdit(false)} className="flex-1 border border-slate-700 text-slate-300 rounded-lg py-2">Cancel</button>
              <button onClick={saveEdit} disabled={saving} className="flex-1 bg-indigo-600 text-white rounded-lg py-2">{saving ? 'Saving...' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Modal */}
      {showCancel && (
        <div className="fixed inset-0 bg-black/70 flex items-end z-50">
          <div className="bg-[#0d1526] rounded-t-2xl w-full p-6">
            <h2 className="text-lg font-bold text-slate-100 mb-2">Cancel Invoice</h2>
            <p className="text-slate-400 text-sm mb-4">This cannot be undone. Please provide a reason.</p>
            <textarea value={cancelReason} onChange={e => setCancelReason(e.target.value)} placeholder="Reason for cancellation..." rows={3}
              className="w-full bg-slate-800 border border-slate-700 text-slate-200 rounded-lg p-2 mb-4 resize-none" />
            <div className="flex gap-3">
              <button onClick={() => setShowCancel(false)} className="flex-1 border border-slate-700 text-slate-300 rounded-lg py-2">Back</button>
              <button onClick={cancelInvoice} disabled={saving} className="flex-1 bg-red-600 text-white rounded-lg py-2">{saving ? 'Cancelling...' : 'Confirm Cancel'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

InvoiceDetail.propTypes = {
  invoice: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
    invoice_no: PropTypes.string,
    receipt_no: PropTypes.string,
    due_date: PropTypes.string,
    notes: PropTypes.string,
    total: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    status: PropTypes.string,
    issued_at: PropTypes.string,
    cancel_reason: PropTypes.string,
    candidates: PropTypes.shape({ full_name: PropTypes.string }),
  }).isRequired,
  onClose: PropTypes.func.isRequired,
  onUpdated: PropTypes.func.isRequired,
}
