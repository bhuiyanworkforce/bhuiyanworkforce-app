import { useState } from 'react'
import PropTypes from 'prop-types'

export const PER_PAGE = 20

// Shows one page of a list. For lists that load from the server in blocks,
// pass hasMore/onMore and Next fetches the following block when needed.
export default function Paged({ items, resetKey = '', hasMore = false, onMore, children }) {
  const [state, setState] = useState({ key: resetKey, page: 1 })
  const [busy, setBusy] = useState(false)
  const pages = Math.max(1, Math.ceil(items.length / PER_PAGE))
  const page = state.key === resetKey ? Math.min(state.page, pages) : 1
  const go = n => setState({ key: resetKey, page: n })
  const next = async () => {
    if (page === pages && hasMore) {
      setBusy(true)
      await onMore()
      setBusy(false)
    }
    go(page + 1)
  }
  const button = 'px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-sm font-bold disabled:opacity-30'
  return (
    <>
      {children(items.slice((page - 1) * PER_PAGE, page * PER_PAGE))}
      {(pages > 1 || hasMore) && (
        <nav aria-label="Pages" className="flex items-center justify-between gap-3 px-3 py-3">
          <button type="button" className={button} disabled={page === 1} onClick={() => go(page - 1)}>← Prev</button>
          <span className="text-xs text-slate-500">Page {page}{hasMore ? '' : ` of ${pages}`}</span>
          <button type="button" className={button} disabled={busy || (page === pages && !hasMore)} onClick={next}>{busy ? 'Loading…' : 'Next →'}</button>
        </nav>
      )}
    </>
  )
}

Paged.propTypes = {
  items: PropTypes.array.isRequired, resetKey: PropTypes.string, hasMore: PropTypes.bool,
  onMore: PropTypes.func, children: PropTypes.func.isRequired,
}
