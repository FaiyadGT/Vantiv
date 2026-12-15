const faqs = [
  { q: 'How does paper trading work?', a: 'Paper trading gives you a practice account with virtual money, $100,000 to start, so you can try placing trades without risking anything. Orders fill at the latest real market price VANTIV has, which may be delayed. A limit order waits until the price reaches your limit. A stop order (a stop-loss when selling, a buy stop when buying) waits until the price touches your stop and then fills at the market, so after a gap it can fill past your stop, just like a real one. Open orders are checked against every price since you placed them and can be cancelled until they fill. When you buy with a stop in your trade plan, VANTIV can place the stop-loss for you. You can only sell shares you own: short selling and margin aren’t available. Reset the account at the bottom of the Paper trading page to start over with $10k, $25k, $100k or $1M.' },
  { q: 'What is the trade journal for?', a: 'Writing down why you take a trade, and looking back at how it went, is how traders find their habits. Fill in the trade plan on the order ticket (setup, reasoning, stop and target), then review the trade on the Journal page after you close it: what happened, which mistakes you made and how well you stuck to the plan. The journal adds up your win rate, profit factor, best and worst setups and most common mistakes. Trades from before an account reset stay in the journal.' },
  { q: 'What does the trading coach do?', a: 'After you close a paper trade, the coach checks it against your trade plan and points out habits that cost traders money: no stop, moving or ignoring the stop, holding a loser too long, risking more than 2% of the account on one trade, or jumping back in right after a loss. It also points out what you did well and suggests lessons that cover your mistakes. If the site owner has turned it on, “Get a written review” gives a short written review of the trade; the trade’s details and your notes are sent to OpenRouter and the AI model provider it picks to write it. Some free model providers may keep or learn from what they’re sent, so only use it if you’re comfortable with that.' },
  { q: 'Why did a prompt stop my order?', a: 'Before an order is placed, VANTIV looks for patterns that often lead to bad trades: trading again right after a loss, placing several orders in a few minutes, buying a stock that just jumped, sizing up after a loss, risking too much, or passing a daily loss limit. The prompt explains what it saw and keeps “Place anyway” locked for a few seconds so you can think it over. You can always place the order afterwards, or choose “Don’t place it”.' },
  { q: 'Where do the headlines come from?', a: 'Headlines come from Yahoo Finance and link to the publisher’s site. They give context for price moves. They aren’t recommendations, and by the time you read a headline the market has usually already reacted to it.' },
  { q: 'Is this live market data?', a: 'Yes, by default. Prices and charts come from Yahoo Finance, Twelve Data or Tiingo, depending on what the site owner has set up and what you pick in Settings → Market data source. Quotes can be delayed by 15 minutes or more, so use them for learning, not trading. If live data can’t be loaded, VANTIV shows built-in sample prices instead and says so next to the prices.' },
  { q: 'Why does an index say “via SPY”?', a: 'Twelve Data and Tiingo don’t include index levels on their free plans, so VANTIV shows the ETF that tracks each index instead: SPY for the S&P 500, QQQ for the Nasdaq, DIA for the Dow and VIXY for volatility. The ETF moves with the index, but its price is in dollars per share, not index points.' },
  { q: 'How do I add or remove a symbol?', a: 'Use “Add symbol” on the Watchlist page, the + button on the Overview watchlist card, or type a ticker into search (Ctrl K) and choose “Add to watchlist”. Remove a symbol with the × at the end of its row; the confirmation message has an Undo button.' },
  { q: 'Is my learning progress saved?', a: 'Yes, to your account. Passing a lesson quiz marks the lesson complete, and every quiz and section test score is recorded with your best score and number of attempts. If the server can’t be reached for a moment, changes are kept in this browser and sent as soon as it’s back. Progress you made in this browser before it was saved to accounts is added to your account the first time you sign in.' },
  { q: 'Where is my watchlist saved?', a: 'In your account, so it follows you to any browser you sign in on. If the API stops responding while you’re signed in, changes are kept in this browser until it’s back. Settings shows which one is in use.' },
  { q: 'How do I sign in?', a: 'VANTIV opens on the sign-in screen. Enter your email and password, or switch to Create account and choose a password of at least 8 characters. Settings → Account lists your recent sign-ins so you can spot anything unfamiliar.' },
  { q: 'I forgot my password. What do I do?', a: 'Choose “Forgot password?” on the sign-in screen and enter your email. If email is set up on this site, you’ll get a link that works once, for 1 hour. If it isn’t, ask an administrator: they can create a one-time reset link for you from the Admin dashboard. Choosing a new password signs you out on every other device.' },
  { q: 'How do admins sign in?', a: 'Use the “Admin sign in” link on the sign-in screen (or go to #/admin) and enter an admin email and password. Admin accounts are created by the site owner from the server, not from the website. Once signed in, an Admin link appears in the sidebar.' },
  { q: 'Do I need an account?', a: 'Yes. Everything in VANTIV is behind sign-in. Your watchlist, display name, completed lessons, quiz and section test scores, and preferences (theme, chart range, Learn level filter, market data source) are all saved to your account, so they follow you to any device you sign in on.' },
  { q: 'How is my account protected?', a: 'Passwords are stored only as salted scrypt hashes, never in plain text. Your sign-in uses an HttpOnly cookie that page scripts can’t read, and repeated wrong passwords are temporarily blocked. Changing your password signs out every other browser, and you can delete your account at any time from Settings.' },
  { q: 'How do lessons and quizzes work?', a: 'Each lesson ends with five questions drawn from a larger bank: two easy, two medium and one hard. Your first answer to each question counts. Score 4 or more to mark the lesson complete. You can take a fresh set as often as you like.' },
  { q: 'Does VANTIV give investment advice?', a: 'No. VANTIV explains concepts and helps you organise your research. It does not make personalised recommendations. Investing involves risk, including the loss of money you invest.' },
  { q: 'Why does the market status ignore holidays?', a: 'The open/closed indicator uses regular US equity hours (9:30 AM – 4:00 PM Eastern, Monday to Friday). Exchange holidays and early closes aren’t included yet.' },
]

const shortcuts = [
  ['Ctrl K  /  ⌘ K', 'Search pages, lessons and symbols'],
  ['↑  ↓  Enter', 'Move through and pick search results'],
  ['Esc', 'Close a dialog or search'],
  ['←  →', 'Step through a focused chart (hold Shift for bigger steps)'],
]

export function Help() {
  return <div className="page narrow">
    <header className="page-head"><div><h1>Help</h1><p className="page-sub">Answers to common questions about this workspace.</p></div></header>
    <section className="card faq">
      {faqs.map((item) => <details key={item.q}><summary>{item.q}</summary><p>{item.a}</p></details>)}
    </section>
    <section className="card">
      <div className="card-head"><h2>Keyboard shortcuts</h2></div>
      <table className="table compact"><tbody>{shortcuts.map(([keys, action]) => <tr key={keys}><td><kbd>{keys}</kbd></td><td>{action}</td></tr>)}</tbody></table>
    </section>
  </div>
}
