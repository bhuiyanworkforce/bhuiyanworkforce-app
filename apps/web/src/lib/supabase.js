import { createClient } from '@supabase/supabase-js'

const supabaseUrl     = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  console.error(
    '[supabase] Missing environment variables.\n' +
    'Create apps/web/.env with:\n' +
    '  VITE_SUPABASE_URL=https://your-project.supabase.co\n' +
    '  VITE_SUPABASE_ANON_KEY=your-anon-key'
  )
}

// ── Fetch with timeout ─────────────────────────────────────────────────────────
// On slow mobile (Bangladesh 3G/4G), Supabase's proactive token refresh
// request on every page load hangs indefinitely — the TCP connection opens
// but data transfer stalls. This blocks INITIAL_SESSION from ever firing,
// so onAuthStateChange never gets a user → every page spins forever.
//
// Two fixes applied:
//   1. Reduced timeout from 12s → 6s so abort fires before the 8s auth
//      safety-net timeout. Previously both fired at nearly the same time,
//      creating a race where the abort error wasn't caught before the auth
//      timeout unblocked the app with user=null.
//   2. Added autoRefreshToken logic (below) to stop the proactive refresh.
// ──────────────────────────────────────────────────────────────────────────────
const FETCH_TIMEOUT_MS = 6_000
// Storage uploads (passport scans, documents, avatars) legitimately take much
// longer than a 6s API call on 3G/4G — aborting them at 6s made uploads fail.
const UPLOAD_TIMEOUT_MS = 120_000
// Saves (insert/update/delete) get longer than reads, so a slow connection does not
// cancel a save halfway. Login and token refresh keep the short limit.
const WRITE_TIMEOUT_MS = 20_000

function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController()

  const isStorage = String(url).includes('/storage/v1/')
  const method = String(options.method ?? 'GET').toUpperCase()
  const isWrite = String(url).includes('/rest/v1/') && method !== 'GET' && method !== 'HEAD'
  const timer = setTimeout(() => {
    controller.abort()
    console.warn('[supabase] Request timed out:', url)
  }, isStorage ? UPLOAD_TIMEOUT_MS : isWrite ? WRITE_TIMEOUT_MS : FETCH_TIMEOUT_MS)

  const existingSignal = options.signal
  if (existingSignal) {
    if (existingSignal.aborted) controller.abort()
    else existingSignal.addEventListener('abort', () => controller.abort(), { once: true })
  }

  return fetch(url, { ...options, signal: controller.signal })
    .finally(() => clearTimeout(timer))
}

// ── Supabase client ────────────────────────────────────────────────────────────
// On slow mobile (Bangladesh 3G/4G), Supabase JS v2 proactively refreshes the
// access token on every page load even when the token is still valid. This
// refresh request can hang indefinitely, blocking INITIAL_SESSION from firing
// and causing an infinite spinner.
//
// Fix: keep autoRefreshToken: true (so tokens rotate normally during a session)
// but rely on the 6s fetchWithTimeout above to abort any stalled refresh quickly.
// When the refresh times out, INITIAL_SESSION fires with the existing stored
// token (still valid) instead of waiting for a refreshed one — no spinner.
// ──────────────────────────────────────────────────────────────────────────────
export const supabase = createClient(
  supabaseUrl    ?? 'http://localhost',
  supabaseAnonKey ?? 'missing-key',
  {
    auth: {
      autoRefreshToken:   true,
      persistSession:     true,
      detectSessionInUrl: true,
    },
    global: {
      fetch: fetchWithTimeout,
    },
  }
)
