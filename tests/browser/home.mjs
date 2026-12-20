// The Overview's movement: countdown, ticker, rolling prices, the practice account, and stillness when asked for.
import { errors, send, evaluate, click, go, api, text, wait, runAxe, shot, sleep, check, finish, skipTour } from './lib.mjs'

await skipTour()
const theme = (t) => evaluate(`document.documentElement.dataset.theme = '${t}'`)
const number = (s) => Number((s ?? '').replace(/[^\d.-]/g, ''))
await go('#/signin')
await api('/api/auth/register', 'POST', { email: `home-${Date.now()}@example.com`, password: 'home page phrase', display_name: 'Holly' })
await api('/api/progress/settings', 'PATCH', { guide: 'dismissed' })
await go('#/overview'); await send('Page.reload')
check('new account invites a first trade', await wait(`document.querySelector('.glance')?.textContent.includes('All in cash')`, 15000), await text('.glance'))
check('and shows its cash', await wait(`document.querySelector('.glance strong').textContent === '$100,000.00'`), await text('.glance strong'))

await api('/api/paper/orders', 'POST', { symbol: 'AAPL', side: 'buy', qty: 100, order_type: 'market' })
await api('/api/paper/orders', 'POST', { symbol: 'MSFT', side: 'buy', qty: 50, order_type: 'market' })
await send('Page.reload')
check('account mix', await wait(`document.querySelectorAll('.glance-mix li').length === 3`, 15000), await text('.glance-mix'))
const mix = await evaluate(`[...document.querySelectorAll('.glance-mix li')].map(l => parseInt(l.textContent.match(/(\\d+)%/)[1])).reduce((a, b) => a + b)`)
check('nothing made yet on shares just bought', (await text('.glance-value')).includes('$0.00 today'), await text('.glance-value'))
check('shares add up', Math.abs(mix - 100) <= 2, mix)

const clock = await text('.pulse-clock b'); await sleep(1200)
check('countdown ticks', /^(\d+d )?\d\d:\d\d:\d\d$/.test(clock) && (await text('.pulse-clock b')) !== clock, clock)
check('countdown agrees with the header', (await text('.pulse-clock')).startsWith('Closes') === (await text('.topbar .market')).includes('Market open'))
const shift = () => evaluate(`getComputedStyle(document.querySelector('.pulse .tape-track')).transform`)
await wait(`!!document.querySelector('.pulse .tape-track')`)
let was = await shift(); await sleep(400)
check('prices go by', (await shift()) !== was)
check('ticker matches the index strip', await evaluate(`[...document.querySelectorAll('.pulse .tape-track span')][0].textContent.includes(document.querySelector('.index-value').textContent)`))
await click(`[...document.querySelectorAll('.pulse .tape-track span')].find(s => s.textContent.startsWith('TSLA'))`)
check('clicking one charts it', await wait(`document.querySelector('.chart-title')?.textContent.includes('TSLA')`))
const b = JSON.parse(await evaluate(`JSON.stringify([...document.querySelectorAll('.breadth .delta')].map(e => parseInt(e.textContent)))`))
check('up and down counts', b[0] + b[1] > 0 && b[0] + b[1] <= 14, b)
for (const t of ['light', 'dark']) { await theme(t); await sleep(1200); const v = await runAxe(); check(`axe ${t}`, v.length === 0, JSON.stringify(v)); await shot(`home-${t}.png`, true) }
await click(`document.querySelector('.pulse button')`); await sleep(200); was = await shift(); await sleep(400)
check('pause holds it still', (await shift()) === was && (await evaluate(`document.querySelector('.pulse button').getAttribute('aria-label')`)) === 'Start the moving prices')
await send('Page.reload'); await wait(`!!document.querySelector('.pulse .tape-track')`, 15000)
check('pause is remembered', !(await evaluate(`!!document.querySelector('.pulse .live')`)))

// A price that really changes: speed up the one-minute refresh and have the next answers come back 1% higher.
const { result } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  const real = Date.now, begun = real(), every = window.setInterval, get = window.fetch
  Date.now = () => begun + (real() - begun) * 40
  window.setInterval = (f, ms, ...rest) => every(f, ms === 60000 ? 2500 : ms, ...rest)
  window.lift = 1
  window.fetch = async (url, init) => {
    const r = await get(url, init)
    if (!String(url).includes('/api/market/series') || window.lift === 1) return r
    const body = await r.json()
    for (const s of Object.values(body.series)) s.points[s.points.length - 1][1] *= window.lift
    return new Response(JSON.stringify(body), { status: 200 })
  } })()` })
await go('#/overview'); await send('Page.reload'); await wait(`!!document.querySelector('.index-value .rolling')`, 15000); await sleep(1500)
const before = number(await text('.index-value'))
check('nothing flashes while prices stand still', !(await evaluate(`!!document.querySelector('.index-value .flash-up, .index-value .flash-down')`)))
await evaluate(`window.lift = 1.01`)
check('a real rise flashes green', await wait(`!!document.querySelector('.index-value .flash-up')`, 12000))
await sleep(1200)
check('and rolls to the new price', number(await text('.index-value')) > before * 1.005, `${before} to ${await text('.index-value')}`)
await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: result.identifier })

await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await send('Page.reload'); await sleep(3000)
check('fits a phone', (await evaluate('document.documentElement.scrollWidth')) <= 392, await evaluate('document.documentElement.scrollWidth'))
await shot('home-phone.png', true)
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
await evaluate(`localStorage.removeItem('vantiv-ticker-paused')`)
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await evaluate(`localStorage.removeItem('vantiv-ticker-paused')`); await send('Page.reload'); await sleep(2500)
check('reduced motion: nothing moves', await evaluate(`!document.querySelector('.pulse .live') && getComputedStyle(document.querySelector('.home > *')).animationName === 'none' && getComputedStyle(document.querySelector('.chart-draw')).animationName === 'none'`))

check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '))
finish()
