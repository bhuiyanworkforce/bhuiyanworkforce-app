export const taka = n => '৳' + Number(n || 0).toLocaleString('en-IN')

export const todayInDhaka = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })

// Deployed = the visa process reached 'arrived'.
export function agentScore(jobs, visas, commissions, today) {
  const score = { demanded: 0, deployed: 0, rejected: 0, total: 0, unpaid: 0, overdue: 0 }
  for (const j of jobs) score.demanded += Number(j.workers_needed) || 0
  for (const v of visas) {
    if (v.status === 'rejected') score.rejected += 1
    else if (v.step_key === 'arrived') score.deployed += 1
  }
  for (const c of commissions) {
    const paid = (c.agent_payouts || []).reduce((s, p) => s + Number(p.amount), 0)
    const left = Math.max(Number(c.amount) - paid, 0)
    score.total += Number(c.amount)
    score.unpaid += left
    if (c.due_date < today) score.overdue += left
  }
  return score
}
