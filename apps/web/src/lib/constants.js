// ─── Branding & App Identity ────────────────────────────────────────────────────
// Centralised here so rebranding requires a single-file change (Roadmap §2.1).
// Previously these strings were hardcoded across Profile.jsx and AppLayout.jsx.
export const APP_NAME         = 'Bhuiyan Workforce'
export const APP_COMPANY      = 'Bhuiyan Workforce Ltd.'
export const APP_BOOKS_LABEL  = 'Bhuiyan Books'
export const APP_SUPPORT_EMAIL = 'support@bhuiyanworkforce.com'

// ─── Rate limiting constants (mirrors apps/api/src/routes/passports.js) ──────
// Defined here for reference and UI messaging. The server enforces these values.
export const RATE_LIMIT_MAX    = 10   // max status updates
export const RATE_LIMIT_WINDOW = 60   // per this many seconds

// ─── Passport workflow stages ──────────────────────────────────────────────────
// Used in: Dashboard, Passports, AuditLog
export const PASSPORT_WORKFLOW_STAGES = [
  { key: 'received',         label: 'Received',        color: 'bg-blue-400' },
  { key: 'interview',        label: 'Interview',        color: 'bg-yellow-400' },
  { key: 'medical',          label: 'Medical',          color: 'bg-orange-400' },
  { key: 'police_clearance', label: 'Police Clearance', color: 'bg-purple-400' },
  { key: 'bmet',             label: 'BMET',             color: 'bg-cyan-400' },
  { key: 'calling_list',     label: 'Calling List',     color: 'bg-pink-400' },
  { key: 'visa_stamping',    label: 'Visa Stamping',    color: 'bg-indigo-400' },
  { key: 'mofa',             label: 'MOFA',             color: 'bg-violet-400' },
  { key: 'traveling',        label: 'Traveling',        color: 'bg-emerald-400' },
  { key: 'returned',         label: 'Returned',         color: 'bg-slate-400' },
  { key: 'cancelled',        label: 'Cancelled',        color: 'bg-red-400' },
]

// Badge color map for passport status (bg + text pair)
// Used in: Passports list, PassportDetail, AuditLog
export const PASSPORT_STATUS_COLOR = {
  received:         'bg-blue-500/15 text-blue-400',
  interview:        'bg-yellow-500/15 text-yellow-400',
  medical:          'bg-orange-500/15 text-orange-400',
  police_clearance: 'bg-purple-500/15 text-purple-400',
  bmet:             'bg-cyan-500/15 text-cyan-400',
  calling_list:     'bg-pink-500/15 text-pink-400',
  visa_stamping:    'bg-indigo-500/15 text-indigo-400',
  mofa:             'bg-violet-500/15 text-violet-400',
  traveling:        'bg-emerald-500/15 text-emerald-400',
  returned:         'bg-slate-500/15 text-slate-400',
  cancelled:        'bg-red-500/15 text-red-400',
}

export function passportStatusColor(status) {
  return PASSPORT_STATUS_COLOR[status] ?? 'bg-slate-700 text-slate-300'
}

export function passportStatusLabel(status) {
  return PASSPORT_WORKFLOW_STAGES.find(s => s.key === status)?.label ?? status ?? 'Unknown'
}

// ─── Candidate pipeline stages ─────────────────────────────────────────────────
// Used in: Candidates, CandidateDetail, Dashboard
export const CANDIDATE_PIPELINE_STAGES = [
  { key: 'new',           label: 'New',           color: 'bg-slate-500/15 text-slate-400'     },
  { key: 'screening',     label: 'Screening',     color: 'bg-blue-500/15 text-blue-400'       },
  { key: 'interview',     label: 'Interview',     color: 'bg-yellow-500/15 text-yellow-400'   },
  { key: 'medical',       label: 'Medical',       color: 'bg-orange-500/15 text-orange-400'   },
  { key: 'documents',     label: 'Documents',     color: 'bg-purple-500/15 text-purple-400'   },
  { key: 'visa_applied',  label: 'Visa Applied',  color: 'bg-indigo-500/15 text-indigo-400'   },
  { key: 'visa_approved', label: 'Visa Approved', color: 'bg-teal-500/15 text-teal-400'       },
  { key: 'traveling',     label: 'Traveling',     color: 'bg-emerald-500/15 text-emerald-400' },
  { key: 'placed',        label: 'Placed',        color: 'bg-green-500/15 text-green-400'     },
  { key: 'cancelled',     label: 'Cancelled',     color: 'bg-red-500/15 text-red-400'         },
]

