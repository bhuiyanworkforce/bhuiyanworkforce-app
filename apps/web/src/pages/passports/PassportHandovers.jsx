import Paged from '../../components/Paged'
import PropTypes from 'prop-types'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { downloadHandoverPdf } from '../../lib/handoverPdf'
import { X, ArrowRightLeft, Download } from 'lucide-react'

const HOLDERS = ['Office', 'Embassy', 'Sub Agent', 'Candidate', 'Other']
const field = 'bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500'

export default function PassportHandovers({ passport, onRecorded }) {
  const { profile } = useAuth()
  const [rows, setRows] = useState([])
  const [loadError, setLoadError] = useState('')
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ to_holder: '', given_by: '', received_by: '', receiver_phone: '', note: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (k, v) => setForm(p => ({ ...p, [k]: v }))

  const staffName = profile?.full_name || ''
  const holderName = passport.candidates?.full_name || ''
  const from = passport.current_location || 'Office'
  const nameFor = holder => {
    if (holder === 'Office') return staffName
    if (holder === 'Candidate') return holderName
    return ''
  }

  async function load() {
    const { data, error: err } = await supabase
      .from('passport_handovers').select('*')
      .eq('passport_id', passport.id)
      .order('handed_at', { ascending: false })
    setLoadError(err ? err.message : '')
    setRows(data || [])
  }
  useEffect(() => { load() }, [passport.id])

  function start() {
    setForm({ to_holder: '', given_by: nameFor(from), received_by: '', receiver_phone: '', note: '' })
    setError('')
    setOpen(true)
  }

  function chooseTo(to) {
    setForm(p => ({
      ...p,
      to_holder: to,
      received_by: nameFor(to),
      receiver_phone: to === 'Candidate' ? passport.candidates?.phone || '' : '',
    }))
  }

  async function receipt(h) {
    try {
      await downloadHandoverPdf({ handover: h, passportNo: passport.passport_no, holderName })
    } catch (err) {
      alert(`Could not create the receipt: ${err.message}`)
    }
  }

  async function save() {
    if (!form.to_holder || !form.given_by.trim() || !form.received_by.trim()) {
      setError('Choose where it goes and fill in both names')
      return
    }
    setSaving(true)
    const { data, error: err } = await supabase
      .from('passport_handovers')
      .insert({
        passport_id: passport.id,
        to_holder: form.to_holder,
        given_by: form.given_by.trim(),
        received_by: form.received_by.trim(),
        receiver_phone: form.receiver_phone.trim() || null,
        note: form.note.trim() || null,
      })
      .select()
      .single()
    setSaving(false)
    if (err) {
      setError(err.code === '42501' ? 'You can only hand over passports you entered. Ask an owner or manager.' : err.message)
      return
    }
    setOpen(false)
    load()
    onRecorded()
    await receipt(data)
  }

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
        <h3 className="text-sm font-bold text-slate-300">Handovers</h3>
        <button type="button" onClick={start} className="flex items-center gap-1 bg-indigo-500/15 text-indigo-300 px-3 py-2 rounded-xl text-xs font-semibold">
          <ArrowRightLeft size={13} /> Hand over
        </button>
      </div>
      {loadError && <p className="px-4 py-3 text-red-400 text-sm">Could not load handovers: {loadError}</p>}
      {!loadError && rows.length === 0 && <p className="text-center text-slate-600 py-6 text-sm">No handovers recorded</p>}
      <Paged items={rows}>{pageRows => (
<ul>
        {pageRows.map(h => (
          <li key={h.id} className="px-4 py-3 border-b border-slate-800 last:border-0 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-slate-200 text-xs font-semibold">{h.from_holder} → {h.to_holder}: {h.received_by}</p>
              <p className="text-slate-600 text-[10px]">{h.receipt_no} · {new Date(h.handed_at).toLocaleString()}</p>
              {h.note && <p className="text-slate-500 text-xs">{h.note}</p>}
            </div>
            <button type="button" onClick={() => receipt(h)} aria-label={`Download receipt ${h.receipt_no}`} className="flex-none p-2 text-slate-400 hover:text-slate-200">
              <Download size={16} />
            </button>
          </li>
        ))}
      </ul>
)}</Paged>

      {open && (
        <div className="fixed inset-0 z-[60] bg-black/70 flex items-end justify-center">
          <div role="dialog" aria-modal="true" aria-labelledby="handover-title" className="bg-[#0D1626] border border-slate-800 rounded-t-2xl w-full max-w-lg max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 sticky top-0 bg-[#0D1626]">
              <h2 id="handover-title" className="text-slate-100 font-bold text-lg">Hand over passport</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close"><X size={20} className="text-slate-400" /></button>
            </div>
            <div className="p-5 pb-24 flex flex-col gap-4">
              {error && <p className="text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">{error}</p>}
              <p className="text-slate-400 text-sm">Now with: <b>{from}</b></p>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-500 font-semibold">Goes to *</span>
                <select value={form.to_holder} onChange={e => chooseTo(e.target.value)} className={field}>
                  <option value="">Choose</option>
                  {HOLDERS.map(h => <option key={h} value={h}>{h}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-500 font-semibold">Given by (name) *</span>
                <input value={form.given_by} onChange={e => set('given_by', e.target.value)} className={field} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-500 font-semibold">Received by (name) *</span>
                <input value={form.received_by} onChange={e => set('received_by', e.target.value)} className={field} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-500 font-semibold">Receiver phone</span>
                <input type="tel" value={form.receiver_phone} onChange={e => set('receiver_phone', e.target.value)} className={field} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-500 font-semibold">Note</span>
                <input value={form.note} onChange={e => set('note', e.target.value)} placeholder="Why it is moving" className={field} />
              </label>
              <button type="button" onClick={save} disabled={saving}
                className="w-full bg-gradient-to-r from-indigo-500 to-violet-600 text-white py-3 rounded-xl font-bold text-sm disabled:opacity-50">
                {saving ? 'Saving…' : 'Save and download receipt'}
              </button>
              <p className="text-[11px] text-slate-600">A saved handover cannot be edited. To correct one, record another.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

PassportHandovers.propTypes = {
  passport: PropTypes.shape({
    id: PropTypes.string.isRequired,
    passport_no: PropTypes.string,
    current_location: PropTypes.string,
    candidates: PropTypes.shape({ full_name: PropTypes.string, phone: PropTypes.string }),
  }).isRequired,
  onRecorded: PropTypes.func.isRequired,
}
