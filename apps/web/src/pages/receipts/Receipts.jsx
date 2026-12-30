import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { receiptUrl } from '../../lib/receipts'
import Paged from '../../components/Paged'
import { ListSkeleton } from '../../components/Skeleton'

const SOURCES = [
  { table: 'payments', label: 'Received', when: 'created_at', by: 'received_by', note: r => r.invoices?.invoice_no, select: '*, invoices(invoice_no)' },
  { table: 'expenses', label: 'Paid', when: 'created_at', by: 'created_by', note: r => r.description, select: '*' },
  { table: 'cheques', label: 'Cheque in', when: 'created_at', by: 'created_by', note: r => `#${r.cheque_no} ${r.party_name} (${r.status})`, select: '*' },
]

export default function Receipts() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null) // { id, url }

  useEffect(() => {
    async function load() {
      const [people, ...results] = await Promise.all([
        supabase.from('profiles').select('id, full_name'),
        ...SOURCES.map(s => supabase.from(s.table).select(s.select).not('receipt_path', 'is', null)
          .order(s.when, { ascending: false }).limit(300)),
      ])
      const failed = [people, ...results].find(r => r.error)
      if (failed) { setError('Could not load receipts: ' + failed.error.message); setLoading(false); return }
      const names = Object.fromEntries((people.data || []).map(p => [p.id, p.full_name]))
      setRows(results.flatMap((res, i) => {
        const s = SOURCES[i]
        return (res.data || []).map(r => ({
          id: r.id, label: s.label, when: r[s.when], who: names[r[s.by]] || '', note: s.note(r) || '',
          amount: r.amount, path: r.receipt_path,
        }))
      }).sort((a, b) => String(b.when).localeCompare(String(a.when))))
      setLoading(false)
    }
    load()
  }, [])

  async function view(row) {
    if (open?.id === row.id) { setOpen(null); return }
    const { url, error: err } = await receiptUrl(row.path)
    if (err) { setError('Could not open receipt: ' + err); return }
    setError('')
    setOpen({ id: row.id, url })
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-100">Receipts</h1>
        <p className="text-slate-500 text-sm">Compare each amount with its receipt</p>
      </div>
      {error && <p className="text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">{error}</p>}
      {loading ? <ListSkeleton rows={6} hasSearch={false} hasTabs={false} /> : (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          {rows.length === 0 ? <p className="text-center text-slate-600 py-12 text-sm">No receipts yet</p> : (
            <Paged items={rows}>{pageRows => (
              <ul>
                {pageRows.map(r => (
                  <li key={r.id} className="px-4 py-3 border-b border-slate-800">
                    <button type="button" onClick={() => view(r)} className="w-full flex justify-between gap-3 text-left">
                      <span className="min-w-0">
                        <span className="block text-slate-200 text-sm font-semibold truncate">{r.label} · {r.note}</span>
                        <span className="block text-slate-500 text-xs">{new Date(r.when).toLocaleString()} · {r.who}</span>
                      </span>
                      <span className="text-amber-400 font-bold text-sm flex-none">৳{Number(r.amount).toLocaleString()}</span>
                    </button>
                    {open?.id === r.id && (
                      <div className="mt-2">
                        {!r.path.endsWith('.pdf') && <img src={open.url} alt={`Receipt for ${r.note}`} className="w-full rounded-xl border border-slate-800" />}
                        <a href={open.url} target="_blank" rel="noreferrer" className="text-cyan-400 text-sm underline">Open full receipt</a>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}</Paged>
          )}
        </div>
      )}
    </div>
  )
}
