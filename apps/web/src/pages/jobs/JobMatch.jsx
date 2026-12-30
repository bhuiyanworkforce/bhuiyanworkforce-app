import { useEffect, useState } from 'react'
import CountryPicker from '../../components/CountryPicker'
import { countryKey } from '../../lib/employerOptions'
import { supabase } from '../../lib/supabase'
import { fetchAll } from '../../lib/fetchAll'
import { whatsappUrl } from '../../lib/utils'
import Paged from '../../components/Paged'

const field = 'w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-sm text-slate-100'
const has = (value, term) => String(value ?? '').toLowerCase().includes(term.trim().toLowerCase())

export default function JobMatch() {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [trade, setTrade] = useState('')
  const [country, setCountry] = useState('')
  const [months, setMonths] = useState(6)
  const [needed, setNeeded] = useState('')

  useEffect(() => {
    fetchAll((a, b) => supabase.from('candidates')
      .select('id, full_name, phone, status, trade_category, specific_role, preferred_countries, passport_expiry, job_categories(name), visa_applications(status)')
      .is('archived_at', null).order('created_at').order('id').range(a, b))
      .then(setRows).catch(e => setError(e.message))
  }, [])

  const limit = new Date()
  limit.setMonth(limit.getMonth() + Number(months))
  const minDate = limit.toLocaleDateString('en-CA')
  const prefers = c => country.trim() && [].concat(c.preferred_countries ?? []).some(x => countryKey(x) === countryKey(country))
  const matches = !trade.trim() ? [] : (rows ?? [])
    .filter(c => !['placed', 'traveling', 'rejected'].includes(c.status))
    .filter(c => !(c.visa_applications ?? []).some(v => !['rejected', 'cancelled'].includes(v.status)))
    .filter(c => [c.job_categories?.name, c.trade_category, c.specific_role].some(v => has(v, trade)))
    .filter(c => c.passport_expiry && c.passport_expiry >= minDate)
    .sort((a, b) => Number(!!prefers(b)) - Number(!!prefers(a)))

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-extrabold text-slate-100">Job matching</h1>
      {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
      <input className={field} aria-label="Trade" placeholder="Trade, e.g. welder" value={trade} onChange={e => setTrade(e.target.value)} />
      <CountryPicker className={field} placeholder="Any country" value={country} onChange={setCountry} />
      <div className="flex gap-3">
        <input className={field} type="number" min="1" aria-label="Workers needed" placeholder="Workers needed" value={needed} onChange={e => setNeeded(e.target.value)} />
        <select className={field} aria-label="Passport validity" value={months} onChange={e => setMonths(e.target.value)}>
          {[0, 6, 12, 18, 24].map(m => <option key={m} value={m}>Passport {m ? `${m}+ months` : 'not expired'}</option>)}
        </select>
      </div>
      <p className="text-slate-400 text-sm">
        {!rows ? 'Loading…' : !trade.trim() ? 'Type a trade to see matches.'
          : `${matches.length} match${matches.length === 1 ? '' : 'es'}${Number(needed) > matches.length ? `, ${Number(needed) - matches.length} short` : ''}`}
      </p>
      <Paged items={matches} resetKey={JSON.stringify([trade, country, months])}>{page => (
        <ul className="divide-y divide-slate-800">
          {page.map(c => (
            <li key={c.id} className="flex items-center justify-between gap-3 py-3">
              <div>
                <p className="text-slate-100 text-sm font-bold">{c.full_name}</p>
                <p className="text-slate-500 text-xs">
                  {c.specific_role || c.job_categories?.name || c.trade_category} · passport to {c.passport_expiry}
                  {prefers(c) && <span className="text-emerald-400"> · wants {country.trim()}</span>}
                </p>
              </div>
              {whatsappUrl(c.phone) && <a className="text-emerald-400 text-sm font-semibold" target="_blank" rel="noopener noreferrer" href={whatsappUrl(c.phone)}>WhatsApp</a>}
            </li>
          ))}
        </ul>
      )}</Paged>
    </div>
  )
}
