import { Hono } from 'hono'
import { createClient } from '@supabase/supabase-js'
import { escHtml, isValidEmail } from '../lib/emailUtils.js'
import { planSlots, describeLocal, describeDhaka, dhakaDateKey, dhakaDayStartMs, isValidSlot, timeZoneForCountry, localParts, isWorkingDay, buildBlocked, mailboxForCountry, canonicalCountry, knownCountryNames, MAX_PER_INSTANT } from '../lib/sendSlots.js'
import { MAILBOX_KEYS, PRIMARY, PARTNERS, MAILBOXES, mailboxAddress, dailyCaps, autoDailyCaps, applyMailboxSignature } from '../lib/mailboxes.js'
import { ISLAMIC_GROUP, ISLAMIC_COUNTRIES } from '../lib/holidays.js'
import { buildFollowUp } from '../lib/followUpDraft.js'
import { fetchAll } from '../lib/fetchAll.js'
import { looksLikeAutoReply } from '../lib/autoReply.js'
import { looksLikeRefusal, normalizeForMatch, optOutFooter, ALL_FOOTERS } from '../lib/optOut.js'

// Owner-only employer lead actions that need the service role:
//   POST /:id/send-email   one vetted first-contact or follow-up email
//   POST /:id/schedule-email, /:id/cancel-scheduled-email   pick when one reviewed email goes out
//   POST /:id/convert      turn a lead into a row in public.employers
//
// There is deliberately no bulk endpoint. One request sends or schedules one
// email to one lead the owner has researched, vetted and reviewed.

const app = new Hono()

// Daily limits are per mailbox (see lib/mailboxes.js: dailyCaps and autoDailyCaps). Automatic follow-ups have
// their own daily budget, counted separately from first emails.
const AUTO_SUMMARY_PREFIX = 'Auto follow-up sent:'
// One first email and ONE follow-up, then nothing more to that address, ever (any lead, manual or automatic).
const MAX_EMAILS_PER_ADDRESS = 2
const SUBJECT_MAX = 150
const BODY_MAX    = 5000
const FOLLOW_UP_DAYS = 7
const MAX_SCHEDULE_DAYS = 60        // how far ahead an email can be scheduled
const MAX_SCHEDULED_PER_RUN = 2     // per run, keeps each run inside the Worker's call limit
const STALE_SCHEDULE_HOURS = 24     // never send a scheduled email that is this late
const MAX_BOUNCE_REPLACEMENTS_PER_DAY = 5   // extra sends allowed to make up for bounced ones
const REPLACEMENT_DELAY_MINUTES = 8         // the next 15-minute send run picks it up
const REPLACEMENT_SOURCE_DAYS = 30          // take the replacement from about this far ahead
const REPLACEMENT_NOTE = 'Moved up to replace a bounced email'
const AUTO_FILL_PER_RUN = 8                 // keeps a run inside the Worker's call limit

app.onError((err, c) => {
  console.error('[leads] Unhandled error:', err?.message ?? err)
  return c.json({ error: 'Internal server error' }, 500)
})

function getSupabase(env) {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY)
}

async function getOwner(c) {
  const authHeader = c.req.header('Authorization') ?? ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : ''
  if (!token) return { status: 401, error: 'Missing token' }

  if (!c.env.SUPABASE_URL || !c.env.SUPABASE_ANON_KEY || !c.env.SUPABASE_SERVICE_KEY) {
    return { status: 500, error: 'Server is missing Supabase configuration' }
  }

  const { data: userData, error: authErr } = await createClient(
    c.env.SUPABASE_URL,
    c.env.SUPABASE_ANON_KEY,
    { global: { headers: { Authorization: `Bearer ${token}` } } }
  ).auth.getUser()

  const user = userData?.user
  if (authErr || !user) return { status: 401, error: 'Invalid session' }

  const { data: profile, error: profileErr } = await getSupabase(c.env)
    .from('profiles')
    .select('id, role, full_name')
    .eq('id', user.id)
    .single()

  if (profileErr || !profile) return { status: 401, error: 'Profile not found' }
  if (!['owner', 'manager'].includes(profile.role)) return { status: 403, error: 'Forbidden' }

  return { profile }
}

// Plain-text body -> safe HTML. Paragraphs split on blank lines, single
// newlines become <br>. Everything is escaped first, so no markup gets through.
function textToHtml(text) {
  return String(text)
    .split(/\n{2,}/)
    .map(p => {
      // Any Arabic in a paragraph makes it read right to left, even when it holds a long company name.
      const rtl = /[\u0600-\u06FF]/.test(p)
      return `<p${rtl ? ' dir="rtl"' : ''} style="font-family:Arial,sans-serif;font-size:14px;color:#222;margin:0 0 14px;">${escHtml(p).replace(/\n/g, '<br>')}</p>`
    })
    .join('')
}

// ── Zoho Mail sender ──────────────────────────────────────────────────────────
// Sends through the Zoho Mail REST API. There are two mailboxes (lib/mailboxes.js), each with its own Zoho
// login, so every email lands in the Sent folder of the mailbox it went out from and replies come back to it:
//   primary   ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_REFRESH_TOKEN, ZOHO_DC (default "com"), ZOHO_ACCOUNT_ID (optional)
//   partners  ZOHO2_CLIENT_ID, ZOHO2_CLIENT_SECRET, ZOHO2_REFRESH_TOKEN, ZOHO2_DC (falls back to ZOHO_DC),
//             ZOHO2_ACCOUNT_ID (optional), ZOHO2_FROM_ADDRESS (optional, see wrangler.toml)
const ZOHO_DCS = ['com', 'eu', 'in', 'com.au', 'jp', 'ca', 'sa', 'com.cn']

const zohoTokens = {}       // mailbox key -> { value, exp }
const zohoAccountIds = {}   // mailbox key -> account id

function zohoCreds(env, mb) {
  const p = (MAILBOXES[mb] ?? MAILBOXES[PRIMARY]).envPrefix
  return {
    clientId: env[`${p}_CLIENT_ID`],
    clientSecret: env[`${p}_CLIENT_SECRET`],
    refreshToken: env[`${p}_REFRESH_TOKEN`],
    dc: env[`${p}_DC`] || (mb === PARTNERS ? env.ZOHO_DC : undefined),
    accountId: env[`${p}_ACCOUNT_ID`],
  }
}

function zohoHosts(env, mb) {
  const { dc: wanted } = zohoCreds(env, mb)
  const dc = ZOHO_DCS.includes(wanted) ? wanted : 'com'
  return { accounts: `https://accounts.zoho.${dc}`, mail: `https://mail.zoho.${dc}` }
}

function mailboxConfigured(env, mb) {
  const c = zohoCreds(env, mb)
  return !!(c.clientId && c.clientSecret && c.refreshToken)
}

function configuredMailboxes(env) {
  return MAILBOX_KEYS.filter(mb => mailboxConfigured(env, mb))
}

function zohoConfigured(env) {
  return configuredMailboxes(env).length > 0
}

async function getZohoToken(env, mb, force = false) {
  const cached = zohoTokens[mb]
  if (!force && cached?.value && Date.now() < cached.exp) return cached.value
  const c = zohoCreds(env, mb)
  const res = await fetch(`${zohoHosts(env, mb).accounts}/oauth/v2/token`, {
    method: 'POST',
    body: new URLSearchParams({
      refresh_token: c.refreshToken,
      client_id: c.clientId,
      client_secret: c.clientSecret,
      grant_type: 'refresh_token',
    }),
  })
  let data = {}
  try { data = await res.json() } catch { /* empty body */ }
  if (!res.ok || !data.access_token) {
    throw new Error(`Zoho sign-in failed for ${mailboxAddress(env, mb)}${data?.error ? `: ${data.error}` : ''}`)
  }
  zohoTokens[mb] = {
    value: data.access_token,
    exp: Date.now() + ((Number(data.expires_in) || 3600) - 120) * 1000,
  }
  return zohoTokens[mb].value
}

async function getZohoAccountId(env, mb, token) {
  const fixed = zohoCreds(env, mb).accountId
  if (fixed) return String(fixed)
  if (zohoAccountIds[mb]) return zohoAccountIds[mb]
  const res = await fetch(`${zohoHosts(env, mb).mail}/api/accounts`, {
    headers: { Authorization: `Zoho-oauthtoken ${token}`, Accept: 'application/json' },
  })
  let data = {}
  try { data = await res.json() } catch { /* empty body */ }
  const list = Array.isArray(data?.data) ? data.data : []
  // Prefer the account that owns the sender address, else the first one.
  const sender = mailboxAddress(env, mb).toLowerCase()
  const match = list.find(a => JSON.stringify(a).toLowerCase().includes(sender)) ?? list[0]
  if (!res.ok || !match?.accountId) {
    const idName = `${MAILBOXES[mb].envPrefix}_ACCOUNT_ID`
    throw new Error(`Could not find the Zoho Mail account for ${sender}. Set ${idName}, or check the ZohoMail.accounts.READ scope.`)
  }
  zohoAccountIds[mb] = String(match.accountId)
  return zohoAccountIds[mb]
}

