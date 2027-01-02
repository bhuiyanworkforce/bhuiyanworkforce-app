// Supabase/PostgREST caps every response at 1000 rows (the project's max-rows setting),
// silently, even when no .limit() is given. This pages through a query until it has
// every row. `build` must return a FRESH query each call, with a stable order, e.g.
//   fetchAll((from, to) => supabase.from('t').select('*').order('id').range(from, to))
const PAGE = 1000

export async function fetchAll(build) {
  const rows = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) break
  }
  return rows
}

// fetchAll for a query that expects { data, error } back. `query` builds a fresh
// query each call; id is added as the last sort key so pages never overlap.
export async function allRows(query) {
  try {
    return { data: await fetchAll((from, to) => query().order('id').range(from, to)), error: null }
  } catch (error) {
    return { data: null, error }
  }
}
