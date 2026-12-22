import PropTypes from 'prop-types'
import { useEffect, useState } from 'react'
import { CheckCircle, Circle, Clock } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import { visaProcess, currentStepIndex } from '../../lib/visaProcesses'

function StepRow({ step, done, active }) {
  let icon = <Circle size={16} className="text-slate-600 flex-none" />
  let color = 'text-slate-500'
  if (done) { icon = <CheckCircle size={16} className="text-emerald-400 flex-none" />; color = 'text-emerald-400' }
  if (active) { icon = <Clock size={16} className="text-amber-400 flex-none" />; color = 'text-amber-300' }
  return (
    <li className={'flex items-center gap-2 px-2 py-1.5 rounded-lg ' + (active ? 'bg-amber-500/10' : '')} aria-current={active ? 'step' : undefined}>
      {icon}
      <span className={'text-sm font-semibold ' + color}>{step.label}</span>
    </li>
  )
}

StepRow.propTypes = {
  step: PropTypes.shape({ label: PropTypes.string }).isRequired,
  done: PropTypes.bool.isRequired,
  active: PropTypes.bool.isRequired,
}

// Read-only view of a candidate's visa steps. Changes are made in the Visa section.
export default function CandidateVisa({ candidateId }) {
  const [visas, setVisas] = useState([])
  const [error, setError] = useState('')
  const { profile } = useAuth()
  const isAgent = profile?.role === 'agent'

  useEffect(() => {
    let cancelled = false
    const query = isAgent
      ? supabase.rpc('sub_agent_visa_progress', { p_candidate: candidateId })
      : supabase.from('visa_applications').select('id,country,visa_type,status,step_key')
        .eq('candidate_id', candidateId).order('created_at', { ascending: false })
    query
      .then(({ data, error: err }) => {
        if (cancelled) return
        if (err) { setError('Could not load the visa steps.'); return }
        setVisas(data || [])
      })
    return () => { cancelled = true }
  }, [candidateId, isAgent])

  if (error) return <p className="text-red-400 text-xs bg-red-500/10 px-3 py-2 rounded-xl">{error}</p>

  return visas.map(visa => {
    const rejected = visa.status === 'rejected'
    const current = rejected ? -1 : currentStepIndex(visa)
    return (
      <div key={visa.id} className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
        <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">
          {visa.country || 'Visa'} {visa.visa_type ? '· ' + visa.visa_type : ''}
        </p>
        {rejected && <p className="text-red-400 text-sm font-semibold bg-red-500/10 px-3 py-2 rounded-xl mb-2">Rejected</p>}
        <ol className="flex flex-col gap-1">
          {visaProcess(visa.country).steps.map((step, i) => (
            <StepRow key={step.key} step={step} done={i < current} active={i === current} />
          ))}
        </ol>
      </div>
    )
  })
}

CandidateVisa.propTypes = {
  candidateId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
}
