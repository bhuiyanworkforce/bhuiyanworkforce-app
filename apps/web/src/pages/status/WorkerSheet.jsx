import PropTypes from 'prop-types'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import CompanyHeader from '../../components/CompanyHeader'
import { feeTotal } from '../../lib/termsPdf'
import { SHEET_ROWS, EXTRA_ROWS, NOT_STATED } from '../../lib/sheetRows'

// Worker-facing, in Bengali. Opened by the QR code on the cost and contract sheet.
const latin = s => s.replace(/[০-৯]/g, d => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
const day = v => new Date(v).toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' })
const bdt = v => `৳${(Number(v) || 0).toLocaleString('en-IN')}`
const MESSAGES = {
  wrong: 'নম্বর মেলেনি। আবার চেষ্টা করুন।',
  locked: 'অনেকবার ভুল হয়েছে। অফিসে যোগাযোগ করুন।',
  invalid: 'এই কোডটি আর চালু নেই। অফিসে যোগাযোগ করুন।',
  failed: 'এখন দেখা যাচ্ছে না। কিছুক্ষণ পরে চেষ্টা করুন।',
}

function Sheet({ sheet }) {
  const d = sheet.details
  const rows = list => list.map(([label, get]) => (
    <div key={label} className="flex justify-between gap-3 border-b border-slate-800 py-1.5 text-sm">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-slate-100 text-right break-words min-w-0">{get(d) || NOT_STATED}</dd>
    </div>
  ))
  return (
    <div className="flex flex-col gap-2">
      <p className={`text-xs ${sheet.signed_at ? 'text-emerald-400' : 'text-amber-400'}`}>
        তৈরি: {day(sheet.created_at)} · {sheet.signed_at ? `স্বাক্ষর হয়েছে ${day(sheet.signed_at)}` : 'এখনো স্বাক্ষর হয়নি'}
      </p>
      <dl>{rows(SHEET_ROWS)}</dl>
      <h2 className="text-slate-200 text-sm font-bold mt-2">কর্মী যে টাকা দেবেন</h2>
      <ul>
        {(d.fees || []).map((f, i) => (
          <li key={i} className="flex justify-between gap-3 border-b border-slate-800 py-1.5 text-sm text-slate-100">
            <span className="min-w-0 break-words">{f.label}{f.to ? <span className="text-slate-500"> · {f.to}</span> : null}</span>
            <span className="whitespace-nowrap">{bdt(f.amount)}</span>
          </li>
        ))}
      </ul>
      <p className="flex justify-between text-slate-100 font-bold text-sm"><span>সর্বমোট</span><span>{bdt(feeTotal(d.fees))}</span></p>
      <dl>{rows(EXTRA_ROWS)}</dl>
    </div>
  )
}

Sheet.propTypes = { sheet: PropTypes.shape({ details: PropTypes.object, created_at: PropTypes.string, signed_at: PropTypes.string }).isRequired }

export default function WorkerSheet() {
  const { token } = useParams()
  const [digits, setDigits] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)

  async function check(e) {
    e.preventDefault()
    setBusy(true)
    const { data, error } = await supabase.rpc('candidate_sheet', { p_token: token, p_last4: digits })
    setBusy(false)
    if (error) setResult({ state: error.code === '22P02' ? 'invalid' : 'failed' })
    else setResult(data || { state: 'failed' })
  }

  return (
    <main lang="bn" className="min-h-screen bg-[#050D1A] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col gap-3">
        <CompanyHeader subtitle="চাকরির শর্ত ও খরচের হিসাব" />
        {result?.state !== 'ok' ? (
          <form onSubmit={check} className="flex flex-col gap-3">
            <label className="text-slate-300 text-sm flex flex-col gap-2">আপনার মোবাইল নম্বরের শেষ ৪টি সংখ্যা লিখুন
              <input inputMode="numeric" autoComplete="off" maxLength={4} value={digits}
                onChange={e => setDigits(latin(e.target.value).replace(/\D/g, ''))}
                className="bg-slate-800 border border-slate-700 rounded-xl px-3 py-3 text-center text-xl tracking-[0.5em] text-slate-100" />
            </label>
            <button type="submit" disabled={busy || digits.length !== 4} className="bg-indigo-600 disabled:opacity-50 text-white font-semibold rounded-xl py-3">দেখুন</button>
            {result && <p role="alert" className="text-amber-400 text-sm">{MESSAGES[result.state] || MESSAGES.failed}</p>}
          </form>
        ) : (
          <>
            <p className="text-slate-300 text-sm">{result.name}</p>
            <h2 className="text-slate-200 text-sm font-bold">সর্বশেষ সংস্করণ</h2>
            {result.signed && <p className="text-amber-400 text-sm">এই নতুন সংস্করণে আপনি এখনো স্বাক্ষর করেননি। আপনার স্বাক্ষর করা কাগজটি নিচে আছে।</p>}
            <Sheet sheet={result.latest} />
            {result.signed && (
              <>
                <h2 className="text-slate-200 text-sm font-bold mt-4">আপনার স্বাক্ষর করা সংস্করণ</h2>
                <Sheet sheet={result.signed} />
              </>
            )}
          </>
        )}
      </div>
    </main>
  )
}
