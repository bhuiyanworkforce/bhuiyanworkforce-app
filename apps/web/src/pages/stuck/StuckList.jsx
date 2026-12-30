import Paged from '../../components/Paged'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { fetchAll } from '../../lib/fetchAll'
import { visaStepLabel } from '../../lib/visaProcesses'
import { ListSkeleton } from '../../components/Skeleton'

const STUCK_DAYS = 14
const daysSince = d => Math.floor((Date.now() - new Date(d).getTime()) / 86400000)

function findStuck(visas, passports) {
  const open = visas.filter(v => !['rejected', 'cancelled'].includes(v.status) && v.step_key !== 'arrived')
  // A candidate with an open visa file is judged by the visa step, not the passport stage.
  const hasVisa = new Set(open.map(v => v.candidate_id))
  const rows = [
    ...open.map(v => ({
      key: `v-${v.id}`, to: '/visa', person: v.candidates, since: v.stage_changed_at,
      stage: `${v.country || 'Visa'}: ${visaStepLabel(v)}`,
    })),
    ...passports
      .filter(p => !['returned', 'cancelled', 'traveling'].includes(p.status) && !hasVisa.has(p.candidate_id))
      .map(p => ({
        key: `p-${p.id}`, to: '/passports', person: p.candidates, since: p.stage_changed_at,
        stage: `Passport ${p.passport_no}: ${String(p.status || 'received').replaceAll('_', ' ')}`,
      })),
  ]
  return rows
    .filter(r => r.since && !r.person?.archived_at && r.person?.status !== 'cancelled' && daysSince(r.since) >= STUCK_DAYS)
    .sort((a, b) => new Date(a.since) - new Date(b.since))
}

export default function StuckList() {
  const navigate = useNavigate()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const read = table => fetchAll((from, to) => supabase.from(table)
      .select('*, candidates(full_name, phone, status, archived_at)').order('id').range(from, to))
    Promise.all([read('visa_applications'), read('passports')])
      .then(([v, p]) => setRows(findStuck(v, p)))
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
  }, [])

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-100">Stuck</h1>
        <p className="text-slate-500 text-sm">{rows.length} with no movement for {STUCK_DAYS} days or more</p>
      </div>
      {error && <p className="text-red-400 text-sm">Could not load: {error}</p>}
      {loading ? <ListSkeleton rows={6} hasSearch={false} hasTabs={false} /> : (
        <Paged items={rows}>{pageRows => (
<ul className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          {!rows.length && !error && <li className="text-center text-slate-600 py-10 text-sm">Nothing is stuck</li>}
          {pageRows.map(r => (
            <li key={r.key} className="border-b border-slate-800 last:border-0">
              <button type="button" onClick={() => navigate(r.to)} className="w-full text-left flex items-center justify-between gap-3 px-4 py-3">
                <span className="min-w-0">
                  <span className="block text-slate-200 text-sm font-semibold truncate">{r.person?.full_name || 'No name'}</span>
                  <span className="block text-slate-500 text-xs">{r.stage}</span>
                </span>
                <span className={`flex-none text-xs font-bold px-2 py-1 rounded-full ${daysSince(r.since) >= 30 ? 'bg-red-500/20 text-red-400' : 'bg-amber-500/20 text-amber-400'}`}>
                  {daysSince(r.since)}d
                </span>
              </button>
            </li>
          ))}
        </ul>
)}</Paged>
      )}
    </div>
  )
}
