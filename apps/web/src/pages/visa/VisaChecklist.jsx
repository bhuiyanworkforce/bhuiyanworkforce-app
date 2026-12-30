import PropTypes from 'prop-types'
import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { CHECKLIST_STATUSES } from '../../lib/checklist'

const card = 'bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-3'
const input = 'bg-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100'

export default function VisaChecklist({ candidateId, checklist }) {
  const { items, records, documents, loading, error, save, reload } = checklist
  const [busy, setBusy] = useState('')
  const [uploadError, setUploadError] = useState('')

  async function upload(item, file) {
    if (!file) return
    setBusy(item.id); setUploadError('')
    const ext = file.name.split('.').pop()
    const path = `${candidateId}/${Date.now()}-check.${ext}`
    const stored = await supabase.storage.from('documents').upload(path, file)
    if (stored.error) { setUploadError(`${file.name}: ${stored.error.message}`); setBusy(''); return }
    const row = await supabase.from('candidate_documents')
      .insert({ candidate_id: candidateId, name: `${item.name} - ${file.name}`, storage_path: path, type: ext.toUpperCase() })
      .select('id').single()
    if (row.error) { setUploadError(`${file.name}: ${row.error.message}`); setBusy(''); return }
    const status = records[item.id]?.status
    await save(item.id, { document_id: row.data.id, ...(!status || status === 'missing' ? { status: 'received' } : {}) })
    await reload()
    setBusy('')
  }

  async function view(documentId) {
    const doc = documents.find(d => d.id === documentId)
    if (!doc) return
    const { data, error: err } = await supabase.storage.from('documents').createSignedUrl(doc.storage_path, 60)
    if (err) { setUploadError(err.message); return }
    window.open(data.signedUrl, '_blank', 'noopener')
  }

  const done = items.filter(i => (records[i.id]?.status ?? 'missing') !== 'missing').length

  return (
    <div className={card}>
      <p className="text-xs font-bold text-slate-400 uppercase">Checklist{loading ? '' : ` · ${done} of ${items.length} in hand`}</p>
      {(error || uploadError) && <p role="alert" className="text-red-400 text-sm">{error || uploadError}</p>}
      {!loading && !error && items.length === 0 && <p className="text-slate-500 text-sm">No checklist items for this country and trade.</p>}
      {items.map(item => {
        const record = records[item.id]
        const status = record?.status ?? 'missing'
        return (
          <div key={item.id} className="flex flex-col gap-1 border-t border-slate-800 pt-2">
            <div className="flex items-center justify-between gap-2">
              <span className={'text-sm font-semibold ' + (status === 'missing' ? 'text-amber-300' : 'text-slate-200')}>{item.name}</span>
              <select aria-label={`${item.name} status`} value={status} onChange={e => save(item.id, { status: e.target.value })} className={input}>
                {CHECKLIST_STATUSES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </div>
            <input key={record?.note ?? ''} aria-label={`${item.name} number or note`} placeholder="Number or note" defaultValue={record?.note ?? ''}
              onBlur={e => { if (e.target.value !== (record?.note ?? '')) save(item.id, { note: e.target.value || null }) }} className={input} />
            <div className="flex items-center gap-2">
              <select aria-label={`${item.name} file`} value={record?.document_id ?? ''}
                onChange={e => save(item.id, { document_id: e.target.value || null })} className={`${input} flex-1 min-w-0`}>
                <option value="">No file linked</option>
                {documents.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              {record?.document_id && <button type="button" onClick={() => view(record.document_id)} className="text-indigo-300 text-xs font-bold px-2">View</button>}
              <label className="text-amber-400 text-xs font-bold px-2 cursor-pointer">
                {busy === item.id ? 'Uploading…' : 'Upload'}
                <input type="file" className="sr-only" disabled={Boolean(busy)} onChange={e => upload(item, e.target.files?.[0])} />
              </label>
            </div>
          </div>
        )
      })}
    </div>
  )
}
VisaChecklist.propTypes = { candidateId: PropTypes.string.isRequired, checklist: PropTypes.object.isRequired }
