import PropTypes from 'prop-types'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { safeDelete } from '../../lib/utils'
import { PREFERRED_COUNTRIES } from '../../lib/constants'
import { visaProcess, currentStepIndex } from '../../lib/visaProcesses'
import VisaExtras from './VisaExtras'
import VisaChecklist from './VisaChecklist'
import { useChecklist } from '../../hooks/useChecklist'
import { missingForStep } from '../../lib/checklist'
import { useAuth } from '../../context/AuthContext'
import EmployerSelect from './EmployerSelect'
import { X, CheckCircle, Circle, Clock, AlertCircle, Edit2, Save, Trash2 } from 'lucide-react'

const STATUS_COLOR = {
  draft:      'bg-slate-500/15 text-slate-400',
  submitted:  'bg-indigo-500/15 text-indigo-400',
  in_review:  'bg-amber-500/15 text-amber-400',
  at_embassy: 'bg-violet-500/15 text-violet-400',
  approved:   'bg-emerald-500/15 text-emerald-400',
  rejected:   'bg-red-500/15 text-red-400',
}

// Extracted helpers to fix nested ternary warnings (L145, L147, L148, L151 x2)
function getStepIcon(done, active) {
  if (done) return <CheckCircle size={18} className="text-emerald-400 flex-none" />
  if (active) return <Clock size={18} className="text-amber-400 flex-none" />
  return <Circle size={18} className="text-slate-600 flex-none" />
}

function getStepLabelClass(active, done) {
  if (active) return 'text-sm font-semibold text-amber-300'
  if (done) return 'text-sm font-semibold text-emerald-400'
  return 'text-sm font-semibold text-slate-500'
}

function getStepBgClass(active, done) {
  const base = 'flex items-center gap-3 p-3 rounded-xl transition-colors text-left '
  if (active) return base + 'bg-amber-500/10 border border-amber-500/30'
  if (done) return base + 'bg-emerald-500/5'
  return base + 'bg-slate-800/50'
}

