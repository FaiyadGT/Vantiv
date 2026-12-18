// Drives headless Chrome over its DevTools protocol, so the browser suites need no test framework.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const BASE = process.env.BASE_URL ?? 'http://localhost:5199'
const PORT = Number(process.env.CDP_PORT ?? 9399)
const candidates = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
const chrome = candidates.find((p) => p && existsSync(p))
if (!chrome) throw new Error('Chrome wasn’t found. Set CHROME_PATH to its location.')

const profile = mkdtempSync(join(tmpdir(), 'vantiv-test-'))
const proc = spawn(chrome, ['--headless=new', '--disable-gpu', ...(process.env.CI ? ['--no-sandbox'] : []), '--no-first-run', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' })
process.on('exit', () => { proc.kill(); try { rmSync(profile, { recursive: true, force: true }) } catch { /* Chrome may still be letting go of it */ } })

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let page
for (let i = 0; i < 80 && !page; i++) {
  try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page') } catch { /* still starting */ }
  if (!page) await sleep(250)
}
if (!page) throw new Error('Chrome didn’t start.')
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r))
let id = 0
const pending = new Map()
/** Uncaught exceptions and console errors, for a final check that there were none. */
export const errors = []
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data)
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id) }
  if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '))
})
export const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })) })
export const evaluate = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result.result.value }

/* ---------- Acting on the page ---------- */
export const key = async (k, mods = 0, text) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, modifiers: mods, text: type === 'keyDown' ? text : undefined, windowsVirtualKeyCode: k === 'Enter' ? 13 : k === 'Escape' ? 27 : k === 'ArrowDown' ? 40 : k.toUpperCase().charCodeAt(0) }) }
export const type = async (text) => send('Input.insertText', { text })
/** Takes a JavaScript expression for the element, such as the ones `byText` returns. */
export const click = (selector) => evaluate(`(() => { const el = ${selector}; if (!el) throw new Error('missing: ' + ${JSON.stringify(selector)}); el.click(); return true })()`)
export const byText = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find(e => e.textContent.includes(${JSON.stringify(text)}))`
export const fill = async (selector, value) => { await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.focus(); el.select?.() })()`); await type(value) }
export const go = async (hash) => { await send('Page.navigate', { url: `${BASE}/${hash}` }); await sleep(1800) }
export const api = (path, method = 'GET', body) => evaluate(`fetch(${JSON.stringify(path)}, { method: ${JSON.stringify(method)}, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: ${body ? JSON.stringify(JSON.stringify(body)) : 'undefined'} }).then(async r => ({ status: r.status, body: await r.text() }))`)

/* ---------- Reading the page ---------- */
export const text = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`)
export const rows = () => evaluate(`[...document.querySelectorAll('.table tbody tr')].map(r => r.querySelector('b')?.textContent).filter(Boolean)`)
export const gated = () => evaluate(`!!document.querySelector('.login') && !document.querySelector('.sidebar') && !document.querySelector('.content')`)
export const wait = async (expr, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await evaluate(expr).catch(() => false)) return true; await sleep(150) } return false }
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
/** Runs axe-core on the page (or one part of it) and returns the WCAG A and AA violations. */
export const runAxe = async (scope = 'document') => {
  await evaluate(`(() => { if (!window.axe) { const s = document.createElement('script'); s.textContent = ${JSON.stringify(axeSource)}; document.head.appendChild(s) } return true })()`)
  return evaluate(`axe.run(${scope}, { resultTypes: ['violations'], runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }).then(r => r.violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes.slice(0, 2).map(n => n.target.join(' ') + ' :: ' + (n.failureSummary || '').split('\\n')[1]) })))`)
}

/** Saves a screenshot when SCREENSHOTS names a folder; otherwise does nothing. */
export const shot = async (file, full = false) => {
  if (!process.env.SCREENSHOTS) return
  mkdirSync(process.env.SCREENSHOTS, { recursive: true })
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full })
  writeFileSync(join(process.env.SCREENSHOTS, file), Buffer.from(r.result.data, 'base64'))
}
export const fullShot = (file) => shot(file, true)

// Passing through Help makes the page mount again even when it's already open.
export const visit = async (hash) => { await send('Page.navigate', { url: `${BASE}/#/help` }); await sleep(250); await go(hash) }
/** Opens a page, optionally runs an expression on it, and returns its accessibility violations. */
export const audit = async (hash, prep) => {
  await visit(hash); await sleep(1500); if (prep) { await evaluate(prep); await sleep(400) }
  return runAxe()
}

/* ---------- Results ---------- */
let failures = 0
export const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? '  — ' + detail : ''}`); if (!ok) failures++ }
export const finish = () => { console.log(failures ? `${failures} failed` : 'All checks passed'); ws.close(); process.exit(failures ? 1 : 0) }

/** New accounts get the site tour. Suites that test something else skip it whenever it appears. */
export const skipTour = () => send('Page.addScriptToEvaluateOnNewDocument', { source: `new MutationObserver(() => { const b = [...document.querySelectorAll('.tour button')].find(x => x.textContent.trim() === 'Skip tour'); if (b) b.click() }).observe(document, { childList: true, subtree: true })` })

await send('Runtime.enable')
await send('Page.enable')
// The dev server compiles the app on the first visit, which can take a while on a fresh machine.
await send('Page.navigate', { url: `${BASE}/#/signin` })
if (!await wait(`!!document.querySelector('.login, .sidebar')`, 60_000)) throw new Error(`The app didn’t load at ${BASE}.`)
// Back to a blank page, so each suite's first visit is a fresh load that runs what skipTour installs.
await send('Page.navigate', { url: 'about:blank' })
await wait(`location.href === 'about:blank'`)
