import CountryPicker from '../../components/CountryPicker'
import SearchSelect from '../../components/SearchSelect'
import { categoryOptions } from '../../lib/jobGroups'
import PropTypes from 'prop-types'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import {
  ANY_COUNTRY, AVAILABILITY_OPTIONS, EXPERIENCE_OPTIONS,
  WEBSITE_ONLY_TRADES,
} from '../../lib/constants'

export const EMPTY_FILTERS = { job: '', country: '', experience: '', availability: '', passport: '', review: '' }

function localDate(monthsAhead = 0) {
  const d = new Date()
  d.setMonth(d.getMonth() + monthsAhead)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function applyCandidateFilters(query, f) {
  if (f.job.startsWith('cat:')) query = query.eq('job_category_id', f.job.slice(4))
  if (f.job.startsWith('trade:')) query = query.eq('trade_category', f.job.slice(6))
  // "Open to any country" candidates match every country.
  if (f.country) query = query.overlaps('preferred_countries', [f.country, ANY_COUNTRY])
  if (f.experience) query = query.eq('experience', f.experience)
  if (f.availability === 'unknown') query = query.is('availability', null)
  else if (f.availability) query = query.eq('availability', f.availability)
  if (f.passport === 'ok') query = query.gte('passport_expiry', localDate(6))
  if (f.passport === 'soon') query = query.gte('passport_expiry', localDate()).lt('passport_expiry', localDate(6))
  if (f.passport === 'expired') query = query.lt('passport_expiry', localDate())
  if (f.passport === 'none') query = query.is('passport_expiry', null)
  if (f.review) query = query.eq('needs_review', true)
  return query
}

const selectClass = 'w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500'

export default function CandidateFilters({ filters, onChange }) {
  const [categories, setCategories] = useState([])
  const active = Object.values(filters).filter(Boolean).length

  useEffect(() => {
    supabase.from('job_categories').select('*').order('sort_order')
      .then(({ data }) => setCategories(data || []))
  }, [])

  const select = (key, label, children) => (
    <select aria-label={label} value={filters[key]} className={selectClass}
      onChange={e => onChange({ ...filters, [key]: e.target.value })}>
      <option value="">{label}</option>
      {children}
    </select>
  )

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <SearchSelect className={selectClass} label="Any job" placeholder="Any job" value={filters.job} onChange={job => onChange({ ...filters, job })}
          groups={[...categoryOptions(categories, c => `cat:${c.id}`), { label: 'Other website trades', options: WEBSITE_ONLY_TRADES.map(t => ({ value: `trade:${t}`, label: t })) }]} />
        <CountryPicker className={selectClass} label="Any country" placeholder="Any country" value={filters.country} onChange={country => onChange({ ...filters, country })} />
        {select('experience', 'Any experience', EXPERIENCE_OPTIONS.map(x => <option key={x} value={x}>{x}</option>))}
        {select('availability', 'Any availability', <>
          {AVAILABILITY_OPTIONS.map(a => <option key={a.key} value={a.key}>{a.label}</option>)}
          <option value="unknown">Not confirmed</option>
        </>)}
        {select('passport', 'Any passport', <>
          <option value="ok">Valid 6+ months</option>
          <option value="soon">Expires within 6 months</option>
          <option value="expired">Expired</option>
          <option value="none">No expiry date</option>
        </>)}
        {select('review', 'All records', <option value="yes">Needs review</option>)}
      </div>
      {active > 0 && (
        <button type="button" onClick={() => onChange(EMPTY_FILTERS)} className="self-start text-xs font-bold text-indigo-400">
          Clear filters ({active})
        </button>
      )}
    </div>
  )
}

CandidateFilters.propTypes = {
  filters: PropTypes.objectOf(PropTypes.string).isRequired,
  onChange: PropTypes.func.isRequired,
}
