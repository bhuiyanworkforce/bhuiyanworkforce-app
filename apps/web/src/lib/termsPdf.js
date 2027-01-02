// Bengali cost and contract sheet, signed by the worker before paying. A4.
import { bodyToPdfBlob, downloadPdfBlob, loadLogoDataUrl, esc, INVOICE_COMPANY } from './invoicePdf.js'
import { qrDataUrl } from './qr.js'
import { SHEET_ROWS, EXTRA_ROWS, NOT_STATED } from './sheetRows.js'

const bdt = v => `৳${(Number(v) || 0).toLocaleString('en-IN')}`
export const feeTotal = fees => (fees || []).reduce((s, f) => s + (Number(f.amount) || 0), 0)

export async function downloadTermsSheet({ candidate, passportNo, sheet, sheetUrl }) {
  const d = sheet.details
  const logo = await loadLogoDataUrl()
  const row = (k, v) => `<tr><td class="k">${k}</td><td>${esc(v || NOT_STATED)}</td></tr>`
  const rows = list => list.map(([label, get]) => row(label, get(d))).join('')
  const fees = d.fees.map(f => `<tr><td>${esc(f.label)}</td><td>${esc(f.to)}</td><td class="r">${bdt(f.amount)}</td></tr>`).join('')
  const html = `
<style>
  .inv, .inv * { box-sizing: border-box; margin: 0; padding: 0; }
  .inv { width: 794px; background: #fff; color: #111827; padding: 34px 44px; font-family: 'Noto Sans Bengali', 'Hind Siliguri', Arial, sans-serif; font-size: 12.5px; line-height: 1.45; position: relative; }
  .inv .qr { position: absolute; top: 34px; right: 44px; width: 112px; text-align: center; font-size: 10px; color: #4B5563; }
  .inv .qr img { display: block; width: 112px; height: 112px; }
  .inv .head { text-align: center; border-bottom: 3px solid #C9A24A; padding-bottom: 10px; }
  .inv .head img { display: block; width: 92px; height: 92px; margin: 0 auto 6px; }
  .inv .co { font-size: 30px; font-weight: 800; color: #0B2A5B; }
  .inv .web { font-size: 11.5px; color: #6B7280; }
  .inv h1 { font-size: 18px; color: #0B2A5B; margin-top: 8px; }
  .inv h2 { font-size: 13.5px; color: #0B2A5B; margin: 11px 0 4px; }
  .inv table { width: 100%; border-collapse: collapse; }
  .inv td, .inv th { border: 1px solid #D1D5DB; padding: 2px 8px; vertical-align: top; text-align: left; }
  .inv th { background: #EEF2F8; }
  .inv .k { width: 210px; color: #4B5563; }
  .inv .r { text-align: right; white-space: nowrap; }
  .inv .total td { font-weight: 800; }
  .inv .say { margin-top: 14px; padding: 10px 12px; border: 1.5px solid #0B2A5B; border-radius: 6px; }
  .inv .sign { display: flex; gap: 30px; margin-top: 46px; }
  .inv .sign div { flex: 1; border-top: 1.5px solid #6B7280; padding-top: 5px; text-align: center; font-size: 11.5px; }
</style>
<div class="inv">
  ${sheetUrl ? `<div class="qr"><img src="${qrDataUrl(sheetUrl)}" alt=""/>সর্বশেষ সংস্করণ দেখতে স্ক্যান করুন</div>` : ''}
  <div class="head">${logo ? `<img src="${logo}" alt=""/>` : ''}
    <div class="co">${esc(INVOICE_COMPANY.name)}</div><div class="web">${esc(INVOICE_COMPANY.website)}</div>
    <h1>চাকরির শর্ত ও খরচের হিসাব</h1></div>

  <h2>কর্মী</h2>
  <table><tbody>${row('নাম', candidate.full_name)}${row('মোবাইল', candidate.phone)}${row('পাসপোর্ট নম্বর', passportNo)}</tbody></table>

  <h2>চাকরি</h2>
  <table><tbody>
    ${rows(SHEET_ROWS)}
  </tbody></table>

  <h2>কর্মী যে টাকা দেবেন</h2>
  <table><thead><tr><th>কিসের জন্য</th><th>কাকে দেবেন</th><th class="r">টাকা</th></tr></thead>
    <tbody>${fees}<tr class="total"><td colspan="2">সর্বমোট</td><td class="r">${bdt(feeTotal(d.fees))}</td></tr></tbody></table>
  <table style="margin-top:8px"><tbody>${rows(EXTRA_ROWS)}</tbody></table>

  <div class="say">উপরের সব শর্ত ও খরচ আমাকে বাংলায় পড়ে বুঝিয়ে দেওয়া হয়েছে। আমি রসিদ ছাড়া কোনো টাকা দেব না। এই তালিকার বাইরে কেউ টাকা চাইলে অফিসে জানাব। আমি এই কাগজের একটি কপি পেয়েছি।</div>
  <div class="sign"><div>কর্মীর স্বাক্ষর ও তারিখ</div><div>প্রতিষ্ঠানের পক্ষে</div><div>সাক্ষী</div></div>
</div>`
  const name = String(candidate.full_name || 'worker').replace(/[^\p{L}\p{M}\p{N}]+/gu, '_')
  downloadPdfBlob(await bodyToPdfBlob(html), `cost-sheet-${name}.pdf`)
}