async function sendViaZoho(env, mb, { to, cc = null, subject, html }) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getZohoToken(env, mb, attempt > 0)
    const accountId = await getZohoAccountId(env, mb, token)
    const res = await fetch(`${zohoHosts(env, mb).mail}/api/accounts/${accountId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Zoho-oauthtoken ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        fromAddress: mailboxAddress(env, mb),
        toAddress: to,
        ...(cc ? { ccAddress: cc } : {}),
        subject,
        content: html,
        mailFormat: 'html',
      }),
    })
    let data = {}
    try { data = await res.json() } catch { /* empty body */ }
    if (res.status === 401 && attempt === 0) continue   // token went stale, refresh once
    const code = data?.status?.code ?? res.status
    if (!res.ok || code !== 200) {
      throw new Error(data?.data?.errorCode || data?.status?.description || `Zoho rejected the message (${res.status})`)
    }
    return { id: data?.data?.messageId ?? null }
  }
  throw new Error('Zoho rejected the sign-in token')
}

async function zohoGetJson(env, mb, pathAndQuery) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getZohoToken(env, mb, attempt > 0)
    const accountId = await getZohoAccountId(env, mb, token)
    const res = await fetch(`${zohoHosts(env, mb).mail}/api/accounts/${accountId}${pathAndQuery}`, {
      headers: { Authorization: `Zoho-oauthtoken ${token}`, Accept: 'application/json' },
    })
    if (res.status === 401 && attempt === 0) continue
    let data = {}
    try { data = await res.json() } catch { /* empty body */ }
    if (res.status === 401 || res.status === 403) {
      throw new Error(`Zoho refused to read the mailbox ${mailboxAddress(env, mb)}. Create a new refresh token that includes the ZohoMail.messages.READ scope.`)
    }
    if (!res.ok) throw new Error(data?.status?.description || `Zoho request failed (${res.status})`)
    return data
  }
  throw new Error('Zoho rejected the sign-in token')
}

// Which mailbox sends to this lead: the one its first email went out from, else primary when it was
// contacted before mailboxes existed, else the one for its country (Europe: primary, rest of the world: partners).
function leadMailbox(lead) {
  if (MAILBOX_KEYS.includes(lead.sender_mailbox)) return lead.sender_mailbox
  if (lead.first_contacted_at) return PRIMARY
  return mailboxForCountry(lead.country)
}

// Owner-added holiday dates (table country_holidays) plus the built-in ones. If the table cannot be read the
// built-in dates still apply.
async function loadBlocked(supabase) {
  let rows = []
  try {
    // Page by page: one query returns at most 1000 rows, and a missed holiday means an email sent on it.
    rows = await fetchAll((from, to) => supabase.from('country_holidays').select('country, holiday_date').order('id').range(from, to))
  } catch (e) { console.error('[leads] holiday list failed, using built-in holidays only:', e?.message ?? e) }
  return buildBlocked(rows)
}

// ── Reply detection helpers ───────────────────────────────────────────────────
const AUTO_REPLY_RE = new RegExp(
  'automatic reply|auto.?reply|out of office|autoreply|undeliverable|delivery status|mail delivery|' +
  'αυτοματη απαντηση|εκτος γραφειου'
)

function looksLikeOptOut(subject, summary) {
  // Our own footer says 'reply "no thanks"'. looksLikeRefusal removes it so a quoted copy does not count.
  return looksLikeRefusal(subject, summary, ALL_FOOTERS)
}

// ── Inbox check ───────────────────────────────────────────────────────────────
// Used by the "Check inbox" button (POST /check-replies) and by the scheduled
// trigger in index.js. Looks at mail received since the first email went out and:
//   - matches senders to lead addresses, logs replies, moves leads to "replied"
//   - flags clear refusals as do-not-contact (best-effort guess, so check by eye)
//   - reads delivery-failure notices and marks the lead's email as bounced
const BOUNCE_FROM_RE = /mailer-daemon|postmaster|mail delivery subsystem|maildelivery/
const BOUNCE_SUBJECT_RE = new RegExp(
  'undeliver|delivery status notification|delivery failure|delivery has failed|mail delivery failed|returned mail|' +
  'failure notice|could not be delivered|couldn.t be delivered|address not found|message not delivered|' +
  'delivery incomplete|non.?remis|unzustellbar'
)
const BOUNCE_DELAY_RE = /delay|warning|still trying|not yet delivered|will retry/

export async function runInboxCheck(env) {
  if (!zohoConfigured(env)) return { error: 'Zoho Mail is not configured on the server yet', status: 500 }

  const supabase = getSupabase(env)
  let leads
  try {
    leads = await fetchAll((from, to) => supabase
      .from('employer_leads')
      .select('id, contact_email, cc_email, stage, first_contacted_at, do_not_contact, email_bounced, sender_mailbox')
      .not('first_contacted_at', 'is', null)
      .not('contact_email', 'is', null)
      .order('id').range(from, to))
  } catch (e) { return { error: e.message, status: 500 } }
  const empty = { newReplies: 0, autoReplies: 0, optOuts: 0, bounces: 0, bouncesUnmatched: 0 }
  if (!leads || leads.length === 0) return empty
  const freshBounces = []

  const byEmail = new Map(leads.map(l => [l.contact_email.trim().toLowerCase(), l]))
  // A reply from the CC address belongs to the same lead.
  for (const l of leads) {
    const cc = String(l.cc_email ?? '').trim().toLowerCase()
    if (cc && !byEmail.has(cc)) byEmail.set(cc, l)
  }
  // A colleague at the same company may answer from another address. Match on the company domain
  // when exactly one lead uses it and it is not a free-mail domain.
  const domainOf = (addr) => (String(addr).split('@')[1] ?? '').trim().toLowerCase()
  const domainCount = new Map()
  for (const l of leads) {
    const d = domainOf(l.contact_email)
    if (d) domainCount.set(d, (domainCount.get(d) ?? 0) + 1)
  }
  const byDomainUnique = (addr) => {
    const d = domainOf(addr)
    if (!d || isFreeMail(d) || domainCount.get(d) !== 1) return null
    return leads.find(l => domainOf(l.contact_email) === d) ?? null
  }
  const oldest = Math.min(...leads.map(l => Date.parse(l.first_contacted_at)))
  const since = Math.max(oldest - 60 * 60 * 1000, Date.now() - 30 * 24 * 60 * 60 * 1000)

  // Pull recent mail from the Inbox, read or unread, newest first.
  // The old "newMails" search only returns unread mail, so a reply opened on the phone before the
  // check ran was never logged. Falls back to that search if the folder list cannot be read.
  // Both mailboxes are read (a reply goes to the mailbox the email was sent from). One failing mailbox does not
  // stop the other. With two mailboxes the page limit is lower, to stay inside the Worker's call limit.
  const messages = []
  const boxes = configuredMailboxes(env)
  const maxPages = boxes.length > 1 ? 3 : 5
  let boxesRead = 0
  let lastErr = null
  for (const mb of boxes) {
    try {
      let inboxId = null
      try {
        const folders = await zohoGetJson(env, mb, '/folders')
        const list = Array.isArray(folders?.data) ? folders.data : []
        const inbox = list.find(f => String(f.folderType ?? '').toLowerCase() === 'inbox')
          ?? list.find(f => String(f.folderName ?? '').toLowerCase() === 'inbox')
        inboxId = inbox?.folderId ?? null
      } catch (err) {
        console.error(`[leads] folder list failed (${mb}), using unread search:`, err?.message ?? err)
      }

      for (let page = 0; page < maxPages; page++) {
        const size = inboxId ? 200 : 100
        const start = 1 + page * size
        const path = inboxId
          ? `/messages/view?folderId=${encodeURIComponent(inboxId)}&status=all&sortBy=date&sortorder=false&start=${start}&limit=200`
          : `/messages/search?searchKey=newMails&receivedTime=${since}&start=${start}&limit=100`
        const data = await zohoGetJson(env, mb, path)
        const batch = Array.isArray(data?.data) ? data.data : []
        messages.push(...batch)
        if (batch.length < size) break
        const times = batch.map(x => Number(x.receivedTime ?? x.receivedtime)).filter(Number.isFinite)
        if (inboxId && times.length && Math.min(...times) < since) break   // newest first, older pages are out of range
      }
      boxesRead += 1
    } catch (err) {
      lastErr = err
      console.error(`[leads] inbox read failed (${mb}):`, err?.message ?? err)
    }
  }
  if (!boxesRead) return { error: lastErr?.message ?? 'Could not read the mailbox', status: 502 }

  // Skip messages already logged. The Zoho message id is kept in brackets at the end of the summary.
  // Read this page by page: a single query returns at most 1000 rows without saying so, and any note
  // left out was logged again on the next run. A note is always written after its message arrived, so
  // only notes newer than the oldest fetched message are needed.
  const receivedTimes = messages.map(m => Number(m.receivedTime ?? m.receivedtime)).filter(t => Number.isFinite(t) && t > 0)
  const logsFrom = new Date((receivedTimes.length ? receivedTimes.reduce((a, b) => Math.min(a, b)) : since) - 60 * 60 * 1000).toISOString()
  let logged
  try {
    logged = await fetchAll((from, to) => supabase
      .from('employer_lead_activities')
      .select('lead_id, summary')
      .in('kind', ['reply', 'note'])
      .like('summary', '%]')
      .gte('created_at', logsFrom)
      .order('id').range(from, to))
  } catch (e) { return { error: e.message, status: 500 } }
  const seen = new Set()
  const seenBounceIds = new Set()
  for (const row of logged) {
    const m = /\[(\d+)\]$/.exec(row.summary ?? '')
    if (m) { seen.add(`${row.lead_id}|${m[1]}`); seenBounceIds.add(m[1]) }
  }

  const out = { ...empty }

  for (const m of messages) {
    const from = String(m.fromAddress ?? '').trim().toLowerCase()
    const id = m.messageId != null ? String(m.messageId) : null
    if (!id) continue
    const received = Number(m.receivedTime ?? m.receivedtime)
    const subject = String(m.subject ?? '(no subject)').slice(0, 160)
    const summaryText = String(m.summary ?? '')
    const subjectNorm = normalizeForMatch(subject)

    // Delivery failure notices come from the mail system, not from the lead.
    if (!byEmail.has(from) && (BOUNCE_FROM_RE.test(from) || BOUNCE_SUBJECT_RE.test(subjectNorm))) {
      if (BOUNCE_DELAY_RE.test(subjectNorm) || seenBounceIds.has(id)) continue
      const haystack = `${subject} ${summaryText}`.toLowerCase()
      const mentions = a => { const t = String(a ?? '').trim().toLowerCase(); return t !== '' && haystack.includes(t) }
      const hit = leads.find(l => mentions(l.contact_email) || mentions(l.cc_email))
      seenBounceIds.add(id)
      if (!hit) { out.bouncesUnmatched += 1; continue }
      if (Number.isFinite(received) && received < Date.parse(hit.first_contacted_at)) continue
      const mainBad = mentions(hit.contact_email)
      const ccBad = mentions(hit.cc_email)
      if (mainBad && ccBad) {
        // The notice names both addresses (it often quotes the original headers), so it is not clear which one failed.
        await supabase.from('employer_lead_activities').insert({
          lead_id: hit.id, kind: 'note',
          summary: `A bounce notice mentions both the main and the CC address. Check which one failed. [${id}]`,
        })
        out.bouncesUnmatched += 1
        continue
      }
      if (ccBad) {
        // Only the CC address failed: drop it, the main address still works.
        await supabase.from('employer_leads').update({ cc_email: null }).eq('id', hit.id)
        await supabase.from('employer_lead_activities').insert({
          lead_id: hit.id, kind: 'note',
          summary: `CC address ${hit.cc_email} bounced and was removed. The main address is unaffected. [${id}]`,
        })
        hit.cc_email = null
        out.bounces += 1
        continue
      }
      if (!hit.email_bounced) {
        await supabase.from('employer_leads')
          .update({ email_bounced: true, email_bounced_at: new Date().toISOString(), next_follow_up: null }).eq('id', hit.id)
        hit.email_bounced = true
        freshBounces.push(hit)
      }
      await supabase.from('employer_lead_activities').insert({
        lead_id: hit.id, kind: 'note',
        summary: `Email bounced, address looks dead. Check the address or use WhatsApp. [${id}]`,
      })
      out.bounces += 1
      continue
    }

    const lead = byEmail.get(from) ?? byDomainUnique(from)
    if (!lead) continue
    if (Number.isFinite(received) && received < Date.parse(lead.first_contacted_at)) continue
    if (seen.has(`${lead.id}|${id}`)) continue
    seen.add(`${lead.id}|${id}`)

    if (AUTO_REPLY_RE.test(subjectNorm) || looksLikeAutoReply(subject, summaryText, from)) {
      await supabase.from('employer_lead_activities').insert({
        lead_id: lead.id, kind: 'note', summary: `Automatic reply, not counted: ${subject} [${id}]`,
      })
      out.autoReplies += 1
      continue
    }

    await supabase.from('employer_lead_activities').insert({
      lead_id: lead.id, kind: 'reply', summary: `Reply received: ${subject} [${id}]`,
    })
    out.newReplies += 1

    if (['new', 'researching', 'vetted', 'contacted'].includes(lead.stage)) {
      await supabase.from('employer_leads').update({ stage: 'replied', next_follow_up: null }).eq('id', lead.id)
      lead.stage = 'replied'
    }

    if (!lead.do_not_contact && looksLikeOptOut(subject, summaryText)) {
      await supabase.from('employer_leads').update({ do_not_contact: true, next_follow_up: null }).eq('id', lead.id)
      await supabase.from('employer_lead_activities').insert({
        lead_id: lead.id, kind: 'note', summary: `Their reply looks like an opt-out, marked do not contact. Please read it. [${id}]`,
      })
      lead.do_not_contact = true
      out.optOuts += 1
    }
  }

  if (freshBounces.length) out.replaced = await replaceBounced(env, supabase, freshBounces)

  return out
}

// ── POST /api/v1/leads/check-replies ──────────────────────────────────────────
app.post('/check-replies', async (c) => {
  const auth = await getOwner(c)
  if (auth.error) return c.json({ error: auth.error }, auth.status)
  const result = await runInboxCheck(c.env)
  if (result.error) return c.json({ error: result.error }, result.status ?? 500)
  return c.json(result)
})

// ── Shared send logic ─────────────────────────────────────────────────────────
// Used by the manual send route and by the scheduled runner, so a scheduled
// email passes exactly the same checks as one sent by hand.
function validateEmailInput(subject, text) {
  if (!subject || !text) return 'Subject and body are required'
  if (subject.length > SUBJECT_MAX) return `Subject is over ${SUBJECT_MAX} characters`
  if (text.length > BODY_MAX) return `Body is over ${BODY_MAX} characters`
  if (/[\r\n]/.test(subject)) return 'Subject must be a single line'
  return null
}

const LEAD_COLUMNS = 'id, company_name, country, contact_email, cc_email, stage, vetting_status, registry_checked, auto_vetted, address_type, do_not_contact, first_contacted_at, email_bounced, sender_mailbox'

function leadBlocker(lead) {
  if (lead.do_not_contact)              return { status: 409, error: 'This lead is marked do not contact' }
  if (lead.email_bounced)               return { status: 409, error: 'The last email to this address bounced. Correct the address first.' }
  if (lead.vetting_status !== 'passed') return { status: 409, error: 'Vetting must be marked passed before emailing' }
  if (!lead.registry_checked && !lead.auto_vetted) return { status: 409, error: 'Tick "found in the official company registry" or run auto-vetting before emailing' }
  if (lead.address_type !== 'commercial') return { status: 409, error: 'Address type must be commercial before emailing' }
  if (!lead.contact_email || !isValidEmail(lead.contact_email)) return { status: 400, error: 'This lead has no valid contact email' }
  return null
}

// ── CC address helpers ────────────────────────────────────────────────────────
const likeEscape = a => a.replace(/[\\%_]/g, c => `\\${c}`)

// The CC address of a lead, only when it is a single valid address that differs from the main one.
function validCc(lead) {
  const cc = String(lead.cc_email ?? '').trim()
  if (!cc || /[\s,;]/.test(cc) || !isValidEmail(cc)) return null
  if (cc.toLowerCase() === String(lead.contact_email ?? '').trim().toLowerCase()) return null
  return cc
}

let lastLookupError = null   // temporary: shown in the error so the real cause is visible

// Ids of every lead that uses this address, as the main address or as the CC. null if the lookup failed.
async function leadIdsUsingAddress(supabase, addr) {
  const pattern = likeEscape(String(addr).trim())
  const [asTo, asCc] = await Promise.all([
    supabase.from('employer_leads').select('id').ilike('contact_email', pattern),
    supabase.from('employer_leads').select('id').ilike('cc_email', pattern),
  ])
  if (asTo.error || asCc.error) {
    lastLookupError = asTo.error?.message ?? asCc.error?.message
    console.error('[leads] address lookup failed:', lastLookupError)
    return null
  }
  return [...new Set([...(asTo.data ?? []), ...(asCc.data ?? [])].map(r => r.id))]
}

// How many emails were sent from these leads. null if the lookup failed.
async function emailsSentToLeads(supabase, ids) {
  const { count, error } = await supabase.from('employer_lead_activities')
    .select('id', { count: 'exact', head: true })
    .eq('kind', 'email_sent').in('lead_id', [...new Set(ids)])
  return error ? null : (count ?? 0)
}

async function sendLeadEmail(env, supabase, leadId, subject, text, actorId, opts = {}) {
  const bad = validateEmailInput(subject, text)
  if (bad) return { status: 400, error: bad }
  if (!zohoConfigured(env)) return { status: 500, error: 'Zoho Mail is not configured on the server yet' }

  const { data: lead, error: leadErr } = await supabase
    .from('employer_leads').select(LEAD_COLUMNS).eq('id', leadId).maybeSingle()
  if (leadErr) return { status: 500, error: leadErr.message }
  if (!lead) return { status: 404, error: 'Lead not found' }

  const blocker = leadBlocker(lead)
  if (blocker) return blocker

  // Which mailbox sends this email, and its own daily count and limit.
  const mb = leadMailbox(lead)
  if (!mailboxConfigured(env, mb)) {
    return { status: 500, error: `The ${MAILBOXES[mb].label} mailbox is not set up on the server yet` }
  }

  // Caps. Both are counted from the activity log so they survive restarts.
  const since = new Date(dhakaDayStartMs(Date.now())).toISOString()   // start of today in Dhaka
  const addr = String(lead.contact_email ?? '').trim()
  const [{ count: sentToday, error: dayErr }, sameAddress] = await Promise.all([
    // Automatic follow-ups are counted in their own daily budget, so they never use up the
    // owner's budget for first emails, and the other way round.
    (() => {
      const q = supabase.from('employer_lead_activities')
        .select('id', { count: 'exact', head: true })
        .eq('kind', 'email_sent').eq('mailbox', mb).gte('created_at', since)
      return opts.auto ? q.like('summary', `${AUTO_SUMMARY_PREFIX}%`) : q.not('summary', 'like', `${AUTO_SUMMARY_PREFIX}%`)
    })(),
    // Every lead record that uses this same address (as To or as CC), so a duplicate lead cannot be a way around the cap.
    leadIdsUsingAddress(supabase, addr),
  ])
  // A failed lookup here is usually temporary (for example the Worker ran out of calls in this run), so it is marked
  // transient: a scheduled email is put back for the next run instead of being dropped.
  if (dayErr || !sameAddress) {
    console.error('[leads] send-limit check failed:', dayErr?.message ?? 'address lookup failed')
    return { status: 500, error: `Could not check send limits (${dayErr?.message ?? 'address lookup failed: ' + (lastLookupError ?? 'no detail')})`, transient: true }
  }
  const dailyLimit = (opts.auto ? autoDailyCaps(env) : dailyCaps(env))[mb]
  // A bounced email did not use up its place: allow one more for each, up to a small maximum.
  const extra = opts.auto ? 0 : await bouncedToday(supabase, mb)
  if ((sentToday ?? 0) >= dailyLimit + extra) {
    return { status: 429, error: `Daily limit of ${dailyLimit} ${opts.auto ? 'automatic follow-ups' : 'emails'} reached for ${mailboxAddress(env, mb)}. Try again tomorrow.`, dailyLimitHit: true, mailbox: mb }
  }
  const sentToAddress = await emailsSentToLeads(supabase, [...sameAddress, lead.id])
  if (sentToAddress === null) return { status: 500, error: 'Could not check send limits (sent-count lookup failed)', transient: true }
  if ((sentToAddress ?? 0) >= MAX_EMAILS_PER_ADDRESS) {
    return { status: 429, error: `Already sent ${MAX_EMAILS_PER_ADDRESS} emails to this address (the first email and one follow-up). No further emails will be sent to it. Use WhatsApp or a phone call instead.` }
  }

  // CC: the lead's second address, if it has a valid one. It follows the same two-emails cap as the main
  // address. If it has used up its place it is left off, and the email still goes to the main address.
  let cc = validCc(lead)
  let ccSkipped = null
  if (cc) {
    const ccLeadIds = await leadIdsUsingAddress(supabase, cc)
    const sentToCc = ccLeadIds ? await emailsSentToLeads(supabase, [...ccLeadIds, lead.id]) : null
    if (sentToCc === null) return { status: 500, error: 'Could not check send limits (CC lookup failed)', transient: true }
    if (sentToCc >= MAX_EMAILS_PER_ADDRESS) { ccSkipped = `${cc} already received ${MAX_EMAILS_PER_ADDRESS} emails`; cc = null }
  }

  // The saved drafts end with the partnerships@ address. When another mailbox sends, the signature shows that one.
  const fullText = applyMailboxSignature(`${text}\n\n${optOutFooter(lead.country, text)}`, mailboxAddress(env, mb))

  let sent
  try {
    sent = await sendViaZoho(env, mb, { to: lead.contact_email, cc, subject, html: textToHtml(fullText) })
  } catch (err) {
    console.error('[leads] Zoho send failed:', err?.message ?? err)
    return { status: 502, error: err?.message ?? 'Email provider rejected the message' }
  }

  const now = new Date().toISOString()
  const advance = ['new', 'researching', 'vetted'].includes(lead.stage)
  const followUp = new Date(Date.now() + FOLLOW_UP_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const sequenceDone = (sentToAddress ?? 0) + 1 >= MAX_EMAILS_PER_ADDRESS
  const setFollowUp = !['won', 'lost'].includes(lead.stage) && !sequenceDone

  const { error: actErr } = await supabase.from('employer_lead_activities').insert({
    lead_id: lead.id, kind: 'email_sent', summary: `${opts.auto ? AUTO_SUMMARY_PREFIX : 'Email sent:'} ${subject}${cc ? ` (CC ${cc})` : ''}`, body: text, created_by: actorId, mailbox: mb,
  })
  const { error: updErr } = await supabase.from('employer_leads').update({
    last_contacted_at: now,
    first_contacted_at: lead.first_contacted_at ?? now,
    ...(lead.first_contacted_at ? {} : { sender_mailbox: mb }),
    ...(advance ? { stage: 'contacted' } : {}),
    ...(setFollowUp ? { next_follow_up: followUp } : {}),
    ...(sequenceDone ? { next_follow_up: null } : {}),
  }).eq('id', lead.id)

  if (ccSkipped) {
    await supabase.from('employer_lead_activities').insert({
      lead_id: lead.id, kind: 'note', summary: `CC left off this email: ${ccSkipped}. It went to the main address only.`,
    })
  }

  if (sequenceDone) {
    await supabase.from('employer_lead_activities').insert({
      lead_id: lead.id, kind: 'note',
      summary: 'Follow-up sent. This was the last email: no further emails will be sent to this address.',
    })
  }

  // The email already went out, so a logging failure is reported but not fatal.
  if (actErr || updErr) {
    console.error('[leads] sent but failed to log:', actErr?.message, updErr?.message)
    return { success: true, id: sent.id, warning: 'Email sent, but the activity log did not save' }
  }
  return { success: true, id: sent.id }
}

// ── POST /api/v1/leads/:id/send-email ─────────────────────────────────────────
app.post('/:id/send-email', async (c) => {
  const auth = await getOwner(c)
  if (auth.error) return c.json({ error: auth.error }, auth.status)

  let body
  try { body = await c.req.json() } catch { return c.json({ error: 'Invalid JSON body' }, 400) }

  const subject = String(body?.subject ?? '').trim()
  const text    = String(body?.body ?? '').trim()
  const result = await sendLeadEmail(c.env, getSupabase(c.env), c.req.param('id'), subject, text, auth.profile.id)
  if (result.error) return c.json({ error: result.error }, result.status)
  return c.json(result)
})

// ── POST /api/v1/leads/:id/schedule-email ─────────────────────────────────────
// Stores one reviewed email and the time to send it. Nothing is sent now.
app.post('/:id/schedule-email', async (c) => {
  const auth = await getOwner(c)
  if (auth.error) return c.json({ error: auth.error }, auth.status)

  let body
  try { body = await c.req.json() } catch { return c.json({ error: 'Invalid JSON body' }, 400) }

  const subject = String(body?.subject ?? '').trim()
  const text    = String(body?.body ?? '').trim()
  const bad = validateEmailInput(subject, text)
  if (bad) return c.json({ error: bad }, 400)

  const sendAt = new Date(body?.send_at)
  if (Number.isNaN(sendAt.getTime())) return c.json({ error: 'Pick a valid send time' }, 400)
  const minutesAhead = (sendAt.getTime() - Date.now()) / 60000
  if (minutesAhead < 5) return c.json({ error: 'Pick a time at least 5 minutes from now' }, 400)
  if (minutesAhead > MAX_SCHEDULE_DAYS * 24 * 60) return c.json({ error: `Pick a time within the next ${MAX_SCHEDULE_DAYS} days` }, 400)

  const supabase = getSupabase(c.env)
  const leadId = c.req.param('id')
  const { data: lead, error: leadErr } = await supabase
    .from('employer_leads').select(LEAD_COLUMNS).eq('id', leadId).maybeSingle()
  if (leadErr) return c.json({ error: leadErr.message }, 500)
  if (!lead) return c.json({ error: 'Lead not found' }, 404)
  const blocker = leadBlocker(lead)
  if (blocker) return c.json({ error: blocker.error }, blocker.status)
  if (['replied', 'negotiating', 'won', 'lost'].includes(lead.stage)) {
    return c.json({ error: 'This lead has already replied or been closed. Write to them by hand.' }, 409)
  }

  const { error: updErr } = await supabase.from('employer_leads').update({
    scheduled_send_at: sendAt.toISOString(),
    scheduled_subject: subject,
    scheduled_body: text,
    scheduled_by: auth.profile.id,
  }).eq('id', lead.id)
  if (updErr) return c.json({ error: updErr.message }, 500)

  await supabase.from('employer_lead_activities').insert({
    lead_id: lead.id, kind: 'note',
    summary: `Email scheduled for ${sendAt.toISOString()}: ${subject}`,
    created_by: auth.profile.id,
  })
  return c.json({ success: true, scheduled_send_at: sendAt.toISOString() })
})

// ── POST /api/v1/leads/:id/cancel-scheduled-email ─────────────────────────────
app.post('/:id/cancel-scheduled-email', async (c) => {
  const auth = await getOwner(c)
  if (auth.error) return c.json({ error: auth.error }, auth.status)
  const supabase = getSupabase(c.env)
  const leadId = c.req.param('id')
  const { data, error } = await supabase.from('employer_leads')
    .update({ scheduled_send_at: null, scheduled_subject: null, scheduled_body: null, scheduled_by: null })
    .eq('id', leadId).not('scheduled_send_at', 'is', null).select('id')
  if (error) return c.json({ error: error.message }, 500)
  if (!data?.length) return c.json({ error: 'Nothing was scheduled for this lead' }, 404)
  await supabase.from('employer_lead_activities').insert({
    lead_id: leadId, kind: 'note', summary: 'Scheduled email cancelled', created_by: auth.profile.id,
  })
  return c.json({ success: true })
})

// ── Bounce pause ──────────────────────────────────────────────────────────────
// Your files are one country each, so a bad file shows up as bounces in one
// country. When 20% or more of the emails sent to a country in the last BOUNCE_PAUSE_DAYS
// days bounced, sending to THAT country stops. Other countries keep going. A country
// needs at least BOUNCE_PAUSE_MIN_SENT emails sent and BOUNCE_PAUSE_MIN_BOUNCES bounces
// first, so one bad address among a handful cannot pause it. It lifts by itself once the
// bounced addresses are corrected (which clears the bounce) or the bounces age out.
const BOUNCE_PAUSE_RATE = 0.2
const BOUNCE_PAUSE_MIN_SENT = 5
const BOUNCE_PAUSE_MIN_BOUNCES = 2
const BOUNCE_PAUSE_DAYS = 7
const countryKey = c => String(c ?? '').trim().toLowerCase()

async function pausedCountries(supabase) {
  const since = new Date(Date.now() - BOUNCE_PAUSE_DAYS * 24 * 60 * 60 * 1000).toISOString()
  let data = []
  try {
    data = await fetchAll((from, to) => supabase.from('employer_leads')
      .select('country, first_contacted_at, email_bounced, email_bounced_at')
      .or(`first_contacted_at.gte.${since},email_bounced_at.gte.${since}`).order('id').range(from, to))
  } catch { /* treat as none paused, as before */ }
  const tally = new Map()
  for (const r of data ?? []) {
    const k = countryKey(r.country)
    if (!k) continue
    const cur = tally.get(k) ?? { country: r.country, count: 0, sent: 0, rate: 0 }
    if (r.first_contacted_at && r.first_contacted_at >= since) cur.sent += 1
    if (r.email_bounced && r.email_bounced_at && r.email_bounced_at >= since) cur.count += 1
    tally.set(k, cur)
  }
  for (const [k, v] of tally) {
    v.sent = Math.max(v.sent, v.count)          // a bounce for an email sent before the window still counts as sent
    v.rate = v.sent ? v.count / v.sent : 0
    if (v.sent < BOUNCE_PAUSE_MIN_SENT || v.count < BOUNCE_PAUSE_MIN_BOUNCES || v.rate < BOUNCE_PAUSE_RATE) tally.delete(k)
  }
  return tally
}

// ── POST /api/v1/leads/queue-emails ───────────────────────────────────────────
// Bulk scheduling for leads imported with their own saved email (draft_subject
// and draft_body). Two steps, both POST:
//   { }                                  -> preview: the full plan, nothing saved
//   { confirm: true, items: [{id, send_at}] } -> saves one chunk of that plan
// The page sends the plan back in chunks (QUEUE_APPLY_CHUNK) so one request never
// makes more database calls than the Worker allows. Every item is checked again
// here: the lead must still be eligible, the time must be an allowed slot for its
// country, no other email may hold that instant, and the day must have room.
// Only first-contact emails are queued. Once a lead is scheduled it never shows
// up in the queue again unless you cancel its schedule.
const QUEUE_MAX_LEADS = 5000   // safety ceiling only; leads are read in pages of 1000, so nothing is cut at 1000
const QUEUE_APPLY_CHUNK = 12

// Emails sent so far today (Dhaka) plus every email already scheduled, as { t, mb }. Pass `paused` to leave out
// the ones scheduled for paused countries: they will not go out, so they do not use up a place.
async function takenInstants(supabase, paused = null) {
  const dayStartIso = new Date(dhakaDayStartMs(Date.now())).toISOString()
  let sentRes, schedRes
  try {
    sentRes = { data: await fetchAll((from, to) => supabase.from('employer_lead_activities').select('created_at, mailbox').eq('kind', 'email_sent').not('summary', 'like', `${AUTO_SUMMARY_PREFIX}%`).gte('created_at', dayStartIso).order('id').range(from, to)) }
    schedRes = { data: await fetchAll((from, to) => supabase.from('employer_leads').select('scheduled_send_at, country').not('scheduled_send_at', 'is', null).order('id').range(from, to)) }
  } catch { return null }
  return [
    ...(sentRes.data ?? []).map(r => ({ t: Date.parse(r.created_at), mb: MAILBOX_KEYS.includes(r.mailbox) ? r.mailbox : PRIMARY })),
    ...(schedRes.data ?? []).filter(r => !paused || !paused.has(countryKey(r.country))).map(r => ({ t: Date.parse(r.scheduled_send_at), mb: mailboxForCountry(r.country) })),
  ].filter(x => Number.isFinite(x.t))
}

// True when the Dhaka day that contains `ms` holds more than `cap` emails of this mailbox (scheduled plus already sent).
// A failed count is treated as fine, so a database hiccup never blocks scheduling.
async function dayIsOverLimit(supabase, ms, cap, mb) {
  const start = dhakaDayStartMs(ms)
  const startIso = new Date(start).toISOString()
  const endIso = new Date(start + DAY_MS).toISOString()
  const [sched, sent] = await Promise.all([
    supabase.from('employer_leads').select('country')
      .gte('scheduled_send_at', startIso).lt('scheduled_send_at', endIso).limit(1000),
    supabase.from('employer_lead_activities').select('id', { count: 'exact', head: true })
      .eq('kind', 'email_sent').eq('mailbox', mb).not('summary', 'like', `${AUTO_SUMMARY_PREFIX}%`)
      .gte('created_at', startIso).lt('created_at', endIso),
  ])
  if (sched.error || sent.error) return false
  const scheduled = (sched.data ?? []).filter(r => mailboxForCountry(r.country) === mb).length
  return scheduled + (sent.count ?? 0) > cap
}

function eligibleLeads(leads) {
  const skipped = []
  const eligible = []
  for (const lead of leads ?? []) {
    const blocker = leadBlocker(lead)
    const badDraft = validateEmailInput(String(lead.draft_subject ?? '').trim(), String(lead.draft_body ?? '').trim())
    if (blocker) skipped.push({ id: lead.id, company_name: lead.company_name, reason: blocker.error })
    else if (badDraft) skipped.push({ id: lead.id, company_name: lead.company_name, reason: `Saved email: ${badDraft}` })
    else eligible.push(lead)
  }
  return { eligible, skipped }
}

const DAY_MS = 24 * 60 * 60 * 1000

function baseLeadQuery(supabase) {
  return supabase.from('employer_leads')
    .select(`${LEAD_COLUMNS}, draft_subject, draft_body, created_at`)
    .in('stage', ['new', 'researching', 'vetted'])
    .is('first_contacted_at', null)
    .is('scheduled_send_at', null)
    .not('draft_subject', 'is', null)
    .not('draft_body', 'is', null)
}

app.post('/queue-emails', async (c) => {
  const auth = await getOwner(c)
  if (auth.error) return c.json({ error: auth.error }, auth.status)

  let body = {}
  try { body = await c.req.json() } catch { /* empty body is fine */ }
  const supabase = getSupabase(c.env)
  const caps = dailyCaps(c.env)
  const [taken, blocked] = await Promise.all([takenInstants(supabase), loadBlocked(supabase)])
  if (!taken) return c.json({ error: 'Could not read current sends' }, 500)

  // ── Preview ────────────────────────────────────────────────────────────────
  if (body?.confirm !== true) {
    let leads
    try {
      leads = (await fetchAll((from, to) => baseLeadQuery(supabase)
        .order('created_at', { ascending: true }).order('id').range(from, to))).slice(0, QUEUE_MAX_LEADS)
    } catch (leadsErr) { return c.json({ error: leadsErr.message }, 500) }
    // Leads that are otherwise waiting but have no saved email never reach the list above, so count them here.
    const { count: noDraft } = await supabase.from('employer_leads')
      .select('id', { count: 'exact', head: true })
      .in('stage', ['new', 'researching', 'vetted'])
      .is('first_contacted_at', null).is('scheduled_send_at', null)
      .or('draft_subject.is.null,draft_body.is.null')
    const { eligible: eligibleAll, skipped } = eligibleLeads(leads)
    const paused = await pausedCountries(supabase)
    const eligible = []
    for (const lead of eligibleAll) {
      const p = paused.get(countryKey(lead.country))
      if (p) skipped.push({ id: lead.id, company_name: lead.company_name, reason: `Sending to ${p.country} is paused: ${p.count} of ${p.sent} emails bounced in the last ${BOUNCE_PAUSE_DAYS} days (${Math.round(p.rate * 100)}%). Fix those addresses first.` })
      else if (!mailboxConfigured(c.env, mailboxForCountry(lead.country))) skipped.push({ id: lead.id, company_name: lead.company_name, reason: `The ${MAILBOXES[mailboxForCountry(lead.country)].label} mailbox is not set up on the server yet` })
      else eligible.push(lead)
    }
    const { plan, unplaced } = planSlots({ leads: eligible, taken, perDay: caps, horizonDays: MAX_SCHEDULE_DAYS, blocked })
    return c.json({
      confirmed: false, per_day: caps[PRIMARY], per_day_by_mailbox: caps,
      loaded: leads.length, no_draft: noDraft ?? 0, hit_ceiling: leads.length >= QUEUE_MAX_LEADS,
      plan: plan.map(p => ({
        id: p.id, company_name: p.company_name, country: p.country, mailbox: p.mailbox,
        send_at: new Date(p.sendAt).toISOString(), day: dhakaDateKey(p.sendAt),
        local_time: `${describeLocal(p.sendAt, p.tz)} (${p.tz})`, dhaka_time: describeDhaka(p.sendAt),
      })),
      // Leads blocked by a rule (and countries with no time zone) are "skipped".
      // Leads that are fine but do not fit in the next MAX_SCHEDULE_DAYS days are only counted as "waiting".
      skipped: [...skipped, ...unplaced.filter(u => !/^No free slot/.test(u.reason))],
      waiting: unplaced.filter(u => /^No free slot/.test(u.reason)).length,
      horizon_days: MAX_SCHEDULE_DAYS,
    })
  }

  // ── Save one chunk ─────────────────────────────────────────────────────────
  const items = (Array.isArray(body?.items) ? body.items : []).slice(0, QUEUE_APPLY_CHUNK)
  const ids = items.map(i => String(i?.id ?? '')).filter(Boolean)
  if (!ids.length) return c.json({ scheduled: 0, skipped: [] })
  const { data: leads, error: leadsErr } = await baseLeadQuery(supabase).in('id', ids)
  if (leadsErr) return c.json({ error: leadsErr.message }, 500)
  const { eligible } = eligibleLeads(leads)
  const pausedNow = await pausedCountries(supabase)
  const byId = new Map(eligible.filter(l => !pausedNow.has(countryKey(l.country))).map(l => [l.id, l]))

  const used = new Map()
  for (const x of taken) used.set(x.t, (used.get(x.t) ?? 0) + 1)
  const dayCount = new Map()   // "mailbox|Dhaka day" -> emails
  for (const x of taken) dayCount.set(`${x.mb}|${dhakaDateKey(x.t)}`, (dayCount.get(`${x.mb}|${dhakaDateKey(x.t)}`) ?? 0) + 1)

  const skipped = []
  const done = []
  for (const item of items) {
    const lead = byId.get(String(item?.id ?? ''))
    const name = lead?.company_name ?? String(item?.id ?? '')
    if (!lead) { skipped.push({ company_name: name, reason: 'No longer eligible to queue' }); continue }
    const tz = timeZoneForCountry(lead.country)
    const mb = mailboxForCountry(lead.country)
    const dayKey = ms => `${mb}|${dhakaDateKey(ms)}`
    const ms = Date.parse(item?.send_at)
    const now = Date.now()
    if (!tz || !Number.isFinite(ms) || ms < now + 5 * 60 * 1000 || ms > now + MAX_SCHEDULE_DAYS * 24 * 60 * 60 * 1000 || !isValidSlot(tz, ms, lead.country, blocked)) {
      skipped.push({ company_name: name, reason: 'That send time is not an allowed slot. Preview again.' }); continue
    }
    if ((used.get(ms) ?? 0) >= MAX_PER_INSTANT || (dayCount.get(dayKey(ms)) ?? 0) >= caps[mb]) {
      skipped.push({ company_name: name, reason: 'That slot or day is already full. Preview again.' }); continue
    }
    const subject = String(lead.draft_subject).trim()
    const { data: upd, error: updErr } = await supabase.from('employer_leads').update({
      scheduled_send_at: new Date(ms).toISOString(), scheduled_subject: subject,
      scheduled_body: String(lead.draft_body).trim(), scheduled_by: auth.profile.id,
    }).eq('id', lead.id).is('scheduled_send_at', null).is('first_contacted_at', null).select('id')
    if (updErr || !upd?.length) { skipped.push({ company_name: name, reason: 'Could not save the schedule' }); continue }
    // Recount the day from the database now that this email is saved. Two requests running at the
    // same moment can both pass the check above, so if the day went over its limit, take this one back.
    const over = await dayIsOverLimit(supabase, ms, caps[mb], mb)
    if (over) {
      await supabase.from('employer_leads')
        .update({ scheduled_send_at: null, scheduled_subject: null, scheduled_body: null, scheduled_by: null })
        .eq('id', lead.id).eq('scheduled_send_at', new Date(ms).toISOString())
      skipped.push({ company_name: name, reason: 'That day filled up while saving. Preview again.' }); continue
    }
    used.set(ms, (used.get(ms) ?? 0) + 1)
    dayCount.set(dayKey(ms), (dayCount.get(dayKey(ms)) ?? 0) + 1)
    done.push({ lead, ms, subject })
  }
  if (done.length) {
    await supabase.from('employer_lead_activities').insert(done.map(({ lead, ms, subject }) => ({
      lead_id: lead.id, kind: 'note',
      summary: `Email queued for ${describeLocal(ms, timeZoneForCountry(lead.country))}: ${subject.slice(0, 100)}`,
      created_by: auth.profile.id,
    })))
  }
  return c.json({ confirmed: true, scheduled: done.length, skipped })
})

// Scheduled emails that were not sent in the last 14 days (failed, or too late),
// for leads that have not since been emailed, rescheduled, held or opted out.
async function recentFailures(supabase) {
  const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString()
  const { data: acts } = await supabase.from('employer_lead_activities')
    .select('lead_id, summary, created_at').eq('kind', 'note').like('summary', 'Scheduled email not sent:%')
    .gte('created_at', since).order('created_at', { ascending: false }).limit(300)
  const latest = new Map()
  for (const a of acts ?? []) if (!latest.has(a.lead_id)) latest.set(a.lead_id, a)
  const ids = [...latest.keys()]
  if (!ids.length) return []
  const { data: leads } = await supabase.from('employer_leads')
    .select('id, company_name, country, first_contacted_at, scheduled_send_at, vetting_status, do_not_contact').in('id', ids)
  return (leads ?? [])
    .filter(l => !l.first_contacted_at && !l.scheduled_send_at && !l.do_not_contact && l.vetting_status !== 'hold')
    .map(l => ({ id: l.id, company_name: l.company_name, country: l.country, reason: latest.get(l.id).summary.replace(/^Scheduled email not sent:\s*/, ''), at: latest.get(l.id).created_at }))
}

// ── POST /api/v1/leads/scheduled-list ─────────────────────────────────────────
app.post('/scheduled-list', async (c) => {
  const auth = await getOwner(c)
  if (auth.error) return c.json({ error: auth.error }, auth.status)
  let reqBody = {}
  try { reqBody = await c.req.json() } catch { /* empty body is fine */ }
  if (reqBody?.summary === true) {
    const sb = getSupabase(c.env)
    return c.json({ paused: [...(await pausedCountries(sb)).values()], failed: await recentFailures(sb), items: [] })
  }
  let data
  try {
    data = await fetchAll((from, to) => getSupabase(c.env).from('employer_leads')
      .select('id, company_name, country, scheduled_send_at, scheduled_subject')
      .not('scheduled_send_at', 'is', null).order('scheduled_send_at', { ascending: true }).order('id').range(from, to))
  } catch (e) { return c.json({ error: e.message }, 500) }
  const supabase2 = getSupabase(c.env)
  const paused = [...(await pausedCountries(supabase2)).values()]
  const failed = await recentFailures(supabase2)
  return c.json({
    paused, failed,
    items: (data ?? []).map(r => {
      const ms = Date.parse(r.scheduled_send_at)
      const tz = timeZoneForCountry(r.country)
      return {
        id: r.id, company_name: r.company_name, country: r.country, mailbox: mailboxForCountry(r.country), subject: r.scheduled_subject,
        send_at: r.scheduled_send_at, day: dhakaDateKey(ms),
        local_time: tz ? `${describeLocal(ms, tz)} (${tz})` : '', dhaka_time: describeDhaka(ms),
      }
    }),
  })
})

// ── POST /api/v1/leads/:id/email-preview ──────────────────────────────────────
// The exact text that will go out: the scheduled email if there is one, otherwise
// the saved draft, with the opt-out line added the same way the sender adds it.
app.post('/:id/email-preview', async (c) => {
  const auth = await getOwner(c)
  if (auth.error) return c.json({ error: auth.error }, auth.status)
  const { data: lead, error } = await getSupabase(c.env).from('employer_leads')
    .select('company_name, country, contact_email, cc_email, scheduled_subject, scheduled_body, draft_subject, draft_body, sender_mailbox, first_contacted_at')
    .eq('id', c.req.param('id')).maybeSingle()
  if (error) return c.json({ error: error.message }, 500)
  if (!lead) return c.json({ error: 'Lead not found' }, 404)
  const subject = String(lead.scheduled_subject ?? lead.draft_subject ?? '').trim()
  const text = String(lead.scheduled_body ?? lead.draft_body ?? '').trim()
  if (!subject || !text) return c.json({ error: 'This lead has no saved email' }, 404)
  const mb = leadMailbox(lead)
  const from = mailboxAddress(c.env, mb)
  return c.json({ from, mailbox: mb, to: lead.contact_email, cc: validCc(lead), subject, body: applyMailboxSignature(`${text}\n\n${optOutFooter(lead.country, text)}`, from) })
})

// ── POST /api/v1/leads/cancel-all-scheduled ───────────────────────────────────
// Clears every email that has not been sent yet. Sent emails are not touched.
app.post('/cancel-all-scheduled', async (c) => {
  const auth = await getOwner(c)
  if (auth.error) return c.json({ error: auth.error }, auth.status)
  const supabase = getSupabase(c.env)
  const { data, error } = await supabase.from('employer_leads')
    .update({ scheduled_send_at: null, scheduled_subject: null, scheduled_body: null, scheduled_by: null })
    .not('scheduled_send_at', 'is', null).select('id')
  if (error) return c.json({ error: error.message }, 500)
  if (data?.length) {
    await supabase.from('employer_lead_activities').insert(data.map(r => ({
      lead_id: r.id, kind: 'note', summary: 'Scheduled email cancelled (cancel all)', created_by: auth.profile.id,
    })))
  }
  return c.json({ success: true, cancelled: data?.length ?? 0 })
})

// ── POST /api/v1/leads/auto-vet ───────────────────────────────────────────────
// Looks at up to AUTO_VET_BATCH pending leads per call. A lead is passed when
// its email is on a company domain (not a free-mail provider) and that domain
// can receive mail. Everything else is left pending for the owner, with a note
// saying why. The registry is NOT checked: registry_checked stays false and the
// lead is marked auto_vetted. The page calls this repeatedly until remaining is 0.
const AUTO_VET_BATCH = 10
const AUTO_VET_NOTE = 'Auto-vet:'
const FREE_MAIL = new Set([
  'gmail.com', 'googlemail.com', 'icloud.com', 'me.com', 'mac.com', 'msn.com', 'live.com', 'aol.com',
  'proton.me', 'protonmail.com', 'pm.me', 'mail.com', 'mail.ru', 'yandex.com', 'yandex.ru', 'bk.ru', 'inbox.ru', 'list.ru',
  'abv.bg', 'mail.bg', 'wp.pl', 'o2.pl', 'interia.pl', 'onet.pl', 'onet.eu', 'op.pl', 'seznam.cz', 'centrum.cz', 'email.cz',
  'azet.sk', 'zoznam.sk', 'post.sk', 'inbox.lv', 'inbox.lt', 'one.lv', 'mail.lv', 'online.lt', 'zoho.com',
  'sapo.pt', 'iol.pt', 'libero.it', 'tiscali.it', 'virgilio.it', 'web.de', 't-online.de', 'freenet.de', 'orange.fr', 'free.fr',
  'maltanet.net', 'go.com.mt', 'cytanet.com.cy', 'spidernet.com.cy', 'ukr.net', 'i.ua', 'bigmir.net', 'telenet.be',
])
const FREE_MAIL_PREFIXES = ['yahoo.', 'hotmail.', 'outlook.', 'live.', 'gmx.', 'rocketmail.', 'ymail.']

// Mailboxes handed out by internet providers. The domain has a mail server, but it says nothing about the company.
const ISP_MAIL = new Set([
  'eim.ae', 'emirates.net.ae', 't-com.me', 't.mk', 't-home.mk', 'otenet.gr', 'seychelles.net', 'connect.com.fj',
])
// Inboxes that do not handle hiring.
const NON_HIRING_INBOX = /^(reservations?|reception|booking|accounting|racunovodstvo|sales|marketing)([._-]|@)/

function isFreeMail(domain) {
  return FREE_MAIL.has(domain) || ISP_MAIL.has(domain) || FREE_MAIL_PREFIXES.some(p => domain.startsWith(p))
}

// Strict check: the domain must publish a real MX record (a mail server).
// true: it has one. false: it has none (or the domain does not exist, or it publishes a null MX).
// null: DNS could not be read right now, so leave the lead alone.
// A plain website address (A record) is NOT enough: many company domains have a website and no mail server.
async function domainReceivesMail(domain) {
  const ask = async (type) => {
    const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${type}`, { headers: { accept: 'application/dns-json' } })
    if (!r.ok) throw new Error(`DNS ${r.status}`)
    return r.json()
  }
  try {
    const mx = await ask('MX')
    if (mx.Status === 3) return false
    if (mx.Status !== 0) return null
    const mxAnswers = (mx.Answer ?? []).filter(a => a.type === 15)
    return mxAnswers.some(a => !/^\s*0\s+\.?\s*$/.test(String(a.data)))
  } catch { return null }
}

