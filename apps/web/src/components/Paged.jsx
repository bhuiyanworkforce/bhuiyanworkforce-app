import { useState } from 'react'
import PropTypes from 'prop-types'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { PAGE_SIZES, usePageSize } from '../lib/pageSize'

// 1 2 3 … 25 26 27 at the ends; 1 … 5 6 7 … 27 in the middle.
function pageNumbers(page, pages) {
  const run = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)
  if (pages <= 7) return run(1, pages)
  if (page <= 2 || page >= pages - 1) return [...run(1, 3), 'gap-a', ...run(pages - 2, pages)]
  if (page === 3) return [...run(1, 4), 'gap-b', pages]
  if (page === pages - 2) return [1, 'gap-a', ...run(pages - 3, pages)]
  return [1, 'gap-a', page - 1, page, page + 1, 'gap-b', pages]
}

export function Pager({ page, pageSize, total, onPage, onPageSize, busy = false }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const [draft, setDraft] = useState(null)   // null = not typing: show the current page

  if (total <= PAGE_SIZES[0]) return null

  const go = n => { if (!busy) onPage(Math.min(pages, Math.max(1, n))) }
  const jump = () => {
    const n = Math.trunc(Number(draft))
    if (n) go(n)
    setDraft(null)
  }
  const box = 'h-9 min-w-9 px-2 rounded-lg text-xs font-semibold tabular-nums flex items-center justify-center'
  const idle = `${box} bg-slate-800 text-slate-300 disabled:opacity-30`
  const field = 'h-9 bg-slate-800 border border-slate-700 rounded-lg text-slate-200 text-xs font-semibold focus:outline-none focus:border-indigo-500'

  return (
    <nav aria-label="Pages" className="flex flex-col gap-3 px-3 py-3 border-t border-slate-800">
      <div className="flex items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-slate-500 text-xs">
          Per page
          <select value={pageSize} onChange={e => onPageSize(Number(e.target.value))} className={`${field} px-2`}>
            {PAGE_SIZES.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <p className="text-slate-500 text-xs" aria-live="polite">
          {busy ? 'Loading…' : `${(page - 1) * pageSize + 1}-${Math.min(page * pageSize, total)} of ${total}`}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-1">
        <button type="button" className={idle} disabled={page <= 1} onClick={() => go(page - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button>
        {pageNumbers(page, pages).map(n => typeof n === 'string'
          ? <span key={n} className="px-1 text-slate-600 text-xs">…</span>
          : <button key={n} type="button" onClick={() => go(n)} aria-current={n === page ? 'page' : undefined}
              className={n === page ? `${box} bg-indigo-600 text-white` : idle}>{n}</button>)}
        <button type="button" className={idle} disabled={page >= pages} onClick={() => go(page + 1)} aria-label="Next page"><ChevronRight size={16} /></button>
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-center gap-2 text-slate-400 text-xs font-semibold">
          Page
          <input type="text" inputMode="numeric" enterKeyHint="go" aria-label="Go to page" value={draft ?? String(page)}
            onChange={e => setDraft(e.target.value.replace(/\D/g, ''))}
            onFocus={e => e.target.select()} onBlur={jump}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
            className={`${field} w-16 text-center`} />
          / {pages}
        </div>
      )}
    </nav>
  )
}

Pager.propTypes = {
  page: PropTypes.number.isRequired, pageSize: PropTypes.number.isRequired, total: PropTypes.number.isRequired,
  onPage: PropTypes.func.isRequired, onPageSize: PropTypes.func.isRequired, busy: PropTypes.bool,
}

// Shows one page of a list. Normally `items` is the whole list. For a list paged
// on the server, `items` is just the current page: pass `total` and `onPage(page, size)`.
export default function Paged({ items, resetKey = '', total, onPage, children }) {
  const [size, setSize] = usePageSize()
  const [state, setState] = useState({ key: resetKey, page: 1 })
  const [busy, setBusy] = useState(false)
  const server = Boolean(onPage)
  const count = server ? total : items.length
  const page = state.key === resetKey ? Math.min(state.page, Math.max(1, Math.ceil(count / size))) : 1

  const load = async (n, perPage) => {
    if (server) {
      setBusy(true)
      await onPage(n, perPage)
      setBusy(false)
    }
    setState({ key: resetKey, page: n })
  }

  return (
    <>
      {children(server ? items : items.slice((page - 1) * size, page * size))}
      <Pager page={page} pageSize={size} total={count} busy={busy}
        onPage={n => load(n, size)} onPageSize={n => { setSize(n); load(1, n) }} />
    </>
  )
}

Paged.propTypes = {
  items: PropTypes.array.isRequired, resetKey: PropTypes.string, total: PropTypes.number,
  onPage: PropTypes.func, children: PropTypes.func.isRequired,
}
