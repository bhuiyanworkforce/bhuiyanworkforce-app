import { detectLanguage } from './detectLanguage.js'

// Builds the short automatic follow-up in the language of the lead's first email.
// Greek and English use fixed templates. Any other language is translated from the English template:
//   - by Cloudflare's free m2m100 translation model (the AI binding), which needs no key and no card; or
//   - by Claude, but only if the ANTHROPIC_API_KEY secret is set (better wording, costs money).
// If neither is available or the result fails a sanity check, nothing is sent: the caller gets { error }
// and tells the owner.

const GREEK_RE = /[\u0370-\u03FF\u1F00-\u1FFF]/
// Plain ASCII plus common typographic punctuation. Anything else (Romanian, Polish, Arabic...) is not English.
const NON_ENGLISH_RE = /[^\x00-\x7F\u2018\u2019\u201C\u201D\u2013\u2014\u2026]/
const SUBJECT_MAX = 150
const BODY_MAX = 1500
const DEFAULT_MODEL = 'claude-haiku-5-5'
const CF_MODEL = '@cf/meta/m2m100-1.2b'
// Target languages whose script the translation must contain, to catch a model that returns English unchanged.
const SCRIPT_RE = { bg: /[\u0400-\u04FF]/, mk: /[\u0400-\u04FF]/, sr: /[\u0400-\u04FF]/, uk: /[\u0400-\u04FF]/, ru: /[\u0400-\u04FF]/, ar: /[\u0600-\u06FF]/ }

const GREEK_BODY =
`Αγαπητοί κύριοι,

Σας έγραψα πρόσφατα σχετικά με εργάτες από το Μπαγκλαντές για την εταιρεία σας. Γνωρίζω ότι τα εισερχόμενα γεμίζουν γρήγορα, γι' αυτό θέλω απλώς να βεβαιωθώ ότι το μήνυμά μου σας έφτασε.

Αν δεν είναι η κατάλληλη στιγμή, αρκεί μια σύντομη απάντηση και δεν θα σας ξαναγράψω.

Με εκτίμηση,
MD Rezaul Kabir Bhuiyan
Ιδρυτής, Bhuiyan Workforce Ltd.
partnerships@bhuiyanworkforce.com | +880 1864 567912 (Mobile & WhatsApp)
www.bhuiyanworkforce.com`

function englishBody(lead) {
  const who = lead.contact_name?.trim() || 'there'
  return `Hello ${who},

I wrote recently about workers from Bangladesh for ${lead.company_name}. Inboxes fill up fast, so I wanted to check that my message reached you.

If now is not the right time, a short reply is enough and I will not write again.

Rezaul Kabir Bhuiyan
Bhuiyan Workforce Ltd.
bhuiyanworkforce.com`
}

function replySubject(original) {
  return `Re: ${original}`.replace(/^(Re:\s*)+/i, 'Re: ')
}

async function translate(lead, env, needSubject) {
  if (!env.ANTHROPIC_API_KEY) return { error: 'ANTHROPIC_API_KEY is not set, so a follow-up in this email\'s language cannot be written' }

  const system =
    'You adapt a fixed business follow-up email into the language of an earlier email. ' +
    'Reply with one JSON object only, no markdown, no commentary.'
  const user =
`FIRST EMAIL (already sent; use it only to identify the language, the form of address and the level of formality):
"""
${String(lead.draft_body).slice(0, 2500)}
"""

FOLLOW-UP TO ADAPT (English):
"""
${englishBody(lead)}
"""

Write the follow-up in the same language as the first email, with the same formality and form of address (for example the formal "you" where the language has one).
Translate faithfully. Do not add claims, offers, prices, dates or promises. Do not shorten the opt-out sentence.
Keep the sender name, the company names, "Bhuiyan Workforce Ltd.", the website and any contact details exactly as written.
${needSubject ? `Also give a short subject line (single line) meaning: "Workers from Bangladesh for ${lead.company_name}?"` : 'Do not write a subject.'}

Return: {"language": "<language name in English>", "body": "<the follow-up email>"${needSubject ? ', "subject": "<subject>"' : ''}}`

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 25000)
  let res
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: env.AUTO_FOLLOW_UP_MODEL || DEFAULT_MODEL,
        max_tokens: 900,
        system,
        messages: [{ role: 'user', content: user }],
      }),
    })
  } catch (err) {
    return { error: `Translation request failed: ${err?.name === 'AbortError' ? 'timed out' : (err?.message ?? err)}` }
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok) return { error: `Translation request was rejected (HTTP ${res.status})` }

  let parsed
  try {
    const data = await res.json()
    const text = (data.content ?? []).map(b => (b.type === 'text' ? b.text : '')).join('').replace(/```json|```/g, '').trim()
    parsed = JSON.parse(text)
  } catch {
    return { error: 'Translation came back in an unreadable format' }
  }

  const body = String(parsed.body ?? '').trim()
  if (body.length < 80 || body.length > BODY_MAX) return { error: 'Translated follow-up failed the length check' }
  if (!/bhuiyanworkforce\.com/i.test(body)) return { error: 'Translated follow-up lost the signature, not sent' }
  if (/<[a-z][\s\S]*>/i.test(body)) return { error: 'Translated follow-up contained markup, not sent' }
  const links = body.match(/https?:\/\/\S+/gi) ?? []
  if (links.some(l => !/bhuiyanworkforce\.com/i.test(l))) return { error: 'Translated follow-up contained an unexpected link, not sent' }

  let subject = null
  if (needSubject) {
    subject = String(parsed.subject ?? '').trim()
    if (!subject || subject.length > SUBJECT_MAX || /[\r\n]/.test(subject)) return { error: 'Translated subject failed the check' }
  }
  return { body, subject, language: String(parsed.language ?? '').slice(0, 40) }
}

