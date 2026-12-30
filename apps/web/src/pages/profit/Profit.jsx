import Paged from '../../components/Paged'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { fetchAll } from '../../lib/fetchAll'
import { profitByCandidate } from '../../lib/profit'
import { toCSV, downloadFile } from '../../lib/csv'
import { Download } from 'lucide-react'
import { ListSkeleton } from '../../components/Skeleton'

const taka = n => `৳${Math.round(n).toLocaleString()}`

export default function Profit() {
  const { profile } = useAuth()
  const [data, setData] = useState({ list: [], unlinked: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const read = (table, cols) => fetchAll((from, to) => supabase.from(table).select(cols).order('id').range(from, to))
    Promise.all([
      read('candidates', 'id, full_name'),
      read('invoices', 'id, candidate_id, total, status'),
      read('payments', 'id, invoice_id, amount'),
      read('refunds', 'id, candidate_id, amount, status'),
      read('expenses', 'id, candidate_id, amount'),
    ])
      .then(([candidates, invoices, payments, refunds, expenses]) =>
        setData(profitByCandidate({ candidates, invoices, payments, refunds, expenses })))
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
  }, [])

  if (profile && profile.role !== 'owner') return <p className="text-slate-500 py-12 text-center">Owner only.</p>

  const total = data.list.reduce((s, r) => s + r.profit, 0)

  function exportCsv() {
    const rows = data.list.map(r => ({
      Candidate: r.name, Invoiced: r.invoiced, Received: r.received, Refunded: r.refunded,
      Costs: r.costs, Profit: r.profit, 'Still due': r.due,
    }))
    downloadFile(`\uFEFF${toCSV(rows)}`, 'profit-per-candidate.csv', 'text/csv;charset=utf-8')
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-100">Profit per Candidate</h1>
          <p className="text-slate-500 text-sm">Lowest first</p>
        </div>
        {data.list.length > 0 && (
          <button type="button" onClick={exportCsv} className="flex items-center gap-1 bg-slate-800 text-slate-300 px-3 py-2 rounded-xl text-xs font-semibold">
            <Download size={13} /> CSV
          </button>
        )}
      </div>
      {error && <p className="text-red-400 text-sm">Could not load: {error}</p>}
      {loading ? <ListSkeleton rows={6} hasSearch={false} hasTabs={false} /> : !error && (
        <>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <p className="text-xs text-slate-500 font-semibold uppercase">Across these candidates</p>
            <p className={`text-xl font-extrabold ${total < 0 ? 'text-red-400' : 'text-emerald-400'}`}>{taka(total)}</p>
            {data.unlinked > 0 && (
              <p className="text-amber-400 text-xs mt-1">{taka(data.unlinked)} of expenses are not linked to any candidate, so they are not in these figures.</p>
            )}
          </div>
          <Paged items={data.list}>{pageRows => (
<ul className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
            {!data.list.length && <li className="text-center text-slate-600 py-10 text-sm">No money recorded against candidates yet</li>}
            {pageRows.map(r => (
              <li key={r.id} className="px-4 py-3 border-b border-slate-800 last:border-0">
                <div className="flex justify-between gap-3">
                  <p className="text-slate-200 text-sm font-semibold truncate">{r.name}</p>
                  <p className={`text-sm font-bold flex-none ${r.profit < 0 ? 'text-red-400' : 'text-emerald-400'}`}>{taka(r.profit)}</p>
                </div>
                <p className="text-slate-500 text-xs">
                  Received {taka(r.received)} · Costs {taka(r.costs)}
                  {r.refunded > 0 && ` · Refunded ${taka(r.refunded)}`}
                  {r.due > 0 && ` · Due ${taka(r.due)}`}
                </p>
              </li>
            ))}
          </ul>
)}</Paged>
        </>
      )}
    </div>
  )
}
