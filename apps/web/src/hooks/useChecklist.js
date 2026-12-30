import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { itemApplies } from '../lib/checklist'

// The checklist of one visa application: the items that apply, what has been
// recorded against each, and the candidate's uploaded documents.
export function useChecklist(visa, enabled) {
  const [state, setState] = useState({ items: [], records: {}, documents: [], loading: enabled, error: '' })
  const { id, candidate_id: candidateId, country } = visa

  const load = useCallback(async () => {
    if (!enabled) return
    const [i, r, c, d] = await Promise.all([
      supabase.from('checklist_items').select('*').eq('active', true).order('sort_order').order('name'),
      supabase.from('candidate_checklist').select('*').eq('visa_id', id),
      supabase.from('candidates').select('job_category_id').eq('id', candidateId).maybeSingle(),
      supabase.from('candidate_documents').select('id,name,storage_path').eq('candidate_id', candidateId).order('created_at', { ascending: false }),
    ])
    const failed = i.error || r.error || c.error || d.error
    if (failed) { setState(s => ({ ...s, loading: false, error: failed.message })); return }
    setState({
      items: i.data.filter(item => itemApplies(item, country, c.data?.job_category_id)),
      records: Object.fromEntries(r.data.map(row => [row.item_id, row])),
      documents: d.data,
      loading: false,
      error: '',
    })
  }, [enabled, id, candidateId, country])

  useEffect(() => { load() }, [load])

  async function save(itemId, patch) {
    const current = state.records[itemId]
    const row = {
      visa_id: id,
      item_id: itemId,
      status: current?.status ?? 'missing',
      note: current?.note ?? null,
      document_id: current?.document_id ?? null,
      ...patch,
    }
    const { data, error } = await supabase.from('candidate_checklist')
      .upsert(row, { onConflict: 'visa_id,item_id' }).select().single()
    if (error) { setState(s => ({ ...s, error: `Could not save: ${error.message}` })); return false }
    setState(s => ({ ...s, error: '', records: { ...s.records, [itemId]: data } }))
    return true
  }

  return { ...state, save, reload: load }
}
