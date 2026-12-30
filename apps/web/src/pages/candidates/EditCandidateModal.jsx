import PropTypes from 'prop-types'
import { useState, useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../hooks/useAuth'
import { X } from 'lucide-react'
import OtherCategoryInput from '../../components/OtherCategoryInput'
import { isOtherCategory } from '../../lib/jobCategory'

export default function EditCandidateModal({ candidate, onClose, onSaved }) {
  const { profile } = useAuth()
  // Owner-assigned candidates: only the owner can give them
  // to a sub agent; the database enforces this too.
  const isOwner = profile?.role === 'owner'
  const ownerAssigned = !!candidate.owner_assigned
  const subAgentLocked = ownerAssigned && !isOwner
  const fromWebsite = candidate.source === 'website'
  const initialChoice = candidate.sub_agent_id || (ownerAssigned ? 'owner' : '')
  const [form, setForm] = useState({
    full_name:     candidate.full_name     || '',
    phone:         candidate.phone         || '',
    nationality:   candidate.nationality   || 'Bangladeshi',
    address:       candidate.address       || '',
    date_of_birth: candidate.date_of_birth || '',
    sub_agent_id:      initialChoice,
    job_category_id:   candidate.job_category_id   || '',
  })
  const [agents, setAgents]   = useState([])
  const [categories, setCategories] = useState([])
  const [saving, setSaving]   = useState(false)
  const [error,  setError]    = useState('')
  const set = (k, v) => setForm(p => ({ ...p, [k]: v }))
  const [otherRole, setOtherRole] = useState(candidate.specific_role || '')
  const otherSelected = isOtherCategory(categories.find(c => c.id === form.job_category_id))

  // FIX: Escape key closes the modal (WCAG 2.1 SC 1.4.13)
  useEffect(() => {
    function handleKey(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  useEffect(() => {
    supabase.from('sub_agents').select('id, full_name').order('full_name')
      .then(({ data }) => setAgents(data || []))
    supabase.from('job_categories').select('id, name, icon').order('sort_order')
      .then(({ data }) => setCategories(data || []))
  }, [])

  async function handleSave() {
    if (!form.full_name.trim()) { setError('Name is required'); return }
    // An older website candidate may sit under Other with no text; don't block other edits for that.
    const categoryChanged = (form.job_category_id || '') !== (candidate.job_category_id || '')
    if (otherSelected && !otherRole.trim() && (categoryChanged || candidate.specific_role)) {
      setError('Write the exact job category')
      return
    }
    setSaving(true)
    setError('')
    // Empty optional fields must be sent as null, not '' — Postgres rejects an
    // empty string for a date column ("invalid input syntax for type date"),
    // which made every edit fail for candidates with no date of birth.
    // The sub agent is not part of this update. It is saved separately below,
    // through the function that applies the website-candidate rule.
    const { sub_agent_id: newSubAgent, ...rest } = form
    const payload = {
      ...rest,
      name: form.full_name,
      date_of_birth: form.date_of_birth || null,
      job_category_id: form.job_category_id || null,
      ...(otherSelected && { specific_role: otherRole.trim() || null }),
    }

    const changedOther =
      ['full_name', 'phone', 'nationality', 'address'].some(k => (form[k] || '') !== (candidate[k] || '')) ||
      (form.date_of_birth || '') !== (candidate.date_of_birth || '') ||
      (form.job_category_id || '') !== (candidate.job_category_id || '') ||
      (otherSelected && otherRole.trim() !== (candidate.specific_role || ''))

    if (changedOther) {
      const { data: rows, error: err } = await supabase
        .from('candidates')
        .update(payload)
        .eq('id', candidate.id)
        .select('id')
      if (err) { setError(err.message); setSaving(false); return }
      // A role that may not edit this candidate gets no error from the
      // database, just no row. Say so instead of closing as if it saved.
      if (!rows || rows.length === 0) {
        setError('You can only edit the details of candidates you added. You can still change the sub agent.')
        setSaving(false)
        return
      }
    }

    let savedSubAgent = candidate.sub_agent_id || null
    let savedOwnerAssigned = ownerAssigned
    if (newSubAgent !== initialChoice && !subAgentLocked) {
      savedSubAgent = newSubAgent === 'owner' ? null : newSubAgent || null
      if (isOwner) {
        // Website candidates stay locked to the owner even when a sub agent is set.
        savedOwnerAssigned = newSubAgent === 'owner' || (fromWebsite && ownerAssigned)
        const { data: rows, error: err } = await supabase
          .from('candidates')
          .update({ sub_agent_id: savedSubAgent, owner_assigned: savedOwnerAssigned })
          .eq('id', candidate.id)
          .select('id')
        if (err || !rows?.length) { setError(err?.message || 'Could not change the sub agent.'); setSaving(false); return }
      } else {
        const { error: err } = await supabase.rpc('assign_candidate_sub_agent', {
          p_candidate_id: candidate.id,
          p_sub_agent_id: savedSubAgent,
        })
        if (err) { setError(err.message); setSaving(false); return }
      }
    }

    onSaved({
      ...candidate,
      ...payload,
      sub_agent_id: savedSubAgent,
      owner_assigned: savedOwnerAssigned,
      sub_agents: savedSubAgent ? agents.find(a => a.id === savedSubAgent) || null : null,
    })
  }

  // The mapped fields — each gets an explicit id so <label htmlFor> can reference it
  const TEXT_FIELDS = [
    { label: 'Full Name',    key: 'full_name',   type: 'text', placeholder: 'Enter full name' },
    { label: 'Phone',        key: 'phone',        type: 'tel',  placeholder: 'Phone number'    },
    { label: 'Nationality',  key: 'nationality',  type: 'text', placeholder: 'e.g. Bangladeshi'},
    { label: 'Address',      key: 'address',      type: 'text', placeholder: 'Home address'    },
  ]

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-sm max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 sticky top-0 bg-slate-900">
          <h2 className="text-base font-bold text-slate-100">Edit Candidate</h2>
          <button onClick={onClose}><X size={20} className="text-slate-500" /></button>
        </div>

        <div className="p-5 flex flex-col gap-4">
          {error && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-xs rounded-xl px-4 py-3">
              {error}
            </div>
          )}

          {/* FIX L44–L56 & L58 & L63: each label now has htmlFor matching the input's id */}
          {TEXT_FIELDS.map(({ label, key, type, placeholder }) => (
            <div key={key}>
              <label
                htmlFor={`edit-candidate-${key}`}
                className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1.5"
              >
                {label}
              </label>
              <input
                id={`edit-candidate-${key}`}
                type={type}
                placeholder={placeholder}
                value={form[key]}
                onChange={e => set(key, e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>
          ))}

          {/* FIX L58: label associated via htmlFor + id */}
          <div>
            <label
              htmlFor="edit-candidate-date_of_birth"
              className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1.5"
            >
              Date of Birth
            </label>
            <input
              id="edit-candidate-date_of_birth"
              type="date"
              value={form.date_of_birth}
              onChange={e => set('date_of_birth', e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* FIX L63: label associated via htmlFor + id */}
          <div>
            <label
              htmlFor="edit-candidate-sub_agent_id"
              className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1.5"
            >
              Sub Agent
            </label>
            <select
              id="edit-candidate-sub_agent_id"
              value={form.sub_agent_id}
              onChange={e => set('sub_agent_id', e.target.value)}
              disabled={subAgentLocked}
              className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm text-slate-100 focus:outline-none focus:border-emerald-500 disabled:opacity-60"
            >
              {!(fromWebsite && ownerAssigned) && <option value="">No sub agent</option>}
              {(isOwner || ownerAssigned) && <option value="owner">Owner</option>}
              {agents.map(a => <option key={a.id} value={a.id}>{a.full_name}</option>)}
            </select>
            {subAgentLocked && (
              <p className="text-amber-400 text-xs mt-1.5">
                This candidate is assigned to the owner. Only the owner can change this.
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="edit-candidate-job_category_id"
              className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1.5"
            >
              Job Category
            </label>
            <select
              id="edit-candidate-job_category_id"
              value={form.job_category_id}
              onChange={e => set('job_category_id', e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
            >
              <option value="">No job category</option>
              {categories.map(c => <option key={c.id} value={c.id}>{c.icon ? `${c.icon} ` : ''}{c.name}</option>)}
            </select>
          </div>

          {otherSelected && <OtherCategoryInput id="edit-candidate-other_category" value={otherRole} onChange={setOtherRole} />}

          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold py-3 rounded-xl disabled:opacity-50 mt-1"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  )
}

// FIX L5 (×10) & L30: PropTypes for all props and nested candidate fields
EditCandidateModal.propTypes = {
  candidate: PropTypes.shape({
    id:            PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
    full_name:     PropTypes.string,
    phone:         PropTypes.string,
    nationality:   PropTypes.string,
    address:       PropTypes.string,
    date_of_birth: PropTypes.string,
    sub_agent_id:      PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    owner_assigned:    PropTypes.bool,
    source:            PropTypes.string,
  }).isRequired,
  onClose: PropTypes.func.isRequired,
  onSaved: PropTypes.func.isRequired,
}
