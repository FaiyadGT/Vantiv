// Index comparison, challenges, coach evidence and corrections, data backups and learning paths.
import { sleep, errors, send, evaluate, click, byText, fill, go, api, text, wait, runAxe, shot, fullShot, check, finish, skipTour } from './lib.mjs'

await skipTour()
const email = `b2-${Date.now()}@example.com`

await go('#/overview')
await click(byText('.login-tabs button', 'Create account')); await sleep(150)
await fill('input[autocomplete=name]', 'Robin Park'); await fill('input[type=email]', email); await fill('input[autocomplete=new-password]', 'batch two phrase')
await click(`document.querySelector('.auth-submit')`)
check('signed in', await wait(`!!document.querySelector('.guide')`))
await api('/api/progress/settings', 'PUT', { guide: 'dismissed' }).catch(() => null)

// A closed trade with a plan, risking too much, so the coach flags it.
let r = await api('/api/paper/orders', 'POST', { symbol: 'AAPL', side: 'buy', qty: 300, order_type: 'market', setup: 'breakout', thesis: 'Testing', stop_price: 1, target_price: 9999 })
check('buy placed', r.status < 300, r.body.slice(0, 200))
r = await api('/api/paper/orders', 'POST', { symbol: 'AAPL', side: 'sell', qty: 300, order_type: 'market' })
check('sell placed', r.status < 300, r.body.slice(0, 200))

// Benchmark + challenges on the paper trading page
await go('#/trade/AAPL')
check('benchmark card', await wait(`!!document.querySelector('.benchmark') && document.querySelector('.benchmark').textContent.includes('Compared with an index')`))
const bm = await text('.benchmark')
check('benchmark explains itself or says when ready', bm.includes('How this is worked out') || bm.includes('two trading days'), bm.slice(0, 200))
check('four challenges listed', await wait(`document.querySelectorAll('.challenge-list > li').length === 4`))
await click(`[...document.querySelectorAll('.challenge-list > li')].find(li => li.textContent.includes('Plan every trade')).querySelector('button')`); await sleep(200)
check('start asks to confirm, mentions backup', (await text('.challenge-confirm')).includes('backed up'))
await click(byText('.challenge-confirm button', 'Start challenge'))
check('challenge active', await wait(`!!document.querySelector('.challenge-active')`))
check('three goals listed', await evaluate(`document.querySelectorAll('.challenge-active .challenge-checks li').length === 3`))
check('account reset to $25k', await wait(`document.body.textContent.includes('$25,000')`))
r = await api('/api/paper/orders', 'POST', { symbol: 'MSFT', side: 'buy', qty: 1, order_type: 'market', setup: 'breakout', thesis: 'Range break', stop_price: 1, target_price: 99999 })
check('challenge buy placed', r.status < 300, r.body.slice(0, 300))
await go('#/overview'); await go('#/trade/AAPL')
check('progress updates', await wait(`document.querySelector('.challenges .card-head .muted')?.textContent.includes('2 of 3 goals')`), await text('.challenges .card-head .muted'))
await click(byText('.challenge-active button', 'Finish'))
check('review shown', await wait(`!!document.querySelector('.challenge-review table')`))
check('review lists my trade', (await text('.challenge-review')).includes('MSFT'))
await click(byText('.challenge-review button', 'Close review'))
check('past attempt linked', await wait(`!!document.querySelector('.challenges .footnote button')`))

// Coach evidence + correction in the journal
r = await api('/api/paper/reset', 'POST', { starting_cash: 100000 })
r = await api('/api/data/backups')
const backups = JSON.parse(r.body).backups
const first = backups.find((b) => b.reason === 'before-challenge')
r = await api(`/api/data/backups/${first.id}/restore`, 'POST')
check('restore old account via API', r.status === 200)
await go('#/journal')
await wait(`document.querySelectorAll('.journal-row').length > 0`)
await click(`[...document.querySelectorAll('.journal-row')].find(b => b.textContent.includes('sell') && b.textContent.includes('AAPL'))`); await sleep(800)
check('flag has a why panel', await wait(`!!document.querySelector('.flag-why')`))
await evaluate(`document.querySelector('.flag-why').open = true`)
check('why shows rule and evidence', await evaluate(`document.querySelector('.flag-why p') && document.querySelectorAll('.flag-why .evidence dt').length >= 2`))
await click(byText('.flag-why button', 'isn’t right')); await sleep(200)
await fill('.correction-form input', 'I meant it')
const flagLabel = await evaluate(`document.querySelector('.pm-list li.flag b').textContent`)
await click(`document.querySelector('.correction-form button[type=submit]')`)
check('correction shown', await wait(`!!document.querySelector('.pm-list.corrected .flag-correction')`))
check('note shown', (await text('.pm-list.corrected')).includes('I meant it'))
await fullShot('b2-journal.png')
await click(byText('.flag-correction button', 'Undo'))
check('undo restores flag', await wait(`!document.querySelector('.pm-list.corrected')`), flagLabel)

