// Builds the Excel download for a section of the Employer Leads page: every column of every lead in the
// section (not just the page on screen), plus the full timeline of notes, emails sent, replies and bounces
// for those leads, so a section can be reviewed or researched outside the app.
import { fetchAll } from '../../lib/fetchAll'
import { downloadWorkbook } from '../../lib/exportXlsx'

const pad = n => String(n).padStart(2, '0')
const yesNo = v => (v ? 'Yes' : 'No')
// Date and time on this device, as 2026-12-20 14:05. Plain dates (no time) pass through.
export function when(v) {
  if (!v) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return String(v)
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return String(v)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const label = s => String(s ?? '').replace(/_/g, ' ')

const LEAD_FIELDS = [
  ['Company', l => l.company_name],
  ['Country', l => l.country],
  ['Industry', l => l.industry],
  ['Website', l => l.website],
  ['Stage', l => l.stage],
  ['Vetting status', l => l.vetting_status],
  ['Vetting notes', l => l.vetting_notes],
  ['Found in company registry', l => yesNo(l.registry_checked)],
  ['Auto-vetted', l => yesNo(l.auto_vetted)],
  ['Address type', l => l.address_type],
  ['Contact name', l => l.contact_name],
  ['Contact role', l => l.contact_role],
  ['Email', l => l.contact_email],
  ['CC email', l => l.cc_email],
  ['Phone', l => l.contact_phone],
  ['Roles needed', l => l.roles_needed],
  ['Found through', l => label(l.source_type)],
  ['Source', l => l.source_url],
  ['Email bounced', l => yesNo(l.email_bounced)],
  ['Bounced at', l => when(l.email_bounced_at)],
  ['Do not contact', l => yesNo(l.do_not_contact)],
  ['Consent on record', l => yesNo(l.consent_on_record)],
  ['Automatic follow-up off', l => yesNo(l.auto_follow_up_off)],
  ['Automatic follow-ups sent', l => l.auto_follow_up_attempts ?? 0],
  ['Next follow-up', l => when(l.next_follow_up)],
  ['First contacted', l => when(l.first_contacted_at)],
  ['Last contacted', l => when(l.last_contacted_at)],
  ['Scheduled for', l => when(l.scheduled_send_at)],
  ['Scheduled subject', l => l.scheduled_subject],
  ['Scheduled email text', l => l.scheduled_body],
  ['Saved draft subject', l => l.draft_subject],
  ['Saved draft text', l => l.draft_body],
  ['Converted to employer', l => yesNo(l.converted_employer_id)],
  ['Notes', l => l.notes],
  ['Added on', l => when(l.created_at)],
  ['Lead ID', l => l.id],
]

const ACTIVITY_FIELDS = ['Company', 'Country', 'When', 'Type', 'What happened', 'Details', 'Lead ID']

export function leadSheet(leads, name = 'Leads') {
  const columns = LEAD_FIELDS.map(([h]) => h)
  return { name, columns, rows: leads.map(l => Object.fromEntries(LEAD_FIELDS.map(([h, f]) => [h, f(l)]))) }
}

export function activitySheet(activities, leads, name = 'Activity') {
  const byId = new Map(leads.map(l => [l.id, l]))
  const rows = activities
    .map(a => {
      const l = byId.get(a.lead_id)
      return { _t: a.created_at ?? '', Company: l?.company_name, Country: l?.country, When: when(a.created_at), Type: label(a.kind), 'What happened': a.summary, Details: a.body, 'Lead ID': a.lead_id }
    })
    .sort((x, y) => String(x.Company ?? '').localeCompare(String(y.Company ?? '')) || x._t.localeCompare(y._t))
    .map(({ _t, ...r }) => r)
  return { name, columns: ACTIVITY_FIELDS, rows }
}

const CHUNK = 100
/** Every activity row of the given leads, a hundred leads at a time (a long list in one request would be refused). */
export async function fetchActivities(supabase, ids) {
  const out = []
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK)
    out.push(...await fetchAll((from, to) => supabase.from('employer_lead_activities')
      .select('*').in('lead_id', chunk).order('created_at', { ascending: true }).order('id').range(from, to)))
  }
  return out
}

export function exportFileName(section, today) {
  const clean = String(section).replace(/[^A-Za-z0-9 ]+/g, ' ').trim().replace(/\s+/g, '_')
  return `Employer_Leads_${clean}_${today}.xlsx`
}

/** One workbook: the section's leads and their full activity timeline. Returns the counts. */
export async function exportLeadSection({ supabase, section, leads, today }) {
  const activities = await fetchActivities(supabase, leads.map(l => l.id))
  await downloadWorkbook(exportFileName(section, today), [leadSheet(leads), activitySheet(activities, leads)])
  return { leads: leads.length, activities: activities.length }
}

/** The Scheduled tab: what is queued, what failed to send, which countries are paused, and the history of those leads. */
export async function exportScheduledSection({ supabase, items, failed, paused, leads, today }) {
  const byId = new Map(leads.map(l => [l.id, l]))
  const columns = ['Company', 'Country', 'Send day (Dhaka)', 'Their local time', 'Dhaka time', 'Email', 'CC email', 'Subject', 'Email text', 'Lead ID']
  const queued = items.map(it => {
    const l = byId.get(it.id) ?? {}
    return {
      Company: it.company_name, Country: it.country, 'Send day (Dhaka)': it.day, 'Their local time': it.local_time, 'Dhaka time': it.dhaka_time,
      Email: l.contact_email, 'CC email': l.cc_email, Subject: it.subject ?? l.scheduled_subject, 'Email text': l.scheduled_body, 'Lead ID': it.id,
    }
  })
  const notSent = failed.map(f => ({ Company: f.company_name, Country: f.country, 'Why it was not sent': f.reason, 'When': when(f.at), 'Lead ID': f.id }))
  const pausedRows = paused.map(p => ({ Country: p.country, 'Bounced': p.count, 'Sent in the check': p.sent ?? p.count }))
  const ids = [...new Set([...items.map(i => i.id), ...failed.map(f => f.id)])]
  const known = ids.map(id => byId.get(id)).filter(Boolean)
  const activities = await fetchActivities(supabase, known.map(l => l.id))
  await downloadWorkbook(exportFileName('Scheduled', today), [
    { name: 'Scheduled emails', columns, rows: queued },
    { name: 'Not sent', columns: ['Company', 'Country', 'Why it was not sent', 'When', 'Lead ID'], rows: notSent },
    { name: 'Paused countries', columns: ['Country', 'Bounced', 'Sent in the check'], rows: pausedRows },
    activitySheet(activities, known),
  ])
  return { leads: items.length, activities: activities.length }
}