export function stageColor(status) {
  return CANDIDATE_PIPELINE_STAGES.find(s => s.key === status)?.color ?? 'bg-slate-500/15 text-slate-400'
}

export function stageLabel(status) {
  return CANDIDATE_PIPELINE_STAGES.find(s => s.key === status)?.label ?? status ?? 'New'
}

// ─── Loan status colors ────────────────────────────────────────────────────────
export const LOAN_STATUS_COLOR = {
  active:  'bg-amber-500/15 text-amber-400',
  repaid:  'bg-emerald-500/15 text-emerald-400',
  partial: 'bg-blue-500/15 text-blue-400',
}

export function loanStatusColor(status) {
  return LOAN_STATUS_COLOR[status] ?? 'bg-slate-500/15 text-slate-400'
}

// ─── Expense categories ────────────────────────────────────────────────────────
// Every category that can appear on the Expenses list (filters, badges).
export const EXPENSE_CATEGORIES = ['salary', 'commission', 'rent', 'embassy_fee', 'medical', 'travel', 'office', 'other']
// Categories you can type in by hand. Salary and commission are created
// automatically when you pay them, so they are not offered here.
export const MANUAL_EXPENSE_CATEGORIES = ['rent', 'embassy_fee', 'medical', 'travel', 'office', 'other']

// Why a cheque is being issued or received. 'link' says what it must be tied to.
export const CHEQUE_REASONS = {
  receivable: [
    { key: 'invoice', label: 'Payment of an invoice', link: 'invoice' },
  ],
  payable: [
    { key: 'salary',      label: 'Employee salary',          link: 'employee_payroll' },
    { key: 'commission',  label: 'Sub agent commission',     link: 'sub_agent' },
    { key: 'refund',      label: 'Refund to candidate',      link: 'refund' },
    { key: 'rent',        label: 'Rent',                     link: null },
    { key: 'embassy_fee', label: 'Embassy / government fee', link: null },
    { key: 'medical',     label: 'Medical',                  link: null },
    { key: 'travel',      label: 'Travel',                   link: null },
    { key: 'office',      label: 'Office cost',              link: null },
    { key: 'other',       label: 'Other',                    link: null },
  ],
}

export const EXPENSE_CAT_COLOR = {
  salary:      'bg-purple-500/15 text-purple-400',
  commission:  'bg-emerald-500/15 text-emerald-400',
  rent:        'bg-rose-500/15 text-rose-400',
  embassy_fee: 'bg-blue-500/15 text-blue-400',
  medical:     'bg-teal-500/15 text-teal-400',
  travel:      'bg-amber-500/15 text-amber-400',
  office:      'bg-indigo-500/15 text-indigo-400',
  other:       'bg-slate-500/15 text-slate-400',
}

// ─── Vendor categories ─────────────────────────────────────────────────────────
export const VENDOR_CATEGORIES = ['general', 'embassy', 'medical', 'travel', 'printing', 'bank', 'other']

// ─── Employee roles ────────────────────────────────────────────────────────────
export const EMPLOYEE_ROLES = ['manager', 'accountant', 'assistant', 'visa_officer', 'passport_officer', 'receptionist', 'driver', 'peon', 'other']

