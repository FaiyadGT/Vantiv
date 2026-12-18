// Milestones, watchlist and lesson notes, chart layouts, the trade calendar and shared reports.
import { sleep, errors, send, evaluate, key, click, byText, fill, go, api, text, rows, wait, runAxe, shot, fullShot, check, finish, skipTour } from './lib.mjs'

await skipTour()
const email = `b3-${Date.now()}@example.com`

await go('#/overview')
const audit = async (hash, prep) => {
  await go('#/help'); await go(hash); await sleep(1500); if (prep) { await evaluate(prep); await sleep(400) }
  return runAxe()
}

await go('#/overview')
await click(byText('.login-tabs button', 'Create account')); await sleep(150)
await fill('input[autocomplete=name]', 'Robin Park'); await fill('input[type=email]', email); await fill('input[autocomplete=new-password]', 'batch three phrase')
await click(`document.querySelector('.auth-submit')`)
check('signed in', await wait(`!!document.querySelector('.guide')`))
await api('/api/progress/settings', 'PATCH', { guide: 'dismissed' }).catch(() => null)

// Milestones card, first load records quietly
await go('#/learn'); await go('#/overview')
check('milestones card', await wait(`document.querySelector('.milestones')?.textContent.includes('reached')`), await text('.milestones .card-head'))
check('milestones no trade-volume wording', !(await text('.milestones')).match(/profit|return|volume/i) || (await text('.milestones')).includes('Nothing here counts'))
await sleep(1000)
check('milestones seen stored', await evaluate(`Object.keys(localStorage).some(k => k.startsWith('vantiv.milestones.'))`))

// A planned, stopped, closed trade, then reviewed
let r = await api('/api/paper/orders', 'POST', { symbol: 'MSFT', side: 'buy', qty: 2, order_type: 'market', setup: 'pullback', thesis: 'Bounce off the 50-day', stop_price: 1, target_price: 99999 })
check('buy placed', r.status < 300, r.body.slice(0, 200))
const buyId = JSON.parse(r.body).order.id
r = await api('/api/paper/orders', 'POST', { symbol: 'MSFT', side: 'sell', qty: 2, order_type: 'market' })
const sellId = JSON.parse(r.body).order.id
r = await api(`/api/paper/orders/${sellId}/journal`, 'PATCH', { setup: 'pullback', thesis: '', stop_price: null, target_price: null, confidence: null, review: 'Sold too early to test', mistakes: [], grade: 3 })
check('review saved', r.status < 300, r.body.slice(0, 200))

// New milestones announced on the next visit
await go('#/learn'); await go('#/overview')
check('milestone toast', await wait(`document.querySelector('.toast')?.textContent.includes('ilestone')`), await text('.toast'))
check('first review earned', await evaluate(`[...document.querySelectorAll('.milestone-group li.earned')].some(li => li.textContent.includes('First review'))`))

// Watchlist notes and tags
await go('#/watchlist')
await wait(`document.querySelectorAll('.table tbody tr').length > 0`)
const firstSym = await evaluate(`document.querySelector('.table tbody tr b')?.textContent`)
await click(`[...document.querySelectorAll('.table tbody tr button')].find(b => /note/i.test(b.getAttribute('aria-label') || ''))`)
check('note dialog', await wait(`!!document.querySelector('.note-dialog')`))
await fill('.note-dialog textarea', 'Waiting for a pullback')
await fill('.note-dialog input:not([type=checkbox])', 'Long term'); await key('Enter', 0, '\r')
await sleep(200)
await click(`[...document.querySelectorAll('.note-dialog button')].find(b => b.textContent.trim().startsWith('Save'))`)
check('note shown', await wait(`document.querySelector('.watch-note')?.textContent.includes('Waiting for a pullback')`), firstSym)
check('tag filter chip', await wait(`[...document.querySelectorAll('.tag-filter button')].some(b => b.textContent.includes('Long term'))`))
await click(`[...document.querySelectorAll('.tag-filter button')].find(b => b.textContent.includes('Long term'))`); await sleep(300)
check('tag filter narrows', (await rows()).length === 1, JSON.stringify(await rows()))

