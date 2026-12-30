import { supabase } from './supabase'

// Sub agent details are owner only; everyone else gets names from this function.
export function fetchSubAgentNames() {
  return supabase.rpc('sub_agent_names')
}

// Adds `sub_agents: { full_name }` to candidate or invoice rows.
export async function withSubAgentNames(rows) {
  const { data } = await fetchSubAgentNames()
  const names = new Map((data || []).map(a => [a.id, a.full_name]))
  return (rows || []).map(r => ({ ...r, sub_agents: names.has(r.sub_agent_id) ? { full_name: names.get(r.sub_agent_id) } : null }))
}
