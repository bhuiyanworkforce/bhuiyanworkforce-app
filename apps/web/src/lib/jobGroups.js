// Rows from job_categories (ordered by sort_order) -> [{ label, rows }]
export function byGroup(categories) {
  const groups = new Map()
  for (const c of categories) {
    const label = c.group_name || 'Other'
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label).push(c)
  }
  return [...groups].map(([label, rows]) => ({ label, rows }))
}

export const categoryOptions = (categories, value = c => c.id) =>
  byGroup(categories).map(g => ({ label: g.label, options: g.rows.map(c => ({ value: value(c), label: `${c.icon || ''} ${c.name}`.trim() })) }))
