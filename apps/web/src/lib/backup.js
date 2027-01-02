// Every table that holds business data. Add new tables here when a migration creates one.
// country_holidays is left out: no signed-in user can read it.
export const BACKUP_TABLES = [
  'agent_commissions', 'agent_payouts', 'agents', 'arrival_followups', 'audit_logs', 'candidate_checklist', 'candidate_documents', 'candidate_private',
  'candidate_status_links', 'candidate_terms', 'candidate_terms_links',
  'candidates', 'checklist_items', 'cheques', 'employee_payroll', 'employees', 'employer_jobs', 'employer_lead_activities',
  'employer_leads', 'employers', 'expenses', 'invoice_items', 'invoices', 'job_categories', 'loan_repayments',
  'loans', 'money_receipts', 'notifications', 'passport_handovers', 'passport_workflow_logs', 'passports', 'payments', 'payroll',
  'profiles', 'recycle_bin', 'refunds', 'sub_agent_payouts', 'sub_agents', 'vendor_bills', 'vendor_transactions', 'vendors',
  'visa_applications',
]

const CHUNK = 1000

// Reads in pages, in a fixed order, so no row is skipped or repeated between pages.
async function fetchTable(client, table) {
  const key = ['candidate_private', 'candidate_status_links', 'candidate_terms_links'].includes(table) ? 'candidate_id' : 'id'
  const all = []
  for (;;) {
    const { data, error } = await client.from(table).select('*').order(key).range(all.length, all.length + CHUNK - 1)
    if (error) throw error
    all.push(...(data || []))
    if (!data || data.length < CHUNK) return all
  }
}

export async function buildBackup(client) {
  const results = await Promise.allSettled(BACKUP_TABLES.map(t => fetchTable(client, t)))
  const backup = { exported_at: new Date().toISOString(), warnings: [], counts: {}, tables: {} }
  results.forEach((r, i) => {
    const table = BACKUP_TABLES[i]
    if (r.status === 'fulfilled') {
      backup.tables[table] = r.value
      backup.counts[table] = r.value.length
    } else {
      backup.warnings.push(`${table}: ${r.reason?.message || 'fetch failed'}`)
    }
  })
  return backup
}
