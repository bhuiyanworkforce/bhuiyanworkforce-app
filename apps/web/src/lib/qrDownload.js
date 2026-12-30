// Saves a QR code as a PNG card with the logo and company name, ready to print or send.
import { qrDataUrl } from './qr.js'
import { loadLogoDataUrl, downloadPdfBlob, INVOICE_COMPANY } from './invoicePdf.js'

const loadImage = src => new Promise((resolve, reject) => {
  const img = new Image()
  img.onload = () => resolve(img)
  img.onerror = () => reject(new Error('Could not draw the QR code'))
  img.src = src
})

export async function downloadQrCard({ url, caption, filename }) {
  const [qr, logoUrl] = await Promise.all([loadImage(qrDataUrl(url)), loadLogoDataUrl()])
  const canvas = document.createElement('canvas')
  canvas.width = 800
  canvas.height = 1040
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.textAlign = 'center'
  if (logoUrl) ctx.drawImage(await loadImage(logoUrl), 310, 36, 180, 180)
  ctx.fillStyle = '#0B2A5B'
  ctx.font = 'bold 46px Arial, sans-serif'
  ctx.fillText(INVOICE_COMPANY.name, 400, 282, 740)
  ctx.imageSmoothingEnabled = false // keep the QR squares sharp
  ctx.drawImage(qr, 100, 320, 600, 600)
  ctx.fillStyle = '#374151'
  ctx.font = '32px Arial, "Noto Sans Bengali", sans-serif'
  ctx.fillText(caption || '', 400, 975, 740)
  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob(b => b ? resolve(b) : reject(new Error('Could not save the picture')), 'image/png'))
  downloadPdfBlob(blob, filename)
}