const NO_MX_REASON = d => `${d} has no mail server (no MX record), check the address`
const MX_PASS_NOTE = `${AUTO_VET_NOTE} company-domain email with a working mail server (MX record found). The company registry was not checked.`

// Re-checks leads that were auto-vetted earlier (when a plain website was enough to pass) and have
// not been emailed or scheduled. No MX record: back to Needs review. MX found: note updated so it is not picked again.
async function recheckAutoVetted(c, supabase, auth) {
  const q = () => supabase.from('employer_leads')
    .select('id, company_name, contact_email', { count: 'exact' })
    .eq('auto_vetted', true).eq('vetting_status', 'passed').eq('do_not_contact', false)
    .is('first_contacted_at', null).is('scheduled_send_at', null)
    .like('vetting_notes', `${AUTO_VET_NOTE} company-domain email with a working mail server.%`)
  const { data: batch, error } = await q().order('created_at', { ascending: true }).order('id').limit(AUTO_VET_BATCH)
  if (error) return c.json({ error: error.message }, 500)
  const parsed = (batch ?? []).map(l => {
    const email = String(l.contact_email ?? '').trim().toLowerCase()
    return { lead: l, domain: email && isValidEmail(email) ? email.split('@')[1] : null }
  })
  const lookups = [...new Set(parsed.filter(p => p.domain).map(p => p.domain))]
  const results = new Map(await Promise.all(lookups.map(async d => [d, await domainReceivesMail(d)])))
  const okIds = [], moved = []
  let unchecked = 0
  for (const { lead, domain } of parsed) {
    const ok = domain ? results.get(domain) : false
    if (ok === null) { unchecked += 1; continue }
    if (ok) okIds.push(lead.id)
    else moved.push({ id: lead.id, company_name: lead.company_name, reason: domain ? NO_MX_REASON(domain) : 'no valid email, use WhatsApp or add one' })
  }
  if (okIds.length) {
    const { error: e } = await supabase.from('employer_leads').update({ vetting_notes: MX_PASS_NOTE }).in('id', okIds).eq('vetting_status', 'passed')
    if (e) return c.json({ error: e.message }, 500)
  }
  for (const m of moved) {
    const { error: e } = await supabase.from('employer_leads')
      .update({ vetting_status: 'pending', auto_vetted: false, vetting_notes: `${AUTO_VET_NOTE} left for you: ${m.reason}` })
      .eq('id', m.id).eq('vetting_status', 'passed').is('first_contacted_at', null)
    if (e) return c.json({ error: e.message }, 500)
  }
  if (moved.length) {
    await supabase.from('employer_lead_activities').insert(moved.map(m => ({
      lead_id: m.id, kind: 'vetting', summary: `Auto-vet re-check: ${m.reason}. Moved back to Needs review`, created_by: auth.profile.id,
    })))
  }
  const { count: remaining } = await q().limit(1)
  return c.json({ recheck: true, confirmed: okIds.length, moved: moved.length, flagged: moved.map(({ company_name, reason }) => ({ company_name, reason })), unchecked, remaining: remaining ?? 0 })
}

