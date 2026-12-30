const CODES = 'AD AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FR GA GB GD GE GH GM GN GQ GR GT GW GY HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KI KM KN KP KR KW KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MM MN MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NR NZ OM PA PE PG PH PK PL PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VN VU WS XK YE ZA ZM ZW'
const names = new Intl.DisplayNames(['en'], { type: 'region' })

// The names already saved in the database and used by the website and mail scheduler.
const RENAMED = { AE: 'UAE', CZ: 'Czech Republic', TR: 'Turkey', MM: 'Myanmar', PS: 'Palestine' }
const ALIASES = {
  'united arab emirates': 'uae', czechia: 'czech republic', 'türkiye': 'turkey',
  'myanmar (burma)': 'myanmar', 'palestinian territories': 'palestine',
}

export const COUNTRIES = CODES.split(' ')
  .map(c => RENAMED[c] || names.of(c).replaceAll(' & ', ' and '))
  .sort((a, b) => a.localeCompare(b))

// Different spellings of one country ("Czechia", "Czech Republic") become one key.
export function countryKey(name) {
  const clean = String(name || '').trim().toLowerCase().replaceAll(' & ', ' and ')
  return ALIASES[clean] || clean
}

// The list spelling of a saved value, or the value itself if it is not a known country.
export const listCountry = name => COUNTRIES.find(c => countryKey(c) === countryKey(name)) || name || ''

const SEARCH_WORDS = { UAE: 'United Arab Emirates', 'Czech Republic': 'Czechia', Turkey: 'Turkiye' }
export const countryOptions = COUNTRIES.map(c => ({ value: c, label: c, keywords: SEARCH_WORDS[c] }))

export const INDUSTRIES = ['Agriculture', 'Cleaning', 'Construction', 'Domestic Work', 'Food Processing',
  'Garments & Textiles', 'Healthcare', 'Hospitality', 'Logistics & Warehousing', 'Manufacturing',
  'Oil & Gas', 'Retail', 'Security', 'Transport', 'Other']