// Lesson bookmark and saved passage
await go('#/learn/stock-basics')
await wait(`!!document.querySelector('.bookmark-btn')`)
await wait(`!document.querySelector('.bookmark-btn').disabled`)
await click(`document.querySelector('.bookmark-btn')`)
check('bookmarked', await wait(`document.querySelector('.bookmark-btn')?.getAttribute('aria-pressed') === 'true'`))
await evaluate(`(() => { const p = document.querySelector('.lesson-section p'); const range = document.createRange(); range.selectNodeContents(p); const s = getSelection(); s.removeAllRanges(); s.addRange(range); document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })) })()`)
check('save passage button', await wait(`!!document.querySelector('.passage-btn')`))
await click(`document.querySelector('.passage-btn')`)
check('passage dialog', await wait(`!!document.querySelector('.passage-quote')`))
await fill('.dialog textarea', 'Remember this when sizing')
await click(`[...document.querySelectorAll('.dialog button')].find(b => b.textContent.includes('Save note'))`)
check('passage saved in lesson', await wait(`document.querySelector('.saved-notes.compact')?.textContent.includes('Remember this when sizing')`))
await go('#/learn')
check('learn home notes', await wait(`document.querySelector('.saved-notes')?.textContent.includes('Remember this when sizing') && !!document.querySelector('.bookmark-list a')`))

// Trade page: lesson notes, events, chart layout, what-if
await go('#/trade/AAPL')
check('trade lesson notes', await wait(`[...document.querySelectorAll('.saved-notes')].some(s => s.textContent.includes('Remember this when sizing'))`))
check('events card', await wait(`!!document.querySelector('.events') && /Yahoo Finance, fetched|From Yahoo/i.test(document.querySelector('.events').textContent)`, 15000), (await text('.events'))?.slice(0, 200))
await click(`[...document.querySelectorAll('.whatif button')].find(b => b.textContent.includes('Run simulation'))`)
check('what-if result', await wait(`document.querySelector('.whatif-headline')?.textContent.includes('Simulated result')`, 15000), (await text('.whatif'))?.slice(-300))
check('what-if labelled simulation', (await text('.whatif .tag-sim')) === ' Simulation' || (await text('.whatif .tag-sim'))?.includes('Simulation'))
check('what-if chart markers', await evaluate(`!!document.querySelector('.whatif svg')`))
await evaluate(`(() => { const el = document.querySelector('.whatif-form input[type=date]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '2001-01-01'); el.dispatchEvent(new Event('input', { bubbles: true })) })()`)
await click(`[...document.querySelectorAll('.whatif button')].find(b => b.textContent.includes('Run simulation'))`)
check('what-if rejects old date', await wait(`document.querySelector('.whatif .form-error')?.textContent.includes('five years')`))

// Journal: calendar and reports
await go('#/journal')
check('calendar', await wait(`!!document.querySelector('.trade-calendar .cal-day.today')`))
check('today has entry and exit', await evaluate(`(() => { const d = document.querySelector('.cal-day.today').closest('.cal-cell'); return d.textContent.includes('B') && d.textContent.includes('S') && d.textContent.includes('R') })()`), await evaluate(`document.querySelector('.cal-day.today').closest('.cal-cell').textContent`))
check('day detail lists trades', (await text('.cal-detail')).includes('MSFT'), (await text('.cal-detail')).slice(0, 200))
await click(`[...document.querySelectorAll('.cal-detail button')].find(b => b.textContent === 'Open')`)
check('open from calendar expands trade', await wait(`!!document.querySelector('.journal-list li.open')`))
// Opening a trade moves focus to its row a moment later; let that finish before focusing the calendar.
check('open trade gets focus', await wait(`document.activeElement?.classList.contains('journal-row')`))
await evaluate(`document.querySelector('.cal-day.today').focus()`)
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 })
await sleep(200)
check('arrow moves day', await evaluate(`document.activeElement?.classList.contains('cal-day') && !document.activeElement.classList.contains('today')`))