app.post('/auto-vet', async (c) => {
  const auth = await getOwner(c)
  if (auth.error) return c.json({ error: auth.error }, auth.status)
  const supabase = getSupabase(c.env)
  let reqBody = {}
  try { reqBody = await c.req.json() } catch { /* empty body is fine */ }
  if (reqBody?.recheck === true) return recheckAutoVetted(c, supabase, auth)

  // Only leads you have not touched: pending, no vetting note, not do-not-contact.
  const pendingQuery = () => supabase.from('employer_leads')
    .select('id, company_name, contact_email', { count: 'exact' })
    .eq('vetting_status', 'pending').eq('do_not_contact', false).is('vetting_notes', null)
  const { data: batch, error } = await pendingQuery().order('created_at', { ascending: true }).limit(AUTO_VET_BATCH)
  if (error) return c.json({ error: error.message }, 500)

  const passIds = []
  const flagged = []                       // { id, company_name, reason }
  let unchecked = 0

  // Look up each company domain once, all at the same time.
  const parsed = (batch ?? []).map(lead => {
    const email = String(lead.contact_email ?? '').trim().toLowerCase()
    return { lead, domain: email && isValidEmail(email) ? email.split('@')[1] : null }
  })
  const lookups = [...new Set(parsed.filter(p => p.domain && !isFreeMail(p.domain)).map(p => p.domain))]
  const results = new Map(await Promise.all(lookups.map(async d => [d, await domainReceivesMail(d)])))

  for (const { lead, domain } of parsed) {
    if (!domain) { flagged.push({ id: lead.id, company_name: lead.company_name, reason: 'no valid email, use WhatsApp or add one' }); continue }
    if (isFreeMail(domain)) { flagged.push({ id: lead.id, company_name: lead.company_name, reason: `free-mail or internet-provider address (${domain}), check it yourself` }); continue }
    const address = String(lead.contact_email).trim().toLowerCase()
    if (NON_HIRING_INBOX.test(address)) { flagged.push({ id: lead.id, company_name: lead.company_name, reason: `${address.split('@')[0]} inbox, find a hiring contact` }); continue }
    const ok = results.get(domain)
    if (ok === null) { unchecked += 1; continue }
    if (ok === false) { flagged.push({ id: lead.id, company_name: lead.company_name, reason: NO_MX_REASON(domain) }); continue }
    passIds.push(lead.id)
  }

  if (passIds.length) {
    const { error: passErr } = await supabase.from('employer_leads').update({
      vetting_status: 'passed', address_type: 'commercial', auto_vetted: true,
      vetting_notes: MX_PASS_NOTE,
    }).in('id', passIds).eq('vetting_status', 'pending')
    if (passErr) return c.json({ error: passErr.message }, 500)
    await supabase.from('employer_leads').update({ stage: 'vetted' }).in('id', passIds).in('stage', ['new', 'researching'])
    await supabase.from('employer_lead_activities').insert(passIds.map(id => ({
      lead_id: id, kind: 'vetting', summary: 'Auto-vetted: company-domain email, mail server found, registry not checked', created_by: auth.profile.id,
    })))
  }
  const reasons = [...new Set(flagged.map(f => f.reason))]
  for (const reason of reasons) {
    await supabase.from('employer_leads')
      .update({ vetting_notes: `${AUTO_VET_NOTE} left for you: ${reason}` })
      .in('id', flagged.filter(f => f.reason === reason).map(f => f.id)).is('vetting_notes', null)
  }

  const { count: remaining } = await pendingQuery().limit(1)
  return c.json({
    passed: passIds.length, flagged: flagged.map(({ company_name, reason }) => ({ company_name, reason })),
    unchecked, remaining: remaining ?? 0,
  })
})

