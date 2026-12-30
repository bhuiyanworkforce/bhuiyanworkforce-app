import Paged from '../../components/Paged'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { fetchAll } from '../../lib/fetchAll'
import { RotateCcw, Trash2 } from 'lucide-react'
import { ListSkeleton } from '../../components/Skeleton'

const name = t => t.replaceAll('_', ' ')

export default function RecycleBin() {
  const { profile } = useAuth()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(null)

  async function load() {
    try {
      const rows = await fetchAll((from, to) => supabase.from('recycle_bin')
        .select('id, batch, table_name, label, deleted_at')
        .is('restored_at', null).order('id', { ascending: true }).range(from, to))
      // The first row of a batch is the record that was deleted; the rest went with it.
      const batches = new Map()
      for (const r of rows) {
        const b = batches.get(r.batch)
        if (b) b.extra += 1
        else batches.set(r.batch, { ...r, extra: 0 })
      }
      setItems([...batches.values()].reverse())
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [])

  async function restore(item) {
    setBusy(item.batch)
    const { error: err } = await supabase.rpc('recycle_restore', { p_batch: item.batch })
    setBusy(null)
    if (err) { alert(`Not restored: ${err.message}`); return }
    load()
  }

  async function purge(item) {
    if (!window.confirm(`Delete "${item.label || name(item.table_name)}" for good? This cannot be undone.`)) return
    setBusy(item.batch)
    const { data: paths, error: err } = await supabase.rpc('recycle_purge', { p_batch: item.batch })
    if (!err && paths?.length) {
      const { error: fileErr } = await supabase.storage.from('documents').remove(paths)
      if (fileErr) alert(`Record removed, but the file was not: ${fileErr.message}`)
    }
    setBusy(null)
    if (err) { alert(err.message); return }
    load()
  }

  if (profile && profile.role !== 'owner') return <p className="text-slate-500 py-12 text-center">Owner only.</p>

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-100">Recycle Bin</h1>
        <p className="text-slate-500 text-sm">{items.length} deleted items</p>
      </div>
      {error && <p className="text-red-400 text-sm">Could not load: {error}</p>}
      {loading ? <ListSkeleton rows={5} hasSearch={false} hasTabs={false} /> : (
        <Paged items={items}>{pageRows => (
<ul className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          {!items.length && !error && <li className="text-center text-slate-600 py-10 text-sm">Nothing deleted</li>}
          {pageRows.map(i => (
            <li key={i.batch} className="flex items-center gap-3 px-4 py-3 border-b border-slate-800 last:border-0">
              <div className="flex-1 min-w-0">
                <p className="text-slate-200 text-sm font-semibold truncate">{i.label || '(no name)'}</p>
                <p className="text-slate-500 text-xs">
                  {name(i.table_name)} · {new Date(i.deleted_at).toLocaleString()}
                  {i.extra > 0 && ` · +${i.extra} linked`}
                </p>
              </div>
              <button type="button" onClick={() => restore(i)} disabled={busy === i.batch}
                className="flex items-center gap-1 bg-emerald-500/15 text-emerald-400 px-3 py-2 rounded-xl text-xs font-semibold disabled:opacity-50">
                <RotateCcw size={13} /> Restore
              </button>
              <button type="button" onClick={() => purge(i)} disabled={busy === i.batch} aria-label="Delete for good" className="p-2 text-slate-600 hover:text-red-400">
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
)}</Paged>
      )}
    </div>
  )
}
