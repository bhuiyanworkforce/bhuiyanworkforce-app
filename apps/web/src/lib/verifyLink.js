/** Public check page for an invoice. Anyone with the link sees number, date, amounts and status only. */
export function verifyUrl(token) {
  return `${window.location.origin}/verify/${token}`
}
