import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { INVOICE_COMPANY, money, fmtDate } from '../../lib/invoicePdf'

const STATUS = {
  paid:      ['Paid in full', 'bg-emerald-500/15 text-emerald-400'],
  partial:   ['Partly paid', 'bg-amber-500/15 text-amber-400'],
  unpaid:    ['Not paid', 'bg-red-500/15 text-red-400'],
  cancelled: ['Cancelled', 'bg-slate-500/20 text-slate-300'],
}

export default function VerifyInvoice() {
  const { token } = useParams()
  const [state, setState] = useState({ loading: true })

  useEffect(() => {
    supabase.rpc('invoice_verify', { p_token: token }).then(({ data, error }) => {
      // 22P02 = the link is not a valid code. Anything else is a fault, not a fake invoice.
      if (error && error.code !== '22P02') setState({ failed: true })
      else setState({ row: data?.[0] || null })
    })
  }, [token])

  const { loading, failed, row } = state
  const [statusText, statusClass] = STATUS[row?.status] || ['Unknown', 'bg-slate-700 text-slate-300']
  const lines = row ? [
    ['Invoice', row.invoice_no],
    ['Issue date', fmtDate(row.issued_at)],
    ['Total', money(row.total)],
    ['Received', money(row.received)],
    ...(row.status === 'cancelled' ? [] : [['Balance', money(Math.max(0, Number(row.total) - Number(row.received)))]]),
    ...(row.last_payment_at ? [['Last payment', fmtDate(row.last_payment_at)]] : []),
  ] : []

  return (
    <main className="min-h-screen bg-[#050D1A] flex items-center justify-center p-5">
      <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-5">
        <h1 className="text-slate-100 font-extrabold text-lg">{INVOICE_COMPANY.name}</h1>
        <p className="text-slate-500 text-xs mb-4">Invoice check</p>
        {loading && <p className="text-slate-400 text-sm">Checking…</p>}
        {failed && <p className="text-amber-400 text-sm">Could not check right now. Please try again.</p>}
        {!loading && !failed && !row && <p className="text-red-400 text-sm">No invoice matches this code.</p>}
        {row && (
          <>
            <span className={`inline-block text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full mb-3 ${statusClass}`}>{statusText}</span>
            <dl>
              {lines.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 py-2 border-b border-slate-800 last:border-0">
                  <dt className="text-slate-500 text-sm">{k}</dt>
                  <dd className="text-slate-100 text-sm font-semibold text-right">{v}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </div>
    </main>
  )
}