// The first line of the email already sent, if it is a short greeting ("Dobrý deň,"). Reusing it keeps the
// follow-up's form of address identical to the first email.
function reuseGreeting(body) {
  const first = String(body).split(/\r?\n/).map(l => l.trim()).find(Boolean) ?? ''
  return first.length > 0 && first.length <= 60 && /[,:!]$/.test(first) ? first : null
}

async function cfTranslate(env, text, lang) {
  let last = null
  // The model documents both language codes and language names. Try the form that worked last time first,
  // so a language that needs the name costs one extra call in total, not one per sentence.
  const order = lang.useName ? [lang.name, lang.code] : [lang.code, lang.name]
  for (const target of order) {
    try {
      const r = await env.AI.run(CF_MODEL, { text, target_lang: target })
      const out = String(r?.translated_text ?? '').trim()
      if (!out || out.toLowerCase() === text.toLowerCase()) { last = new Error('the model returned the English text unchanged'); continue }
      if (out.length < text.length * 0.3 || out.length > text.length * 4) { last = new Error('the translation had an implausible length'); continue }
      const script = SCRIPT_RE[lang.code]
      if (script && !script.test(out)) { last = new Error('the translation was not in the expected alphabet'); continue }
      lang.useName = target === lang.name
      return out
    } catch (err) { last = err }
  }
  throw last ?? new Error('no translation')
}

// Free route: detect the language of the first email, then translate three short sentences one by one.
async function translateWithCloudflare(lead, env, needSubject) {
  if (!env.AI?.run) return { error: 'No translator is set up (the Cloudflare AI binding is missing)' }
  const lang = { ...detectLanguage(lead.draft_body, lead.country) }
  if (!lang.code) return { error: 'Could not tell which language the first email was written in' }
  try {
    const greeting = reuseGreeting(lead.draft_body) ?? await cfTranslate(env, 'Hello,', lang)
    const a = await cfTranslate(env, 'I wrote to you recently about workers from Bangladesh.', lang)
    const b = await cfTranslate(env, 'Inboxes fill up fast, so I wanted to check that my message reached you.', lang)
    const c = await cfTranslate(env, 'If now is not the right time, a short reply is enough and I will not write again.', lang)
    const subject = needSubject ? await cfTranslate(env, 'Workers from Bangladesh', lang) : null
    const body = `${greeting}\n\n${a} ${b}\n\n${c}\n\nRezaul Kabir Bhuiyan\nBhuiyan Workforce Ltd.\nbhuiyanworkforce.com`
    return { body, subject, language: `${lang.name} (Cloudflare translation)` }
  } catch (err) {
    return { error: `Cloudflare translation failed in ${lang.name}: ${err?.message ?? err}` }
  }
}

// Returns { subject, body, language } or { error }.
export async function buildFollowUp(lead, env = {}) {
  const draft = String(lead.draft_body ?? '').trim()
  const original = lead.draft_subject?.trim() || null
  const fallbackSubject = `Workers from Bangladesh for ${lead.company_name}?`

  if (GREEK_RE.test(draft)) {
    return { subject: replySubject(original || fallbackSubject), body: GREEK_BODY, language: 'Greek' }
  }
  const plainEnglish = draft === '' ||
    (/^(hello|dear|hi|good (morning|afternoon))\b/i.test(draft) && !NON_ENGLISH_RE.test(draft))
  if (plainEnglish) {
    return { subject: replySubject(original || fallbackSubject), body: englishBody(lead), language: 'English' }
  }

  // A draft that is not obviously English may still be English (it started with another word).
  const detected = detectLanguage(draft, lead.country)
  if (detected?.code === 'en') {
    return { subject: replySubject(original || fallbackSubject), body: englishBody(lead), language: 'English' }
  }

  const t = env.ANTHROPIC_API_KEY ? await translate(lead, env, !original) : await translateWithCloudflare(lead, env, !original)
  if (t.error) return { error: t.error }
  return { subject: replySubject(original || t.subject), body: t.body, language: t.language || 'other' }
}
