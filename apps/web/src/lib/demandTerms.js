// Contract terms kept on a demand letter and copied to the worker's cost sheet.
// The fees and the refund rule are typed on each sheet.
export const TERM_FIELDS = [
  ['currency', 'Salary currency'], ['hours', 'Working hours a day'], ['weekly_off', 'Weekly day off'],
  ['overtime', 'Overtime'], ['accommodation', 'Accommodation'], ['food', 'Food'], ['transport', 'Transport'],
  ['medical', 'Medical and insurance'], ['deductions', 'Deductions from salary'],
  ['employer_pays', 'Costs the employer pays'],
]

export const SHEET_KEYS = ['job', 'salary', 'months', ...TERM_FIELDS.map(([key]) => key)]

// Sheet values from an employer_jobs row; blank ones are left out.
export function sheetFromDemand(demand) {
  if (!demand) return {}
  const values = { ...demand.terms, job: demand.job_title, salary: demand.salary, months: demand.contract_months }
  return Object.fromEntries(SHEET_KEYS.filter(k => values[k]).map(k => [k, String(values[k])]))
}
