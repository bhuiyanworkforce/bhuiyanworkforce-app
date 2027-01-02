// Minimal ZIP writer. Files are stored uncompressed: scans and photos are already compressed.
const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(bytes) {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

// fields: [size in bytes (2 or 4), value] pairs, little-endian
function header(fields) {
  const view = new DataView(new ArrayBuffer(fields.reduce((n, [size]) => n + size, 0)))
  let at = 0
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true)
    else view.setUint32(at, value, true)
    at += size
  }
  return new Uint8Array(view.buffer)
}

const UTF8 = 0x0800          // file names are UTF-8 (Bengali names stay readable)
const DATE = (1 << 5) | 1    // 1 January 1980: the format needs a date

/** files: [{ name, blob }] -> one zip Blob */
export async function zipBlob(files) {
  const parts = []
  const index = []
  let offset = 0
  for (const { name, blob } of files) {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const path = new TextEncoder().encode(name)
    const sum = crc32(bytes)
    const local = header([[4, 0x04034b50], [2, 20], [2, UTF8], [2, 0], [2, 0], [2, DATE], [4, sum], [4, bytes.length], [4, bytes.length], [2, path.length], [2, 0]])
    index.push(header([[4, 0x02014b50], [2, 20], [2, 20], [2, UTF8], [2, 0], [2, 0], [2, DATE], [4, sum], [4, bytes.length], [4, bytes.length], [2, path.length], [2, 0], [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), path)
    parts.push(local, path, blob)
    offset += local.length + path.length + bytes.length
  }
  const indexSize = index.reduce((n, p) => n + p.length, 0)
  const end = header([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, indexSize], [4, offset], [2, 0]])
  return new Blob([...parts, ...index, end], { type: 'application/zip' })
}
