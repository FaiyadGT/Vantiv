// The tools pages checked with axe in both themes and at phone width, with a class that has a student in it.
import { sleep, errors, send, evaluate, go, api, visit, audit, fullShot, check, finish, skipTour } from './lib.mjs'

await skipTour()
await go('#/overview')
const stamp = Date.now()
const teacher = { email: `pages-${stamp}@example.com`, password: 'batch four phrase' }
const signOut = () => api('/api/auth/logout', 'POST')
await api('/api/auth/register', 'POST', { ...teacher, display_name: 'Pat Teacher' })
const made = JSON.parse((await api('/api/classes', 'POST', { name: 'Period 3 Finance' })).body)
await api(`/api/classes/${made.id}/assignments`, 'POST', { kind: 'lesson', ref: 'stock-basics' })
await signOut()
await api('/api/auth/register', 'POST', { email: `pages-s-${stamp}@example.com`, password: 'batch four phrase', display_name: 'Sam Student' })
await api('/api/classes/join', 'POST', { code: made.code })
await signOut()
await api('/api/auth/login', 'POST', teacher)
await send('Page.reload'); await sleep(2000)
const classHash = `#/classes/${made.id}`
await visit(classHash)
check('class page has a student', await evaluate(`document.querySelector('.roster tbody th')?.textContent === 'Sam Student'`))

// Accessibility in both themes, every new page
for (const theme of ['light', 'dark']) {
  await evaluate(`localStorage.setItem('vantiv-theme', JSON.stringify('${theme}'))`)
  for (const hash of ['#/research/MSFT', '#/options/SPY', '#/planner', '#/glossary', '#/classes', classHash, '#/replay', '#/settings']) {
    const v = await audit(hash, `document.documentElement.dataset.theme = '${theme}'`)
    check(`axe ${theme} ${hash}`, v.length === 0, JSON.stringify(v))
  }
}
await evaluate(`localStorage.setItem('vantiv-theme', JSON.stringify('light'))`)
if (process.env.SCREENSHOTS) for (const [hash, file] of [['#/research/MSFT', 'b4-research.png'], ['#/options/SPY', 'b4-options.png'], ['#/planner', 'b4-planner.png'], ['#/replay', 'b4-replay.png'], [classHash, 'b4-class.png'], ['#/glossary', 'b4-glossary.png']]) {
  await visit(hash); await sleep(2000)
  if (hash.startsWith('#/options')) { await evaluate(`document.querySelector('.chain tr.atm .chain-btn')?.click()`); await sleep(500) }
  await fullShot(file)
}

// Phone widths
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
for (const hash of ['#/research/MSFT', '#/options/SPY', '#/planner', '#/replay', '#/classes', classHash, '#/glossary', '#/learn/review']) {
  await visit(hash); await sleep(1800)
  if (hash.startsWith('#/options')) { await evaluate(`document.querySelector('.chain tr.atm .chain-btn')?.click()`); await sleep(500) }
  const wide = await evaluate(`document.documentElement.scrollWidth`)
  check(`phone fits ${hash.slice(0, 22)}`, wide <= 392, String(wide))
}
if (process.env.SCREENSHOTS) {
  await visit('#/options/SPY'); await sleep(2000); await evaluate(`document.querySelector('.chain tr.atm .chain-btn')?.click()`); await sleep(500); await fullShot('b4-m-options.png')
  await visit('#/planner'); await sleep(1500); await fullShot('b4-m-planner.png')
}

check('no console errors', errors.length === 0, errors.slice(0, 5).join(' | '))
finish()
