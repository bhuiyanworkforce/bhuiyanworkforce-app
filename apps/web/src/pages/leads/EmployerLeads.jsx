import PropTypes from 'prop-types'
import CountryPicker from '../../components/CountryPicker'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { fetchAll } from '../../lib/fetchAll'
import { safeDelete, todayISO, matchesEmailOrPhone } from '../../lib/utils'
import {
  Plus, Search, Target, X, ChevronRight, AlertTriangle, RefreshCw, Trash2,
  Mail, MessageCircle, ShieldCheck, ArrowRightCircle, Ban, CalendarClock, Upload, Reply, Inbox, ChevronLeft, Download, Pencil, CalendarOff,
} from 'lucide-react'
import { ListSkeleton } from '../../components/Skeleton'
import ImportLeadsModal from './ImportLeadsModal'
import HolidaysModal from './HolidaysModal'
import { exportLeadSection, exportScheduledSection } from './leadExport'

const API_BASE = import.meta.env.VITE_API_URL ?? 'https://api.bhuiyanworkforce.com'

const STAGES = ['new', 'researching', 'vetted', 'contacted', 'replied', 'negotiating', 'won', 'lost']
const SOURCE_TYPES = ['registry', 'job_board', 'referral', 'event', 'website', 'other']
const VETTING = ['pending', 'passed', 'hold', 'refused']
const ADDRESS_TYPES = ['unknown', 'commercial', 'residential']

const CONVERT_STAGES = ['replied', 'negotiating', 'won']

// Names used in the download file name and message for each section of the list.
const SECTION_NAMES = {
  all: 'All leads', due: 'Follow-ups due', replies: 'Replies', bounced: 'Bounced', call_list: 'WhatsApp list',
  needs_review: 'Needs review', flagged_passed: 'Passed after flag', held: 'Held', scheduled: 'Scheduled',
}

// A button that builds a download and shows the result or the error next to it.
function DownloadButton({ label, disabled, onDownload }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  async function run() {
    setBusy(true)
    setMsg('')
    try {
      const r = await onDownload()
      setMsg(`Downloaded ${r.leads} lead${r.leads === 1 ? '' : 's'} and ${r.activities} history entr${r.activities === 1 ? 'y' : 'ies'}.`)
    } catch (err) {
      setMsg(`Download failed: ${err?.message ?? 'unknown error'}`)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex items-center gap-3 flex-wrap">
      <button type="button" onClick={run} disabled={busy || disabled}
        className="flex items-center gap-2 text-xs font-bold text-slate-200 bg-slate-800 border border-slate-700 px-3 py-2 rounded-xl disabled:opacity-40">
        <Download size={14} /> {busy ? 'Preparing…' : label}
      </button>
      {msg && <p role="status" className="text-slate-400 text-xs">{msg}</p>}
    </div>
  )
}

DownloadButton.propTypes = {
  label: PropTypes.string.isRequired,
  disabled: PropTypes.bool,
  onDownload: PropTypes.func.isRequired,
}

// Paging for the main list. The choice is remembered on this device.
const PAGE_SIZES = [10, 25, 50, 100]
const DEFAULT_PAGE_SIZE = 10
const PAGE_SIZE_KEY = 'employer_leads_page_size'
function readPageSize() {
  try {
    const n = Number(window.localStorage.getItem(PAGE_SIZE_KEY))
    return PAGE_SIZES.includes(n) ? n : DEFAULT_PAGE_SIZE
  } catch { return DEFAULT_PAGE_SIZE }
}

const STAGE_STYLE = {
  new:         { text: 'text-slate-400',   bg: 'bg-slate-500/15' },
  researching: { text: 'text-blue-400',    bg: 'bg-blue-500/15' },
  vetted:      { text: 'text-cyan-400',    bg: 'bg-cyan-500/15' },
  contacted:   { text: 'text-amber-400',   bg: 'bg-amber-500/15' },
  replied:     { text: 'text-violet-400',  bg: 'bg-violet-500/15' },
  negotiating: { text: 'text-orange-400',  bg: 'bg-orange-500/15' },
  won:         { text: 'text-emerald-400', bg: 'bg-emerald-500/15' },
  lost:        { text: 'text-red-400',     bg: 'bg-red-500/15' },
}

const VETTING_STYLE = {
  pending: 'bg-slate-500/15 text-slate-400',
  passed:  'bg-emerald-500/15 text-emerald-400',
  hold:    'bg-amber-500/15 text-amber-400',
  refused: 'bg-red-500/15 text-red-400',
}

const inputClass = 'bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500'

function label(s) { return String(s ?? '').replace(/_/g, ' ') }

function useEscape(onClose) {
  useEffect(() => {
    function handleKey(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])
}

// Plain-language text for the errors a slow mobile connection produces.
function friendlyError(err) {
  const msg = String(err?.message ?? err ?? '')
  if (err?.name === 'AbortError' || /abort/i.test(msg)) return 'The connection is slow and the request timed out. Check whether it saved, then try again.'
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) return 'Could not reach the server. Check your connection and try again.'
  return msg
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

// retries: extra attempts when the network drops. Only use it for calls that are
// safe to repeat (previews, lists, auto-vetting).
async function callLeadsApi(path, body, { retries = 0 } = {}) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) throw new Error('Your session has expired. Please log in again.')
  let res
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(`${API_BASE}/api/v1/leads${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify(body ?? {}),
      })
      break
    } catch (err) {
      if (attempt >= retries) throw new Error(friendlyError(err))
      await sleep(1500 * (attempt + 1))
    }
  }
  let data = {}
  try { data = await res.json() } catch { /* empty body */ }
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`)
  return data
}

function whatsappUrl(phone, company, followedEmail) {
  let digits = String(phone ?? '').replace(/\D/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  if (digits.length < 8) return null
  const text = followedEmail
    ? `Hello, this is Rezaul from Bhuiyan Workforce. I sent an email to ${company} and wanted to make sure it reached you. If you would rather not hear from us, just say so and I will not write again.`
    : `Hello, this is Rezaul from Bhuiyan Workforce in Bangladesh. We supply vetted workers to employers in Europe. Is there a person at ${company} I could send details to? If you would rather not hear from us, just say so and I will not write again.`
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}

const GREEK_RE = /[Ͱ-Ͽἀ-῿]/

function addDaysISO(days) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

// A short second email. It follows the language of the lead's saved draft.
function followUpDraft(lead) {
  const original = lead.draft_subject?.trim() || `Workers from Bangladesh for ${lead.company_name}?`
  const subject = `Re: ${original}`.replace(/^(Re:\s*)+/i, 'Re: ')
  if (GREEK_RE.test(lead.draft_body ?? '')) {
    return {
      subject,
      body:
`Αγαπητοί κύριοι,

Σας έγραψα πρόσφατα σχετικά με εργάτες από το Μπαγκλαντές για την εταιρεία σας. Γνωρίζω ότι τα εισερχόμενα γεμίζουν γρήγορα, γι' αυτό θέλω απλώς να βεβαιωθώ ότι το μήνυμά μου σας έφτασε.

Αν δεν είναι η κατάλληλη στιγμή, αρκεί μια σύντομη απάντηση και δεν θα σας ξαναγράψω.

Με εκτίμηση,
MD Rezaul Kabir Bhuiyan
Ιδρυτής, Bhuiyan Workforce Ltd.
partnerships@bhuiyanworkforce.com | +880 1864 567912 (Mobile & WhatsApp)
www.bhuiyanworkforce.com`,
    }
  }
  const who = lead.contact_name?.trim() || 'there'
  return {
    subject,
    body:
`Hello ${who},

I wrote recently about workers from Bangladesh for ${lead.company_name}. Inboxes fill up fast, so I wanted to check that my message reached you.

If now is not the right time, a short reply is enough and I will not write again.

Rezaul Kabir Bhuiyan
Bhuiyan Workforce Ltd.
bhuiyanworkforce.com`,
  }
}

function draftEmail(lead) {
  // Once an email has gone out, the next one is a follow-up, not the first email again.
  if (lead.first_contacted_at) return followUpDraft(lead)
  // A lead imported with its own written email opens with that text.
  if (lead.draft_subject?.trim() && lead.draft_body?.trim()) {
    return { subject: lead.draft_subject.trim(), body: lead.draft_body.trim() }
  }
  const who = lead.contact_name?.trim() || 'there'
  const place = lead.country?.trim() || 'your country'
  const subject = `Workers from Bangladesh for ${lead.company_name}?`
  const body =
`Hello ${who},

I run Bhuiyan Workforce, a recruitment agency in Dhaka. We prepare Bangladeshi workers for employers abroad, and I am speaking with companies in ${place} this month.

If ${lead.company_name} has roles that are hard to fill, I can send a short profile of the candidates we have in that trade. No obligation either way.

Who would be the right person to talk to about this?

Rezaul Kabir Bhuiyan
Bhuiyan Workforce Ltd.
bhuiyanworkforce.com`
  return { subject, body }
}

// ── CC address check ───────────────────────────────────────────────────────────
// Returns a message when the CC is not usable, '' when it is fine or empty.
function ccEmailProblem(cc, main) {
  const c = String(cc ?? '').trim()
  if (!c) return ''
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(c)) return 'The CC address is not a valid email address'
  if (!String(main ?? '').trim()) return 'Add the main contact email before a CC address'
  if (c.toLowerCase() === String(main).trim().toLowerCase()) return 'The CC address is the same as the main address'
  return ''
}

