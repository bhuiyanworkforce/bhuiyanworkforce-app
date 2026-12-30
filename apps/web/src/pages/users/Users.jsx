import Paged from '../../components/Paged'
import { useEffect, useState, useCallback } from 'react'
import { supabase } from '../../lib/supabase'
import { Plus, X, AlertCircle, RefreshCw, Shield, Mail, Users, Trash2 } from 'lucide-react'
import { ListSkeleton } from '../../components/Skeleton'
import { useAuth } from '../../hooks/useAuth'

const APP_ROLES = ['manager', 'agent', 'assistant']

// Hierarchy (mirrors the API, which enforces it): owner > manager > others.
// Owners manage everyone except owners. Managers only manage accounts below
// manager level and cannot assign the manager role.
function rolesAssignableBy(callerRole) {
  return callerRole === 'owner' ? APP_ROLES : APP_ROLES.filter(r => r !== 'manager')
}
function canManageUser(callerRole, targetRole) {
  if (targetRole === 'owner') return false
  return callerRole === 'owner' || targetRole !== 'manager'
}

// The stored role value is still literally 'agent' (sub-agent portal login) —
// only the label shown to people has changed, now that "Agent" means the
// international-intermediary business entity elsewhere in the app.
const ROLE_LABELS = {
  owner:     'Owner',
  manager:   'Manager',
  agent:     'Sub Agent',
  assistant: 'Assistant',
}

const ROLE_STYLES = {
  owner:     'bg-violet-500/15 text-violet-400',
  manager:   'bg-indigo-500/15 text-indigo-400',
  agent:     'bg-emerald-500/15 text-emerald-400',
  assistant: 'bg-amber-500/15 text-amber-400',
}

const API_BASE = import.meta.env.VITE_API_URL ?? 'https://api.bhuiyanworkforce.com'

const REASON_TEXT = {
  no_token:              'You are not signed in. Log out and log in again.',
  token_rejected:        'Your login has expired. Log out and log in again.',
  server_config_missing: 'The server is missing its Supabase keys (SUPABASE_URL, SUPABASE_ANON_KEY or SUPABASE_SERVICE_KEY on the Cloudflare Worker).',
  profile_lookup_failed: 'The server could not read your profile. Check SUPABASE_SERVICE_KEY on the Cloudflare Worker.',
}

