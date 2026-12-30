import { Hono } from 'hono'
import { createClient } from '@supabase/supabase-js'

// Candidate registrations from bhuiyanworkforce.com. Only the website's form worker
// may call this (shared secret REGISTRATION_SECRET). Never call it from a browser.
const app = new Hono()

function safeEqual(a, b) {
  const len = Math.max(a.length, b.length)
  let diff = a.length ^ b.length
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return diff === 0
}

// Website trade list -> app job category names. Unlisted trades keep only the text.
const CATEGORY_BY_TRADE = {
  'Construction & Engineering': 'Construction Worker',
  'Drivers & Transport': 'Driver',
  'Chefs & Hospitality': 'Chef / Cook',
  'Security Guards': 'Security Guard',
  'Cleaning & Housekeeping': 'Cleaner / Housekeeping',
  'Warehouse & Logistics': 'Warehouse Worker',
  'Factory & Manufacturing': 'Factory Worker',
  'Painting & Finishing': 'Painter',
  'Scaffolding & Formwork': 'Scaffolder',
  'Mason & Bricklaying': 'Mason / Bricklayer',
  'Caregiving & Elderly Support': 'Nurse / Caregiver',
  'Other': 'Other',
  'Others': 'Other',
}

const text = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

function isoDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v) && v > '1900-01-01' ? v : null
}

export function toRecord(body) {
  const full_name = text(body?.fullName, 120)
  const phone = text(body?.phone, 40)
  if (!full_name || !phone || phone.replace(/\D/g, '').length < 8) return null
  const countries = Array.isArray(body.preferredCountries)
    ? [...new Set(body.preferredCountries.map((c) => text(c, 60)).filter(Boolean))].slice(0, 40)
    : []
  const trade = text(body.tradeCategory, 80)
  return {
    full_name,
    phone,
    email: text(body.email, 254),
    nationality: text(body.nationality, 60),
    address: text(body.address, 300),
    date_of_birth: isoDate(body.dateOfBirth),
    trade_category: trade,
    job_category_name: text(body.subCategory, 80) || (trade && CATEGORY_BY_TRADE[trade]) || null,
    current_location: text(body.currentLocation, 200),
    specific_role: text(body.specificRole, 120),
    experience: text(body.experienceYears, 40),
    preferred_countries: countries,
    passport_no: text(body.passportNumber, 20)?.replace(/\s+/g, '').toUpperCase() ?? null,
    passport_expiry: isoDate(body.passportExpiry),
    available_from: isoDate(body.availableDate),
    education: text(body.education, 80),
    languages: text(body.languages, 200),
    medical_certificate: text(body.hasMedical, 60),
    trade_test: text(body.hasTradeTest, 60),
    bmet_card: text(body.hasBMET, 60),
    registration_note: text(body.coverLetter, 4000),
    utm_source: text(body.utm_source, 100),
    utm_medium: text(body.utm_medium, 100),
    utm_campaign: text(body.utm_campaign, 100),
    heard_from: text(body.heardFrom, 40),
  }
}

app.post('/', async (c) => {
  const secret = c.env.REGISTRATION_SECRET
  if (!secret || !safeEqual(c.req.header('Authorization') ?? '', `Bearer ${secret}`)) {
    return c.json({ error: 'Unauthorized' }, 401)
  }

  let body
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: 'Invalid JSON' }, 400)
  }
  if (body?.consent !== true) return c.json({ error: 'Consent is required' }, 400)
  const record = toRecord(body)
  if (!record) return c.json({ error: 'Name and a valid phone number are required' }, 400)

  const supabase = createClient(c.env.SUPABASE_URL, c.env.SUPABASE_SERVICE_KEY)
  const { data, error } = await supabase.rpc('register_candidate', { p: record })
  if (error || !data?.id) {
    // Log the code only: the message can contain the applicant's details.
    console.error('[registrations] save failed:', error?.code ?? 'no id')
    return c.json({ error: 'Could not save registration' }, 500)
  }
  if (record.current_location) {
    const { error: locError } = await supabase.from('candidates').update({ current_location: record.current_location }).eq('id', data.id)
    if (locError) console.error('[registrations] location not saved:', locError.code)
  }
  return c.json({ success: true, id: data.id, duplicate: data.duplicate === true }, 201)
})

export default app