export default function VisaDetail({ visa: initialVisa, onClose, onUpdated, viewOnly = false }) {
  const [visa, setVisa] = useState(initialVisa)
  const [advancing, setAdvancing] = useState(false)
  const [editing, setEditing] = useState(false)
  const [editForm, setEditForm] = useState({
    visa_type: initialVisa.visa_type || '',
    country:   initialVisa.country   || '',
    deadline:  initialVisa.deadline  || '',
    notes:     initialVisa.notes     || '',
    employer_id: initialVisa.employer_id || '',
  })
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const { profile } = useAuth()
  const [employerName, setEmployerName] = useState('')
  useEffect(() => {
    if (viewOnly || !visa.employer_id) { setEmployerName(''); return }
    supabase.rpc('employer_options').then(({ data }) => setEmployerName(data?.find(e => e.id === visa.employer_id)?.company_name || ''))
  }, [visa.employer_id, viewOnly])

  function reject(type) {
    const reason = window.prompt(`${type}: reason?`)
    if (reason === null) return
    moveTo({ status: 'rejected', step_key: null, rejection_type: type, rejection_reason: reason.trim() || null })
  }

  async function handleDelete() {
    const result = await safeDelete(supabase, 'visa_applications', 'id', visa.id)
    if (!result.ok) { alert(result.message); return }
    onUpdated()
    onClose()
  }

  const process = visaProcess(visa.country)
  const rejected = visa.status === 'rejected'
  const currentIndex = rejected ? -1 : currentStepIndex(visa)
  const nextStep = rejected ? null : process.steps[currentIndex + 1]

  // A blocked write (RLS) returns no error and no row, so ask for the row back.
  async function update(patch) {
    const { data, error } = await supabase.from('visa_applications').update(patch).eq('id', visa.id).select('id')
    if (error) { alert(error.code === '23505' ? 'This worker already has an active employer.' : `Could not save: ${error.message}`); return false }
    if (!data?.length) { alert('Not saved. Your account does not have permission to change this application.'); return false }
    setVisa(v => ({ ...v, ...patch }))
    onUpdated(patch)
    return true
  }

  async function moveTo(patch) {
    setAdvancing(true)
    await update(patch)
    setAdvancing(false)
  }

  const checklist = useChecklist(visa, !viewOnly && Boolean(visa.candidate_id))

  // Missing documents warn, they never block: real cases can run ahead of paperwork.
  function goToStep(step) {
    if (process.steps.indexOf(step) > currentIndex) {
      let warning = ''
      if (checklist.loading || checklist.error) {
        warning = 'The checklist could not be checked.'
      } else {
        const missing = missingForStep(checklist.items, checklist.records, visa.country, step.key)
        if (missing.length) warning = `Still missing:\n• ${missing.map(i => i.name).join('\n• ')}`
      }
      if (warning && !window.confirm(`${warning}\n\nMove to "${step.label}" anyway?`)) return
    }
    moveTo({ status: step.status, step_key: step.key, rejection_type: null, rejection_reason: null })
  }

  async function saveEdit() {
    setSaving(true)
    const patch = { ...editForm, deadline: editForm.deadline || null, employer_id: editForm.employer_id || null }
    // A new country means a different process, so the old step no longer applies.
    if (patch.country !== visa.country) patch.step_key = null
    if (await update(patch)) setEditing(false)
    setSaving(false)
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#050D1A] flex flex-col">
      <div className="flex items-center justify-between px-4 py-4 border-b border-slate-800 bg-[#080F1E]">
        <div className="flex items-center gap-3">
          <button onClick={onClose}><X size={20} className="text-slate-400"/></button>
          <div>
            <h2 className="text-slate-100 font-bold text-base">{visa.candidates?.full_name || 'Visa Application'}</h2>
            <span className={"text-[10px] font-bold uppercase px-2 py-0.5 rounded-full " + (STATUS_COLOR[visa.status] || 'bg-slate-700 text-slate-300')}>
              {visa.status?.replace('_', ' ')}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!['owner', 'manager'].includes(profile?.role) ? null : confirmDelete ? (
            <>
              <button onClick={() => setConfirmDelete(false)} className="text-xs text-slate-500 px-2 py-1">Cancel</button>
              <button onClick={handleDelete} className="flex items-center gap-1 bg-red-500/20 text-red-400 px-3 py-1.5 rounded-xl text-xs font-semibold">
                <Trash2 size={13}/> Confirm
              </button>
            </>
          ) : (
            <button onClick={() => setConfirmDelete(true)} className="text-slate-600 hover:text-red-400 transition-colors p-1.5">
              <Trash2 size={16}/>
            </button>
          )}
          {!viewOnly && (
            <button onClick={() => setEditing(e => !e)}
              className={"flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold " + (editing ? 'bg-amber-500/15 text-amber-400' : 'bg-slate-800 text-slate-400')}>
              {editing ? <Save size={13}/> : <Edit2 size={13}/>}
              {editing ? 'Cancel' : 'Edit'}
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">

        {/* Edit Form */}
        {editing && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-3">
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Edit Details</p>
            {[['Visa Type', 'visa_type', 'text']].map(([label, key, type]) => (
              <div key={key}>
                {/* L102 & L107: label associated with a control via htmlFor */}
                <label htmlFor={`edit-${key}`} className="text-xs text-slate-500 block mb-1">{label}</label>
                <input id={`edit-${key}`} type={type} value={editForm[key]} onChange={e => setEditForm(f => ({ ...f, [key]: e.target.value }))}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-amber-500"/>
              </div>
            ))}
            <div>
              <label htmlFor="edit-country" className="text-xs text-slate-500 block mb-1">Country</label>
              <select id="edit-country" value={editForm.country} onChange={e => setEditForm(f => ({ ...f, country: e.target.value }))}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-amber-500">
                {!PREFERRED_COUNTRIES.includes(editForm.country) && <option value={editForm.country}>{editForm.country}</option>}
                {PREFERRED_COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <EmployerSelect country={editForm.country || ''} value={editForm.employer_id} onChange={v => setEditForm(f => ({ ...f, employer_id: v }))} />
            <div>
              <label htmlFor="edit-deadline" className="text-xs text-slate-500 block mb-1">Target date</label>
              <input id="edit-deadline" type="date" value={editForm.deadline} onChange={e => setEditForm(f => ({ ...f, deadline: e.target.value }))}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-amber-500"/>
            </div>
            <div>
              <label htmlFor="edit-notes" className="text-xs text-slate-500 block mb-1">Notes</label>
              <textarea id="edit-notes" value={editForm.notes} onChange={e => setEditForm(f => ({ ...f, notes: e.target.value }))}
                rows={2} className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-amber-500 resize-none"/>
            </div>
            <button onClick={saveEdit} disabled={saving}
              className="w-full bg-gradient-to-r from-amber-500 to-orange-600 text-white font-bold py-2.5 rounded-xl text-sm disabled:opacity-50">
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        )}

        {/* Info */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-2">
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Details</p>
          {[
            ['Visa Type', visa.visa_type],
            ['Country', visa.country],
            ['Employer', employerName],
            ['Outcome', rejected ? visa.rejection_type : null],
            ['Reason', rejected ? visa.rejection_reason : null],
            ['Passport', visa.passports?.passport_no],
            ['Target date', visa.deadline ? new Date(visa.deadline).toLocaleDateString() : null],
            ['Notes', visa.notes],
          ].map(([label, value]) => value ? (
            <div key={label} className="flex justify-between">
              <span className="text-slate-500 text-sm">{label}</span>
              <span className="text-slate-200 text-sm font-medium">{value}</span>
            </div>
          ) : null)}
        </div>

        {!viewOnly && <VisaExtras key={visa.id} visa={visa} onSave={update} showPayments={['owner', 'manager'].includes(profile?.role)} />}

        {!viewOnly && visa.candidate_id && <VisaChecklist candidateId={visa.candidate_id} checklist={checklist} />}

        {/* Workflow */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">{process.name} process</p>
          {rejected && (
            <p className="flex items-center gap-2 text-red-400 text-sm font-semibold bg-red-500/10 border border-red-500/30 px-3 py-2 rounded-xl mb-3">
              <AlertCircle size={16}/> Rejected. {viewOnly ? '' : 'Tap a step to reopen.'}
            </p>
          )}
          <div className="flex flex-col gap-2">
            {process.steps.map((step, i) => {
              const done = !rejected && i < currentIndex
              const active = i === currentIndex
              return (
                <button key={step.key} onClick={() => !active && goToStep(step)} disabled={advancing || viewOnly}
                  className={getStepBgClass(active, done)}>
                  {getStepIcon(done, active)}
                  <div className="flex-1">
                    <p className={getStepLabelClass(active, done)}>{step.label}</p>
                    <p className="text-xs text-slate-600">{step.desc}</p>
                  </div>
                  {active && <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-500/20 text-amber-400">CURRENT</span>}
                </button>
              )
            })}
          </div>
        </div>

        {/* Advance button */}
        {!viewOnly && nextStep && (
          <button onClick={() => goToStep(nextStep)} disabled={advancing}
            className="w-full bg-gradient-to-r from-amber-500 to-orange-600 text-white font-bold py-3 rounded-xl disabled:opacity-50">
            {advancing ? 'Updating...' : 'Advance to ' + nextStep.label}
          </button>
        )}

        {!viewOnly && !rejected && currentIndex < process.steps.findIndex(s => s.key === 'departed') && (
          <div className="grid grid-cols-3 gap-2">
            {['Permit Refused', 'Visa Refused', 'Withdrawn'].map(t => (
              <button key={t} onClick={() => reject(t)} disabled={advancing}
                className="bg-red-500/10 text-red-400 font-bold py-3 rounded-xl text-xs">{t}</button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// Fix: PropTypes validation for visa, onClose, onUpdated (L25 issues)
VisaDetail.propTypes = {
  visa: PropTypes.shape({
    id:         PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
    status:     PropTypes.string,
    step_key:   PropTypes.string,
    visa_type:  PropTypes.string,   // L30
    country:    PropTypes.string,   // L31
    deadline:   PropTypes.string,   // L32
    notes:      PropTypes.string,   // L33
    candidates: PropTypes.shape({ full_name: PropTypes.string }),
    passports:  PropTypes.shape({ passport_no: PropTypes.string }),
  }).isRequired,
  onClose:   PropTypes.func.isRequired,   // L25
  onUpdated: PropTypes.func.isRequired,   // L25
  viewOnly:  PropTypes.bool,
}
