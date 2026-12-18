import { useCallback, useEffect, useState } from 'react'
import type { Result } from './hooks'

export type User = { id: number; email: string; display_name: string; is_admin: boolean; is_demo: boolean; created_at: string }
/** `unavailable` means the API could not be reached, so accounts can't be used right now. */
export type AuthStatus = 'loading' | 'signed-in' | 'signed-out' | 'unavailable'
export type Auth = ReturnType<typeof useAuth>

/** Up to two initials from a display name or the local part of an email. */
export function initials(text: string) {
  const parts = text.split('@')[0].split(/[\s._-]+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase()
}

type FieldError ={ loc?: unknown[]; msg?: string }

function describe(detail: unknown, fallback: string): string {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    const fields = (detail as FieldError[]).map((d) => String(d.loc?.[d.loc.length - 1] ?? ''))
    if (fields.includes('email')) return 'Enter a valid email address.'
    if (fields.some((f) => f.includes('password'))) return 'Passwords need 8 to 128 characters.'
    if (fields.includes('display_name')) return 'Names can be up to 40 characters.'
  }
  return fallback
}

async function call(path: string, method: string, body?: unknown) {
  const response = await fetch(`/api/auth/${path}`, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = response.status === 204 ? null : await response.json().catch(() => null)
  return { response, data }
}

const OFFLINE = 'Can’t reach the VANTIV API right now. Check that it is running and try again.'

export function useAuth() {
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [problem, setProblem] = useState('')
  const [user, setUser] = useState<User | null>(null)

  const refresh = useCallback(async () => {
    try {
      const { response, data } = await call('me', 'GET')
      const detail = (data as { detail?: unknown } | null)?.detail
      if (response.ok) { setUser(data as User); setStatus('signed-in'); setProblem('') }
      else if (response.status === 401) { setUser(null); setStatus('signed-out'); setProblem('') }
      else {
        setUser(null); setStatus('unavailable')
        setProblem(typeof detail === 'string' ? detail : `The API answered with an error (${response.status}${response.status === 404 ? ', so the API may not be deployed' : ''}).`)
      }
    } catch {
      setUser(null); setStatus('unavailable'); setProblem('The API could not be reached. Check that it is running.')
    }
  }, [])

  useEffect(() => { void refresh() }, [refresh])

  /** Runs an auth request and maps every failure to a readable message. */
  const run = useCallback(async (path: string, method: string, body: unknown, fallback: string, onOk: (data: unknown) => void): Promise<Result> => {
    try {
      const { response, data } = await call(path, method, body)
      if (response.ok) { onOk(data); return { ok: true, message: '' } }
      if (response.status === 401 && path !== 'login') { setUser(null); setStatus('signed-out') }
      if (response.status >= 500) { const detail = (data as { detail?: unknown } | null)?.detail; return { ok: false, message: response.status === 503 && typeof detail === 'string' ? detail : OFFLINE } }
      return { ok: false, message: describe((data as { detail?: unknown } | null)?.detail, fallback) }
    } catch {
      return { ok: false, message: OFFLINE }
    }
  }, [])

  const signedIn = (data: unknown) => { setUser(data as User); setStatus('signed-in') }

  const signIn = useCallback((email: string, password: string) =>
    run('login', 'POST', { email, password }, 'Could not sign in.', signedIn), [run])
  const signUp = useCallback((email: string, password: string, displayName: string) =>
    run('register', 'POST', { email, password, display_name: displayName }, 'Could not create the account.', signedIn), [run])
  /** Opens a private, throwaway account with sample activity. */
  const startDemo = useCallback(() => run('demo', 'POST', {}, 'Could not start the demo.', signedIn), [run])
  const signOut = useCallback(() =>
    run('logout', 'POST', undefined, 'Could not sign out.', () => { setUser(null); setStatus('signed-out') }), [run])
  const updateName = useCallback((displayName: string) =>
    run('me', 'PATCH', { display_name: displayName }, 'Could not save your name.', (data) => setUser(data as User)), [run])
  const changePassword = useCallback((current: string, next: string) =>
    run('password', 'POST', { current_password: current, new_password: next }, 'Could not change your password.', () => {}), [run])
  const deleteAccount = useCallback((password: string) =>
    run('delete-account', 'POST', { password }, 'Could not delete the account.', () => { setUser(null); setStatus('signed-out') }), [run])

  /** Ask for a reset email. The message says what happens next (or that email isn't set up). */
  const forgotPassword = useCallback(async (email: string): Promise<Result & { email?: boolean }> => {
    let info: { email?: boolean; message?: string } = {}
    const result = await run('forgot', 'POST', { email }, 'Could not send a reset link.', (data) => { info = (data ?? {}) as typeof info })
    return result.ok ? { ok: true, message: info.message ?? '', email: info.email } : result
  }, [run])
  const checkReset = useCallback(async (token: string): Promise<{ valid: boolean; email?: string } | null> => {
    try { const { response, data } = await call(`reset/${encodeURIComponent(token)}`, 'GET'); return response.ok ? data as { valid: boolean; email?: string } : null } catch { return null }
  }, [])
  /** Set a new password from a reset link. Signs in on success. */
  const resetPassword = useCallback((token: string, password: string) =>
    run('reset', 'POST', { token, password }, 'Could not reset the password.', signedIn), [run])

  return { status, user, problem, refresh, forgotPassword, checkReset, resetPassword, signIn, signUp, startDemo, signOut, updateName, changePassword, deleteAccount }
}