async function callApi(path, options, token) {
  const res = await fetch(`${API_BASE}/api/v1${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...(options.headers ?? {}),
    },
  })
  const json = await res.json().catch(() => ({}))
  return { res, json }
}

async function apiFetch(path, options = {}) {
  const { data: { session } } = await supabase.auth.getSession()
  let token = session?.access_token
  if (!token) throw new Error('Not authenticated')

  let { res, json } = await callApi(path, options, token)

  // An expired access token is the usual cause of a 401 here (the refresh can
  // time out on a slow connection). Refresh once and try again.
  if (res.status === 401) {
    const { data: refreshed } = await supabase.auth.refreshSession()
    const fresh = refreshed?.session?.access_token
    if (fresh && fresh !== token) {
      token = fresh
      ;({ res, json } = await callApi(path, options, token))
    }
  }

  if (!res.ok) {
    const why = REASON_TEXT[json.reason]
    throw new Error(why ?? json.error ?? `Request failed (${res.status})`)
  }
  return json
}

// ── Create User Modal ─────────────────────────────────────────────────────────
function CreateUserModal({ onClose, onSaved, callerRole }) {
  const assignable = rolesAssignableBy(callerRole)
  const [form, setForm]     = useState({ email: '', password: '', full_name: '', role: assignable[0] })
  const [saving, setSaving] = useState(false)
  const [error, setError]   = useState('')
  const set = (k, v) => setForm(p => ({ ...p, [k]: v }))

  async function handleCreate() {
    if (!form.email.trim())    { setError('Email is required'); return }
    if (!form.password.trim()) { setError('Password is required'); return }
    if (form.password.length < 6) { setError('Password must be at least 6 characters'); return }
    setSaving(true)
    setError('')
    try {
      await apiFetch('/users', {
        method: 'POST',
        body: JSON.stringify({
          email:     form.email.trim(),
          password:  form.password,
          role:      form.role,
          full_name: form.full_name.trim() || null,
        }),
      })
      onSaved()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center">
      <div className="bg-[#0D1626] border border-slate-800 rounded-t-2xl w-full max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 sticky top-0 bg-[#0D1626]">
          <h2 className="text-slate-100 font-bold text-lg">Add User</h2>
          <button type="button" onClick={onClose}><X size={20} className="text-slate-400"/></button>
        </div>
        <div className="p-5 pb-24 flex flex-col gap-4">
          {error && (
            <div className="flex items-center gap-2 text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">
              <AlertCircle size={15} className="flex-none" />
              {error}
            </div>
          )}

          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Email *</span>
            <input
              type="email"
              value={form.email}
              onChange={e => set('email', e.target.value)}
              placeholder="user@example.com"
              className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Password *</span>
            <input
              type="password"
              value={form.password}
              onChange={e => set('password', e.target.value)}
              placeholder="Min. 6 characters"
              className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500"
            />
            <span className="text-xs text-slate-600">The user can change this after logging in.</span>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Full Name</span>
            <input
              type="text"
              value={form.full_name}
              onChange={e => set('full_name', e.target.value)}
              placeholder="Optional"
              className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Role *</span>
            <select
              value={form.role}
              onChange={e => set('role', e.target.value)}
              className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
            >
              {assignable.map(r => (
                <option key={r} value={r}>{ROLE_LABELS[r] || r}</option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={handleCreate}
            disabled={saving}
            className="w-full bg-gradient-to-r from-indigo-500 to-violet-600 text-white py-3 rounded-xl font-bold text-sm mt-1 disabled:opacity-50"
          >
            {saving ? 'Creating…' : 'Create User'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Change Role Modal ─────────────────────────────────────────────────────────
function ChangeRoleModal({ user, onClose, onSaved, callerRole }) {
  const assignable = rolesAssignableBy(callerRole)
  const [role, setRole]     = useState(user.role || assignable[0])
  const [saving, setSaving] = useState(false)
  const [error, setError]   = useState('')

  async function handleSave() {
    if (role === user.role) { onClose(); return }
    setSaving(true)
    setError('')
    try {
      await apiFetch(`/users/${user.id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      })
      onSaved()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center">
      <div className="bg-[#0D1626] border border-slate-800 rounded-t-2xl w-full">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <h2 className="text-slate-100 font-bold text-lg">Change Role</h2>
          <button type="button" onClick={onClose}><X size={20} className="text-slate-400"/></button>
        </div>
        <div className="p-5 pb-10 flex flex-col gap-4">
          <p className="text-sm text-slate-400">{user.email}</p>
          {error && (
            <div className="flex items-center gap-2 text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">
              <AlertCircle size={15} className="flex-none" />
              {error}
            </div>
          )}
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500 font-semibold">Role</span>
            <select
              value={role}
              onChange={e => setRole(e.target.value)}
              className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
            >
              {assignable.map(r => (
                <option key={r} value={r}>{ROLE_LABELS[r] || r}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="w-full bg-gradient-to-r from-indigo-500 to-violet-600 text-white py-3 rounded-xl font-bold text-sm disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save Role'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Delete Confirm Modal ──────────────────────────────────────────────────────
function DeleteConfirmModal({ user, onClose, onDeleted }) {
  const [deleting, setDeleting] = useState(false)
  const [error, setError]       = useState('')

  async function handleDelete() {
    setDeleting(true)
    setError('')
    try {
      await apiFetch(`/users/${user.id}`, { method: 'DELETE' })
      onDeleted()
    } catch (err) {
      setError(err.message)
      setDeleting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center">
      <div className="bg-[#0D1626] border border-slate-800 rounded-t-2xl w-full">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <h2 className="text-slate-100 font-bold text-lg">Delete User</h2>
          <button type="button" onClick={onClose}><X size={20} className="text-slate-400"/></button>
        </div>
        <div className="p-5 pb-10 flex flex-col gap-4">
          <p className="text-sm text-slate-300">
            Are you sure you want to delete <span className="text-white font-semibold">{user.full_name || user.email}</span>? This cannot be undone.
          </p>
          {error && (
            <div className="flex items-center gap-2 text-red-400 text-sm bg-red-500/10 px-4 py-2 rounded-xl">
              <AlertCircle size={15} className="flex-none" />
              {error}
            </div>
          )}
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 bg-slate-800 text-slate-300 py-3 rounded-xl font-bold text-sm"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              className="flex-1 bg-red-500/20 text-red-400 border border-red-500/30 py-3 rounded-xl font-bold text-sm disabled:opacity-50"
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────
function UsersPageView() {
  const { profile } = useAuth()
  const callerRole = profile?.role
  const [users, setUsers]             = useState([])
  const [loading, setLoading]         = useState(true)
  const [error, setError]             = useState('')
  const [showCreate, setShowCreate]   = useState(false)
  const [editUser, setEditUser]       = useState(null)
  const [deleteUser, setDeleteUser]   = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const { users: data } = await apiFetch('/users')
      setUsers(data ?? [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  function handleSaved() {
    setShowCreate(false)
    setEditUser(null)
    load()
  }

  function handleDeleted() {
    setDeleteUser(null)
    load()
  }

  return (
    <div className="min-h-screen bg-[#08050F] pb-24">
      {/* Header */}
      <div className="sticky top-0 z-10 bg-[#08050F]/90 backdrop-blur border-b border-slate-800 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Shield size={18} className="text-indigo-400" />
          <h1 className="text-slate-100 font-bold text-base">Users</h1>
          {!loading && (
            <span className="text-xs text-slate-500 bg-slate-800 px-2 py-0.5 rounded-full">
              {users.length}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors disabled:opacity-40"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="flex items-center gap-1.5 bg-gradient-to-r from-indigo-500 to-violet-600 text-white px-3 py-2 rounded-xl font-bold text-sm"
          >
            <Plus size={15} />
            Add User
          </button>
        </div>
      </div>

      <div className="px-4 pt-4">
        {error && (
          <div className="flex items-center gap-2 text-red-400 text-sm bg-red-500/10 px-4 py-3 rounded-xl mb-4">
            <AlertCircle size={15} className="flex-none" />
            {error}
          </div>
        )}

        {loading ? (
          <ListSkeleton />
        ) : users.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3 text-slate-600">
            <Users size={40} />
            <p className="text-sm">No users found</p>
          </div>
        ) : (
          <Paged items={users}>{pageRows => (
<div className="flex flex-col gap-2">
            {pageRows.map(user => (
              <div
                key={user.id}
                className="w-full bg-slate-900 border border-slate-800 rounded-2xl px-4 py-3.5 flex items-center justify-between"
              >
                {/* Left: avatar + info — tappable to change role */}
                <button
                  type="button"
                  onClick={() => canManageUser(callerRole, user.role) && setEditUser(user)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left"
                >
                  <div className="w-9 h-9 rounded-full bg-indigo-500/20 flex items-center justify-center flex-none">
                    <span className="text-indigo-400 font-bold text-sm uppercase">
                      {(user.full_name || user.email || '?')[0]}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-slate-100 text-sm font-semibold truncate">
                      {user.full_name || '—'}
                    </p>
                    <p className="text-slate-500 text-xs truncate flex items-center gap-1">
                      <Mail size={10} />
                      {user.email}
                    </p>
                  </div>
                </button>

                {/* Right: role badge + delete */}
                <div className="flex items-center gap-2 flex-none ml-2">
                  <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${ROLE_STYLES[user.role] || 'bg-slate-700 text-slate-300'}`}>
                    {ROLE_LABELS[user.role] || user.role || 'No role'}
                  </span>
                  {canManageUser(callerRole, user.role) && (
                    <button
                      type="button"
                      onClick={() => setDeleteUser(user)}
                      className="p-1.5 rounded-lg text-slate-600 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                      aria-label="Delete user"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
)}</Paged>
        )}
      </div>

      {showCreate && (
        <CreateUserModal onClose={() => setShowCreate(false)} onSaved={handleSaved} callerRole={callerRole} />
      )}
      {editUser && (
        <ChangeRoleModal user={editUser} onClose={() => setEditUser(null)} onSaved={handleSaved} callerRole={callerRole} />
      )}
      {deleteUser && (
        <DeleteConfirmModal user={deleteUser} onClose={() => setDeleteUser(null)} onDeleted={handleDeleted} />
      )}
    </div>
  )
}

export default function UsersPage() {
  const { profile } = useAuth()
  if (!profile) return null
  if (profile.role !== 'owner') return <p className="text-slate-500 py-12 text-center">Owner only.</p>
  return <UsersPageView />
}
