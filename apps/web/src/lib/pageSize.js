import { useState } from 'react'

export const PAGE_SIZES = [10, 25, 50, 100]
const KEY = 'page_size'

export function readPageSize() {
  try {
    const n = Number(window.localStorage.getItem(KEY))
    return PAGE_SIZES.includes(n) ? n : PAGE_SIZES[0]
  } catch { return PAGE_SIZES[0] }
}

// The chosen size is shared by every list and remembered on this device.
export function usePageSize() {
  const [size, setSize] = useState(readPageSize)
  const change = n => {
    setSize(n)
    try { window.localStorage.setItem(KEY, String(n)) } catch { /* private mode */ }
  }
  return [size, change]
}