// ── Bounce replacement and gap filling ────────────────────────────────────────
// When an email bounces, one already scheduled about a month ahead is moved up
// to go out now. The place it leaves, and any other day under the daily limit up
// to the last scheduled day, is filled by leads that have never been queued.
async function bouncedToday(supabase, mb = null) {
  let q = supabase.from('employer_leads').select('id', { count: 'exact', head: true })
    .eq('email_bounced', true).gte('email_bounced_at', new Date(dhakaDayStartMs(Date.now())).toISOString())
  // Emails sent before the two mailboxes existed have no sender_mailbox: they came from the primary one.
  if (mb === PRIMARY) q = q.or('sender_mailbox.is.null,sender_mailbox.eq.primary')
  else if (mb) q = q.eq('sender_mailbox', mb)
  const { count } = await q
  return Math.min(count ?? 0, MAX_BOUNCE_REPLACEMENTS_PER_DAY)
}

// Is it a working day (not a weekend or holiday there), 09:00 to 15:59, for this employer at `ms`?
function officeOpen(country, ms, blocked) {
  const tz = timeZoneForCountry(country)
  if (!tz) return false
  const p = localParts(ms, tz)
  return p.h >= 9 && p.h < 16 && isWorkingDay(country, p.y, p.m, p.d, blocked)
}

