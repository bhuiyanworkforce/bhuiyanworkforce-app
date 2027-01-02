// Downloads every uploaded file (candidate documents and money receipts) as zip files.
// Large backups are split so a phone does not run out of memory.
import { zipBlob } from './zip.js'

const BUCKETS = ['documents', 'money-receipts']
const PAGE = 1000
const PART_BYTES = 150 * 1024 * 1024
const PART_FILES = 2000

async function listFiles(client, bucket, folder = '') {
  const found = []
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await client.storage.from(bucket)
      .list(folder, { limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } })
    if (error) throw error
    for (const item of data || []) {
      const path = folder ? `${folder}/${item.name}` : item.name
      if (item.id === null) found.push(...await listFiles(client, bucket, path)) // a folder
      else if (item.name !== '.emptyFolderPlaceholder') found.push(path)
    }
    if (!data || data.length < PAGE) return found
  }
}

/** save(blob, filename) is called once per part. */
export async function backupFiles(client, save, onProgress = () => {}) {
  const day = new Date().toLocaleDateString('en-CA')
  const failed = []
  const files = []
  for (const bucket of BUCKETS) {
    try {
      files.push(...(await listFiles(client, bucket)).map(path => ({ bucket, path })))
    } catch (err) {
      failed.push(`${bucket}: ${err.message || 'could not list files'}`)
    }
  }

  let part = []
  let size = 0
  let parts = 0
  let saved = 0
  const flush = async () => {
    if (!part.length) return
    save(await zipBlob(part), `bhuiyan-files-${day}-part${++parts}.zip`)
    part = []
    size = 0
  }

  for (const [i, { bucket, path }] of files.entries()) {
    onProgress(i + 1, files.length)
    const { data, error } = await client.storage.from(bucket).download(path)
    if (error || !data) { failed.push(`${bucket}/${path}: ${error?.message || 'download failed'}`); continue }
    if (part.length && (size + data.size > PART_BYTES || part.length >= PART_FILES)) await flush()
    part.push({ name: `${bucket}/${path}`, blob: data })
    size += data.size
    saved++
  }
  await flush()
  return { total: files.length, saved, parts, failed }
}
