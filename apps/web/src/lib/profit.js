const num = v => Number.parseFloat(v) || 0

// Cash basis: money received minus refunds paid minus expenses linked to the candidate.
export function profitByCandidate({ candidates, invoices, payments, refunds, expenses }) {
  const rows = new Map()
  const row = id => {
    if (!rows.has(id)) rows.set(id, { id, invoiced: 0, received: 0, refunded: 0, costs: 0 })
    return rows.get(id)
  }
  const invoiceOwner = new Map()
  for (const i of invoices) {
    invoiceOwner.set(i.id, i.candidate_id)
    if (i.candidate_id && i.status !== 'cancelled') row(i.candidate_id).invoiced += num(i.total)
  }
  for (const p of payments) {
    const id = invoiceOwner.get(p.invoice_id)
    if (id) row(id).received += num(p.amount)
  }
  for (const r of refunds) if (r.candidate_id && r.status === 'paid') row(r.candidate_id).refunded += num(r.amount)
  let unlinked = 0
  for (const e of expenses) {
    if (e.candidate_id) row(e.candidate_id).costs += num(e.amount)
    else unlinked += num(e.amount)
  }
  const names = new Map(candidates.map(c => [c.id, c.full_name]))
  const list = [...rows.values()].map(r => ({
    ...r,
    name: names.get(r.id) || 'Unknown',
    profit: r.received - r.refunded - r.costs,
    due: Math.max(0, r.invoiced - r.received),
  })).sort((a, b) => a.profit - b.profit)
  return { list, unlinked }
}
