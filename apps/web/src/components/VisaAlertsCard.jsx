import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const KINDS = [['permit_expires_on', 'Work permit expires'], ['visa_expires_on', 'Visa expires'], ['deadline', 'Target date']]

// Expiries and deadlines within 60 days, including overdue ones.
export default function VisaAlertsCard() {
  const [alerts, setAlerts] = useState([])
  const [error, setError] = useState('')
  useEffect(() => {
    supabase.from('visa_applications').select('id,status,step_key,deadline,permit_expires_on,visa_expires_on,candidates(full_name)')
      .neq('status', 'rejected')
      .then(({ data, error: err }) => {
        if (err) { setError('Could not load visa alerts.'); return }
        const list = data.filter(v => !['departed', 'arrived'].includes(v.step_key)).flatMap(v => KINDS
          // A deadline no longer matters once the visa is approved.
          .filter(([key]) => v[key] && !(key === 'deadline' && v.status === 'approved'))
          .map(([key, label]) => ({ id: v.id + key, name: v.candidates?.full_name, label, date: v[key], days: Math.ceil((new Date(v[key]) - Date.now()) / 86400000) })))
        setAlerts(list.filter(a => a.days <= 60).sort((a, b) => a.days - b.days))
      })
  }, [])

  if (error) return <p className="text-red-400 text-sm">{error}</p>
  if (!alerts.length) return null
  return (
    <div className="bg-slate-900 border border-amber-500/30 rounded-2xl p-4 flex flex-col gap-2">
      <p className="text-xs font-bold text-amber-400 uppercase">Visa alerts ({alerts.length})</p>
      {alerts.slice(0, 8).map(a => (
        <p key={a.id} className="text-sm text-slate-200">
          {a.name} · {a.label} {a.date}
          <span className={a.days < 0 ? 'text-red-400' : 'text-slate-500'}> ({a.days < 0 ? 'overdue' : `${a.days} days`})</span>
        </p>
      ))}
    </div>
  )
}
