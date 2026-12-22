import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const day = n => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA')

// Expired passports, cheques due and job demand deadlines.
// Database access rules decide which rows each role receives.
export default function DueAlertsCard() {
  const [alerts, setAlerts] = useState([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    async function load() {
      const [p, c, j, e] = await Promise.all([
        supabase.from('passports').select('id,passport_no,expiry_date,status,candidates(full_name)').lt('expiry_date', day(0)).order('expiry_date', { ascending: false }),
        supabase.from('cheques').select('id,cheque_no,party_name,due_date').eq('status', 'pending').lte('due_date', day(7)).order('due_date'),
        supabase.from('employer_jobs').select('id,employer_id,job_title,deadline').lte('deadline', day(30)).order('deadline'),
        supabase.rpc('employer_options'),
      ])
      if (p.error || c.error || j.error || e.error) setFailed(true)
      // A job stops alerting once its employer's total demand is filled.
      const open = id => e.data?.some(o => o.id === id && Number(o.assigned) < Number(o.needed))
      setAlerts([
        ...(p.data || []).filter(r => !['returned', 'cancelled'].includes(r.status))
          .map(r => ({ id: r.id, text: `Passport ${r.passport_no} (${r.candidates?.full_name || 'no name'}) expired ${r.expiry_date}` })),
        ...(c.data || []).map(r => ({ id: r.id, text: `Cheque ${r.cheque_no} (${r.party_name}) due ${r.due_date}` })),
        ...(j.data || []).filter(r => open(r.employer_id)).map(r => ({ id: r.id, text: `${r.job_title} hiring deadline ${r.deadline}` })),
      ])
    }
    load()
  }, [])

  if (!alerts.length && !failed) return null
  return (
    <div className="bg-slate-900 border border-red-500/30 rounded-2xl p-4 flex flex-col gap-2">
      <p className="text-xs font-bold text-red-400 uppercase">Due and expired ({alerts.length})</p>
      {failed && <p className="text-red-400 text-sm">Some alerts could not be loaded.</p>}
      {alerts.slice(0, 10).map(a => <p key={a.id} className="text-sm text-slate-200">{a.text}</p>)}
    </div>
  )
}