// ─── Job categories (mirrors supabase seed data) ───────────────────────────────
// Used as fallback when DB is unavailable and for display references.
export const JOB_CATEGORIES_PRESET = [
  { name: 'Construction Worker', icon: '🏗️', color: 'bg-orange-500/15 text-orange-400' },
  { name: 'Welder',              icon: '🔧', color: 'bg-yellow-500/15 text-yellow-400' },
  { name: 'Electrician',         icon: '⚡', color: 'bg-amber-500/15 text-amber-400'   },
  { name: 'Plumber',             icon: '🪠', color: 'bg-blue-500/15 text-blue-400'     },
  { name: 'Carpenter',           icon: '🪵', color: 'bg-lime-500/15 text-lime-400'     },
  { name: 'Mason / Bricklayer',  icon: '🧱', color: 'bg-stone-500/15 text-stone-400'  },
  { name: 'Painter',             icon: '🎨', color: 'bg-pink-500/15 text-pink-400'     },
  { name: 'Chef / Cook',         icon: '🍳', color: 'bg-red-500/15 text-red-400'       },
  { name: 'Driver',              icon: '🚗', color: 'bg-cyan-500/15 text-cyan-400'     },
  { name: 'Cleaner / Housekeeping', icon: '🧹', color: 'bg-teal-500/15 text-teal-400' },
  { name: 'Security Guard',      icon: '🛡️', color: 'bg-indigo-500/15 text-indigo-400'},
  { name: 'Warehouse Worker',    icon: '📦', color: 'bg-violet-500/15 text-violet-400'},
  { name: 'Factory Worker',      icon: '🏭', color: 'bg-purple-500/15 text-purple-400'},
  { name: 'HVAC Technician',     icon: '❄️', color: 'bg-sky-500/15 text-sky-400'      },
  { name: 'Mechanic',            icon: '🔩', color: 'bg-zinc-500/15 text-zinc-400'    },
  { name: 'Steel Fabricator',    icon: '⚙️', color: 'bg-slate-500/15 text-slate-400'  },
  { name: 'Scaffolder',          icon: '🪜', color: 'bg-emerald-500/15 text-emerald-400'},
  { name: 'Nurse / Caregiver',   icon: '🏥', color: 'bg-rose-500/15 text-rose-400'   },
  { name: 'IT Technician',       icon: '💻', color: 'bg-blue-500/15 text-blue-400'    },
  { name: 'General Labour',      icon: '👷', color: 'bg-gray-500/15 text-gray-400'    },
  { name: 'Other',               icon: '🧩', color: 'bg-gray-500/15 text-gray-400'    },
]

// ─── Candidate registration (values match the website form) ────────────────────
export const EXPERIENCE_OPTIONS = ['Less than 1 year', '1–2 years', '3–5 years', '6–10 years', '10+ years']

export const ANY_COUNTRY = 'Open to Any Country'
export const PREFERRED_COUNTRIES = [
  'Saudi Arabia', 'UAE', 'Qatar', 'Kuwait', 'Oman', 'Bahrain', 'Jordan',
  'Malaysia', 'Singapore', 'Maldives',
  'Poland', 'Romania', 'Serbia', 'Portugal', 'Greece', 'Hungary', 'Croatia',
  'Czech Republic', 'Lithuania', 'Latvia', 'Estonia', 'Bulgaria', 'Cyprus',
  'Slovakia', 'Bosnia and Herzegovina', 'Montenegro', 'Slovenia', 'North Macedonia', 'Italy',
  'Armenia', 'Georgia', 'Seychelles', 'Mauritius',
]

// Website trades that have no job category of their own in the app.
export const WEBSITE_ONLY_TRADES = [
  'Construction & Engineering', 'Oil & Gas', 'Chefs & Hospitality', 'Farm & Garden',
  'Retail & Supermarket Staff', 'Steel Fixing & Reinforcement', 'Landscaping & Groundskeeping',
  'Electrical Helpers & Cable Pullers', 'Laundry & Linen Services', 'Food Processing & Packing',
  'Fishery & Aquaculture', 'Other',
]

export const AVAILABILITY_OPTIONS = [
  { key: 'available',   label: 'Available',     color: 'bg-emerald-500/15 text-emerald-400' },
  { key: 'not_now',     label: 'Not right now', color: 'bg-amber-500/15 text-amber-400' },
  { key: 'unavailable', label: 'Not available', color: 'bg-red-500/15 text-red-400' },
]
