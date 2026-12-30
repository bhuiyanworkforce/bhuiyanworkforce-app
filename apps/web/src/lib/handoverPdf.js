// Signed receipt for a passport changing hands. English and Bengali, A4.
import { INVOICE_COMPANY, esc, loadLogoDataUrl, bodyToPdfBlob, downloadPdfBlob } from './invoicePdf.js'

const NAVY = '#0B2A5B'
const GOLD = '#C9A24A'

const PLACES = {
  Office: 'অফিস', Embassy: 'দূতাবাস', 'Sub Agent': 'সাব এজেন্ট', Candidate: 'প্রার্থী', Other: 'অন্যান্য',
}
const place = p => (PLACES[p] ? `${p} / ${PLACES[p]}` : p || '—')

function when(d) {
  const dt = new Date(d)
  if (Number.isNaN(dt.getTime())) return '—'
  return dt.toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function buildHandoverBody({ handover: h, passportNo, holderName, logo }) {
  const C = INVOICE_COMPANY
  const rows = [
    ['Passport No.', 'পাসপোর্ট নম্বর', passportNo],
    ['Passport holder', 'পাসপোর্টধারীর নাম', holderName],
    ['From', 'যেখান থেকে', place(h.from_holder)],
    ['To', 'যেখানে', place(h.to_holder)],
    ['Given by', 'হস্তান্তরকারী', h.given_by],
    ['Received by', 'গ্রহণকারী', h.received_by],
    ['Receiver phone', 'গ্রহণকারীর ফোন', h.receiver_phone],
    ['Date and time', 'তারিখ ও সময়', when(h.handed_at)],
    ['Note', 'মন্তব্য', h.note],
  ].map(([en, bn, v]) => `<tr><td class="k">${en}<br/>${bn}</td><td class="v">${esc(v || '—')}</td></tr>`).join('')

  const sign = (en, bn, name) =>
    `<div class="box"><div class="nm">${esc(name || '')}</div><div class="line">${en}: signature / thumb impression<br/>${bn}: স্বাক্ষর / টিপসই</div></div>`

  return `
<style>
  .inv, .inv * { box-sizing: border-box; margin: 0; padding: 0; }
  .inv { width: 794px; min-height: 1123px; background: #fff; color: #1F2937; display: flex; flex-direction: column; overflow: hidden;
         font-family: 'Helvetica Neue', Arial, 'Noto Sans Bengali', 'Segoe UI', sans-serif; font-size: 13px; line-height: 1.45; }
  .inv .band { background: ${NAVY}; color: #fff; padding: 26px 44px; display: flex; align-items: center; justify-content: space-between; border-bottom: 4px solid ${GOLD}; }
  .inv .brand { display: flex; align-items: center; gap: 14px; }
  .inv .logo { width: 58px; height: 58px; border-radius: 50%; background: #fff; display: block; }
  .inv .co { font-size: 21px; font-weight: 800; }
  .inv .title { text-align: right; font-size: 17px; font-weight: 800; }
  .inv .no { color: ${GOLD}; font-size: 13px; margin-top: 4px; }
  .inv .body { padding: 30px 44px; flex: 1; }
  .inv table { width: 100%; border-collapse: collapse; }
  .inv td { padding: 9px 4px; border-bottom: 1px solid #E5E7EB; vertical-align: top; }
  .inv td.k { width: 200px; color: #6B7280; font-size: 12px; }
  .inv td.v { font-weight: 700; font-size: 14px; }
  .inv .owner { margin-top: 26px; border: 1px solid ${GOLD}; border-radius: 8px; padding: 14px 16px; }
  .inv .sign { display: flex; gap: 60px; margin-top: 100px; }
  .inv .box { flex: 1; text-align: center; }
  .inv .nm { font-weight: 800; color: ${NAVY}; margin-bottom: 4px; }
  .inv .line { border-top: 1.5px solid #9CA3AF; padding-top: 6px; font-size: 11px; color: #6B7280; }
  .inv .footer { background: #F3F4F6; padding: 14px 44px; text-align: center; font-size: 11px; color: #6B7280; }
</style>
<div class="inv">
  <div class="band">
    <div class="brand">${logo ? `<img class="logo" src="${logo}" alt=""/>` : ''}<div class="co">${esc(C.name)}</div></div>
    <div class="title">PASSPORT HANDOVER RECEIPT<br/>পাসপোর্ট হস্তান্তর রসিদ<div class="no">${esc(h.receipt_no || '')}</div></div>
  </div>
  <div class="body">
    <table><tbody>${rows}</tbody></table>
    <div class="owner">The passport belongs to its holder, who may ask for it back at any time.<br/>পাসপোর্টটি পাসপোর্টধারীর নিজস্ব। তিনি যেকোনো সময় এটি ফেরত চাইতে পারেন।</div>
    <div class="sign">${sign('Given by', 'হস্তান্তরকারী', h.given_by)}${sign('Received by', 'গ্রহণকারী', h.received_by)}</div>
  </div>
  <div class="footer">${esc(C.name)} • ${esc(C.website)}</div>
</div>`
}

export async function downloadHandoverPdf(data) {
  const logo = await loadLogoDataUrl()
  const blob = await bodyToPdfBlob(buildHandoverBody({ ...data, logo }))
  downloadPdfBlob(blob, `${String(data.handover.receipt_no || 'handover').replace(/[^\w.-]+/g, '_')}.pdf`)
}
