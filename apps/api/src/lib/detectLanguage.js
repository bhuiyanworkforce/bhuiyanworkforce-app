// Identifies the language of a business email well enough to pick the translation target.
// Not a general detector: it only knows the languages the follow-up can be written in, and it is
// tuned for the greeting-and-pitch emails this app sends. Returns { code, name } or null.
// Codes are the ones Cloudflare's m2m100 translation model uses.

import { normalizeForMatch } from './optOut.js'

const NAMES = {
  ro: 'romanian', pl: 'polish', sk: 'slovak', cs: 'czech', pt: 'portuguese', es: 'spanish', fr: 'french',
  de: 'german', it: 'italian', nl: 'dutch', lt: 'lithuanian', lv: 'latvian', hu: 'hungarian', hr: 'croatian',
  sl: 'slovenian', tr: 'turkish', et: 'estonian', fi: 'finnish', sv: 'swedish', da: 'danish', bg: 'bulgarian',
  mk: 'macedonian', sr: 'serbian', uk: 'ukrainian', ru: 'russian', ar: 'arabic', en: 'english',
}

// A country's usual language, used only when the text itself is not clear enough.
const COUNTRY_LANG = {
  romania: 'ro', poland: 'pl', slovakia: 'sk', 'czech republic': 'cs', czechia: 'cs', portugal: 'pt', spain: 'es',
  france: 'fr', germany: 'de', austria: 'de', italy: 'it', netherlands: 'nl', lithuania: 'lt', latvia: 'lv',
  hungary: 'hu', croatia: 'hr', slovenia: 'sl', turkey: 'tr', estonia: 'et', finland: 'fi', sweden: 'sv',
  denmark: 'da', bulgaria: 'bg', 'north macedonia': 'mk', macedonia: 'mk', serbia: 'sr', ukraine: 'uk', russia: 'ru',
}

// Words that are common in business email and distinctive for their language (accent-stripped, lowercase).
const WORDS = {
  ro: 'si pentru va dumneavoastra buna ziua multumim salutari cu stimati domnule doamna companie muncitori noastra aceasta sunt',
  pl: 'dzien dobry jest nie sie ze jak czy prosze panstwa pozdrawiam dziekuje firma praca pracownikow szanowni nasza moze',
  sk: 'dobry den nie je sa pre ako dakujem pozdravom spolocnost pracovnikov ste vas vas radi mozete nasa vazeny',
  cs: 'dobry den neni je se pro jako dekuji pozdravem spolecnost pracovniku jste vas vas radi muzete nase vazeny',
  pt: 'ola obrigado para com nao uma os que empresa trabalhadores cumprimentos contacto estimados nossa podemos',
  es: 'hola gracias para con que los las una empresa trabajadores saludos estimado nuestra podemos',
  fr: 'bonjour merci pour avec vous nous les des une entreprise travailleurs cordialement madame monsieur notre',
  de: 'guten tag danke fur mit und sie wir ihre unternehmen arbeitskrafte grussen freundlichen sehr geehrte unser',
  it: 'buongiorno grazie per con che gli una azienda lavoratori cordiali saluti gentile nostra possiamo',
  nl: 'goedendag dank voor met wij uw bedrijf werknemers groeten het een niet geachte onze',
  lt: 'laba diena aciu jusu imone darbuotoju pagarbiai ir kad apie gerb mes musu',
  lv: 'labdien paldies jusu uznemums darbinieku ciena un ka par god mes musu',
  hu: 'udvozlom udvozlettel koszonom ceg cegunk munkavallalok tisztelettel es hogy nem tisztelt holgyem uram onok onoket nagyon szeretnenk megkeressuk ugyeben',
  hr: 'dobar dan hvala tvrtka radnika pozdrav postovani vasa nasa mozemo',
  sl: 'dober dan hvala podjetje delavcev lep pozdrav spostovani vasa nasa lahko',
  tr: 'merhaba tesekkur sirket isci saygilarimla ve icin bir bu sayin',
  et: 'tere aitah ettevote toolised lugupidamisega ja et teie meie',
  fi: 'hei kiitos yritys tyontekijat ystavallisin terveisin ja etta teidan meidan',
  sv: 'hej tack foretag arbetare vanliga halsningar och att er vi',
  da: 'hej tak virksomhed arbejdere venlig hilsen og at jeres vi',
  en: 'hello dear thank thanks we you your the and for with company workers regards sincerely our would',
}
const SETS = Object.fromEntries(Object.entries(WORDS).map(([k, v]) => [k, new Set(v.split(' '))]))

// Letters that point strongly at one language (checked on the lowercase text before accent-stripping).
const MARKS = [
  ['ro', /[ăâîșțşţ]/g, 2], ['pl', /[ąćęłńóśźż]/g, 2], ['sk', /[äôĺŕľď]/g, 3], ['cs', /[ěřů]/g, 3],
  ['pt', /[ãõç]/g, 2], ['fr', /[èêëçùûœ]/g, 1], ['de', /[ß]/g, 3], ['tr', /[ğışİ]/g, 2],
  ['lt', /[ąčęėįšųūž]/g, 2], ['lv', /[āēģīķļņūš]/g, 2], ['hu', /[őű]/g, 3],
]

export function detectLanguage(text, country = '') {
  const raw = String(text ?? '').toLowerCase()
  const hint = COUNTRY_LANG[String(country).trim().toLowerCase()] ?? null
  const done = (code) => (code ? { code, name: NAMES[code] } : null)

  // Non-Latin scripts decide by their letters.
  if (/[\u0600-\u06FF]/.test(raw)) return done('ar')
  if (/[\u0400-\u04FF]/.test(raw)) {
    if (/[іїєґ]/.test(raw)) return done('uk')
    if (/[ыэё]/.test(raw)) return done('ru')
    if (/[ѓќѕ]/.test(raw)) return done('mk')
    if (/[ђћ]/.test(raw)) return done('sr')
    if (hint && ['mk', 'sr', 'bg', 'uk', 'ru'].includes(hint)) return done(hint)
    return done('bg')
  }

  const sample = raw.slice(0, 1500)
  const words = normalizeForMatch(sample).split(/[^a-z]+/).filter(Boolean)
  const scores = {}
  for (const [lang, set] of Object.entries(SETS)) {
    let s = 0
    for (const w of words) if (set.has(w)) s += 1
    scores[lang] = s
  }
  for (const [lang, re, weight] of MARKS) scores[lang] = (scores[lang] ?? 0) + (sample.match(re)?.length ?? 0) * weight
  if (hint) scores[hint] = (scores[hint] ?? 0) + 1   // tie-breaker only

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1])
  const [best, bestScore] = ranked[0]
  const second = ranked[1]?.[1] ?? 0
  if (bestScore < 3 || bestScore - second < 1) return done(hint)
  return done(best)
}

export { NAMES as LANGUAGE_NAMES }
