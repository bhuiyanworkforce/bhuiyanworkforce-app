import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { INVOICE_COMPANY } from '../../lib/invoicePdf'

// Worker-facing, in Bengali.
const PERMIT = 'কাজের অনুমতি (ওয়ার্ক পারমিট) প্রক্রিয়া'
const STEPS = {
  documents: 'কাগজপত্র তৈরি হচ্ছে', medical: 'মেডিকেল পরীক্ষা', police: 'পুলিশ ক্লিয়ারেন্স', skill_test: 'দক্ষতা পরীক্ষা',
  work_permit: PERMIT, employer_permit: PERMIT, employer_visa: PERMIT, vacancy: PERMIT, gop: PERMIT, permits: PERMIT,
  permit_issued: 'ওয়ার্ক পারমিট পাওয়া গেছে', entry_permit: 'ভিসা পাওয়া গেছে', passport_submitted: 'ভিসার আবেদন জমা হয়েছে',
  online_visa: 'অনলাইনে ভিসার আবেদন', stamping: 'দূতাবাসে ভিসার কাজ', qvc: 'ভিসা সেন্টারে আঙুলের ছাপ', attestation: 'দূতাবাসে কাগজ সত্যায়ন',
  visa_issued: 'ভিসা পাওয়া গেছে', bmet: 'বিএমইটি ছাড়পত্র', departed: 'বিদেশে যাত্রা করেছেন', arrived: 'বিদেশে পৌঁছেছেন',
}
const latin = s => s.replace(/[০-৯]/g, d => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
const MESSAGES = {
  wrong: 'নম্বর মেলেনি। আবার চেষ্টা করুন।',
  locked: 'অনেকবার ভুল হয়েছে। অফিসে যোগাযোগ করুন।',
  invalid: 'এই কোডটি আর চালু নেই। অফিসে যোগাযোগ করুন।',
  failed: 'এখন দেখা যাচ্ছে না। কিছুক্ষণ পরে চেষ্টা করুন।',
}

export default function WorkerStatus() {
  const { token } = useParams()
  const [digits, setDigits] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)

  async function check(e) {
    e.preventDefault()
    setBusy(true)
    const { data, error } = await supabase.rpc('candidate_status', { p_token: token, p_last4: digits })
    setBusy(false)
    if (error) setResult({ state: error.code === '22P02' ? 'invalid' : 'failed' })
    else setResult(data)
  }

  const stopped = ['rejected', 'cancelled'].includes(result?.visa_status)
  let stage = 'আবেদন গ্রহণ করা হয়েছে'
  if (stopped) stage = 'অফিসে যোগাযোগ করুন'
  else if (result?.step) stage = STEPS[result.step] || 'কাজ চলছে'

  return (
    <main lang="bn" className="min-h-screen bg-[#050D1A] flex items-center justify-center p-5">
      <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col gap-3">
        <h1 className="text-slate-100 font-extrabold text-lg">{INVOICE_COMPANY.name}</h1>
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
            <p className="text-slate-300 text-sm">{result.name}{result.country ? ` · ${result.country}` : ''}</p>
            <div className="bg-indigo-500/15 rounded-xl p-4">
              <p className="text-slate-400 text-xs">বর্তমান অবস্থা</p>
              <p className="text-slate-100 text-lg font-bold">{stage}</p>
              {result.updated_at && <p className="text-slate-500 text-xs mt-1">শেষ পরিবর্তন: {new Date(result.updated_at).toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' })}</p>}
            </div>
          </>
        )}
      </div>
    </main>
  )
}
