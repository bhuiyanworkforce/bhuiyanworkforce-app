import PropTypes from 'prop-types'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { safeDelete, whatsappUrl } from '../../lib/utils'
import { X, Stamp, Receipt, Phone, Globe, Calendar, Paperclip, Trash2, ChevronDown, Edit2, AlertTriangle, UploadCloud } from 'lucide-react'
import { useDropzone } from 'react-dropzone'
import EditCandidateModal from './EditCandidateModal'
import CandidateRegistration from './CandidateRegistration'
import CandidateVisa from './CandidateVisa'
import CandidateExtras from './CandidateExtras'
import { Spinner } from '../../components/Skeleton'
import { useAuth } from '../../hooks/useAuth'

const PIPELINE_STAGES = [
  { key: 'new',           label: 'New',            color: 'bg-slate-500/15 text-slate-400'     },
  { key: 'screening',     label: 'Screening',      color: 'bg-blue-500/15 text-blue-400'       },
  { key: 'interview',     label: 'Interview',      color: 'bg-yellow-500/15 text-yellow-400'   },
  { key: 'medical',       label: 'Medical',        color: 'bg-orange-500/15 text-orange-400'   },
  { key: 'documents',     label: 'Documents',      color: 'bg-purple-500/15 text-purple-400'   },
  { key: 'visa_applied',  label: 'Visa Applied',   color: 'bg-indigo-500/15 text-indigo-400'   },
  { key: 'visa_approved', label: 'Visa Approved',  color: 'bg-teal-500/15 text-teal-400'       },
  { key: 'traveling',     label: 'Traveling',      color: 'bg-emerald-500/15 text-emerald-400' },
  { key: 'placed',        label: 'Placed',         color: 'bg-green-500/15 text-green-400'     },
  { key: 'cancelled',     label: 'Cancelled',      color: 'bg-red-500/15 text-red-400'         },
]

function stageColor(s) { return PIPELINE_STAGES.find(p => p.key === s)?.color || 'bg-slate-500/15 text-slate-400' }
function stageLabel(s) { return PIPELINE_STAGES.find(p => p.key === s)?.label || 'New' }
function fileSuffix(count) { return count !== 1 ? 's' : '' }

const STATUS_COLOR_P = {
  received:   'bg-slate-500/15 text-slate-400',
  processing: 'bg-blue-500/15 text-blue-400',
  delivered:  'bg-emerald-500/15 text-emerald-400',
  cancelled:  'bg-red-500/15 text-red-400',
}
const STATUS_COLOR_I = {
  paid:    'bg-emerald-500/15 text-emerald-400',
  unpaid:  'bg-red-500/15 text-red-400',
  partial: 'bg-amber-500/15 text-amber-400',
}

