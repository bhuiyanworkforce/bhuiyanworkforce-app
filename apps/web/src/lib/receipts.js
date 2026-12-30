import { supabase } from './supabase'

const BUCKET = 'money-receipts'

// Phone photos are often too large for the bucket, so shrink them first
async function shrink(file) {
  if (!file.type.startsWith('image/')) return file
  try {
    const img = await createImageBitmap(file)
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.width * scale)
    canvas.height = Math.round(img.height * scale)
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.8))
    return blob || file
  } catch {
    return file
  }
}

// Returns { path, error }. path is null when no file was chosen.
export async function uploadReceipt(file) {
  if (!file) return { path: null, error: null }
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) return { path: null, error: 'Your session has expired. Log in again.' }
  const body = await shrink(file)
  const type = body.type || file.type
  const ext = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/webp': 'webp' }[type] || 'jpg'
  const path = `${session.user.id}/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: type })
  return error ? { path: null, error: 'Receipt upload failed: ' + error.message } : { path, error: null }
}

export async function receiptUrl(path) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 300)
  return { url: data?.signedUrl || null, error: error?.message || null }
}
