import ManagerSubAgents from './ManagerSubAgents'
import { useAuth } from '../../hooks/useAuth'
import Paged from '../../components/Paged'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Plus, Users, Wallet, TrendingUp, AlertTriangle, RefreshCw } from 'lucide-react'
import AddSubAgentModal from './AddSubAgentModal'
import SubAgentDetail from './SubAgentDetail'
import { ListSkeleton } from '../../components/Skeleton'
import { allRows } from '../../lib/fetchAll'

function SubAgentsView() {
  const { profile } = useAuth()
  const isOwner = profile?.role === 'owner'
  const [subAgents, setSubAgents] = useState([])
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [selected, setSelected] = useState(null)
  const [summary, setSummary] = useState({ total: 0, totalCommission: 0 })

  useEffect(() => { fetchSubAgents() }, [])

  async function fetchSubAgents() {
    setLoading(true)
    try {
      const [
        { data: agentsData, error: e1 },
        { data: invoicesData },
        { data: candidateCounts },
      ] = await Promise.all([
        allRows(() => supabase.from('sub_agents').select('*').order('created_at', { ascending: false })),
        allRows(() => supabase.from('invoices').select('sub_agent_id, total, status')),
        allRows(() => supabase.from('candidates').select('sub_agent_id').is('archived_at', null)),
      ])
      if (e1) throw e1

      const subAgents = agentsData || []
      const invoices = invoicesData || []
      const candidates = candidateCounts || []

      const agentsWithStats = subAgents.map(subAgent => {
        const agentInvoices = invoices.filter(i => i.sub_agent_id === subAgent.id)
        const paidTotal = agentInvoices
          .filter(i => i.status === 'paid')
          .reduce((s, i) => s + Number.parseFloat(i.total || 0), 0)
        const commission = (paidTotal * (Number.parseFloat(subAgent.commission_rate) || 0)) / 100
        const candidateCount = candidates.filter(c => c.sub_agent_id === subAgent.id).length
        return { ...subAgent, candidateCount, paidTotal, commission }
      })

      setSubAgents(agentsWithStats)
      setSummary({
        total: agentsWithStats.length,
        totalCommission: agentsWithStats.reduce((s, a) => s + a.commission, 0),
      })
    } catch (err) {
      console.error('[SubAgents] fetchSubAgents failed:', err)
      setFetchError(err.message || 'Failed to load sub agents')
      setSubAgents([])
    } finally {
      setLoading(false)
    }
  }

  const COLORS = [
    'from-indigo-500 to-violet-600', 'from-emerald-500 to-teal-600',
    'from-pink-500 to-rose-600',     'from-amber-500 to-orange-600',
    'from-cyan-500 to-blue-600',     'from-purple-500 to-pink-600',
  ]

  function renderSubAgentList() {
    if (loading) {
      return <ListSkeleton rows={4} hasSearch={false} hasTabs={false} />
    }
    if (fetchError) {
      return (
        <div className="bg-slate-900 border border-red-500/30 rounded-2xl p-6 flex flex-col items-center gap-3 text-center">
          <AlertTriangle size={24} className="text-red-400" />
          <p className="text-slate-300 text-sm font-semibold">Failed to load sub agents</p>
          <p className="text-slate-500 text-xs">{fetchError}</p>
          <button onClick={fetchSubAgents}
            className="flex items-center gap-2 bg-slate-800 text-slate-200 font-bold px-4 py-2 rounded-xl text-sm">
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      )
    }
    if (subAgents.length === 0) {
      return (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 flex flex-col items-center text-center">
          <div className="w-14 h-14 rounded-2xl bg-pink-500/15 flex items-center justify-center mb-4">
            <Users size={24} className="text-pink-400" />
          </div>
          <h3 className="text-slate-200 font-bold mb-2">No Sub Agents Yet</h3>
          <p className="text-slate-500 text-sm mb-4">Add your first sub agent to track commissions</p>
          {isOwner && (
          <button onClick={() => setShowAdd(true)}
            className="bg-gradient-to-r from-pink-500 to-rose-600 text-white font-bold px-5 py-2.5 rounded-xl text-sm">
            Add First Sub Agent
          </button>
          )}
        </div>
      )
    }
    return (
      <Paged items={subAgents}>{pageRows => (
<div className="flex flex-col gap-3">
        {pageRows.map((subAgent, i) => (
          <button key={subAgent.id} onClick={() => setSelected(subAgent)}
            className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-left active:bg-slate-800 transition-colors">
            <div className="flex items-center gap-3 mb-4">
              <div className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${COLORS[i % COLORS.length]} flex items-center justify-center text-white font-extrabold text-lg flex-none`}>
                {subAgent.full_name?.[0]?.toUpperCase() || 'A'}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-slate-100 font-bold text-base truncate">{subAgent.full_name}</p>
                <p className="text-slate-500 text-xs">{subAgent.phone}</p>
              </div>
              <div className="flex items-center gap-1 bg-indigo-500/15 px-2.5 py-1 rounded-full">
                <TrendingUp size={11} className="text-indigo-400" />
                <span className="text-indigo-400 text-xs font-bold">{subAgent.commission_rate}%</span>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Candidates', value: subAgent.candidateCount },
                { label: 'Revenue',    value: '৳' + (subAgent.paidTotal || 0).toLocaleString() },
                { label: 'Commission', value: '৳' + (subAgent.commission || 0).toLocaleString() },
              ].map(m => (
                <div key={m.label} className="bg-slate-800/60 rounded-xl p-2.5 text-center">
                  <p className="text-slate-100 text-sm font-bold">{m.value}</p>
                  <p className="text-slate-500 text-[10px] font-medium mt-0.5">{m.label}</p>
                </div>
              ))}
            </div>
          </button>
        ))}
      </div>
)}</Paged>
    )
  }

  return (
    <>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-3 items-center justify-between">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-100">Sub Agents</h1>
            <p className="text-slate-500 text-sm">Bangladeshi worker suppliers · {subAgents.length} total</p>
          </div>
          {isOwner && (
          <button onClick={() => setShowAdd(true)}
            className="flex items-center gap-2 bg-gradient-to-r from-pink-500 to-rose-600 text-white px-4 py-2.5 rounded-xl text-sm font-bold shadow-lg">
            <Plus size={16} /> Add
          </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="w-8 h-8 rounded-xl bg-pink-500/20 flex items-center justify-center mb-2">
              <Users size={15} className="text-pink-400" />
            </div>
            <p className="text-xl font-extrabold text-slate-100">{summary.total}</p>
            <p className="text-slate-500 text-xs mt-0.5">Total Sub Agents</p>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 flex items-center justify-center mb-2">
              <Wallet size={15} className="text-emerald-400" />
            </div>
            <p className="text-xl font-extrabold text-slate-100">৳{summary.totalCommission.toLocaleString()}</p>
            <p className="text-slate-500 text-xs mt-0.5">Total Commission</p>
          </div>
        </div>

        {renderSubAgentList()}
      </div>

      {showAdd && (
        <AddSubAgentModal onClose={() => setShowAdd(false)} onSaved={() => { setShowAdd(false); fetchSubAgents() }} />
      )}
      {selected && (
        <SubAgentDetail subAgent={selected} onClose={() => { setSelected(null); fetchSubAgents() }} />
      )}
    </>
  )
}

export default function SubAgentsPage() {
  const { profile } = useAuth()
  return profile?.role === 'manager' ? <ManagerSubAgents /> : <SubAgentsFull />
}

function SubAgentsFull() {
  const { profile } = useAuth()
  if (!profile) return null
  if (profile.role !== 'owner') return <p className="text-slate-500 py-12 text-center">Owner only.</p>
  return <SubAgentsView />
}