// The freed place is in the mailbox the bounced email came from, so the replacement comes from a country
// that mailbox sends to.
async function replaceBounced(env, supabase, bounced) {
  const now = Date.now()
  // Only for emails sent in the last two days. An old bounce has no slot left to reuse.
  const recent = bounced.filter(l => now - Date.parse(l.first_contacted_at) < 48 * 60 * 60 * 1000)
  if (!recent.length) return 0

  const { count: usedToday } = await supabase.from('employer_lead_activities')
    .select('id', { count: 'exact', head: true })
    .eq('kind', 'note').like('summary', `${REPLACEMENT_NOTE}%`)
    .gte('created_at', new Date(dhakaDayStartMs(now)).toISOString())
  let budget = MAX_BOUNCE_REPLACEMENTS_PER_DAY - (usedToday ?? 0)
  if (budget <= 0) return 0

  const { data: later, error } = await supabase.from('employer_leads')
    .select('id, company_name, country, stage, scheduled_send_at')
    .gt('scheduled_send_at', new Date(now + 24 * 60 * 60 * 1000).toISOString())
    .order('scheduled_send_at', { ascending: true }).limit(1000)
  if (error || !later?.length) return 0

  const [paused, blocked] = await Promise.all([pausedCountries(supabase), loadBlocked(supabase)])
  const caps = dailyCaps(env)
  const target = now + REPLACEMENT_SOURCE_DAYS * 24 * 60 * 60 * 1000
  const sendAt = now + REPLACEMENT_DELAY_MINUTES * 60 * 1000
  const picks = []
  let taken = null

  for (const mb of MAILBOX_KEYS) {
    const wanted = Math.min(recent.filter(l => (MAILBOX_KEYS.includes(l.sender_mailbox) ? l.sender_mailbox : PRIMARY) === mb).length, budget)
    if (wanted <= 0 || !mailboxConfigured(env, mb)) continue
    const donors = later
      .filter(l => mailboxForCountry(l.country) === mb && timeZoneForCountry(l.country) && !paused.has(countryKey(l.country)) && !CLOSED_STAGES.includes(l.stage))
      .sort((a, b) => Math.abs(Date.parse(a.scheduled_send_at) - target) - Math.abs(Date.parse(b.scheduled_send_at) - target))

    const openNow = donors.filter(l => officeOpen(l.country, sendAt, blocked))
    const mine = openNow.slice(0, wanted).map(l => ({ lead: l, at: sendAt }))

    // Nobody is in office hours right now: use the employer's earliest free slot instead.
    if (mine.length < wanted) {
      taken = taken ?? await takenInstants(supabase)
      if (taken) {
        const rest = donors.filter(l => !openNow.includes(l)).slice(0, wanted - mine.length)
        const { plan } = planSlots({ leads: rest, taken, perDay: caps, horizonDays: MAX_SCHEDULE_DAYS, blocked })
        for (const p of plan) {
          const lead = rest.find(l => l.id === p.id)
          if (p.sendAt < Date.parse(lead.scheduled_send_at)) mine.push({ lead, at: p.sendAt })
        }
      }
    }
    picks.push(...mine)
    budget -= mine.length
  }

  let moved = 0
  for (const { lead, at } of picks) {
    const { data: upd } = await supabase.from('employer_leads')
      .update({ scheduled_send_at: new Date(at).toISOString() })
      .eq('id', lead.id).eq('scheduled_send_at', lead.scheduled_send_at).select('id')
    if (!upd?.length) continue
    await supabase.from('employer_lead_activities').insert({
      lead_id: lead.id, kind: 'note',
      summary: `${REPLACEMENT_NOTE}: now goes out ${describeLocal(at, timeZoneForCountry(lead.country))} their time.`,
    })
    moved += 1
  }
  return moved
}

// Fills days under the limit, up to the last day that already has a scheduled email.
// Leads that were ever queued or scheduled before (including ones you cancelled)
// are left alone. Switch off with AUTO_FILL_GAPS = "off".
export async function runGapFill(env) {
  const out = { filled: 0 }
  if (String(env.AUTO_FILL_GAPS ?? 'on').toLowerCase() === 'off' || !zohoConfigured(env)) return out
  const supabase = getSupabase(env)

  const { data: lastRows, error: lastErr } = await supabase.from('employer_leads')
    .select('scheduled_send_at, scheduled_by').not('scheduled_send_at', 'is', null)
    .order('scheduled_send_at', { ascending: false }).limit(1)
  if (lastErr) return { ...out, error: lastErr.message }
  const last = lastRows?.[0]
  if (!last?.scheduled_by) return out       // nothing queued, so there are no gaps to fill

  let leads
  try {
    leads = (await fetchAll((from, to) => baseLeadQuery(supabase)
      .eq('queued_once', false).order('created_at', { ascending: true }).order('id').range(from, to))).slice(0, QUEUE_MAX_LEADS)
  } catch (leadsErr) { return { ...out, error: leadsErr.message } }
  if (!leads?.length) return out

  const paused = await pausedCountries(supabase)
  const eligible = eligibleLeads(leads).eligible
    .filter(l => !paused.has(countryKey(l.country)) && mailboxConfigured(env, mailboxForCountry(l.country)))
  if (!eligible.length) return out
  const [taken, blocked] = await Promise.all([takenInstants(supabase, paused), loadBlocked(supabase)])
  if (!taken) return { ...out, error: 'Could not read current sends' }

  const endMs = dhakaDayStartMs(Date.parse(last.scheduled_send_at)) + 24 * 60 * 60 * 1000
  const { plan } = planSlots({ leads: eligible, taken, perDay: dailyCaps(env), horizonDays: (endMs - Date.now()) / (24 * 60 * 60 * 1000), blocked })

  const byId = new Map(eligible.map(l => [l.id, l]))
  const notes = []
  for (const p of plan.slice(0, AUTO_FILL_PER_RUN)) {
    const lead = byId.get(p.id)
    const subject = String(lead.draft_subject).trim()
    const { data: upd } = await supabase.from('employer_leads').update({
      scheduled_send_at: new Date(p.sendAt).toISOString(), scheduled_subject: subject,
      scheduled_body: String(lead.draft_body).trim(), scheduled_by: last.scheduled_by,
    }).eq('id', lead.id).is('scheduled_send_at', null).is('first_contacted_at', null).select('id')
    if (!upd?.length) continue
    notes.push({
      lead_id: lead.id, kind: 'note', created_by: last.scheduled_by,
      summary: `Email queued for ${describeLocal(p.sendAt, p.tz)}: ${subject.slice(0, 100)}`,
    })
  }
  if (notes.length) await supabase.from('employer_lead_activities').insert(notes)
  out.filled = notes.length
  return out
}

// ── Keeping every day full: top up from later in the queue ────────────────────
// Each mailbox has its own daily number (Europe from partnerships@, the rest from rezaul@partners).
// Every inbox-check run first repairs the schedule:
//   * an email on a day that is a weekend or public holiday in its country moves to the next working day
//   * an email on a day that is already over its mailbox's daily limit moves to a later day
// then counts, for today and the next TOPUP_DAYS_AHEAD days, the emails that can actually go out (sent today +
// scheduled for countries that are not paused), per mailbox. A mailbox-day that is short is topped up with
// emails taken from the far end of the queue, latest first. Today uses office hours until 15:45 local when
// the morning window has passed. Switch off with AUTO_FILL_GAPS = "off".
const TOPUP_DAYS_AHEAD = 5
const TOPUP_PER_RUN = 6                      // keeps a run inside the Worker's call limit
const TOPUP_NOTE = 'Moved up to keep the day full'
const REALIGN_NOTE = 'Moved to a later day: that day is a weekend or holiday in their country'
const OVERFLOW_NOTE = 'Moved to a later day: that day was already full for the sending mailbox'
const CLOSED_STAGES = ['replied', 'negotiating', 'won', 'lost']

async function sentTodayInstants(supabase) {
  const rows = await fetchAll((from, to) => supabase.from('employer_lead_activities').select('created_at, mailbox')
    .eq('kind', 'email_sent').not('summary', 'like', `${AUTO_SUMMARY_PREFIX}%`)
    .gte('created_at', new Date(dhakaDayStartMs(Date.now())).toISOString()).order('id').range(from, to))
  return rows
    .map(r => ({ t: Date.parse(r.created_at), mb: MAILBOX_KEYS.includes(r.mailbox) ? r.mailbox : PRIMARY }))
    .filter(x => Number.isFinite(x.t))
}

export async function runDayTopUp(env) {
  const out = { moved: 0, realigned: 0, overflow: 0 }
  if (String(env.AUTO_FILL_GAPS ?? 'on').toLowerCase() === 'off' || !zohoConfigured(env)) return out
  const supabase = getSupabase(env)
  // A mailbox that is not set up cannot send, so it gets no places.
  const caps = Object.fromEntries(MAILBOX_KEYS.map(mb => [mb, mailboxConfigured(env, mb) ? dailyCaps(env)[mb] : 0]))
  const now = Date.now()
  const todayStart = dhakaDayStartMs(now)
  const horizonEnd = todayStart + (TOPUP_DAYS_AHEAD + 1) * DAY_MS

  let rows, sent
  try {
    rows = await fetchAll((from, to) => supabase.from('employer_leads')
      .select('id, company_name, country, stage, scheduled_send_at, do_not_contact, email_bounced')
      .not('scheduled_send_at', 'is', null).order('scheduled_send_at').order('id').range(from, to))
    sent = await sentTodayInstants(supabase)
  } catch (e) { return { ...out, error: e.message } }
  if (!rows.length) return out

  const [paused, blocked] = await Promise.all([pausedCountries(supabase), loadBlocked(supabase)])
  const at = l => Date.parse(l.scheduled_send_at)
  const mbOf = l => mailboxForCountry(l.country)
  const dayOf = (mb, t) => `${mb}|${dhakaDateKey(t)}`
  const live = rows.filter(l => timeZoneForCountry(l.country) && !paused.has(countryKey(l.country))
    && !CLOSED_STAGES.includes(l.stage) && !l.do_not_contact && !l.email_bounced)
  const onWorkingDay = l => {
    const p = localParts(at(l), timeZoneForCountry(l.country))
    return isWorkingDay(l.country, p.y, p.m, p.d, blocked)
  }
  const notes = []
  const noteFor = (lead, text) => notes.push({ lead_id: lead.id, kind: 'note', summary: text })

  // 1a. Emails on a weekend or holiday of their country.
  const misplaced = live.filter(l => !onWorkingDay(l))
  const misplacedIds = new Set(misplaced.map(l => l.id))

  // 1b. Emails on a day that already holds more than its mailbox's daily limit: the first ones in time order
  // (after what was already sent today) keep their place, the rest move.
  const overflow = []
  const filled = new Map()
  for (const x of sent) filled.set(dayOf(x.mb, x.t), (filled.get(dayOf(x.mb, x.t)) ?? 0) + 1)
  for (const l of live) {
    if (misplacedIds.has(l.id) || at(l) < todayStart) continue
    const key = dayOf(mbOf(l), at(l))
    const n = (filled.get(key) ?? 0) + 1
    filled.set(key, n)
    if (n > caps[mbOf(l)]) overflow.push(l)
  }
  const overflowIds = new Set(overflow.map(l => l.id))

  const moving = [...misplaced, ...overflow]
  const movingIds = new Set([...misplacedIds, ...overflowIds])
  if (moving.length) {
    const takenFixed = [...sent, ...live.filter(l => !movingIds.has(l.id)).map(l => ({ t: at(l), mb: mbOf(l) }))]
    const { plan } = planSlots({ leads: moving, taken: takenFixed, nowMs: now, perDay: caps, horizonDays: MAX_SCHEDULE_DAYS, blocked })
    for (const p of plan.slice(0, TOPUP_PER_RUN)) {
      const lead = moving.find(l => l.id === p.id)
      const { data: upd } = await supabase.from('employer_leads')
        .update({ scheduled_send_at: new Date(p.sendAt).toISOString() })
        .eq('id', lead.id).eq('scheduled_send_at', lead.scheduled_send_at).select('id')
      if (!upd?.length) continue
      const wasMisplaced = misplacedIds.has(lead.id)
      noteFor(lead, `${wasMisplaced ? REALIGN_NOTE : OVERFLOW_NOTE}: now goes out ${describeLocal(p.sendAt, p.tz)} their time.`)
      lead.scheduled_send_at = new Date(p.sendAt).toISOString()
      movingIds.delete(lead.id)
      if (wasMisplaced) out.realigned += 1; else out.overflow += 1
    }
  }

  // 2. Top up mailbox-days that are short. Emails still waiting to move (above) are not counted.
  const counted = live.filter(l => !movingIds.has(l.id))
  const near = counted.filter(l => at(l) < horizonEnd)
  const taken = [...sent, ...near.map(l => ({ t: at(l), mb: mbOf(l) }))]
  const perDayCount = new Map()
  for (const x of taken) perDayCount.set(dayOf(x.mb, x.t), (perDayCount.get(dayOf(x.mb, x.t)) ?? 0) + 1)
  let short = false
  for (const mb of MAILBOX_KEYS) {
    if (!caps[mb]) continue
    for (let i = 0; i <= TOPUP_DAYS_AHEAD; i++) {
      if ((perDayCount.get(dayOf(mb, todayStart + i * DAY_MS)) ?? 0) < caps[mb]) { short = true; break }
    }
  }
  const donors = counted.filter(l => at(l) >= horizonEnd).sort((a, b) => at(b) - at(a)).slice(0, 300)
  if (short && donors.length) {
    const { plan } = planSlots({ leads: donors, taken, nowMs: now, perDay: caps, horizonDays: TOPUP_DAYS_AHEAD, extendToday: true, blocked })
    for (const p of plan.slice(0, TOPUP_PER_RUN)) {
      const lead = donors.find(l => l.id === p.id)
      const { data: upd } = await supabase.from('employer_leads')
        .update({ scheduled_send_at: new Date(p.sendAt).toISOString() })
        .eq('id', lead.id).eq('scheduled_send_at', lead.scheduled_send_at).select('id')
      if (!upd?.length) continue
      noteFor(lead, `${TOPUP_NOTE}: now goes out ${describeLocal(p.sendAt, p.tz)} their time.`)
      out.moved += 1
    }
  }
  if (notes.length) await supabase.from('employer_lead_activities').insert(notes)
  return out
}