await click(`[...document.querySelectorAll('.share-reports button')].find(b => b.textContent.includes('Create a report'))`)
check('report dialog', await wait(`!!document.querySelector('.report-dialog')`))
await fill('.report-dialog input[maxlength="120"]', 'Week one review')
await click(`[...document.querySelectorAll('.report-dialog button')].find(b => b.textContent.includes('Create link'))`)
check('link shown', await wait(`document.querySelector('.report-made input')?.value.includes('#/report/')`))
const link = await evaluate(`document.querySelector('.report-made input').value`)
await click(`[...document.querySelectorAll('.report-dialog button')].find(b => b.textContent === 'Done')`)
check('report listed', await wait(`document.querySelector('.report-list')?.textContent.includes('Week one review')`))

// Signed out, the link still opens read-only
await api('/api/auth/logout', 'POST')
await send('Page.navigate', { url: link }); await sleep(800); await send('Page.reload'); await sleep(2000)
check('report view public', await wait(`document.querySelector('.report-body h1')?.textContent === 'Week one review'`), await text('.report-body'))
check('report shows trades + review', await evaluate(`document.querySelector('.report-body').textContent.includes('MSFT') && document.querySelector('.report-body').textContent.includes('Sold too early')`))
check('report has no email', !(await evaluate(`document.body.textContent.includes(${JSON.stringify(email)})`)))
check('report flagged practice', (await text('.report-flag')).includes('Private practice report'))
let v = await audit(link.slice(link.indexOf('#')))
check('axe report view', v.length === 0, JSON.stringify(v))
await shot('b3-report.png')
await go('#/report/aaaaaaaaaaaaaaaaaaaaaaaa')
check('bad link message', await wait(`document.body.textContent.includes('Report unavailable')`))

// Sign back in, revoke
await go('#/overview'); await send('Page.reload'); await sleep(1500)
await fill('input[type=email]', email); await fill('input[type=password]', 'batch three phrase')
await click(`document.querySelector('.auth-submit')`)
check('signed back in', await wait(`!!document.querySelector('.shell')`))
await go('#/journal')
await wait(`!!document.querySelector('.report-list')`)
await evaluate(`window.confirm = () => true`)
await click(`document.querySelector('.report-list .icon-btn')`)
check('report deleted', await wait(`!document.querySelector('.report-list li')`))
r = await api(`/api/reports/shared/${link.split('/').pop()}`)
check('deleted link 404', r.status === 404, String(r.status))

// Accessibility, both themes
for (const theme of ['light', 'dark']) {
  await evaluate(`localStorage.setItem('vantiv-theme', JSON.stringify('${theme}'))`)
  for (const hash of ['#/overview', '#/watchlist', '#/trade/AAPL', '#/journal', '#/learn', '#/learn/stock-basics']) {
    v = await audit(hash, `document.documentElement.dataset.theme = '${theme}'`)
    check(`axe ${theme} ${hash}`, v.length === 0, JSON.stringify(v))
  }
}
await evaluate(`localStorage.setItem('vantiv-theme', JSON.stringify('light'))`)
await go('#/help'); await go('#/trade/AAPL'); await sleep(1500); await fullShot('b3-trade.png')
await go('#/journal'); await sleep(1000); await fullShot('b3-journal.png')
await go('#/overview'); await sleep(1500); await fullShot('b3-overview.png')

// Phone widths
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
for (const hash of ['#/overview', '#/trade/AAPL', '#/journal', '#/watchlist', '#/learn/stock-basics', link.slice(link.indexOf('#'))]) {
  await go('#/help'); await go(hash); await sleep(1200)
  const wide = await evaluate(`document.documentElement.scrollWidth`)
  check(`phone fits ${hash.slice(0, 20)}`, wide <= 392, String(wide))
}
await go('#/journal'); await sleep(1000); await fullShot('b3-m-journal.png')

check('no console errors', errors.length === 0, errors.slice(0, 5).join(' | '))
finish()
