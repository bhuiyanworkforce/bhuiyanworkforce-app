import { useEffect, useState, useCallback, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { Plus, Search, ChevronRight, RefreshCw, FileSpreadsheet, MessageCircle } from 'lucide-react'
import {
  CANDIDATE_PIPELINE_STAGES as PIPELINE_STAGES,
  stageColor,
  stageLabel,
} from '../../lib/constants'
import { whatsappUrl, candidateContactClauses } from '../../lib/utils'
import CandidateFilters, { EMPTY_FILTERS, applyCandidateFilters } from './CandidateFilters'
import AddCandidateModal from './AddCandidateModal'
import ImportCandidatesModal from './ImportCandidatesModal'
import SmartPassportUpload from '../passports/SmartPassportUpload'
import CandidateDetail from './CandidateDetail'
import { ListSkeleton } from '../../components/Skeleton'
import { categoryLabel } from '../../lib/jobCategory'

const PAGE_SIZE = 20

export { stageColor, stageLabel }

export default function Candidates() {
  const location = useLocation()
  const { profile } = useAuth()
  const isAgent     = profile?.role === 'agent'
  const isAssistant = profile?.role === 'assistant'
  const canAdd      = !isAgent // assistant can add, agent cannot

  const [candidates, setCandidates] = useState([])
  const [loading, setLoading] = useState(true)
  const [searching, setSearching] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [offset, setOffset] = useState(0)
  const [hasMore, setHasMore] = useState(true)
  const [search, setSearch] = useState('')
  const [filterStage, setFilterStage] = useState('all')
  const [showArchived, setShowArchived] = useState(false)
  const [showAdd, setShowAdd] = useState(false)
  const [showSmartUpload, setShowSmartUpload] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [selected, setSelected] = useState(null)
  const [stageCounts, setStageCounts] = useState({})
  const [error, setError] = useState(null)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const latestRequest = useRef(0)

  useEffect(() => {
    if (location.state?.openId && location.state?.openData) {
      setSelected(location.state.openData)
      globalThis.history.replaceState({}, '')
    }
  }, [location.state])

  const fetchStageCounts = useCallback(async () => {
    const { data, error: rpcError } = await supabase.rpc('get_candidate_stage_counts')

    if (!rpcError && data) {
      const counts = {}
      data.forEach(row => { counts[row.status] = Number(row.count) })
      setStageCounts(counts)
      return
    }

    console.warn('get_candidate_stage_counts RPC not available, falling back:', rpcError?.message)
    // Fix: this fallback previously counted every candidate, archived or
    // not. Stage counts represent the active pipeline, so archived
    // candidates shouldn't inflate them.
    // NOTE: the `get_candidate_stage_counts` RPC itself lives directly in
    // the Supabase project (not in a tracked migration), so it likely
    // still counts archived candidates too until it's updated by hand in
    // the SQL editor to add `WHERE archived_at IS NULL`.
    const { data: rows } = await supabase.from('candidates').select('status').is('archived_at', null)
    const counts = {}
    rows?.forEach(c => {
      const s = c.status || 'new'
      counts[s] = (counts[s] || 0) + 1
    })
    setStageCounts(counts)
  }, [])

  useEffect(() => { fetchStageCounts() }, [fetchStageCounts])

  const fetchCandidates = useCallback(async (searchTerm, stage, archived, extra, newOffset = 0) => {
    // A slow earlier response must not overwrite the list for newer filters.
    const requestId = ++latestRequest.current
    if (newOffset === 0) setLoading(true)
    else setSearching(true)
    setError(null)

    try {
      let query = supabase
        .from('candidates')
        .select('*, sub_agents(full_name), job_categories(name, icon, color)')
        .order('created_at', { ascending: false })
        .range(newOffset, newOffset + PAGE_SIZE - 1)

      // Archived candidates are hidden from the everyday list by default —
      // they're only reachable here by explicitly switching to the
      // Archived view, so they don't clutter day-to-day work while still
      // being findable for restoring.
      query = archived ? query.not('archived_at', 'is', null) : query.is('archived_at', null)

      if (stage && stage !== 'all') query = query.eq('status', stage)
      // Commas and brackets would break PostgREST's or() syntax.
      const term = searchTerm?.replace(/[,()"\\]/g, ' ').trim()
      if (term) query = query.or([
        ...['full_name', 'specific_role', 'trade_category'].map(f => `${f}.ilike.%${term}%`),
        ...candidateContactClauses(term),
      ].join(','))
      query = applyCandidateFilters(query, extra)

      const { data, error: err } = await query
      if (requestId !== latestRequest.current) return
      if (err) throw err
      const results = data || []

      if (newOffset === 0) setCandidates(results)
      else setCandidates(prev => [...prev, ...results])

      setHasMore(results.length === PAGE_SIZE)
      setOffset(newOffset)
    } catch {
      if (requestId !== latestRequest.current) return
      setError('Failed to load candidates. Tap refresh to try again.')
    } finally {
      if (requestId === latestRequest.current) {
        setLoading(false)
        setSearching(false)
      }
    }
  }, [])

  useEffect(() => {
    const t = setTimeout(() => fetchCandidates(search, filterStage, showArchived, filters, 0), 300)
    return () => clearTimeout(t)
  }, [search, filterStage, showArchived, filters, fetchCandidates])

  async function handleRefresh() {
    setRefreshing(true)
    await Promise.all([
      fetchCandidates(search, filterStage, showArchived, filters, 0),
      fetchStageCounts(),
    ])
    setRefreshing(false)
  }

  async function loadMore() {
    await fetchCandidates(search, filterStage, showArchived, filters, offset + PAGE_SIZE)
  }

  const totalCount = Object.values(stageCounts).reduce((a, b) => a + b, 0)

  return (
    <>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-3 items-center justify-between">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-100">Candidates</h1>
            <p className="text-slate-500 text-sm">{showArchived ? 'Archived' : `${totalCount} total`}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setShowArchived(v => !v)}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-colors ${showArchived ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' : 'bg-slate-800 text-slate-400'}`}>
              {showArchived ? 'Viewing Archived' : 'Archived'}
            </button>
            <button onClick={handleRefresh} disabled={refreshing}
              className="p-2 rounded-xl bg-slate-800 text-slate-400 disabled:opacity-50">
              <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
            </button>
            {canAdd && (
              <div className="flex items-center gap-2">
                <button onClick={() => setShowSmartUpload(true)}
                  className="flex items-center gap-2 bg-gradient-to-r from-emerald-500 to-teal-600 text-white px-4 py-2.5 rounded-xl text-sm font-bold shadow-lg">
                  <Plus size={16} /> Smart Upload
                </button>
                <button onClick={() => setShowImport(true)}
                  className="flex items-center gap-2 bg-slate-800 border border-slate-700 text-slate-300 px-3 py-2.5 rounded-xl text-sm font-bold">
                  <FileSpreadsheet size={16} />
                </button>
                <button onClick={() => setShowAdd(true)}
                  className="flex items-center gap-2 bg-slate-800 border border-slate-700 text-slate-300 px-3 py-2.5 rounded-xl text-sm font-bold">
                  <Plus size={16} />
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <label htmlFor="candidate-search" className="sr-only">Search candidates</label>
          <input id="candidate-search" value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search name, phone, email or role..."
            className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-4 py-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500" />
        </div>

        {!showArchived && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            <button onClick={() => setFilterStage('all')}
              className={`flex-none px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${filterStage === 'all' ? 'bg-indigo-500 text-white' : 'bg-slate-800 text-slate-400'}`}>
              All {totalCount > 0 && `(${totalCount})`}
            </button>
            {PIPELINE_STAGES.filter(s => stageCounts[s.key]).map(s => (
              <button key={s.key} onClick={() => setFilterStage(s.key)}
                className={`flex-none px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${filterStage === s.key ? 'bg-indigo-500 text-white' : 'bg-slate-800 text-slate-400'}`}>
                {s.label} ({stageCounts[s.key]})
              </button>
            ))}
          </div>
        )}

        <CandidateFilters filters={filters} onChange={setFilters} />

        {error ? (
          <div className="flex flex-col items-center justify-center py-12 gap-3">
            <p className="text-red-400 text-sm text-center">{error}</p>
            <button onClick={handleRefresh} className="bg-indigo-500 text-white font-bold px-5 py-2.5 rounded-xl text-sm">Retry</button>
          </div>
        ) : loading ? (
          <ListSkeleton rows={7} hasSearch={false} hasTabs={false} />
        ) : (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
            {candidates.length === 0 ? (
              <div className="text-center py-12">
                <p className="text-slate-600 text-sm mb-3">{search ? `No results for "${search}"` : 'No candidates found'}</p>
                {!search && !Object.values(filters).some(Boolean) && canAdd && (
                  <button onClick={() => setShowAdd(true)} className="text-indigo-400 text-sm font-semibold">
                    + Add first candidate
                  </button>
                )}
              </div>
            ) : (
              <>
                <ul>
                  {candidates.map((c, i) => (
                    <li key={c.id}
                      className={`flex items-center gap-3 px-4 py-4 transition-colors ${i < candidates.length - 1 ? 'border-b border-slate-800' : ''}`}>
                      <button type="button" className="contents cursor-pointer" onClick={() => setSelected(c)}>
                        <div className="w-10 h-10 rounded-full bg-emerald-500/15 flex items-center justify-center text-emerald-400 font-bold text-sm flex-none">
                          {c.full_name?.[0]?.toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0 text-left">
                          <p className="text-slate-200 text-sm font-semibold truncate">{c.full_name}</p>
                          <p className="text-slate-500 text-xs truncate">{[c.phone, c.specific_role || c.nationality].filter(Boolean).join(' · ')}</p>
                          {c.preferred_countries?.length > 0 && (
                            <p className="text-slate-500 text-xs truncate">{c.preferred_countries.join(', ')}</p>
                          )}
                          {c.needs_review && <p className="text-amber-400 text-xs font-semibold mt-0.5">Needs review</p>}
                          {c.sub_agents?.full_name && (
                            <p className="text-indigo-400 text-xs mt-0.5">Sub Agent: {c.sub_agents.full_name}</p>
                          )}
                          {!isAgent && c.owner_assigned && !c.sub_agents?.full_name && (
                            <p className="text-emerald-400 text-xs font-semibold mt-0.5">Assigned to Owner</p>
                          )}
                        </div>
                        <div className="flex flex-col items-end gap-1.5 flex-none max-w-[45%]">
                          <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${stageColor(c.status || 'new')}`}>
                            {stageLabel(c.status || 'new')}
                          </span>
                          {c.job_categories && (
                            <span className={`max-w-full truncate text-[10px] px-2 py-0.5 rounded-full font-medium ${c.job_categories.color}`}>
                              {c.job_categories.icon} {categoryLabel(c)}
                            </span>
                          )}
                          <ChevronRight size={16} className="text-slate-600" />
                        </div>
                      </button>
                      {whatsappUrl(c.phone) && (
                        <a href={whatsappUrl(c.phone)} target="_blank" rel="noopener noreferrer"
                          aria-label={`WhatsApp ${c.full_name}`}
                          className="flex-none p-2 rounded-xl bg-emerald-500/15 text-emerald-400">
                          <MessageCircle size={16} />
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
                {hasMore && (
                  <button onClick={loadMore} disabled={searching}
                    className="w-full py-3 text-indigo-400 text-sm font-bold border-t border-slate-800 hover:bg-slate-800 transition-colors disabled:opacity-50">
                    {searching ? 'Loading...' : 'Load More'}
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {canAdd && (
        <AddCandidateModal
          open={showAdd}
          onClose={() => setShowAdd(false)}
          onSaved={() => {
            setShowAdd(false)
            fetchCandidates(search, filterStage, showArchived, filters, 0)
            fetchStageCounts()
          }}
        />
      )}

      {canAdd && (
        <SmartPassportUpload
          open={showSmartUpload}
          onClose={() => setShowSmartUpload(false)}
          onSaved={() => {
            setShowSmartUpload(false)
            fetchCandidates(search, filterStage, showArchived, filters, 0)
            fetchStageCounts()
          }}
        />
      )}

      {canAdd && (
        <ImportCandidatesModal
          open={showImport}
          onClose={() => setShowImport(false)}
          onImported={() => {
            fetchCandidates(search, filterStage, showArchived, filters, 0)
            fetchStageCounts()
          }}
        />
      )}

      {selected && (
        <CandidateDetail
          candidate={selected}
          viewOnly={isAgent}
          onClose={() => {
            setSelected(null)
            fetchCandidates(search, filterStage, showArchived, filters, 0)
            fetchStageCounts()
          }}
        />
      )}
    </>
  )
}