// ── Scheduled runner ──────────────────────────────────────────────────────────
// Called by the every-15-minutes cron in index.js. Each due email is claimed
// first (schedule cleared) so two overlapping runs can never send it twice.
// A failed send is NOT retried automatically: it is logged on the lead so the
// owner decides, instead of a surprise late email or a duplicate.
export async function runScheduledSends(env) {
  const out = { sent: 0, cancelled: 0, failed: 0, waiting: 0, paused: 0 }
  if (!zohoConfigured(env)) return { ...out, error: 'Zoho Mail is not configured on the server yet' }

  const supabase = getSupabase(env)
  const { data: due, error } = await supabase
    .from('employer_leads')
    .select('id, stage, country, sender_mailbox, first_contacted_at, scheduled_send_at, scheduled_subject, scheduled_body, scheduled_by')
    .not('scheduled_send_at', 'is', null)
    .lte('scheduled_send_at', new Date().toISOString())
    .order('scheduled_send_at', { ascending: true })
    .limit(60)
  if (error) return { ...out, error: error.message }

  const note = (lead_id, summary) =>
    supabase.from('employer_lead_activities').insert({ lead_id, kind: 'note', summary })

  if (!due?.length) return out
  const [paused, blocked] = await Promise.all([pausedCountries(supabase), loadBlocked(supabase)])

  // Drops a due email that has waited more than a day, with a note, so a stuck row never blocks the ones behind it.
  const dropIfStale = async (row, why) => {
    if (Date.now() - Date.parse(row.scheduled_send_at) <= STALE_SCHEDULE_HOURS * 60 * 60 * 1000) return
    const { data: cleared } = await supabase.from('employer_leads')
      .update({ scheduled_send_at: null, scheduled_subject: null, scheduled_body: null, scheduled_by: null })
      .eq('id', row.id).eq('scheduled_send_at', row.scheduled_send_at).select('id')
    if (cleared?.length) { await note(row.id, `Scheduled email not sent: ${why} Reschedule it if you still want it to go.`); out.cancelled += 1 }
  }

  const full = new Set()   // mailboxes that reached their daily limit in this run
  let handled = 0
  for (const row of due ?? []) {
    if (handled >= MAX_SCHEDULED_PER_RUN) break
    const pause = paused.get(countryKey(row.country))
    if (pause) {
      // Leave it scheduled while the pause lasts; give up on it if it is a day late.
      out.paused += 1
      if (Date.now() - Date.parse(row.scheduled_send_at) > STALE_SCHEDULE_HOURS * 60 * 60 * 1000) {
        const { data: cleared } = await supabase.from('employer_leads')
          .update({ scheduled_send_at: null, scheduled_subject: null, scheduled_body: null, scheduled_by: null })
          .eq('id', row.id).eq('scheduled_send_at', row.scheduled_send_at).select('id')
        if (cleared?.length) { await note(row.id, `Scheduled email not sent: sending to ${pause.country} was paused: ${pause.count} of ${pause.sent} emails bounced.`); out.cancelled += 1 }
      }
      continue
    }
    // No sending on a weekend or public holiday of the employer's country. One that is due on such a day is left
    // for the repair step in runDayTopUp to move; if it is a day late it is dropped.
    const tzRow = timeZoneForCountry(row.country)
    if (tzRow) {
      const lp = localParts(Date.now(), tzRow)
      if (!isWorkingDay(row.country, lp.y, lp.m, lp.d, blocked)) {
        out.waiting += 1
        await dropIfStale(row, 'today is a weekend or public holiday in their country.')
        continue
      }
    }
    // The mailbox that sends this email must be set up, and must still have room today.
    const mb = leadMailbox(row)
    if (!mailboxConfigured(env, mb)) {
      out.waiting += 1
      await dropIfStale(row, `the ${MAILBOXES[mb].label} mailbox is not set up on the server.`)
      continue
    }
    if (full.has(mb)) { out.waiting += 1; continue }
    handled += 1
    // Claim it. If another run got there first, the update matches nothing.
    const { data: claimed } = await supabase.from('employer_leads')
      .update({ scheduled_send_at: null, scheduled_subject: null, scheduled_body: null, scheduled_by: null })
      .eq('id', row.id).eq('scheduled_send_at', row.scheduled_send_at).select('id')
    if (!claimed?.length) continue

    const lateMs = Date.now() - Date.parse(row.scheduled_send_at)
    if (lateMs > STALE_SCHEDULE_HOURS * 60 * 60 * 1000) {
      await note(row.id, `Scheduled email not sent: it was over ${STALE_SCHEDULE_HOURS} hours late. Reschedule it if you still want it to go.`)
      out.cancelled += 1
      continue
    }
    if (['replied', 'negotiating', 'won', 'lost'].includes(row.stage)) {
      await note(row.id, 'Scheduled email cancelled: the lead has replied or been closed since you scheduled it.')
      out.cancelled += 1
      continue
    }

    const result = await sendLeadEmail(env, supabase, row.id, row.scheduled_subject ?? '', row.scheduled_body ?? '', row.scheduled_by)
    if (result.success) { out.sent += 1; continue }

    if (result.dailyLimitHit || result.transient) {
      // Put it back for the next run. (A temporary lookup failure is retried; the 24 hour late rule above
      // still drops it if it keeps failing.) When one mailbox is full the other mailbox keeps sending.
      // A transient failure stops the run.
      await supabase.from('employer_leads').update({
        scheduled_send_at: row.scheduled_send_at, scheduled_subject: row.scheduled_subject,
        scheduled_body: row.scheduled_body, scheduled_by: row.scheduled_by,
      }).eq('id', row.id)
      out.waiting += 1
      if (result.dailyLimitHit) { full.add(mb); handled -= 1; continue }
      break
    }
    await note(row.id, `Scheduled email not sent: ${result.error}`)
    out.failed += 1
  }
  return out
}

// ── Automatic follow-up (one per address, ever) ───────────────────────────────
// Modes, set by the API variable AUTO_FOLLOW_UP:
//   "off" (default)  nothing happens
//   "dry"            writes the exact follow-up it WOULD send as a note on the lead, sends nothing
//   "on"             sends
// It sends at most ONE follow-up per lead, in the language of the first email that was actually
// sent, between 12:00 and 17:00 on a working day in the lead's own country. Up to 20 a day, counted
// separately from first emails. After the follow-up no further email is ever sent to that address.
// Everything sendLeadEmail enforces still applies: vetting, do-not-contact, bounces, the opt-out footer.
const AUTO_FOLLOW_UP_MIN_DAYS = 5      // never auto-send sooner than this after the last contact
const AUTO_FOLLOW_UP_PER_RUN_DEFAULT = 2   // about 14 calls per lead, so 2 stays inside the free plan's 50-call limit
const MAX_AUTO_ATTEMPTS = 3
const LOCAL_SEND_FROM_HOUR = 12        // local time, inclusive
const LOCAL_SEND_TO_HOUR = 17          // local time, exclusive

// Countries where prior consent is required even for business email (Poland art. 398 PKE, Romania
// Law 506/2004 art. 12, Greece Law 3471/2006 art. 11, and the generally consent-based regimes of
// Germany, Austria, Italy, Spain, Czechia and Saudi Arabia). Automatic follow-ups to these countries
// only go to leads with "consent on record" ticked. Override with AUTO_FOLLOW_UP_CONSENT_COUNTRIES
// (comma separated; an empty value switches the gate off).
const DEFAULT_CONSENT_COUNTRIES = ['poland', 'romania', 'greece', 'germany', 'austria', 'italy', 'spain', 'czech republic', 'czechia', 'saudi arabia']

function consentCountries(env) {
  if (env.AUTO_FOLLOW_UP_CONSENT_COUNTRIES !== undefined) {
    return new Set(String(env.AUTO_FOLLOW_UP_CONSENT_COUNTRIES).split(',').map(countryKey).filter(Boolean))
  }
  return new Set(DEFAULT_CONSENT_COUNTRIES)
}

function autoMode(env) {
  const m = String(env.AUTO_FOLLOW_UP ?? '').trim().toLowerCase()
  return m === 'on' || m === 'dry' ? m : 'off'
}

function localWindowOpen(country, blocked, nowMs = Date.now()) {
  const tz = timeZoneForCountry(country)
  if (!tz) return false
  const p = localParts(nowMs, tz)
  if (p.h < LOCAL_SEND_FROM_HOUR || p.h >= LOCAL_SEND_TO_HOUR) return false
  return isWorkingDay(country, p.y, p.m, p.d, blocked)
}

async function loadDueFollowUps(supabase) {
  const today = new Date().toISOString().slice(0, 10)
  const { data, error } = await supabase
    .from('employer_leads')
    .select('id, company_name, country, contact_name, draft_subject, draft_body, next_follow_up, last_contacted_at, auto_follow_up_attempts, consent_on_record, sender_mailbox, first_contacted_at')
    .eq('stage', 'contacted')
    .eq('do_not_contact', false)
    .eq('email_bounced', false)
    .eq('auto_follow_up_off', false)
    .is('scheduled_send_at', null)
    .not('first_contacted_at', 'is', null)
    .not('next_follow_up', 'is', null)
    .lte('next_follow_up', today)
    .order('next_follow_up', { ascending: true })
    .limit(80)
  return { rows: data ?? [], error }
}

// Leads that are due AND allowed AND whose local time is inside the send window right now.
function readyNow(rows, env, out, blocked) {
  const needConsent = consentCountries(env)
  const ready = []
  for (const row of rows) {
    if (needConsent.has(countryKey(row.country)) && !row.consent_on_record) { out.consentRequired += 1; continue }
    const tz = timeZoneForCountry(row.country)
    if (!tz) { out.noTimezone += 1; continue }
    if (!localWindowOpen(row.country, blocked)) continue
    if (row.last_contacted_at && Date.now() - Date.parse(row.last_contacted_at) < AUTO_FOLLOW_UP_MIN_DAYS * 24 * 60 * 60 * 1000) {
      out.skipped += 1; continue
    }
    ready.push(row)
  }
  return ready
}

