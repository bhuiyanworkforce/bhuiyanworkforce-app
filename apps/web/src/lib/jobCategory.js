// "Other" is a real job category. The exact job is kept in candidates.specific_role,
// the same column the website form fills.
export const isOtherCategory = (category) => /^others?$/i.test(category?.name?.trim() || '')

export function categoryLabel(candidate) {
  const category = candidate.job_categories
  return (isOtherCategory(category) && candidate.specific_role?.trim()) || category?.name || ''
}