export default function CandidateDetail({ candidate: initialCandidate, onClose, viewOnly = false }) {
  const { profile } = useAuth()
  // Assistants can upload and view documents but not delete them (the database
  // also blocks it; this just hides the button).
  const canDeleteDocs = profile?.role === 'owner' || profile?.role === 'manager'
  const [candidate, setCandidate]         = useState(initialCandidate)
  const [passports, setPassports]         = useState([])
  const [invoices, setInvoices]           = useState([])
  const [documents, setDocuments]         = useState([])
  const [uploading, setUploading]         = useState(false)
  const [uploadError, setUploadError]     = useState('')
  const [uploadQueue, setUploadQueue]     = useState([])  // [{ name, status: 'pending'|'done'|'error' }]
  const [loading, setLoading]             = useState(true)
  const [tab, setTab]                     = useState('passports')
  const [showStageMenu, setShowStageMenu] = useState(false)
  const [updatingStage, setUpdatingStage] = useState(false)
  const [stageError, setStageError]       = useState('')
  const [showEdit, setShowEdit]           = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deletingCandidate, setDeletingCandidate] = useState(false)
  const [deleteError, setDeleteError]     = useState('')
  const [archiving, setArchiving]         = useState(false)
  const [archiveError, setArchiveError]   = useState('')

  // ── Fix: candidate delete was silently doing nothing ────────────────────
  // The old version never checked the result of the delete call, so two
  // real-world failure cases were invisible to the user — the modal just
  // closed as if it worked:
  //   1. Foreign-key blockers: this candidate still has passports, visa
  //      applications, invoices, or documents pointing at it, and the
  //      database refuses to delete a row with dependents.
  //   2. RLS permission block: when a role without delete rights on
  //      `candidates` (e.g. an agent account) runs this delete, Postgres/
  //      PostgREST does NOT return an error — it just matches zero rows.
  //      An unchecked `.delete()` looks identical to a successful delete.
  // Fix: check for dependents up front with a clear message, and force
  // PostgREST to return the deleted row via `.select()` so a silent
  // RLS no-op can be detected (empty data array) instead of assumed away.
  async function handleDeleteCandidate() {
    setDeleteError('')
    setDeletingCandidate(true)
    try {
      const [
        { count: passportCount },
        { count: visaCount },
        { count: invoiceCount },
        { count: docCount },
        { count: refundCount },
        { count: expenseCount },
      ] = await Promise.all([
        supabase.from('passports').select('id', { count: 'exact', head: true }).eq('candidate_id', candidate.id),
        supabase.from('visa_applications').select('id', { count: 'exact', head: true }).eq('candidate_id', candidate.id),
        supabase.from('invoices').select('id', { count: 'exact', head: true }).eq('candidate_id', candidate.id),
        supabase.from('candidate_documents').select('id', { count: 'exact', head: true }).eq('candidate_id', candidate.id),
        supabase.from('refunds').select('id', { count: 'exact', head: true }).eq('candidate_id', candidate.id),
        supabase.from('expenses').select('id', { count: 'exact', head: true }).eq('candidate_id', candidate.id),
      ])

      const blockers = []
      if (passportCount) blockers.push(`${passportCount} passport record${passportCount !== 1 ? 's' : ''}`)
      if (visaCount) blockers.push(`${visaCount} visa application${visaCount !== 1 ? 's' : ''}`)
      if (invoiceCount) blockers.push(`${invoiceCount} invoice${invoiceCount !== 1 ? 's' : ''}`)
      if (docCount) blockers.push(`${docCount} document${docCount !== 1 ? 's' : ''}`)
      if (expenseCount) blockers.push(`${expenseCount} expense${expenseCount !== 1 ? 's' : ''}`)
      if (refundCount) blockers.push(`${refundCount} refund${refundCount !== 1 ? 's' : ''}`)

      if (blockers.length) {
        setDeleteError(`Can't delete — this candidate still has ${blockers.join(', ')} attached, and that history can't be removed. Use Archive instead to hide them from the active list.`)
        setDeletingCandidate(false)
        return
      }

      const { data, error } = await supabase.from('candidates').delete().eq('id', candidate.id).select()

      if (error) {
        // Fallback for any dependent table we didn't think to pre-check
        // above (this is how "refunds" slipped through the first time).
        // Postgres foreign-key violations (code 23503) always say
        // '... on table "X"' naming the table that's still pointing at
        // this candidate — pull that out instead of showing the raw
        // database error.
        if (error.code === '23503') {
          const match = error.message.match(/on table "([^"]+)"/)
          const blockingTable = match ? match[1].replace(/_/g, ' ') : 'another record'
          setDeleteError(`Can't delete — this candidate still has ${blockingTable} attached, and that history can't be removed. Use Archive instead to hide them from the active list.`)
        } else {
          setDeleteError(error.message)
        }
        setDeletingCandidate(false)
        return
      }
      if (!data || data.length === 0) {
        setDeleteError("Delete didn't go through — your account may not have permission to delete candidates. Ask an owner/manager to do it.")
        setDeletingCandidate(false)
        return
      }
      onClose()
    } catch (err) {
      setDeleteError(err.message || 'Something went wrong deleting this candidate.')
      setDeletingCandidate(false)
    }
  }

  // Archiving hides a candidate from the active list, search results, and
  // every "pick a candidate" dropdown app-wide, without touching any of
  // their financial history — the opposite of a hard delete, which those
  // same records correctly block. Fully reversible via Restore below.
  async function handleArchive() {
    setArchiveError('')
    setArchiving(true)
    const { data, error } = await supabase
      .from('candidates')
      .update({ archived_at: new Date().toISOString() })
      .eq('id', candidate.id)
      .select()
      .single()
    if (error) {
      setArchiveError(error.message)
      setArchiving(false)
      return
    }
    setCandidate(data)
    setArchiving(false)
  }

  async function handleRestore() {
    setArchiveError('')
    setArchiving(true)
    const { data, error } = await supabase
      .from('candidates')
      .update({ archived_at: null })
      .eq('id', candidate.id)
      .select()
      .single()
    if (error) {
      setArchiveError(error.message)
      setArchiving(false)
      return
    }
    setCandidate(data)
    setArchiving(false)
  }

  // ── Improvement F ──────────────────────────────────────────────────────────
  // The document delete button previously called the native confirm() dialog,
  // which:
  //   - Blocks the JS thread (bad for performance)
  //   - Looks broken / system-styled on iOS Safari and Android WebView
  //   - Cannot be styled or dismissed with a swipe
  //
  // Fix: replaced confirm() with an in-UI confirmation state (confirmDeleteDoc).
  // Tapping the trash icon sets the doc to confirm; the row expands to show
  // Cancel / Delete buttons. This matches the pattern already used in
  // NotificationBell for clearAllNotifications.
  // ───────────────────────────────────────────────────────────────────────────
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState(null)
  const [deleting, setDeleting]                 = useState(false)

  useEffect(() => {
    async function load() {
      try {
        const [{ data: p }, { data: inv }, { data: docs }] = await Promise.all([
          supabase.from('passports').select('*').eq('candidate_id', candidate.id).order('created_at', { ascending: false }),
          supabase.from('invoices').select('*').eq('candidate_id', candidate.id).order('issued_at', { ascending: false }),
          supabase.from('candidate_documents').select('*').eq('candidate_id', candidate.id).order('created_at', { ascending: false }),
        ])
        setPassports(p || [])
        setInvoices(inv || [])
        setDocuments(docs || [])
      } catch (err) {
        console.error('[CandidateDetail] load failed:', err)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [candidate.id])

  async function uploadFiles(files) {
    if (!files?.length) return
    setUploading(true)
    setUploadError('')
    const queue = Array.from(files).map(f => ({ name: f.name, status: 'pending' }))
    setUploadQueue(queue)

    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      const ext  = file.name.split('.').pop()
      const path = `${candidate.id}/${Date.now()}-${i}.${ext}`

      setUploadQueue(q => q.map((item, idx) => idx === i ? { ...item, status: 'uploading' } : item))

      const { error: upErr } = await supabase.storage.from('documents').upload(path, file)
      if (upErr) {
        setUploadQueue(q => q.map((item, idx) => idx === i ? { ...item, status: 'error' } : item))
        setUploadError(`${file.name}: ${upErr.message}`)
        continue
      }
      const { error: dbErr } = await supabase.from('candidate_documents').insert({
        candidate_id: candidate.id,
        name: file.name,
        storage_path: path,
        type: ext.toUpperCase(),
      })
      if (dbErr) {
        setUploadQueue(q => q.map((item, idx) => idx === i ? { ...item, status: 'error' } : item))
        setUploadError(`${file.name}: ${dbErr.message}`)
        continue
      }
      setUploadQueue(q => q.map((item, idx) => idx === i ? { ...item, status: 'done' } : item))
    }

    const { data: docs } = await supabase.from('candidate_documents')
      .select('*').eq('candidate_id', candidate.id).order('created_at', { ascending: false })
    setDocuments(docs || [])
    setUploading(false)
    setTimeout(() => setUploadQueue([]), 2000)
  }

  // react-dropzone hook — defined at component level, used in the documents tab
  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: uploadFiles,
    disabled: uploading,
    multiple: true,
  })

  // The file stays in storage so the recycle bin can restore the document.
  // It is removed only when the owner deletes it for good from the bin.
  async function confirmAndDeleteDoc() {
    if (!confirmDeleteDoc) return
    setDeleting(true)
    const result = await safeDelete(supabase, 'candidate_documents', 'id', confirmDeleteDoc.id)
    if (!result.ok) {
      alert(`Could not delete the document: ${result.message}`)
      setDeleting(false)
      return
    }
    setDocuments(prev => prev.filter(d => d.id !== confirmDeleteDoc.id))
    setConfirmDeleteDoc(null)
    setDeleting(false)
  }

  async function downloadDoc(doc) {
    const { data } = await supabase.storage.from('documents').createSignedUrl(doc.storage_path, 60)
    if (data?.signedUrl) window.open(data.signedUrl, '_blank')
  }

  async function updateStage(newStage) {
    setUpdatingStage(true)
    setStageError('')
    const { error } = await supabase.from('candidates').update({ status: newStage }).eq('id', candidate.id)
    if (error) { setStageError(error.message); setUpdatingStage(false); return }
    setCandidate(prev => ({ ...prev, status: newStage }))
    setShowStageMenu(false)
    setUpdatingStage(false)
  }

  function handleEditSaved(updated) {
    setCandidate(prev => ({ ...prev, ...updated }))
    setShowEdit(false)
  }

  function renderTabContent() {
    if (tab === 'passports') {
      return (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          {passports.length === 0
            ? <p className="text-center text-slate-600 py-10 text-sm">No passports linked</p>
            : <ul>{passports.map((p, i) => (
                <li key={p.id} className={`flex items-center justify-between px-4 py-4 ${i < passports.length - 1 ? 'border-b border-slate-800' : ''}`}>
                  <div>
                    <div className="flex items-center gap-2 mb-0.5">
                      <Stamp size={14} className="text-indigo-400"/>
                      <p className="text-slate-200 text-sm font-semibold font-mono">{p.passport_no}</p>
                    </div>
                    <p className="text-slate-500 text-xs">
                      {p.place_of_issue || p.issue_country || '—'} · Exp: {p.expiry_date ? new Date(p.expiry_date).toLocaleDateString() : '—'}
                    </p>
                  </div>
                  <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${STATUS_COLOR_P[p.status] || 'bg-indigo-500/15 text-indigo-400'}`}>
                    {p.status?.replaceAll('_', ' ')}
                  </span>
                </li>
              ))}</ul>
          }
        </div>
      )
    }

    if (tab === 'invoices') {
      return (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          {invoices.length === 0
            ? <p className="text-center text-slate-600 py-10 text-sm">No invoices yet</p>
            : <ul>{invoices.map((inv, i) => (
                <li key={inv.id} className={`flex items-center justify-between px-4 py-4 ${i < invoices.length - 1 ? 'border-b border-slate-800' : ''}`}>
                  <div>
                    <div className="flex items-center gap-2 mb-0.5">
                      <Receipt size={14} className="text-indigo-400"/>
                      <p className="text-indigo-400 text-xs font-mono font-semibold">{inv.invoice_no}</p>
                    </div>
                    <p className="text-slate-500 text-xs">{new Date(inv.issued_at).toLocaleDateString()}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <p className="text-white font-bold text-sm">৳{Number.parseFloat(inv.total || 0).toLocaleString()}</p>
                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${STATUS_COLOR_I[inv.status] || 'bg-slate-700 text-slate-300'}`}>
                      {inv.status}
                    </span>
                  </div>
                </li>
              ))}</ul>
          }
        </div>
      )
    }

    // Documents tab
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <p className="text-slate-400 text-xs font-semibold">{documents.length} file{fileSuffix(documents.length)}</p>
          <span className="text-slate-600 text-xs">drag & drop or click below</span>
        </div>

        {/* Drop zone */}
        <div
          {...getRootProps()}
          className={`mx-4 my-3 border-2 border-dashed rounded-xl px-4 py-5 flex flex-col items-center gap-2 cursor-pointer transition-colors
            ${isDragActive
              ? 'border-indigo-400 bg-indigo-500/10'
              : uploading
                ? 'border-slate-700 bg-slate-800/40 cursor-not-allowed opacity-60'
                : 'border-slate-700 hover:border-indigo-500/60 hover:bg-slate-800/60'
            }`}
        >
          <input {...getInputProps()} />
          <UploadCloud size={22} className={isDragActive ? 'text-indigo-400' : 'text-slate-500'} />
          <p className="text-xs text-slate-500 text-center">
            {isDragActive
              ? 'Drop files here…'
              : uploading
                ? 'Uploading…'
                : 'Drop files here, or tap to select'}
          </p>
        </div>

        {/* Per-file upload progress */}
        {uploadQueue.length > 0 && (
          <ul className="px-4 pb-3 flex flex-col gap-1">
            {uploadQueue.map((item, i) => (
              <li key={i} className="flex items-center gap-2 text-xs">
                {item.status === 'done'    && <span className="text-emerald-400">✓</span>}
                {item.status === 'error'   && <span className="text-red-400">✗</span>}
                {item.status === 'uploading' && (
                  <span className="w-3 h-3 border border-indigo-400 border-t-transparent rounded-full animate-spin flex-none" />
                )}
                {item.status === 'pending' && <span className="w-3 h-3 rounded-full bg-slate-700 flex-none" />}
                <span className={`truncate ${item.status === 'error' ? 'text-red-400' : 'text-slate-400'}`}>
                  {item.name}
                </span>
              </li>
            ))}
          </ul>
        )}

        {uploadError && (
          <div className="flex items-center gap-2 text-red-400 text-xs px-4 py-2 bg-red-500/10 border-t border-slate-800">
            <AlertTriangle size={13} className="flex-none"/> {uploadError}
          </div>
        )}

        {documents.length === 0
          ? <p className="text-center text-slate-600 py-6 text-sm border-t border-slate-800">No documents uploaded</p>
          : <ul>{documents.map((doc, i) => {
              const isPendingDelete = confirmDeleteDoc?.id === doc.id
              return (
                <li key={doc.id} className={`px-4 py-3 ${i < documents.length - 1 ? 'border-b border-slate-800' : ''}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <Paperclip size={14} className="text-slate-400 flex-none"/>
                      <button onClick={() => downloadDoc(doc)}
                        className="text-slate-200 text-sm truncate text-left hover:text-indigo-400 transition-colors">
                        {doc.name}
                      </button>
                    </div>
                    <div className="flex items-center gap-3 flex-none">
                      {doc.type && <span className="text-slate-600 text-xs">{doc.type}</span>}
                      {canDeleteDocs && (
                        <button
                          onClick={() => setConfirmDeleteDoc(isPendingDelete ? null : doc)}
                          aria-label={isPendingDelete ? 'Cancel delete' : `Delete ${doc.name}`}
                          className={isPendingDelete ? 'text-slate-500' : 'text-red-400'}>
                          <Trash2 size={14}/>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* In-UI confirm row — no native confirm() dialog */}
                  {canDeleteDocs && isPendingDelete && (
                    <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-800">
                      <p className="text-xs text-slate-400">Delete "{doc.name}"?</p>
                      <div className="flex gap-2">
                        <button
                          onClick={() => setConfirmDeleteDoc(null)}
                          className="text-xs text-slate-500 font-semibold px-2 py-1">
                          Cancel
                        </button>
                        <button
                          onClick={confirmAndDeleteDoc}
                          disabled={deleting}
                          className="text-xs text-red-400 font-bold px-2 py-1 disabled:opacity-50">
                          {deleting ? 'Deleting...' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}</ul>
        }
      </div>
    )
  }

  const candidateStatus = candidate.status || 'new'

  return (
    <>
      <div className="fixed inset-0 z-50 bg-[#050D1A] flex flex-col">
        <div className="flex items-center justify-between px-4 py-4 border-b border-slate-800 bg-[#080F1E]">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button onClick={onClose}><X size={20} className="text-slate-400"/></button>
            <h2 className="text-slate-100 font-bold text-base truncate">{candidate.full_name}</h2>
            {candidate.archived_at && (
              <span className="flex-none bg-amber-500/15 text-amber-400 text-[10px] font-bold px-2 py-1 rounded-full">ARCHIVED</span>
            )}
          </div>
          {!viewOnly && (
            <div className="flex items-center gap-2 flex-none">
              {archiveError && (
                <span className="text-[10px] text-red-400 max-w-[120px] truncate" title={archiveError}>{archiveError}</span>
              )}
              {candidate.archived_at ? (
                <button onClick={handleRestore} disabled={archiving}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 rounded-xl text-xs font-bold transition-colors disabled:opacity-50">
                  {archiving ? 'Restoring...' : 'Restore'}
                </button>
              ) : confirmDelete ? (
                <>
                  <button onClick={() => { setConfirmDelete(false); setDeleteError('') }} className="text-xs text-slate-500 px-2 py-1">Cancel</button>
                  <button onClick={handleDeleteCandidate} disabled={deletingCandidate} className="flex items-center gap-1 bg-red-500/20 text-red-400 px-3 py-1.5 rounded-xl text-xs font-semibold disabled:opacity-50">
                    <Trash2 size={13}/> {deletingCandidate ? 'Deleting...' : 'Confirm'}
                  </button>
                </>
              ) : (
                <>
                  <button onClick={handleArchive} disabled={archiving}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-amber-400 rounded-xl text-xs font-bold transition-colors disabled:opacity-50">
                    {archiving ? 'Archiving...' : 'Archive'}
                  </button>
                  {canDeleteDocs && (
                    <button onClick={() => setConfirmDelete(true)} aria-label="Delete candidate" className="text-slate-600 hover:text-red-400 transition-colors p-1.5">
                      <Trash2 size={16}/>
                    </button>
                  )}
                </>
              )}
              <button
                onClick={() => setShowEdit(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition-colors">
                <Edit2 size={13}/> Edit
              </button>
            </div>
          )}
        </div>

        <div className="overflow-y-auto flex-1 px-4 py-5 flex flex-col gap-4">
          {deleteError && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-xs rounded-xl px-4 py-3">
              {deleteError}
            </div>
          )}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-2">
            <div className="flex items-start justify-between mb-1">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 flex items-center justify-center text-emerald-400 font-bold text-2xl">
                {candidate.full_name?.[0]?.toUpperCase()}
              </div>
              <div className="relative">
                <button
                  onClick={() => setShowStageMenu(p => !p)}
                  disabled={updatingStage || viewOnly}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold ${stageColor(candidateStatus)}`}>
                  {stageLabel(candidateStatus)}
                  {!viewOnly && <ChevronDown size={12}/>}
                </button>
                {showStageMenu && (
                  <div className="absolute right-0 top-9 z-50 bg-slate-900 border border-slate-700 rounded-2xl overflow-hidden shadow-xl w-44">
                    {PIPELINE_STAGES.map(s => (
                      <button key={s.key} onClick={() => updateStage(s.key)}
                        className={`w-full text-left px-4 py-2.5 text-xs font-bold transition-colors hover:bg-slate-800 ${candidateStatus === s.key ? 'text-indigo-400' : 'text-slate-300'}`}>
                        {s.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {stageError && (
              <p className="text-red-400 text-xs bg-red-500/10 px-3 py-2 rounded-xl">{stageError}</p>
            )}

            {candidate.phone && (
              <div className="flex items-center gap-2 text-slate-400 text-sm">
                <Phone size={14}/>
                {whatsappUrl(candidate.phone)
                  ? <a href={whatsappUrl(candidate.phone)} target="_blank" rel="noopener noreferrer" className="text-emerald-400 underline">{candidate.phone} (WhatsApp)</a>
                  : candidate.phone}
              </div>
            )}
            {candidate.nationality && (
              <div className="flex items-center gap-2 text-slate-400 text-sm"><Globe size={14}/> {candidate.nationality}</div>
            )}
            {(candidate.date_of_birth || candidate.dob) && (
              <div className="flex items-center gap-2 text-slate-400 text-sm">
                <Calendar size={14}/>
                {new Date(candidate.date_of_birth || candidate.dob).toLocaleDateString()}
              </div>
            )}
            {candidate.address && (
              <p className="text-slate-500 text-xs mt-1">{candidate.address}</p>
            )}
            {candidate.current_location && (
              <p className="text-slate-500 text-xs mt-1">📍 {candidate.current_location}</p>
            )}
            {candidate.sub_agents?.full_name && (
              <p className="text-indigo-400 text-xs font-semibold mt-1">Sub Agent: {candidate.sub_agents.full_name}</p>
            )}
            {!viewOnly && candidate.owner_assigned && !candidate.sub_agents?.full_name && (
              <p className="text-emerald-400 text-xs font-semibold mt-1">Assigned to Owner</p>
            )}
          </div>

          <CandidateRegistration
            candidate={candidate}
            role={profile?.role}
            viewOnly={viewOnly}
            onChange={patch => setCandidate(prev => ({ ...prev, ...patch }))}
          />

          <CandidateVisa candidateId={candidate.id} />
          {!viewOnly && (<>

          <CandidateExtras candidate={candidate} role={profile?.role} />

          <div className="flex gap-2 overflow-x-auto scrollbar-hide">
            {['passports', 'invoices', 'documents'].map(t => (
              <button key={t} onClick={() => setTab(t)}
                className={`px-4 py-2.5 rounded-xl text-sm font-bold capitalize whitespace-nowrap transition-colors ${tab === t ? 'bg-indigo-500 text-white' : 'bg-slate-800 text-slate-400'}`}>
                {t}
                {t === 'passports' && passports.length > 0 && ` (${passports.length})`}
                {t === 'invoices'  && invoices.length  > 0 && ` (${invoices.length})`}
                {t === 'documents' && documents.length > 0 && ` (${documents.length})`}
              </button>
            ))}
          </div>

          {loading ? (
            <Spinner />
          ) : (
            renderTabContent()
          )}
          </>)}
        </div>
      </div>

      {showEdit && (
        <EditCandidateModal
          candidate={candidate}
          onClose={() => setShowEdit(false)}
          onSaved={handleEditSaved}
        />
      )}
    </>
  )
}

CandidateDetail.propTypes = {
  candidate: PropTypes.shape({
    id:            PropTypes.string.isRequired,
    full_name:     PropTypes.string,
    status:        PropTypes.string,
    phone:         PropTypes.string,
    nationality:   PropTypes.string,
    date_of_birth: PropTypes.string,
    dob:           PropTypes.string,
    address:       PropTypes.string,
    current_location: PropTypes.string,
    agents:        PropTypes.shape({ full_name: PropTypes.string }),
  }).isRequired,
  onClose: PropTypes.func.isRequired,
  viewOnly: PropTypes.bool,
}