// Your data
await go('#/settings/your-data')
check('your data section', await wait(`!!document.querySelector('#your-data')`))
check('download links', await evaluate(`[...document.querySelectorAll('#your-data a[download]')].map(a => a.getAttribute('href')).join() === '/api/data/export,/api/data/trades.csv'`))
check('backups listed', await evaluate(`document.querySelectorAll('.backup-list li').length >= 2`))
await fill('input[aria-label="Backup label"]', 'Browser test')
await click(byText('#your-data button', 'Back up now'))
check('manual backup appears', await wait(`document.querySelector('.backup-list li')?.textContent.includes('Browser test')`))
r = await api('/api/data/export'); check('export downloads JSON', r.status === 200 && JSON.parse(r.body).format === 'vantiv-export')

// Learning paths + content review
await go('#/learn')
check('paths picker', await wait(`document.querySelectorAll('.path-card').length === 4`))
await click(`document.querySelectorAll('.path-card a.btn')[0]`); await sleep(1200)
check('path bar in lesson', await wait(`!!document.querySelector('.path-bar')`))
await go('#/learn/capital-gains')
check('content review note', await wait(`document.querySelector('.lesson-review')?.textContent.includes('Last updated')`), await text('.lesson-review'))

// Accessibility in both themes
const audit = async (hash, prep) => {
  await go(hash); await sleep(1500); if (prep) { await evaluate(prep); await sleep(400) }
  return runAxe()
}
for (const theme of ['light', 'dark']) {
  await evaluate(`localStorage.setItem('vantiv-theme', JSON.stringify('${theme}'))`)
  for (const hash of ['#/trade/AAPL', '#/journal', '#/settings', '#/learn', '#/learn/capital-gains']) {
    const v = await audit(hash, `document.documentElement.dataset.theme = '${theme}'; document.querySelectorAll('details').forEach(d => d.open = true)`)
    check(`axe ${theme} ${hash}`, v.length === 0, JSON.stringify(v))
  }
}
await evaluate(`localStorage.setItem('vantiv-theme', JSON.stringify('light'))`)

// Phone layout: nothing wider than the screen, key controls reachable
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
for (const [hash, file] of [['#/overview', 'm-overview.png'], ['#/trade/AAPL', 'm-trade.png'], ['#/journal', 'm-journal.png'], ['#/learn/capital-gains', 'm-learn.png'], ['#/settings', 'm-settings.png'], ['#/watchlist', 'm-watch.png']]) {
  await go(hash); await sleep(1200)
  const over = await evaluate(`(() => { const w = document.documentElement.clientWidth; return [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > w + 1 && !e.closest('.table-scroll, .chart-table, .index-strip, .tape-window, .chips') }).slice(0, 5).map(e => e.tagName + '.' + [...e.classList].join('.') + ' ' + Math.round(e.getBoundingClientRect().right)) })()`)
  check(`no sideways overflow ${hash}`, over.length === 0, JSON.stringify(over))
  await shot(file); await fullShot('full-' + file)
}

await go('#/trade/AAPL'); await sleep(1500)
check('phone: quick order bar shows', await evaluate(`!!document.querySelector('.mobile-trade-bar')`))
await click(byText('.mobile-trade-bar button', 'Buy')); await sleep(1200)
check('phone: Buy jumps to the ticket', await evaluate(`(() => { const r = document.getElementById('ticket').getBoundingClientRect(); return r.top < 300 && r.top > -50 })()`))
check('phone: buy side chosen and shares focused', await evaluate(`document.querySelector('.ticket-sides .buy').getAttribute('aria-checked') === 'true' && document.activeElement.getAttribute('inputmode') === 'numeric'`))
check('phone: bar hides over the ticket', await wait(`!document.querySelector('.mobile-trade-bar')`))
await go('#/journal'); await sleep(1200)
check('phone: journal list comes before the stats', await evaluate(`(() => { const t = document.querySelector('.journal-trades'), s = document.querySelector('.stat-row'); return !!t && !!s && !!(t.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING) })()`))
await shot('m-journal2.png')
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }); await go('#/overview'); await go('#/journal'); await sleep(800)
check('desktop: journal list stays below the stats', await evaluate(`(() => { const t = document.querySelector('.journal-trades'), s = document.querySelector('.stat-row'); return !!(s.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING) })()`))
await go('#/trade/AAPL')
check('desktop: no quick order bar', await evaluate(`!document.querySelector('.mobile-trade-bar')`))

check('no runtime errors', errors.length === 0, errors.slice(0, 5).join(' | '))
finish()
