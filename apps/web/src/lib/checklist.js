import { visaProcess } from './visaProcesses'

export const CHECKLIST_STATUSES = [
  ['missing', 'Missing'], ['received', 'Received'], ['checked', 'Checked'], ['returned', 'Returned'],
]

const clean = c => (c || '').trim().toLowerCase()

// "UAE" and "United Arab Emirates" are the same country.
export function sameCountry(a, b) {
  if (clean(a) === clean(b)) return true
  const process = visaProcess(a)
  return process === visaProcess(b) && process !== visaProcess('')
}

// An item with no country or trade applies to all of them.
export function itemApplies(item, country, jobCategoryId) {
  return item.active !== false
    && (!item.country || sameCountry(item.country, country))
    && (!item.job_category_id || item.job_category_id === jobCategoryId)
}

// Items still missing that should be in hand before the worker reaches this step.
// An item with no step of its own is expected once the case leaves the draft stage.
export function missingForStep(items, records, country, targetKey) {
  const { steps } = visaProcess(country)
  const target = steps.findIndex(s => s.key === targetKey)
  if (target < 0) return []
  return items.filter(item => {
    if ((records[item.id]?.status ?? 'missing') !== 'missing') return false
    const due = steps.findIndex(s => s.key === item.needed_by)
    return due >= 0 ? target >= due : steps[target].status !== 'draft'
  })
}
