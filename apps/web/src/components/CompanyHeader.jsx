import PropTypes from 'prop-types'
import { INVOICE_COMPANY } from '../lib/invoicePdf'

/** Logo and company name at the top of the public pages opened from a QR code. */
export default function CompanyHeader({ subtitle }) {
  return (
    <header className="flex flex-col items-center text-center gap-2">
      <img src="/icon-192.png" alt="" className="w-20 h-20 rounded-full bg-white border-2 border-amber-500/70" />
      <h1 className="text-slate-100 font-extrabold text-xl">{INVOICE_COMPANY.name}</h1>
      {subtitle && <p className="text-slate-500 text-xs">{subtitle}</p>}
    </header>
  )
}

CompanyHeader.propTypes = { subtitle: PropTypes.string }
