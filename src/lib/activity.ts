/** Shared helpers for showing account activity. */

export type LoginEvent = {
  id: number; user_id: number | null; email: string; kind: string; success: boolean
  detail: string; ip: string; user_agent: string; created_at: string
}

/** API timestamps are UTC; SQLite drops the offset, so treat a bare timestamp as UTC. */
export function parseUtc(value: string) {
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`)
}

export function timeAgo(value: string | null | undefined) {
  if (!value) return 'Never'
  const seconds = Math.round((Date.now() - parseUtc(value).getTime()) / 1000)
  if (seconds < 45) return 'Just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  if (days < 30) return `${days} d ago`
  return parseUtc(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export const fullTime = (value: string) =>
  parseUtc(value).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })

export function describeAgent(ua: string) {
  if (!ua) return 'Unknown'
  if (/python|curl|httpx|wget|postman/i.test(ua)) return 'Script or API client'
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /HeadlessChrome/.test(ua) ? 'Headless Chrome' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows'
    : /Macintosh|Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : ''
  return os ? `${browser} on ${os}` : browser
}

export function eventLabel(event: LoginEvent) {
  if (event.kind === 'login') return event.success ? 'Signed in' : 'Sign-in failed'
  if (event.kind === 'password_reset') return event.detail === 'admin' ? 'Reset password (admin link)' : 'Reset password (email link)'
  return { signup: 'Created account', logout: 'Signed out', password_change: 'Changed password', demo: 'Started a demo' }[event.kind] ?? event.kind
}

export function failureReason(detail: string) {
  return { bad_password: 'Wrong password', unknown_email: 'No account with this email', disabled: 'Account disabled' }[detail] ?? detail
}
