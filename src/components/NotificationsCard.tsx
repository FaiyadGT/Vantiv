import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/paper'

type Config = { enabled: boolean; public_key: string | null; subscriptions: number; scheduled: boolean }
const call = <T,>(path: string, init?: RequestInit) => api<T>(path, init, '/api/push')

function keyBytes(base64url: string) {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4)
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const standaloneIos = typeof navigator !== 'undefined' && /iPhone|iPad/.test(navigator.userAgent) && !window.matchMedia('(display-mode: standalone)').matches

/** Turn alert notifications on or off for this browser. */
export function NotificationsCard({ notify }: { notify: (m: string) => void }) {
  const [config, setConfig] = useState<Config | null>(null)
  const [sub, setSub] = useState<PushSubscription | null>(null)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const load = useCallback(async () => {
    try { setConfig(await call<Config>('/config')) } catch { setConfig(null) }
    if (supported) {
      const reg = await navigator.serviceWorker.getRegistration()
      setSub(reg ? await reg.pushManager.getSubscription() : null)
    }
    setReady(true)
  }, [])
  useEffect(() => { void load() }, [load])

  async function turnOn() {
    if (!config?.public_key) return
    setBusy(true); setStatus('')
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') { setStatus('Notifications are blocked for this site. Allow them in your browser’s site settings, then try again.'); return }
      const reg = (await navigator.serviceWorker.getRegistration()) ?? await navigator.serviceWorker.register('/sw.js')
      await navigator.serviceWorker.ready
      const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(config.public_key) })
      const json = s.toJSON()
      await call('/subscribe', { method: 'POST', body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }) })
      setSub(s); notify('Notifications turned on for this browser.')
      setConfig({ ...config, subscriptions: config.subscriptions + 1 })
    } catch (e) { setStatus((e as Error).message || 'Couldn’t turn notifications on.') } finally { setBusy(false) }
  }
  async function turnOff() {
    if (!sub) return
    setBusy(true); setStatus('')
    try {
      await call('/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => null)
      await sub.unsubscribe()
      setSub(null); notify('Notifications turned off for this browser.')
      if (config) setConfig({ ...config, subscriptions: Math.max(0, config.subscriptions - 1) })
    } catch (e) { setStatus((e as Error).message) } finally { setBusy(false) }
  }
  async function test() {
    setBusy(true); setStatus('')
    try { await call('/test', { method: 'POST' }); setStatus('Test sent. It should arrive in a few seconds.') } catch (e) { setStatus((e as Error).message) } finally { setBusy(false) }
  }

  let detail: string
  if (!ready) detail = 'Checking…'
  else if (!config?.enabled) detail = 'Not available yet: the server hasn’t been set up to send notifications. Alerts still show in the app.'
  else if (!supported) detail = standaloneIos ? 'On iPhone and iPad, add VANTIV to your Home Screen first (Share → Add to Home Screen), then turn notifications on from there.' : 'This browser doesn’t support notifications.'
  else if (sub) detail = `On for this browser. You’ll get a notification when a price alert is triggered, even with VANTIV closed${config.scheduled ? '' : ' (once scheduled checks are set up on the server)'}.`
  else detail = 'Get a notification when one of your price alerts is triggered, even with VANTIV closed.'

  return <section className="card settings-section" aria-labelledby="notif-title">
    <div className="settings-row">
      <div><h2 id="notif-title">Alert notifications</h2><p>{detail}</p></div>
      {ready && config?.enabled && supported && <div className="row-gap">
        {sub ? <><button className="btn btn-sm" disabled={busy} onClick={() => void test()}>Send a test</button><button className="btn btn-sm" disabled={busy} onClick={() => void turnOff()}>Turn off</button></>
          : <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => void turnOn()}>Turn on</button>}
      </div>}
    </div>
    {status && <p className="muted small settings-status" role="status">{status}</p>}
  </section>
}