// Called by the cron at minutes 7, 12 and 17 of every hour, right after the hourly inbox check.
// Each cron run is its own Worker invocation with its own 50-call budget on the free plan, so this
// does NOT run the inbox check itself. Most runs end after one database query.
export async function runAutoFollowUps(env) {
  const out = { sent: 0, skipped: 0, failed: 0, waiting: 0, noTimezone: 0, consentRequired: 0, dryRun: 0 }
  const mode = autoMode(env)
  if (mode === 'off') return { ...out, off: true }
  const dry = mode === 'dry'
  if (!dry && !zohoConfigured(env)) return { ...out, error: 'Zoho Mail is not configured on the server yet' }

  const supabase = getSupabase(env)
  const note = (lead_id, summary) =>
    supabase.from('employer_lead_activities').insert({ lead_id, kind: 'note', summary })

  const { rows, error } = await loadDueFollowUps(supabase)
  if (error) return { ...out, error: error.message }
  if (rows.length === 0) return out
  const blocked = await loadBlocked(supabase)
  let ready = readyNow(rows, env, out, blocked)
  if (ready.length === 0) return out

  // A follow-up goes out from the mailbox of the first email. Budget left today (Dhaka day) is counted per
  // mailbox. Dry runs send nothing, so they use none.
  const remaining = { [PRIMARY]: 10, [PARTNERS]: 10 }
  if (!dry) {
    const since = new Date(dhakaDayStartMs(Date.now())).toISOString()
    const caps = autoDailyCaps(env)
    for (const mb of MAILBOX_KEYS) {
      remaining[mb] = 0
      if (!mailboxConfigured(env, mb)) continue
      const { count: sentToday, error: cntErr } = await supabase.from('employer_lead_activities')
        .select('id', { count: 'exact', head: true })
        .eq('kind', 'email_sent').eq('mailbox', mb).like('summary', `${AUTO_SUMMARY_PREFIX}%`).gte('created_at', since)
      if (cntErr) return { ...out, error: cntErr.message }
      remaining[mb] = caps[mb] - (sentToday ?? 0)
    }
    if (MAILBOX_KEYS.every(mb => remaining[mb] <= 0)) return { ...out, capReached: true }
  }

  const paused = await pausedCountries(supabase)
  ready = ready.filter(r => !paused.get(countryKey(r.country)) || (out.skipped += 1, false))
  ready = ready.filter(r => dry || remaining[leadMailbox(r)] > 0 || (out.skipped += 1, false))

  const perRun = Math.min(MAILBOX_KEYS.reduce((n, mb) => n + Math.max(remaining[mb], 0), 0), Math.max(1, Math.min(Number(env.AUTO_FOLLOW_UP_PER_RUN) || AUTO_FOLLOW_UP_PER_RUN_DEFAULT, 10)))
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

  // A failed attempt is retried tomorrow; after MAX_AUTO_ATTEMPTS the lead is handed back to the owner.
  const recordFailure = async (row, why) => {
    const attempts = (row.auto_follow_up_attempts ?? 0) + 1
    if (attempts >= MAX_AUTO_ATTEMPTS) {
      await supabase.from('employer_leads').update({ auto_follow_up_attempts: attempts, auto_follow_up_off: true }).eq('id', row.id)
      await note(row.id, `Automatic follow-up not sent: ${why}. Gave up after ${MAX_AUTO_ATTEMPTS} attempts and turned automatic follow-up off for this lead. Send the follow-up yourself or leave it.`)
    } else {
      await supabase.from('employer_leads').update({ auto_follow_up_attempts: attempts, next_follow_up: tomorrow }).eq('id', row.id)
      await note(row.id, `Automatic follow-up not sent: ${why}. Will try again tomorrow (attempt ${attempts} of ${MAX_AUTO_ATTEMPTS}).`)
    }
    out.failed += 1
  }

  let handled = 0
  for (const row of ready) {
    if (handled >= perRun) break
    const mb = leadMailbox(row)
    if (!dry && remaining[mb] <= 0) continue

    // Only a lead with exactly one email sent so far. Zero means it was reached some other way
    // (WhatsApp), two or more means the follow-up already went and the sequence is finished.
    const { data: sent, error: cErr } = await supabase.from('employer_lead_activities')
      .select('id, summary, body').eq('lead_id', row.id).eq('kind', 'email_sent')
      .order('created_at', { ascending: true }).limit(3)
    if (cErr || sent?.length !== 1) { out.skipped += 1; continue }

    // Write the follow-up in the language of the email that was actually sent.
    const first = sent[0]
    const sentSubject = String(first.summary ?? '').replace(/^Email sent:\s*/i, '').trim()
    const prepared = { ...row, draft_body: first.body || row.draft_body, draft_subject: sentSubject || row.draft_subject }

    if (dry) {
      const { count: already } = await supabase.from('employer_lead_activities')
        .select('id', { count: 'exact', head: true }).eq('lead_id', row.id).like('summary', 'DRY RUN%')
      if (already) { out.skipped += 1; continue }
      handled += 1
      const d = await buildFollowUp(prepared, env)
      await note(row.id, d.error
        ? `DRY RUN (nothing sent): the follow-up could not be written. ${d.error}`
        : `DRY RUN (nothing was sent). The follow-up would be sent in ${d.language}.\nSubject: ${d.subject}\n\n${d.body}`)
      out.dryRun += 1
      continue
    }

    const draft = await buildFollowUp(prepared, env)
    handled += 1
    if (draft.error) { await recordFailure(row, draft.error); continue }

    // Claim it. If another run got there first, the update matches nothing.
    const { data: claimed } = await supabase.from('employer_leads')
      .update({ next_follow_up: null })
      .eq('id', row.id).eq('next_follow_up', row.next_follow_up).eq('stage', 'contacted').select('id')
    if (!claimed?.length) continue

    const result = await sendLeadEmail(env, supabase, row.id, draft.subject, draft.body, null, { auto: true })
    if (result.success) { out.sent += 1; remaining[mb] -= 1; continue }
    if (result.dailyLimitHit) {
      // This mailbox is full for today; the other one keeps going.
      await supabase.from('employer_leads').update({ next_follow_up: row.next_follow_up }).eq('id', row.id)
      remaining[mb] = 0
      handled -= 1
      out.waiting += 1
      continue
    }
    await recordFailure(row, result.error)
  }
  return out
}

// Once a day (cron "30 2 * * *", 08:30 in Dhaka): emails the owner what the follow-up system did.
// Needs the API variable LEADS_SUMMARY_EMAIL; without it the summary only goes to the log.
export async function runDailySummary(env) {
  const mode = autoMode(env)
  if (mode === 'off') return { off: true }
  const supabase = getSupabase(env)
  const day = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const month = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const head = (table) => supabase.from(table).select('id', { count: 'exact', head: true })

  const [sent24, failed24, dry24, gaveUp, sent30, replies30, due] = await Promise.all([
    head('employer_lead_activities').eq('kind', 'email_sent').like('summary', `${AUTO_SUMMARY_PREFIX}%`).gte('created_at', day),
    head('employer_lead_activities').eq('kind', 'note').like('summary', 'Automatic follow-up not sent%').gte('created_at', day),
    head('employer_lead_activities').eq('kind', 'note').like('summary', 'DRY RUN%').gte('created_at', day),
    head('employer_leads').gte('auto_follow_up_attempts', MAX_AUTO_ATTEMPTS),
    supabase.from('employer_lead_activities').select('lead_id, created_at').eq('kind', 'email_sent').like('summary', `${AUTO_SUMMARY_PREFIX}%`).gte('created_at', month).limit(1000),
    supabase.from('employer_lead_activities').select('lead_id, created_at').eq('kind', 'reply').gte('created_at', month).limit(2000),
    loadDueFollowUps(supabase),
  ])

  // Follow-ups from the last 30 days whose lead replied afterwards.
  const followUps = sent30.data ?? []
  const repliesByLead = new Map()
  for (const r of replies30.data ?? []) {
    const list = repliesByLead.get(r.lead_id) ?? []
    list.push(Date.parse(r.created_at)); repliesByLead.set(r.lead_id, list)
  }
  const repliedLeads = new Set(
    followUps.filter(f => (repliesByLead.get(f.lead_id) ?? []).some(t => t > Date.parse(f.created_at))).map(f => f.lead_id)
  )
  const sentLeads = new Set(followUps.map(f => f.lead_id))

  const needConsent = consentCountries(env)
  const dueRows = due.rows ?? []
  const noTz = dueRows.filter(r => !timeZoneForCountry(r.country)).length
  const blocked = dueRows.filter(r => needConsent.has(countryKey(r.country)) && !r.consent_on_record).length

  const lines = [
    `Follow-up summary (mode: ${mode})`,
    '',
    'Last 24 hours',
    `- Automatic follow-ups sent: ${sent24.count ?? 0}`,
    `- Could not be sent (will retry or gave up): ${failed24.count ?? 0}`,
    ...(mode === 'dry' ? [`- Dry-run drafts written for you to read: ${dry24.count ?? 0}`] : []),
    '',
    'Right now',
    `- Leads whose follow-up date has passed: ${dueRows.length}`,
    `- Of those, held back because the country needs prior consent and none is on record: ${blocked}`,
    `- Of those, skipped because the country has no time zone in the app: ${noTz}`,
    `- Leads where automatic follow-up gave up after ${MAX_AUTO_ATTEMPTS} attempts: ${gaveUp.count ?? 0}`,
    '',
    'Last 30 days',
    `- Leads that got an automatic follow-up: ${sentLeads.size}`,
    `- Of those, leads that replied afterwards: ${repliedLeads.size}${sentLeads.size ? ` (${Math.round(100 * repliedLeads.size / sentLeads.size)}%)` : ''}`,
  ]
  const text = lines.join('\n')
  const quiet = !(sent24.count || failed24.count || dry24.count || gaveUp.count || dueRows.length || sentLeads.size)
  if (quiet) return { quiet: true }

  const to = String(env.LEADS_SUMMARY_EMAIL ?? '').trim()
  console.log('[leads] daily summary\n' + text)
  if (!to || !zohoConfigured(env)) return { logged: true }
  try {
    await sendViaZoho(env, configuredMailboxes(env)[0], { to, subject: `Follow-up summary ${new Date().toISOString().slice(0, 10)}`, html: textToHtml(text) })
    return { emailed: true }
  } catch (err) {
    return { logged: true, error: err?.message ?? String(err) }
  }
}

// ── Holidays the owner adds (Islamic holidays and other moving dates) ───────────
// Built-in fixed holidays live in lib/holidays.js. These routes manage the dates in public.country_holidays.
// country is a country name the app knows, or "@islamic" for every country in ISLAMIC_COUNTRIES.
const HOLIDAY_MAX_DAYS = 14
const dateOk = v => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return null
  const ms = Date.parse(`${v}T00:00:00Z`)
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === v ? ms : null
}

app.post('/holidays-list', async (c) => {
  const auth = await getOwner(c)
  if (auth.error) return c.json({ error: auth.error }, auth.status)
  const from = new Date(Date.now() - 30 * DAY_MS).toISOString().slice(0, 10)
  const supabase = getSupabase(c.env)
  let data
  try {
    data = await fetchAll((first, last) => supabase.from('country_holidays')
      .select('id, country, holiday_date, name').gte('holiday_date', from)
      .order('holiday_date', { ascending: true }).order('country').range(first, last))
  } catch (e) { return c.json({ error: e.message }, 500) }
  return c.json({
    rows: data, countries: knownCountryNames(),
    islamic_group: ISLAMIC_GROUP, islamic_countries: ISLAMIC_COUNTRIES,
  })
})

app.post('/holidays-add', async (c) => {
  const auth = await getOwner(c)
  if (auth.error) return c.json({ error: auth.error }, auth.status)
  let body
  try { body = await c.req.json() } catch { return c.json({ error: 'Invalid JSON body' }, 400) }

  // `countries` is a list; `country` (one name) is still accepted from a page that has not reloaded.
  const picked = Array.isArray(body?.countries) ? body.countries : [body?.country]
  const known = new Set(knownCountryNames())
  const countries = new Set()
  for (const value of picked) {
    const raw = String(value ?? '').trim()
    const country = raw === ISLAMIC_GROUP ? ISLAMIC_GROUP : canonicalCountry(raw)
    if (country !== ISLAMIC_GROUP && !known.has(country)) return c.json({ error: raw ? `Unknown country: ${raw}` : 'Pick at least one country' }, 400)
    countries.add(country)
  }
  if (!countries.size) return c.json({ error: 'Pick at least one country' }, 400)

  const startMs = dateOk(String(body?.start_date ?? ''))
  const endMs = body?.end_date ? dateOk(String(body.end_date)) : startMs
  if (startMs === null || endMs === null) return c.json({ error: 'Dates must look like 2027-03-21' }, 400)
  if (endMs < startMs) return c.json({ error: 'The end date is before the start date' }, 400)
  const days = Math.round((endMs - startMs) / DAY_MS) + 1
  if (days > HOLIDAY_MAX_DAYS) return c.json({ error: `A holiday can last at most ${HOLIDAY_MAX_DAYS} days. Add longer ones in two parts.` }, 400)
  const name = String(body?.name ?? '').trim().slice(0, 100) || null

  const rows = [...countries].flatMap(country => Array.from({ length: days }, (_, i) => ({
    country, holiday_date: new Date(startMs + i * DAY_MS).toISOString().slice(0, 10), name, created_by: auth.profile.id,
  })))
  const { error } = await getSupabase(c.env).from('country_holidays').upsert(rows, { onConflict: 'country,holiday_date' })
  if (error) return c.json({ error: error.message }, 500)
  return c.json({ success: true, added: rows.length, days, countries: countries.size })
})

app.post('/holidays-remove', async (c) => {
  const auth = await getOwner(c)
  if (auth.error) return c.json({ error: auth.error }, auth.status)
  let body
  try { body = await c.req.json() } catch { return c.json({ error: 'Invalid JSON body' }, 400) }
  const id = Number(body?.id)
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Missing holiday id' }, 400)
  const { data, error } = await getSupabase(c.env).from('country_holidays').delete().eq('id', id).select('id')
  if (error) return c.json({ error: error.message }, 500)
  if (!data?.length) return c.json({ error: 'Holiday not found' }, 404)
  return c.json({ success: true })
})

// ── POST /api/v1/leads/:id/convert ────────────────────────────────────────────
app.post('/:id/convert', async (c) => {
  const auth = await getOwner(c)
  if (auth.error) return c.json({ error: auth.error }, auth.status)

  const supabase = getSupabase(c.env)
  const leadId = c.req.param('id')

  const { data: lead, error: leadErr } = await supabase
    .from('employer_leads')
    .select('*')
    .eq('id', leadId)
    .maybeSingle()

  if (leadErr) return c.json({ error: leadErr.message }, 500)
  if (!lead) return c.json({ error: 'Lead not found' }, 404)
  if (lead.converted_employer_id) return c.json({ error: 'Lead was already converted' }, 409)
  if (lead.vetting_status !== 'passed') return c.json({ error: 'Vetting must be marked passed first' }, 409)
  if (!['replied', 'negotiating', 'won'].includes(lead.stage)) {
    return c.json({ error: 'Only leads that have replied can be converted' }, 409)
  }

  const noteParts = [
    lead.roles_needed ? `Roles needed: ${lead.roles_needed}` : null,
    lead.website ? `Website: ${lead.website}` : null,
    lead.source_url ? `Source: ${lead.source_url}` : null,
    lead.notes || null,
  ].filter(Boolean)

  const { data: employer, error: insErr } = await supabase
    .from('employers')
    .insert({
      company_name: lead.company_name,
      country: lead.country,
      industry: lead.industry,
      contact_name: lead.contact_name,
      contact_phone: lead.contact_phone,
      contact_email: lead.contact_email,
      contract_status: lead.stage === 'negotiating' ? 'negotiating' : 'prospect',
      owner_direct: true,
      notes: noteParts.length ? noteParts.join('\n') : null,
      created_by: auth.profile.id,
    })
    .select('id')
    .single()

  if (insErr || !employer) return c.json({ error: insErr?.message ?? 'Could not create employer' }, 500)

  const { error: updErr } = await supabase
    .from('employer_leads')
    .update({ converted_employer_id: employer.id })
    .eq('id', lead.id)
  if (updErr) return c.json({ error: `Employer created, but the lead was not linked: ${updErr.message}` }, 500)

  await supabase.from('employer_lead_activities').insert({
    lead_id: lead.id,
    kind: 'converted',
    summary: 'Converted to employer',
    created_by: auth.profile.id,
  })

  return c.json({ success: true, employer_id: employer.id })
})

export default app