// ── Add lead ───────────────────────────────────────────────────────────────────
function emptyForm() {
  return {
    company_name: '', country: '', industry: '', website: '',
    source_type: 'registry', source_url: '',
    contact_name: '', contact_role: '', contact_email: '', cc_email: '', contact_phone: '',
    roles_needed: '', notes: '',
  }
}

function AddLeadModal({ onClose, onSaved }) {
  const [form, setForm] = useState(emptyForm())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (k, v) => setForm(p => ({ ...p, [k]: v }))
  useEscape(onClose)

  async function handleSave() {
    if (!form.company_name.trim()) { setError('Company name is required'); return }
    if (!form.source_url.trim()) { setError('Add the link where you found this company'); return }
    const ccProblem = ccEmailProblem(form.cc_email, form.contact_email)
    if (ccProblem) { setError(ccProblem); return }
    setSaving(true)
    const { data: { session } } = await supabase.auth.getSession()
    const user = session?.user
    if (!user) {
      setError('Your session has expired. Please log in again.')
      setSaving(false)
      return
    }
    const clean = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, typeof v === 'string' ? (v.trim() || null) : v]))
    const { error: err } = await supabase.from('employer_leads').insert({
      ...clean,
      company_name: form.company_name.trim(),
      source_type: form.source_type,
      created_by: user.id,
    })
    if (err) {
      setError(err.code === '23505' ? 'This company is already in your leads for that country' : err.message)
      setSaving(false)
      return
    }
    onSaved()
  }

  const field = (key, text, props = {}) => (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-slate-500 font-semibold">{text}</span>
      {key === 'country'
        ? <CountryPicker value={form.country} onChange={v => set('country', v)} className={inputClass} />
        : <input value={form[key]} onChange={e => set(key, e.target.value)} className={inputClass} {...props} />}
    </label>
  )

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center">
      <div role="dialog" aria-modal="true" aria-labelledby="add-lead-title" className="bg-[#0D1626] border border-slate-800 rounded-t-2xl w-full max-w-lg max-h-[88vh] overflow-y-auto mb-16">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 sticky top-0 bg-[#0D1626]">
          <h2 id="add-lead-title" className="text-slate-100 font-bold text-lg">Add Lead</h2>
          <button type="button" onClick={onClose} aria-label="Close"><X size={20} className="text-slate-400" /></button>
        </div>
        <div className="p-5 pb-10 flex flex-col gap-4">
          {error && <p className="text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">{error}</p>}
          {field('company_name', 'Company name *', { placeholder: 'Company name' })}
          <div className="grid grid-cols-2 gap-3">
            {field('country', 'Country')}
            {field('industry', 'Industry', { placeholder: 'e.g. Construction' })}
          </div>
          {field('website', 'Website', { placeholder: 'https://' })}
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">Found through</span>
              <select value={form.source_type} onChange={e => set('source_type', e.target.value)} className={inputClass}>
                {SOURCE_TYPES.map(s => <option key={s} value={s}>{label(s)}</option>)}
              </select>
            </label>
            {field('source_url', 'Source link *', { placeholder: 'Registry or listing URL' })}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {field('contact_name', 'Contact name')}
            {field('contact_role', 'Contact role', { placeholder: 'e.g. HR manager' })}
          </div>
          {field('contact_email', 'Contact email', { type: 'email', placeholder: 'Business address from their own site' })}
          {field('cc_email', 'CC email (optional)', { type: 'email', placeholder: 'A second address at the same company' })}
          {field('contact_phone', 'Contact phone', { placeholder: 'With country code' })}
          {field('roles_needed', 'Roles they hire for')}
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Notes</span>
            <textarea value={form.notes} onChange={e => set('notes', e.target.value)} rows={3} className={`${inputClass} resize-none`} />
          </label>
          <button type="button" onClick={handleSave} disabled={saving || !form.company_name.trim()}
            className="w-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white py-3 rounded-xl font-bold text-sm mt-1 disabled:opacity-50">
            {saving ? 'Saving…' : 'Add Lead'}
          </button>
        </div>
      </div>
    </div>
  )
}

AddLeadModal.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSaved: PropTypes.func.isRequired,
}

// ── Auto-vet ──────────────────────────────────────────────────────────────────
function AutoVetModal({ onClose, onDone }) {
  const [running, setRunning] = useState(false)
  const [finished, setFinished] = useState(false)
  const [error, setError] = useState('')
  const [passed, setPassed] = useState(0)
  const [flagged, setFlagged] = useState([])
  const [unchecked, setUnchecked] = useState(0)
  useEscape(onClose)

  async function start(recheck = false) {
    setRunning(true)
    setError('')
    let p = 0
    const f = []
    let u = 0
    try {
      for (let round = 0; round < (recheck ? 250 : 60); round++) {
        const r = await callLeadsApi('/auto-vet', recheck ? { recheck: true } : {}, { retries: 3 })
        const good = recheck ? r.confirmed : r.passed
        p += good
        f.push(...r.flagged)
        u += r.unchecked
        setPassed(p); setFlagged([...f]); setUnchecked(u)
        if (r.remaining === 0 || (good + r.flagged.length === 0)) break
      }
      setFinished(true)
      onDone()
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] bg-black/70 flex items-end justify-center">
      <div role="dialog" aria-modal="true" aria-labelledby="autovet-title" className="bg-[#0D1626] border border-slate-800 rounded-t-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto mb-16">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 sticky top-0 bg-[#0D1626]">
          <h2 id="autovet-title" className="text-slate-100 font-bold text-lg">Auto-vet leads</h2>
          <button type="button" onClick={onClose} aria-label="Close"><X size={20} className="text-slate-400" /></button>
        </div>
        <div className="p-5 pb-10 flex flex-col gap-4">
          {error && <p className="text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">{error}</p>}
          <p className="text-slate-500 text-xs">Passes every pending lead whose email is on a company domain (not Gmail, Yahoo and similar) and whose domain has a mail server (MX record). A domain with no mail server goes to Needs review. It does not check any company registry, so those leads are marked auto-vetted, not registry-checked. Anything else stays pending for you, with a note saying why. Leads you have already touched are left alone.</p>
          {(running || finished) && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-sm flex flex-col gap-1">
              <p className="text-slate-200"><span className="font-bold text-emerald-400">{passed}</span> passed</p>
              <p className="text-slate-400">{flagged.length} left for you to check</p>
              {unchecked > 0 && <p className="text-amber-400">{unchecked} could not be checked right now. Run it again later.</p>}
              {running && <p className="text-slate-500">Working…</p>}
            </div>
          )}
          {flagged.length > 0 && (
            <ul className="flex flex-col gap-1">
              {flagged.slice(0, 40).map((x, i) => <li key={`${x.company_name}-${i}`} className="text-slate-500 text-xs"><span className="text-slate-300">{x.company_name}</span>: {x.reason}</li>)}
              {flagged.length > 40 && <li className="text-slate-500 text-xs">and {flagged.length - 40} more. Open the leads to see each note.</li>}
            </ul>
          )}
          {finished ? (
            <button type="button" onClick={onClose} className="w-full bg-slate-800 text-slate-200 py-3 rounded-xl font-bold text-sm">Done</button>
          ) : (
            <>
              <button type="button" onClick={() => start(false)} disabled={running}
                className="w-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white py-3 rounded-xl font-bold text-sm disabled:opacity-50">
                {running ? 'Vetting…' : 'Start auto-vetting'}
              </button>
              <button type="button" onClick={() => start(true)} disabled={running}
                className="w-full bg-slate-800 text-slate-200 py-3 rounded-xl font-bold text-sm disabled:opacity-50">
                Re-check leads already passed for a mail server
              </button>
              <p className="text-slate-500 text-xs">The re-check looks only at auto-vetted leads that have not been emailed or scheduled. Any with no MX record go back to Needs review, where you can delete them.</p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

AutoVetModal.propTypes = {
  onClose: PropTypes.func.isRequired,
  onDone: PropTypes.func.isRequired,
}

// ── Email preview ─────────────────────────────────────────────────────────────
function EmailPreviewModal({ leadId, title, onClose }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  useEscape(onClose)
  useEffect(() => {
    let cancelled = false
    callLeadsApi(`/${leadId}/email-preview`, {}, { retries: 2 })
      .then(r => { if (!cancelled) setData(r) })
      .catch(err => { if (!cancelled) setError(friendlyError(err)) })
    return () => { cancelled = true }
  }, [leadId])
  return (
    <div className="fixed inset-0 z-[70] bg-black/70 flex items-end justify-center">
      <div role="dialog" aria-modal="true" aria-labelledby="preview-title" className="bg-[#0D1626] border border-slate-800 rounded-t-2xl w-full max-w-lg max-h-[85vh] overflow-y-auto mb-16">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 sticky top-0 bg-[#0D1626]">
          <h2 id="preview-title" className="text-slate-100 font-bold text-base truncate">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close"><X size={20} className="text-slate-400" /></button>
        </div>
        <div className="p-5 pb-10 flex flex-col gap-3">
          {error && <p className="text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">{error}</p>}
          {!data && !error && <p className="text-slate-500 text-sm">Loading…</p>}
          {data && (
            <>
              {data.from && <p className="text-slate-500 text-xs">From: <span className="text-slate-300">{data.from}</span></p>}
              <p className="text-slate-500 text-xs">To: <span className="text-slate-300">{data.to}</span></p>
              <p className="text-slate-500 text-xs">Subject: <span className="text-slate-200 font-semibold">{data.subject}</span></p>
              <pre className="whitespace-pre-wrap break-words text-slate-300 text-sm font-sans bg-slate-900 border border-slate-800 rounded-xl p-3">{data.body}</pre>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

EmailPreviewModal.propTypes = {
  leadId: PropTypes.string.isRequired,
  title: PropTypes.string.isRequired,
  onClose: PropTypes.func.isRequired,
}

// ── Queue emails (bulk schedule for imported leads) ───────────────────────────
// Groups items that carry a `day` (Dhaka date) into [{ day, items }] in order.
function groupByDay(items) {
  const groups = []
  for (const it of items) {
    const last = groups[groups.length - 1]
    if (last && last.day === it.day) last.items.push(it)
    else groups.push({ day: it.day, items: [it] })
  }
  return groups
}

function DayGroups({ items, renderRow }) {
  return (
    <div className="flex flex-col gap-2">
      {groupByDay(items).map(g => (
        <details key={g.day} className="bg-slate-900 border border-slate-800 rounded-xl">
          <summary className="px-3 py-2 text-sm text-slate-200 cursor-pointer">
            {new Date(`${g.day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}
            <span className="text-slate-500"> · {g.items.length} email{g.items.length === 1 ? '' : 's'}</span>
          </summary>
          <ul className="px-3 pb-2 flex flex-col gap-2">{g.items.map(renderRow)}</ul>
        </details>
      ))}
    </div>
  )
}

DayGroups.propTypes = {
  items: PropTypes.arrayOf(PropTypes.shape({ day: PropTypes.string.isRequired })).isRequired,
  renderRow: PropTypes.func.isRequired,
}

const APPLY_CHUNK = 12

function QueueEmailsModal({ onClose, onDone }) {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)   // blocks a second tap in the same instant, before React re-renders
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [plan, setPlan] = useState([])
  const [skipped, setSkipped] = useState([])
  const [counts, setCounts] = useState(null)
  const [result, setResult] = useState(null)
  const [previewing, setPreviewing] = useState(null)
  useEscape(onClose)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const r = await callLeadsApi('/queue-emails', {}, { retries: 3 })
        if (cancelled) return
        setPlan(r.plan ?? [])
        setSkipped(r.skipped ?? [])
        setCounts({ loaded: r.loaded ?? 0, noDraft: r.no_draft ?? 0, ceiling: !!r.hit_ceiling, waiting: r.waiting ?? 0, days: r.horizon_days ?? 60, perDay: r.per_day ?? 20 })
      } catch (err) {
        if (!cancelled) setError(friendlyError(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [])

  async function confirm() {
    if (savingRef.current) return
    savingRef.current = true
    setSaving(true)
    setError('')
    let scheduled = 0
    const failed = []
    try {
      for (let i = 0; i < plan.length; i += APPLY_CHUNK) {
        const chunk = plan.slice(i, i + APPLY_CHUNK).map(p => ({ id: p.id, send_at: p.send_at }))
        const r = await callLeadsApi('/queue-emails', { confirm: true, items: chunk })
        scheduled += r.scheduled
        failed.push(...(r.skipped ?? []))
        setProgress(Math.min(i + APPLY_CHUNK, plan.length))
      }
      setResult({ scheduled, failed })
    } catch (err) {
      setError(`${err.message}. ${scheduled} were scheduled before it stopped.`)
    } finally {
      savingRef.current = false
      setSaving(false)
      onDone()
    }
  }

  return (
    <div className="fixed inset-0 z-[60] bg-black/70 flex items-end justify-center">
      <div role="dialog" aria-modal="true" aria-labelledby="queue-title" className="bg-[#0D1626] border border-slate-800 rounded-t-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto mb-16">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 sticky top-0 bg-[#0D1626]">
          <h2 id="queue-title" className="text-slate-100 font-bold text-lg">Queue emails</h2>
          <button type="button" onClick={onClose} aria-label="Close"><X size={20} className="text-slate-400" /></button>
        </div>
        <div className="p-5 pb-10 flex flex-col gap-4">
          {error && <p className="text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">{error}</p>}
          {result ? (
            <>
              <p className="text-emerald-400 text-sm bg-emerald-500/10 px-4 py-3 rounded-xl">{result.scheduled} email{result.scheduled === 1 ? '' : 's'} scheduled. See them in the Scheduled tab. They go out automatically.</p>
              {result.failed.length > 0 && (
                <ul className="flex flex-col gap-1">
                  {result.failed.map((f, i) => <li key={`${f.company_name}-${i}`} className="text-slate-500 text-xs"><span className="text-slate-300">{f.company_name}</span>: {f.reason}</li>)}
                </ul>
              )}
              <button type="button" onClick={onClose} className="w-full bg-slate-800 text-slate-200 py-3 rounded-xl font-bold text-sm">Done</button>
            </>
          ) : (
            <>
              <p className="text-slate-500 text-xs">Queues the saved first email of every vetted lead that has not been contacted or scheduled. 20 a day at most, 9:00 to 11:45 AM in each employer&apos;s own time zone, Monday to Friday (Sunday to Thursday where the weekend is Friday and Saturday). Arab countries and Georgia go on Saturday and Sunday only. Countries take turns within each day. Nothing is saved until you confirm.</p>
              {loading ? <p className="text-slate-500 text-sm">Planning…</p> : (
                <>
                  <p className="text-slate-300 text-sm font-semibold">{plan.length} ready to schedule{plan.length ? `, ${groupByDay(plan).length} working day${groupByDay(plan).length === 1 ? '' : 's'}` : ''}</p>
                  <DayGroups items={plan} renderRow={p => (
                    <li key={p.id}>
                      <p className="text-slate-200 text-sm">{p.company_name} <span className="text-slate-500">· {p.country}</span></p>
                      <p className="text-slate-500 text-xs">{p.local_time}</p>
                      <p className="text-slate-600 text-xs">Dhaka: {p.dhaka_time}</p>
                      <button type="button" onClick={() => setPreviewing(p)} className="text-xs text-indigo-300 underline">Preview email</button>
                    </li>
                  )} />
                  {counts && counts.waiting > 0 && (
                    <p className="text-slate-400 text-xs bg-slate-900 border border-slate-800 rounded-xl px-3 py-2">{counts.waiting} good leads do not fit in the next {counts.days} days at {counts.perDay} a day. They are not blocked. They will be queued by a later preview as days pass.</p>
                  )}
                  {counts && (
                    <p className="text-slate-500 text-xs">
                      {counts.loaded} leads checked: {plan.length} ready, {skipped.length} blocked, {counts.waiting} waiting for a free day. {counts.noDraft} more have no saved email, so they are not counted.
                      {counts.ceiling ? ' The safety ceiling was reached, so preview again after confirming.' : ''}
                    </p>
                  )}
                  {skipped.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <p className="text-amber-400 text-sm font-semibold">{skipped.length} blocked</p>
                      <ul className="flex flex-col gap-1">
                        {skipped.slice(0, 60).map((x, i) => <li key={`${x.id ?? x.company_name}-${i}`} className="text-slate-500 text-xs"><span className="text-slate-300">{x.company_name}</span>: {x.reason}</li>)}
                        {skipped.length > 60 && <li className="text-slate-500 text-xs">and {skipped.length - 60} more.</li>}
                      </ul>
                    </div>
                  )}
                  <button type="button" onClick={confirm} disabled={saving || plan.length === 0}
                    className="w-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white py-3 rounded-xl font-bold text-sm disabled:opacity-50">
                    {saving ? `Scheduling… ${progress} of ${plan.length}` : `Schedule ${plan.length} email${plan.length === 1 ? '' : 's'}`}
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>
      {previewing && <EmailPreviewModal leadId={previewing.id} title={previewing.company_name} onClose={() => setPreviewing(null)} />}
    </div>
  )
}

QueueEmailsModal.propTypes = {
  onClose: PropTypes.func.isRequired,
  onDone: PropTypes.func.isRequired,
}

// ── Scheduled list ────────────────────────────────────────────────────────────
function ScheduledList({ onChanged, leads }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [paused, setPaused] = useState([])
  const [failed, setFailed] = useState([])
  const [previewing, setPreviewing] = useState(null)

  const load = useCallback(async () => {
    setError('')
    try {
      const r = await callLeadsApi('/scheduled-list', {}, { retries: 2 })
      setItems(r.items ?? [])
      setPaused(r.paused ?? [])
      setFailed(r.failed ?? [])
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function cancelOne(id) {
    setBusy(true)
    try {
      await callLeadsApi(`/${id}/cancel-scheduled-email`, {})
      await load()
      onChanged()
    } catch (err) { setError(friendlyError(err)) } finally { setBusy(false) }
  }

  async function cancelAll() {
    if (!window.confirm(`Cancel all ${items.length} scheduled emails? Emails already sent are not affected.`)) return
    setBusy(true)
    try {
      await callLeadsApi('/cancel-all-scheduled', {})
      await load()
      onChanged()
    } catch (err) { setError(friendlyError(err)) } finally { setBusy(false) }
  }

  if (loading) return <p className="text-slate-500 text-sm py-8 text-center">Loading…</p>
  return (
    <div className="flex flex-col gap-3">
      {error && <p className="text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">{error}</p>}
      <DownloadButton label="Download scheduled emails" disabled={items.length === 0 && failed.length === 0 && paused.length === 0}
        onDownload={() => exportScheduledSection({ supabase, items, failed, paused, leads, today: todayISO() })} />
      {paused.length > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 flex flex-col gap-1">
          <p className="text-amber-300 text-sm font-semibold">Sending paused for {paused.map(p => `${p.country} (${p.count} of ${p.sent ?? p.count} bounced)`).join(', ')}</p>
          <p className="text-amber-200/70 text-xs">Other countries keep sending. It lifts by itself once the bounced addresses are corrected or a week passes. Check that country&apos;s file for a bad batch.</p>
        </div>
      )}
      {failed.length > 0 && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 flex flex-col gap-2">
          <p className="text-red-300 text-sm font-semibold">{failed.length} scheduled email{failed.length === 1 ? '' : 's'} not sent</p>
          <ul className="flex flex-col gap-1">
            {failed.slice(0, 30).map(f => (
              <li key={f.id} className="text-xs text-slate-400"><span className="text-slate-200">{f.company_name}</span> · {f.country}: {f.reason}</li>
            ))}
            {failed.length > 30 && <li className="text-xs text-slate-500">and {failed.length - 30} more.</li>}
          </ul>
          <p className="text-slate-500 text-xs">Fix the reason, then queue them again. A lead leaves this list once it is emailed or rescheduled.</p>
        </div>
      )}
      {items.length === 0 ? (
        <div className="flex flex-col items-center py-12 text-slate-600 bg-slate-900 border border-slate-800 rounded-2xl">
          <CalendarClock size={32} className="mb-3" />
          <p className="text-sm">Nothing is scheduled</p>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between">
            <p className="text-slate-300 text-sm font-semibold">{items.length} scheduled, in send order</p>
            <button type="button" onClick={cancelAll} disabled={busy} className="text-xs font-bold text-red-300 bg-red-500/10 px-3 py-1.5 rounded-full disabled:opacity-50">Cancel all</button>
          </div>
          <DayGroups items={items} renderRow={it => (
            <li key={it.id} className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-slate-200 text-sm truncate">{it.company_name} <span className="text-slate-500">· {it.country}</span></p>
                <p className="text-slate-500 text-xs">{it.local_time}</p>
                <p className="text-slate-600 text-xs">Dhaka: {it.dhaka_time}</p>
                <button type="button" onClick={() => setPreviewing(it)} className="text-xs text-indigo-300 underline">Preview email</button>
              </div>
              <button type="button" onClick={() => cancelOne(it.id)} disabled={busy} className="text-xs text-slate-400 bg-slate-800 px-2 py-0.5 rounded-full flex-none disabled:opacity-50">Cancel</button>
            </li>
          )} />
        </>
      )}
      {previewing && <EmailPreviewModal leadId={previewing.id} title={previewing.company_name} onClose={() => setPreviewing(null)} />}
    </div>
  )
}

ScheduledList.propTypes = { onChanged: PropTypes.func.isRequired, leads: PropTypes.array.isRequired }


// ── Email composer ─────────────────────────────────────────────────────────────
// datetime-local wants "YYYY-MM-DDTHH:mm" in the device's own time zone.
function toLocalInputValue(date) {
  const pad = n => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function EmailModal({ lead, onClose, onSent }) {
  const initial = draftEmail(lead)
  const [subject, setSubject] = useState(initial.subject)
  const [body, setBody] = useState(initial.body)
  const [sending, setSending] = useState(false)
  const [sendAt, setSendAt] = useState('')
  const [error, setError] = useState('')
  useEscape(onClose)

  const minSendAt = toLocalInputValue(new Date(Date.now() + 10 * 60 * 1000))

  async function run(path, payload) {
    setSending(true)
    setError('')
    try {
      await callLeadsApi(path, payload)
      onSent()
    } catch (err) {
      setError(friendlyError(err))
      setSending(false)
    }
  }

  const handleSend = () => run(`/${lead.id}/send-email`, { subject, body })
  const handleSchedule = () => run(`/${lead.id}/schedule-email`, { subject, body, send_at: new Date(sendAt).toISOString() })
  const handleCancelSchedule = () => run(`/${lead.id}/cancel-scheduled-email`)

  return (
    <div className="fixed inset-0 z-[60] bg-black/70 flex items-end justify-center">
      <div role="dialog" aria-modal="true" aria-labelledby="lead-email-title" className="bg-[#0D1626] border border-slate-800 rounded-t-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto mb-16">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 sticky top-0 bg-[#0D1626]">
          <h2 id="lead-email-title" className="text-slate-100 font-bold text-lg">Email {lead.company_name}</h2>
          <button type="button" onClick={onClose} aria-label="Close"><X size={20} className="text-slate-400" /></button>
        </div>
        <div className="p-5 pb-10 flex flex-col gap-4">
          {error && <p className="text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">{error}</p>}
          {lead.scheduled_send_at && (
            <div className="flex items-center justify-between gap-3 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">
              <p className="text-amber-300 text-xs">An email to this lead is already scheduled for {new Date(lead.scheduled_send_at).toLocaleString()}. Scheduling again replaces it.</p>
              <button type="button" onClick={handleCancelSchedule} disabled={sending} className="text-xs font-bold text-amber-300 underline shrink-0 disabled:opacity-50">Cancel it</button>
            </div>
          )}
          <p className="text-slate-500 text-xs">Sent automatically from partnerships@bhuiyanworkforce.com (Europe) or rezaul@partners.bhuiyanworkforce.com (other countries); follow-ups use the mailbox of the first email. To {lead.contact_email}{lead.cc_email ? `, CC ${lead.cc_email}` : ''}. {lead.first_contacted_at ? 'This is a short follow-up. ' : lead.draft_body ? 'This is the email saved with the lead. ' : ''}Read it once more before you send. An opt-out line is added automatically.</p>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Subject</span>
            <input value={subject} onChange={e => setSubject(e.target.value)} maxLength={150} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Message</span>
            <textarea value={body} onChange={e => setBody(e.target.value)} rows={12} maxLength={5000} className={`${inputClass} resize-none`} />
          </label>
          <button type="button" onClick={handleSend} disabled={sending || !subject.trim() || !body.trim()}
            className="w-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white py-3 rounded-xl font-bold text-sm disabled:opacity-50">
            {sending ? 'Working…' : 'Send now'}
          </button>
          <div className="border-t border-slate-800 pt-4 flex flex-col gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">Or send later (your device&apos;s time)</span>
              <input type="datetime-local" value={sendAt} min={minSendAt} onChange={e => setSendAt(e.target.value)} className={inputClass} />
            </label>
            <p className="text-slate-500 text-xs">Tip: 9 to 11 AM in the employer&apos;s own time zone on a working day is usually a good window. The send is checked again at that time and cancelled if the lead has replied or opted out.</p>
            <button type="button" onClick={handleSchedule} disabled={sending || !sendAt || !subject.trim() || !body.trim()}
              className="w-full border border-emerald-500/50 text-emerald-300 py-3 rounded-xl font-bold text-sm disabled:opacity-50">
              Schedule email
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

EmailModal.propTypes = {
  lead: PropTypes.shape({
    id: PropTypes.string.isRequired,
    company_name: PropTypes.string.isRequired,
    contact_email: PropTypes.string,
    cc_email: PropTypes.string,
    contact_name: PropTypes.string,
    country: PropTypes.string,
    draft_subject: PropTypes.string,
    draft_body: PropTypes.string,
    scheduled_send_at: PropTypes.string,
    auto_vetted: PropTypes.bool,
    auto_follow_up_off: PropTypes.bool,
    consent_on_record: PropTypes.bool,
    first_contacted_at: PropTypes.string,
  }).isRequired,
  onClose: PropTypes.func.isRequired,
  onSent: PropTypes.func.isRequired,
}

// ── Lead detail ────────────────────────────────────────────────────────────────
// ── Edit lead ──────────────────────────────────────────────────────────────────
const EDIT_FIELDS = [
  ['company_name', 'Company'], ['country', 'Country'], ['industry', 'Industry'], ['website', 'Website'],
  ['source_type', 'Found through'], ['source_url', 'Source link'],
  ['contact_name', 'Contact name'], ['contact_role', 'Contact role'],
  ['contact_email', 'Email'], ['cc_email', 'CC email'], ['contact_phone', 'Phone'],
  ['roles_needed', 'Roles'], ['notes', 'Notes'],
]

function EditLeadModal({ lead, onClose, onSaved }) {
  const [form, setForm] = useState(() => Object.fromEntries(EDIT_FIELDS.map(([k]) => [k, lead[k] ?? ''])))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (k, v) => setForm(p => ({ ...p, [k]: v }))
  useEscape(onClose)

  const clean = Object.fromEntries(EDIT_FIELDS.map(([k]) => [k, String(form[k] ?? '').trim() || null]))
  const changed = EDIT_FIELDS.filter(([k]) => (clean[k] ?? null) !== (lead[k] ?? null))
  const emailChanged = (clean.contact_email ?? null) !== (lead.contact_email ?? null)

  async function handleSave() {
    if (!clean.company_name) { setError('Company name is required'); return }
    if (!clean.source_url) { setError('Add the link where you found this company'); return }
    if (clean.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.contact_email)) { setError('The contact email is not a valid email address'); return }
    const ccProblem = ccEmailProblem(clean.cc_email, clean.contact_email)
    if (ccProblem) { setError(ccProblem); return }
    if (changed.length === 0) { onClose(); return }
    setSaving(true)
    setError('')
    const patch = {
      ...Object.fromEntries(changed.map(([k]) => [k, clean[k]])),
      // A corrected address gets a fresh start: clear the bounce flag, as the
      // "Corrected email address" box does.
      ...(emailChanged ? { email_bounced: false, email_bounced_at: null } : {}),
    }
    const { data, error: err } = await supabase
      .from('employer_leads').update(patch).eq('id', lead.id).select().maybeSingle()
    if (err || !data) {
      setError(err?.code === '23505' ? 'This company is already in your leads for that country' : err ? friendlyError(err) : 'Update was not saved')
      setSaving(false)
      return
    }
    onSaved(data, `Details edited: ${changed.map(([, l]) => l).join(', ')}`)
  }

  const field = (key, text, props = {}) => (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-slate-500 font-semibold">{text}</span>
      {key === 'country'
        ? <CountryPicker value={form.country} onChange={v => set('country', v)} className={inputClass} />
        : <input value={form[key]} onChange={e => set(key, e.target.value)} className={inputClass} {...props} />}
    </label>
  )

  return (
    <div className="fixed inset-0 z-[60] bg-black/70 flex items-end justify-center">
      <div role="dialog" aria-modal="true" aria-labelledby="edit-lead-title" className="bg-[#0D1626] border border-slate-800 rounded-t-2xl w-full max-w-lg max-h-[88vh] overflow-y-auto mb-16">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 sticky top-0 bg-[#0D1626]">
          <h2 id="edit-lead-title" className="text-slate-100 font-bold text-lg">Edit Lead</h2>
          <button type="button" onClick={onClose} aria-label="Close"><X size={20} className="text-slate-400" /></button>
        </div>
        <div className="p-5 pb-10 flex flex-col gap-4">
          {error && <p className="text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">{error}</p>}
          {field('company_name', 'Company name *')}
          <div className="grid grid-cols-2 gap-3">
            {field('country', 'Country')}
            {field('industry', 'Industry', { placeholder: 'e.g. Construction' })}
          </div>
          {field('website', 'Website', { placeholder: 'https://' })}
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">Found through</span>
              <select value={form.source_type} onChange={e => set('source_type', e.target.value)} className={inputClass}>
                {SOURCE_TYPES.map(s => <option key={s} value={s}>{label(s)}</option>)}
              </select>
            </label>
            {field('source_url', 'Source link *', { placeholder: 'Registry or listing URL' })}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {field('contact_name', 'Contact name')}
            {field('contact_role', 'Contact role', { placeholder: 'e.g. HR manager' })}
          </div>
          {field('contact_email', 'Contact email', { type: 'email' })}
          {emailChanged && lead.scheduled_send_at && (
            <p className="text-amber-300 text-xs -mt-2">An email is already scheduled for this lead. It will go to the new address.</p>
          )}
          {field('cc_email', 'CC email (optional)', { type: 'email' })}
          {field('contact_phone', 'Contact phone', { placeholder: 'With country code' })}
          {field('roles_needed', 'Roles they hire for')}
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Notes</span>
            <textarea value={form.notes} onChange={e => set('notes', e.target.value)} rows={3} className={`${inputClass} resize-none`} />
          </label>
          <button type="button" onClick={handleSave} disabled={saving || !form.company_name.trim()}
            className="w-full bg-gradient-to-r from-indigo-500 to-violet-600 text-white py-3 rounded-xl font-bold text-sm mt-1 disabled:opacity-50">
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </div>
    </div>
  )
}

EditLeadModal.propTypes = {
  lead: PropTypes.object.isRequired,
  onClose: PropTypes.func.isRequired,
  onSaved: PropTypes.func.isRequired,
}

function LeadDetail({ lead, onClose, onChanged }) {
  const [activities, setActivities] = useState([])
  const [note, setNote] = useState('')
  const [showEmail, setShowEmail] = useState(false)
  const [showEdit, setShowEdit] = useState(false)
  const [busy, setBusy] = useState(false)
  const [fixedEmail, setFixedEmail] = useState('')
  const [ccEmail, setCcEmail] = useState(lead.cc_email || '')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  useEscape(onClose)

  const loadActivities = useCallback(async () => {
    const { data } = await supabase
      .from('employer_lead_activities')
      .select('*')
      .eq('lead_id', lead.id)
      .order('created_at', { ascending: false })
    setActivities(data ?? [])
  }, [lead.id])

  useEffect(() => { loadActivities() }, [loadActivities])

  async function logActivity(kind, summary) {
    const { data: { session } } = await supabase.auth.getSession()
    await supabase.from('employer_lead_activities').insert({
      lead_id: lead.id, kind, summary, created_by: session?.user?.id ?? null,
    })
    loadActivities()
  }

  async function update(patch, activity) {
    setError('')
    const { data, error: err } = await supabase
      .from('employer_leads').update(patch).eq('id', lead.id).select().maybeSingle()
    if (err || !data) { setError(err ? friendlyError(err) : 'Update was not saved'); return }
    onChanged(data)
    if (activity) logActivity(activity.kind, activity.summary)
  }

  async function addNote() {
    const text = note.trim()
    if (!text) return
    await logActivity('note', text)
    setNote('')
  }

  async function handleConvert() {
    setBusy(true)
    setError('')
    try {
      await callLeadsApi(`/${lead.id}/convert`)
      setMessage('Converted. The company is now in Employers.')
      const { data } = await supabase.from('employer_leads').select('*').eq('id', lead.id).maybeSingle()
      if (data) onChanged(data)
      loadActivities()
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  async function saveFixedEmail() {
    const email = fixedEmail.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError('Enter a valid email address'); return }
    await update(
      { contact_email: email, email_bounced: false, email_bounced_at: null },
      { kind: 'note', summary: `Email address corrected to ${email}` }
    )
    setFixedEmail('')
  }

  async function saveCc() {
    const value = ccEmail.trim()
    const problem = ccEmailProblem(value, lead.contact_email)
    if (problem) { setError(problem); return }
    if (value === (lead.cc_email || '')) return
    await update(
      { cc_email: value || null },
      { kind: 'note', summary: value ? `CC address set to ${value}` : `CC address ${lead.cc_email} removed` }
    )
  }

  async function openWhatsApp() {
    const url = whatsappUrl(lead.contact_phone, lead.company_name, !!lead.first_contacted_at)
    if (!url) { setError('Phone number needs a country code, for example +48 123 456 789'); return }
    window.open(url, '_blank', 'noopener,noreferrer')
    await update(
      {
        last_contacted_at: new Date().toISOString(),
        next_follow_up: addDaysISO(7),
        ...(['new', 'researching', 'vetted'].includes(lead.stage) ? { stage: 'contacted' } : {}),
      },
      { kind: 'whatsapp_opened', summary: 'Opened WhatsApp chat' }
    )
  }

  const stageStyle = STAGE_STYLE[lead.stage] ?? STAGE_STYLE.new
  const dueNow = lead.next_follow_up && lead.next_follow_up <= todayISO() && !['won', 'lost'].includes(lead.stage)
  const vettingOk = lead.vetting_status === 'passed' && (lead.registry_checked || lead.auto_vetted) && lead.address_type === 'commercial'
  const canEmail = !lead.do_not_contact && !lead.email_bounced && vettingOk && !!lead.contact_email
  const canWhatsApp = !lead.do_not_contact && vettingOk && !!lead.contact_phone
  const canConvert = !lead.converted_employer_id && lead.vetting_status === 'passed' && CONVERT_STAGES.includes(lead.stage)

  let emailHint = ''
  if (lead.do_not_contact) emailHint = 'Marked do not contact.'
  else if (lead.email_bounced) emailHint = 'Email is switched off because the last message bounced. Correct the address above, or use WhatsApp.'
  else if (!vettingOk) emailHint = 'To unlock email: tick the registry box, set the address to commercial, and mark vetting passed.'
  else if (!lead.contact_email) emailHint = 'Add a contact email to send.'

  return (
    <div className="fixed inset-0 z-50 bg-[#050D1A] overflow-y-auto" role="dialog" aria-modal="true" aria-label={`Lead: ${lead.company_name}`}>
      <div className="sticky top-0 z-10 bg-[#080F1E] border-b border-slate-800 px-4 py-3 flex items-center gap-3">
        <button type="button" onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-slate-200"><X size={22} /></button>
        <div className="flex-1 min-w-0">
          <p className="text-slate-100 font-bold text-sm truncate">{lead.company_name}</p>
          <p className="text-slate-500 text-xs">{[lead.country, lead.industry].filter(Boolean).join(' · ') || 'No details set'}</p>
        </div>
        <button type="button" onClick={() => setShowEdit(true)} aria-label="Edit lead details"
          className="text-slate-400 hover:text-slate-200 p-1"><Pencil size={18} /></button>
        <span className={`text-xs font-bold px-2.5 py-1 rounded-full capitalize ${stageStyle.bg} ${stageStyle.text}`}>{lead.stage}</span>
      </div>

      <div className="p-4 pb-24 flex flex-col gap-4">
        {error && <p className="text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">{error}</p>}
        {message && <p className="text-emerald-400 text-sm bg-emerald-500/10 px-4 py-2 rounded-xl">{message}</p>}
        {lead.do_not_contact && (
          <p className="text-red-300 text-sm bg-red-500/10 border border-red-500/30 px-4 py-2 rounded-xl flex items-center gap-2">
            <Ban size={16} /> Do not contact. Email and WhatsApp are off for this company.
          </p>
        )}

        {lead.email_bounced && !lead.do_not_contact && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 flex flex-col gap-2">
            <p className="text-amber-300 text-sm flex items-center gap-2"><AlertTriangle size={16} /> The last email to {lead.contact_email} bounced. That address looks dead.</p>
            <div className="flex gap-2">
              <label htmlFor="fixed-email" className="sr-only">Corrected email address</label>
              <input id="fixed-email" type="email" value={fixedEmail} onChange={e => setFixedEmail(e.target.value)} placeholder="Corrected email address"
                className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500" />
              <button type="button" onClick={saveFixedEmail} disabled={busy}
                className="bg-amber-600 text-white px-3 py-2 rounded-lg text-sm font-bold disabled:opacity-40">Save</button>
            </div>
          </div>
        )}

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 grid grid-cols-2 gap-3">
          {[
            { k: 'Contact', v: [lead.contact_name, lead.contact_role].filter(Boolean).join(', ') || '—' },
            { k: 'Email', v: lead.contact_email || '—' },
            { k: 'Phone', v: lead.contact_phone || '—' },
            { k: 'Roles', v: lead.roles_needed || '—' },
            { k: 'Found through', v: label(lead.source_type) },
          ].map(f => (
            <div key={f.k} className="min-w-0">
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">{f.k}</p>
              <p className="text-slate-200 text-sm font-semibold break-words">{f.v}</p>
            </div>
          ))}
          <div className="min-w-0 col-span-2">
            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">CC (gets a copy of every email)</p>
            <div className="flex gap-2">
              <label htmlFor="cc-email" className="sr-only">CC email address</label>
              <input id="cc-email" type="email" value={ccEmail} onChange={e => setCcEmail(e.target.value)} placeholder="Second address at the same company"
                className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500" />
              <button type="button" onClick={saveCc} disabled={busy || ccEmail.trim() === (lead.cc_email || '')}
                className="bg-slate-700 text-white px-3 py-2 rounded-lg text-sm font-bold disabled:opacity-40">Save</button>
            </div>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">Source</p>
            {lead.source_url
              ? <a href={lead.source_url} target="_blank" rel="noopener noreferrer" className="text-indigo-400 text-sm font-semibold break-all">Open link</a>
              : <p className="text-slate-200 text-sm font-semibold">—</p>}
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck size={16} className="text-slate-400" />
            <p className="text-slate-200 text-sm font-bold">Vetting</p>
            <span className={`ml-auto text-xs font-bold px-2 py-0.5 rounded-full capitalize ${VETTING_STYLE[lead.vetting_status]}`}>{lead.vetting_status}</span>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={lead.registry_checked}
              onChange={e => update({ registry_checked: e.target.checked })} />
            Found in the official company registry
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">Address type</span>
              <select value={lead.address_type} onChange={e => update({ address_type: e.target.value })} className={inputClass}>
                {ADDRESS_TYPES.map(a => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">Verdict</span>
              <select value={lead.vetting_status}
                onChange={e => update({ vetting_status: e.target.value }, { kind: 'vetting', summary: `Vetting set to ${e.target.value}` })}
                className={inputClass}>
                {VETTING.map(v => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Vetting notes</span>
            <textarea defaultValue={lead.vetting_notes ?? ''} rows={2}
              onBlur={e => { if (e.target.value !== (lead.vetting_notes ?? '')) update({ vetting_notes: e.target.value || null }) }}
              placeholder="Registry number, red flags, who confirmed what" className={`${inputClass} resize-none`} />
          </label>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">Stage</span>
              <select value={lead.stage}
                onChange={e => update({ stage: e.target.value, ...(['replied', 'won', 'lost'].includes(e.target.value) ? { next_follow_up: null } : {}) }, { kind: 'stage_change', summary: `Stage set to ${e.target.value}` })}
                className={inputClass}>
                {STAGES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500 font-semibold">Follow up on</span>
              <input type="date" value={lead.next_follow_up ?? ''}
                onChange={e => update({ next_follow_up: e.target.value || null })} className={inputClass} />
            </label>
          </div>
          {lead.stage === 'contacted' && (
            <button type="button"
              onClick={() => update({ stage: 'replied', next_follow_up: null }, { kind: 'reply', summary: 'Marked as replied' })}
              className="flex items-center justify-center gap-2 bg-violet-600/20 text-violet-300 border border-violet-500/40 py-2 rounded-xl text-sm font-bold">
              <Reply size={16} /> They replied
            </button>
          )}
          {dueNow && <p className="text-amber-400 text-xs flex items-center gap-1"><CalendarClock size={14} /> Follow-up is due</p>}
          {lead.stage === 'contacted' && (
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-400">
                <input type="checkbox" checked={!lead.auto_follow_up_off}
                  onChange={e => update({ auto_follow_up_off: !e.target.checked, ...(e.target.checked ? { auto_follow_up_attempts: 0 } : {}) }, { kind: 'note', summary: e.target.checked ? 'Automatic follow-up turned on' : 'Automatic follow-up turned off' })} />
                Send one automatic follow-up if there is no reply (then no more emails to this address)
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-400">
                <input type="checkbox" checked={!!lead.consent_on_record}
                  onChange={e => update({ consent_on_record: e.target.checked }, { kind: 'note', summary: e.target.checked ? 'Marked: this company has agreed to, or asked for, contact' : 'Consent on record removed' })} />
                This company has agreed to, or asked for, contact (needed for automatic follow-ups in Poland, Romania, Greece and other consent countries)
              </label>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <button type="button" disabled={!canEmail} onClick={() => setShowEmail(true)}
              className="flex items-center justify-center gap-2 bg-indigo-600 text-white py-2.5 rounded-xl text-sm font-bold disabled:opacity-40">
              <Mail size={16} /> {lead.first_contacted_at ? 'Write follow-up' : 'Write email'}
            </button>
            {emailHint && <p className="text-slate-500 text-xs">{emailHint}</p>}

            <button type="button" disabled={!canWhatsApp || busy} onClick={openWhatsApp}
              className="flex items-center justify-center gap-2 bg-emerald-600 text-white py-2.5 rounded-xl text-sm font-bold disabled:opacity-40">
              <MessageCircle size={16} /> {lead.first_contacted_at ? 'WhatsApp follow-up' : 'Send WhatsApp'}
            </button>
            {!canWhatsApp && !lead.do_not_contact && (
              <p className="text-slate-500 text-xs">WhatsApp unlocks once vetting is passed and a phone number with country code is saved.</p>
            )}

            <button type="button" disabled={!canConvert || busy} onClick={handleConvert}
              className="flex items-center justify-center gap-2 bg-slate-800 text-slate-200 py-2.5 rounded-xl text-sm font-bold disabled:opacity-40">
              <ArrowRightCircle size={16} /> {lead.converted_employer_id ? 'Already in Employers' : 'Convert to employer'}
            </button>
            {!canConvert && !lead.converted_employer_id && (
              <p className="text-slate-500 text-xs">Needs vetting passed and a reply from the company.</p>
            )}
          </div>

          <button type="button"
            onClick={() => update(
              { do_not_contact: !lead.do_not_contact },
              { kind: 'note', summary: lead.do_not_contact ? 'Removed do-not-contact flag' : 'Marked do not contact' }
            )}
            className="text-xs text-red-400 text-left">
            {lead.do_not_contact ? 'Remove do-not-contact flag' : 'Mark as do not contact'}
          </button>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-3">
          <p className="text-slate-200 text-sm font-bold">Activity</p>
          <div className="flex gap-2">
            <label htmlFor="lead-note" className="sr-only">Add a note</label>
            <input id="lead-note" value={note} onChange={e => setNote(e.target.value)} placeholder="Replied, called, asked for profiles…"
              className={`${inputClass} flex-1`} />
            <button type="button" onClick={addNote} disabled={!note.trim()} className="bg-slate-800 text-slate-200 px-4 rounded-xl text-sm font-bold disabled:opacity-40">Add</button>
          </div>
          {activities.length === 0 ? (
            <p className="text-slate-600 text-sm">Nothing logged yet.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {activities.map(a => (
                <li key={a.id} className="border-l-2 border-slate-700 pl-3">
                  <p className="text-slate-300 text-sm break-words whitespace-pre-wrap">{a.summary}</p>
                  {a.body && (
                    <details className="mt-1">
                      <summary className="text-slate-500 text-[11px] cursor-pointer">Show the email text</summary>
                      <p className="text-slate-400 text-xs break-words whitespace-pre-wrap mt-1">{a.body}</p>
                    </details>
                  )}
                  <p className="text-slate-600 text-[11px]">{label(a.kind)} · {new Date(a.created_at).toLocaleString()}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {showEdit && (
        <EditLeadModal lead={lead} onClose={() => setShowEdit(false)}
          onSaved={(data, summary) => {
            setShowEdit(false)
            setCcEmail(data.cc_email || '')
            setMessage('Details saved.')
            onChanged(data)
            logActivity('note', summary)
          }} />
      )}

      {showEmail && (
        <EmailModal lead={lead} onClose={() => setShowEmail(false)}
          onSent={async () => {
            setShowEmail(false)
            setMessage('Email sent.')
            const { data } = await supabase.from('employer_leads').select('*').eq('id', lead.id).maybeSingle()
            if (data) onChanged(data)
            loadActivities()
          }} />
      )}
    </div>
  )
}

LeadDetail.propTypes = {
  lead: PropTypes.shape({
    id: PropTypes.string.isRequired,
    company_name: PropTypes.string.isRequired,
    country: PropTypes.string,
    industry: PropTypes.string,
    contact_name: PropTypes.string,
    contact_role: PropTypes.string,
    contact_email: PropTypes.string,
    cc_email: PropTypes.string,
    contact_phone: PropTypes.string,
    roles_needed: PropTypes.string,
    source_type: PropTypes.string,
    source_url: PropTypes.string,
    stage: PropTypes.string,
    next_follow_up: PropTypes.string,
    registry_checked: PropTypes.bool,
    address_type: PropTypes.string,
    vetting_status: PropTypes.string,
    vetting_notes: PropTypes.string,
    do_not_contact: PropTypes.bool,
    email_bounced: PropTypes.bool,
    converted_employer_id: PropTypes.string,
    first_contacted_at: PropTypes.string,
    draft_subject: PropTypes.string,
    draft_body: PropTypes.string,
    scheduled_send_at: PropTypes.string,
    auto_vetted: PropTypes.bool,
    auto_follow_up_off: PropTypes.bool,
    consent_on_record: PropTypes.bool,
  }).isRequired,
  onClose: PropTypes.func.isRequired,
  onChanged: PropTypes.func.isRequired,
}

// ── List page ──────────────────────────────────────────────────────────────────
export default function EmployerLeads() {
  const [leads, setLeads] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [search, setSearch] = useState('')
  const [stageFilter, setStageFilter] = useState(() => {
    const f = new URLSearchParams(window.location.search).get('filter')
    return ['due', 'replies', 'bounced'].includes(f) ? f : 'all'
  })
  const [checking, setChecking] = useState(false)
  const [inboxMsg, setInboxMsg] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [showQueue, setShowQueue] = useState(false)
  const [showVet, setShowVet] = useState(false)
  const [showHolidays, setShowHolidays] = useState(false)
  const [alertCount, setAlertCount] = useState(0)
  // The dashboard links here with ?filter=due|replies|bounced or ?lead=<id>; read it once, then tidy the address.
  const [searchParams, setSearchParams] = useSearchParams()
  const [selectedId, setSelectedId] = useState(() => searchParams.get('lead'))
  useEffect(() => {
    if (searchParams.has('filter') || searchParams.has('lead')) setSearchParams({}, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [pageSize, setPageSize] = useState(readPageSize)
  const [page, setPage] = useState(1)

  function changePageSize(n) {
    setPageSize(n)
    setPage(1)
    try { window.localStorage.setItem(PAGE_SIZE_KEY, String(n)) } catch { /* private mode: the choice just is not remembered */ }
  }

  const fetchLeads = useCallback(async () => {
    setError(null)
    try {
      const data = await fetchAll((from, to) => supabase.from('employer_leads').select('*')
        .order('created_at', { ascending: false }).order('id').range(from, to))
      setLeads(data)
    } catch {
      setError('Failed to load leads. Tap refresh to try again.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchLeads() }, [fetchLeads])

  async function handleCheckInbox() {
    setChecking(true)
    setInboxMsg('')
    try {
      const r = await callLeadsApi('/check-replies')
      const parts = [`${r.newReplies} new repl${r.newReplies === 1 ? 'y' : 'ies'}`]
      if (r.autoReplies > 0) parts.push(`${r.autoReplies} automatic`)
      if (r.optOuts > 0) parts.push(`${r.optOuts} marked do not contact, please check`)
      if (r.bounces > 0) parts.push(`${r.bounces} bounced`)
      if (r.bouncesUnmatched > 0) parts.push(`${r.bouncesUnmatched} bounce notice(s) could not be matched to a lead`)
      setInboxMsg(`Inbox checked: ${parts.join(', ')}.`)
      fetchLeads()
    } catch (err) {
      setInboxMsg(err.message)
    } finally {
      setChecking(false)
    }
  }

  async function handleRefresh() {
    setRefreshing(true)
    await fetchLeads()
    setRefreshing(false)
  }

  async function handleDelete(id) {
    const result = await safeDelete(supabase, 'employer_leads', 'id', id)
    setConfirmDelete(null)
    if (!result.ok) { alert(result.message); return }
    fetchLeads()
  }

  async function quickVet(lead, decision) {
    const clearSchedule = { scheduled_send_at: null, scheduled_subject: null, scheduled_body: null, scheduled_by: null }
    let patch
    if (decision === 'pass') {
      patch = { vetting_status: 'passed', address_type: 'commercial', registry_checked: true, ...(['new', 'researching'].includes(lead.stage) ? { stage: 'vetted' } : {}) }
    } else if (decision === 'unhold') {
      patch = { vetting_status: 'pending' }   // back to Needs review
    } else if (decision === 'keep') {
      patch = { vetting_notes: 'Checked by owner after the auto-vet flag' }
    } else {
      patch = { vetting_status: 'hold', ...clearSchedule }   // holding also cancels any scheduled email
    }
    const { data, error: err } = await supabase.from('employer_leads').update(patch).eq('id', lead.id).select().maybeSingle()
    if (err || !data) { alert(err?.message ?? 'Update was not saved'); return }
    handleChanged(data)
    const { data: { session } } = await supabase.auth.getSession()
    await supabase.from('employer_lead_activities').insert({
      lead_id: lead.id, kind: 'vetting',
      summary: decision === 'pass' ? 'Vetting passed by owner after review' : decision === 'keep' ? 'Kept as passed after the auto-vet flag' : decision === 'unhold' ? 'Moved from hold back to review' : 'Vetting set to hold after review',
      created_by: session?.user?.id ?? null,
    })
  }

  function handleChanged(updated) {
    setLeads(prev => prev.map(l => (l.id === updated.id ? updated : l)))
  }

  const today = todayISO()
  const q = search.toLowerCase()
  const isCallList = l => (!l.contact_email || l.email_bounced) && !!l.contact_phone && !l.do_not_contact && !['won', 'lost'].includes(l.stage)
  const callCount = leads.filter(isCallList).length
  // Leads whose last email bounced. Correcting the address (or switching to WhatsApp) takes them off this list.
  const isBounced = l => !!l.email_bounced && !['won', 'lost'].includes(l.stage) && !l.do_not_contact
  const bouncedCount = leads.filter(isBounced).length
  // Follow-up date reached, nobody has replied, and the email address works. The dashboard uses the same rule.
  const isDue = l => !!l.next_follow_up && l.next_follow_up <= today && !['replied', 'negotiating', 'won', 'lost'].includes(l.stage) && !l.do_not_contact && !l.email_bounced
  const isReply = l => ['replied', 'negotiating'].includes(l.stage) && !l.do_not_contact
  const dueCount = leads.filter(isDue).length
  const replyCount = leads.filter(isReply).length
  const needsReview = l => l.vetting_status === 'pending' && !l.do_not_contact && !['won', 'lost'].includes(l.stage)
  const reviewCount = leads.filter(needsReview).length
  const scheduledCount = leads.filter(l => l.scheduled_send_at).length
  // Failed sends and paused countries, shown as a warning on the Scheduled tab.
  useEffect(() => {
    let cancelled = false
    callLeadsApi('/scheduled-list', { summary: true }, { retries: 1 })
      .then(r => { if (!cancelled) setAlertCount((r.failed?.length ?? 0) + (r.paused?.length ?? 0)) })
      .catch(() => { /* a missing warning is better than an error banner */ })
    return () => { cancelled = true }
  }, [leads])
  // Leads that auto-vetting flagged but that were then passed by hand and not yet emailed.
  const flaggedPassed = l => l.vetting_status === 'passed' && /^Auto-vet: left for you/.test(l.vetting_notes ?? '') && !l.first_contacted_at && !l.do_not_contact
  const flaggedCount = leads.filter(flaggedPassed).length
  const isHeld = l => ['hold', 'refused'].includes(l.vetting_status) && !['won', 'lost'].includes(l.stage)   // pending ones are under Needs review
  const heldCount = leads.filter(isHeld).length
  const filtered = leads.filter(l =>
    (stageFilter === 'all' || (stageFilter === 'call_list' ? isCallList(l) : stageFilter === 'due' ? isDue(l) : stageFilter === 'replies' ? isReply(l) : stageFilter === 'bounced' ? isBounced(l) : stageFilter === 'needs_review' ? needsReview(l) : stageFilter === 'flagged_passed' ? flaggedPassed(l) : stageFilter === 'held' ? isHeld(l) : l.stage === stageFilter)) &&
    (l.company_name?.toLowerCase().includes(q) || l.country?.toLowerCase().includes(q) || matchesEmailOrPhone(search, l.contact_email, l.contact_phone) || l.cc_email?.toLowerCase().includes(q))
  )
  if (stageFilter === 'due') filtered.sort((a, b) => a.next_follow_up.localeCompare(b.next_follow_up))   // oldest first
  const selected = leads.find(l => l.id === selectedId) ?? null
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, pageCount)          // a delete or refresh can leave the current page past the end
  const pageStart = (safePage - 1) * pageSize
  const visible = filtered.slice(pageStart, pageStart + pageSize)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-100">Employer Leads</h1>
          <p className="text-slate-500 text-sm">
            {leads.length} total{dueCount > 0 ? ` · ${dueCount} follow-up${dueCount > 1 ? 's' : ''} due` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={handleRefresh} disabled={refreshing} aria-label="Refresh" className="p-2 rounded-xl bg-slate-800 text-slate-400 disabled:opacity-50">
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
          </button>
          <button type="button" onClick={handleCheckInbox} disabled={checking} aria-label="Check inbox for replies" className="p-2 rounded-xl bg-slate-800 text-slate-400 disabled:opacity-50">
            <Inbox size={16} className={checking ? 'animate-pulse' : ''} />
          </button>
          <button type="button" onClick={() => setShowVet(true)} aria-label="Auto-vet leads" className="p-2 rounded-xl bg-slate-800 text-slate-400">
            <ShieldCheck size={16} />
          </button>
          <button type="button" onClick={() => setShowHolidays(true)} aria-label="Holidays" className="p-2 rounded-xl bg-slate-800 text-slate-400">
            <CalendarOff size={16} />
          </button>
          <button type="button" onClick={() => setShowQueue(true)} aria-label="Queue emails" className="p-2 rounded-xl bg-slate-800 text-slate-400">
            <CalendarClock size={16} />
          </button>
          <button type="button" onClick={() => setShowImport(true)} aria-label="Import leads" className="p-2 rounded-xl bg-slate-800 text-slate-400">
            <Upload size={16} />
          </button>
          <button type="button" onClick={() => setShowAdd(true)} className="flex items-center gap-2 bg-gradient-to-r from-emerald-500 to-teal-600 text-white px-4 py-2.5 rounded-xl text-sm font-bold shadow-lg">
            <Plus size={16} /> Add
          </button>
        </div>
      </div>

      {inboxMsg && <p className="text-slate-300 text-sm bg-slate-900 border border-slate-800 px-4 py-2 rounded-xl">{inboxMsg}</p>}

      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
        <label htmlFor="lead-search" className="sr-only">Search leads</label>
        <input id="lead-search" value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} placeholder="Search company, country, email or phone..."
          className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-4 py-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500" />
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {['all', 'due', 'replies', 'bounced', 'call_list', 'needs_review', 'flagged_passed', 'held', 'scheduled', ...STAGES.filter(x => x !== 'replied' && x !== 'negotiating')].map(s => (   // the Replies chip already covers replied and negotiating

          <button key={s} type="button" onClick={() => { setStageFilter(s); setPage(1) }}
            className={`flex-none text-xs font-bold px-3 py-1.5 rounded-full capitalize border ${stageFilter === s ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/50' : 'bg-slate-900 text-slate-400 border-slate-800'}`}>
            {s === 'due' ? `Follow-ups due (${dueCount})` : s === 'replies' ? `Replies (${replyCount})` : s === 'call_list' ? `WhatsApp list (${callCount})` : s === 'bounced' ? `Bounced (${bouncedCount})` : s === 'needs_review' ? `Needs review (${reviewCount})` : s === 'flagged_passed' ? `Passed after flag (${flaggedCount})` : s === 'held' ? `Held (${heldCount})` : s === 'scheduled' ? `Scheduled (${scheduledCount})${alertCount > 0 ? ` ⚠ ${alertCount}` : ''}` : s}
          </button>
        ))}
      </div>

      {!error && !loading && stageFilter !== 'scheduled' && (
        <DownloadButton
          label={`Download ${SECTION_NAMES[stageFilter] ?? stageFilter} (${filtered.length})`}
          disabled={filtered.length === 0}
          onDownload={() => exportLeadSection({ supabase, section: SECTION_NAMES[stageFilter] ?? stageFilter, leads: filtered, today: todayISO() })} />
      )}

      {error ? (
        <div className="flex flex-col items-center justify-center py-12 gap-3">
          <AlertTriangle size={28} className="text-red-400" />
          <p className="text-red-400 text-sm text-center">{error}</p>
          <button type="button" onClick={handleRefresh} className="bg-indigo-500 text-white font-bold px-5 py-2.5 rounded-xl text-sm">Retry</button>
        </div>
      ) : stageFilter === 'scheduled' ? (
        <ScheduledList onChanged={() => fetchLeads()} leads={leads} />
      ) : loading ? (
        <ListSkeleton rows={4} hasSearch={false} hasTabs={false} />
      ) : (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center py-12 text-slate-600">
              <Target size={32} className="mb-3" />
              <p className="text-sm">{search || stageFilter !== 'all' ? 'No leads match' : 'No leads yet'}</p>
            </div>
          ) : (
            <ul>
              {visible.map((l, i) => {
                const style = STAGE_STYLE[l.stage] ?? STAGE_STYLE.new
                const due = l.next_follow_up && l.next_follow_up <= today && !['won', 'lost'].includes(l.stage)
                return (
                  <li key={l.id} className={`flex items-center gap-3 px-4 py-4 ${i < visible.length - 1 ? 'border-b border-slate-800' : ''}`}>
                    <button type="button" className="flex items-center gap-3 flex-1 min-w-0 text-left active:bg-slate-800" onClick={() => setSelectedId(l.id)}>
                      <div className={`w-10 h-10 rounded-xl ${style.bg} flex items-center justify-center flex-none`}>
                        <Target size={18} className={style.text} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-slate-200 text-sm font-semibold truncate">{l.company_name}</p>
                        <p className="text-slate-500 text-xs truncate">
                          {[l.country, l.industry].filter(Boolean).join(' · ') || 'No details set'}
                          {due ? ' · follow-up due' : ''}
                          {l.email_bounced ? ' · email bounced' : ''}
                        </p>
                        {stageFilter === 'due' && (
                          <p className="text-amber-400/80 text-xs truncate">
                            Due {l.next_follow_up} · {Math.max(0, Math.round((Date.parse(today) - Date.parse(l.next_follow_up)) / 86400000))} days overdue
                            {l.auto_follow_up_off ? ' · automatic follow-up off' : ''}
                          </p>
                        )}
                        {stageFilter === 'bounced' && (
                          <p className="text-amber-400/80 text-xs truncate">Bounced address: {l.contact_email || 'none'}{l.contact_phone ? ' · has phone' : ''}</p>
                        )}
                        {(stageFilter === 'needs_review' || stageFilter === 'flagged_passed' || stageFilter === 'held') && l.vetting_notes && (
                          <p className="text-amber-400/80 text-xs truncate">{l.vetting_notes.replace(/^Auto-vet:\s*(left for you:\s*)?/, '')}</p>
                        )}
                      </div>
                      <span className={`text-xs font-bold px-2 py-1 rounded-full capitalize flex-none ${style.bg} ${style.text}`}>{l.stage}</span>
                      <ChevronRight size={16} className="text-slate-600 flex-none" />
                    </button>
                    {stageFilter === 'held' && (
                      <div className="flex flex-col gap-1 flex-none">
                        <button type="button" onClick={() => quickVet(l, 'pass')} className="text-xs bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full font-semibold">Pass</button>
                        <button type="button" onClick={() => quickVet(l, 'unhold')} className="text-xs bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full font-semibold">Review</button>
                      </div>
                    )}
                    {stageFilter === 'flagged_passed' && (
                      <div className="flex flex-col gap-1 flex-none">
                        <button type="button" onClick={() => quickVet(l, 'hold')} className="text-xs bg-red-500/20 text-red-300 px-2 py-0.5 rounded-full font-semibold">Hold</button>
                        <button type="button" onClick={() => quickVet(l, 'keep')} className="text-xs bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full font-semibold">Keep</button>
                      </div>
                    )}
                    {stageFilter === 'needs_review' && (
                      <div className="flex flex-col gap-1 flex-none">
                        <button type="button" onClick={() => quickVet(l, 'pass')} className="text-xs bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full font-semibold">Pass</button>
                        <button type="button" onClick={() => quickVet(l, 'hold')} className="text-xs bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full font-semibold">Hold</button>
                      </div>
                    )}
                    {confirmDelete === l.id ? (
                      <div className="flex flex-col items-end gap-1 flex-none">
                        <button type="button" onClick={() => handleDelete(l.id)} className="text-xs bg-red-500/20 text-red-400 px-2 py-0.5 rounded-full font-semibold">Delete</button>
                        <button type="button" onClick={() => setConfirmDelete(null)} className="text-xs text-slate-600 px-2 py-0.5">Cancel</button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setConfirmDelete(l.id)} aria-label={`Delete ${l.company_name}`} className="text-slate-600 hover:text-red-400 transition-colors p-1 flex-none">
                        <Trash2 size={15} />
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {filtered.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-800 bg-slate-900">
              <div className="flex items-center gap-2">
                <label htmlFor="lead-page-size" className="text-slate-500 text-xs">Per page</label>
                <select id="lead-page-size" value={pageSize} onChange={e => changePageSize(Number(e.target.value))}
                  className="bg-slate-800 border border-slate-700 rounded-lg text-slate-200 text-xs font-semibold px-2 py-1.5 focus:outline-none focus:border-indigo-500">
                  {PAGE_SIZES.map(n => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
              <p className="text-slate-500 text-xs" aria-live="polite">
                {pageStart + 1}-{Math.min(pageStart + pageSize, filtered.length)} of {filtered.length}
              </p>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setPage(safePage - 1)} disabled={safePage <= 1} aria-label="Previous page"
                  className="p-2 rounded-xl bg-slate-800 text-slate-300 disabled:opacity-30">
                  <ChevronLeft size={16} />
                </button>
                <span className="text-slate-400 text-xs font-semibold tabular-nums">{safePage} / {pageCount}</span>
                <button type="button" onClick={() => setPage(safePage + 1)} disabled={safePage >= pageCount} aria-label="Next page"
                  className="p-2 rounded-xl bg-slate-800 text-slate-300 disabled:opacity-30">
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {showAdd && <AddLeadModal onClose={() => setShowAdd(false)} onSaved={() => { setShowAdd(false); fetchLeads() }} />}
      {showVet && <AutoVetModal onClose={() => setShowVet(false)} onDone={() => fetchLeads()} />}
      {showQueue && <QueueEmailsModal onClose={() => setShowQueue(false)} onDone={() => fetchLeads()} />}
      {showHolidays && <HolidaysModal onClose={() => setShowHolidays(false)} callApi={callLeadsApi} />}
      {showImport && <ImportLeadsModal onClose={() => setShowImport(false)} onImported={() => fetchLeads()} />}
      {selected && <LeadDetail lead={selected} onClose={() => setSelectedId(null)} onChanged={handleChanged} />}
    </div>
  )
}
