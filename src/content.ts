import { additionalQuizQuestions, type QuizQuestion } from './quizQuestions'
import { advancedLessons, advancedQuizBank } from './contentAdvanced'
import { expandedQuizBank } from './quizExpanded'
import { coreLessons, coreQuizBank } from './contentCore'

export type TopicId = 'investing' | 'etfs' | 'costs' | 'trading' | 'risk' | 'research' | 'technical' | 'valuation' | 'portfolio' | 'bonds' | 'options'
export type Level = 'Beginner' | 'Intermediate' | 'Advanced'
export const levels: Level[] = ['Beginner', 'Intermediate', 'Advanced']

export const topics: { id: TopicId; name: string; note: string }[] = [
  { id: 'investing', name: 'Investing basics', note: 'Stocks, risk and diversification' },
  { id: 'etfs', name: 'ETFs & funds', note: 'Pooled investments and their costs' },
  { id: 'costs', name: 'Taxes & costs', note: 'Fees, spreads, capital gains and net returns' },
  { id: 'trading', name: 'Market mechanics & orders', note: 'Exchanges, indices, trading styles and order types' },
  { id: 'risk', name: 'Risk & psychology', note: 'Position sizing, risk-to-reward and sticking to a plan' },
  { id: 'research', name: 'Fundamental analysis', note: 'Filings, statements and news' },
  { id: 'technical', name: 'Technical analysis', note: 'Charts, trends, support, resistance and indicators' },
  { id: 'valuation', name: 'Valuation & analysis', note: 'Multiples, DCF and earnings quality' },
  { id: 'portfolio', name: 'Portfolio & risk', note: 'Risk metrics, allocation and behaviour' },
  { id: 'bonds', name: 'Bonds & rates', note: 'Yields, duration and the yield curve' },
  { id: 'options', name: 'Options & leverage', note: 'Options, margin and short selling' },
]

export type LessonSection = { heading: string; body: string; example?: string[] }

export type Lesson = {
  id: string; path: TopicId; title: string; minutes: number; level: Level; description: string;
  sections: LessonSection[]; takeaways: string[]; sources: { label: string; url: string }[];
  /** Lessons worth reading first. */
  prereqs?: string[]
}

const foundationLessons: Lesson[] = [
  { id: 'stock-basics', path: 'investing', title: 'Stocks: owning a piece of a company', minutes: 6, level: 'Beginner', description: 'Learn what a share represents and why stock prices move.', sections: [
    { heading: 'A share is a slice of ownership', body: 'When a company issues common stock, each share represents a fractional ownership interest. Shareholders may have voting rights and may receive dividends, but neither is guaranteed for every stock.' },
    { heading: 'Why prices move', body: 'Stock prices are set in markets where buyers and sellers meet. Expectations about a company, its industry, the economy, and investor sentiment can all affect demand and price. A rising price is not proof that a company is financially healthy.' },
    { heading: 'Understand the risk', body: 'A stock can lose value, and you can lose some or all of the money invested. Research the business, consider your time horizon and risk tolerance, and avoid treating past performance as a promise about future results.' },
  ], takeaways: ['A stock represents an ownership interest in a company.', 'Prices reflect changing supply, demand, and expectations.', 'Stocks carry risk, including the possibility of losing your investment.'], sources: [{ label: 'Investor.gov: Stocks', url: 'https://www.investor.gov/introduction-investing/investing-basics/investment-products/stocks' }] },
  { id: 'etf-basics', path: 'etfs', title: 'ETFs: a basket you can trade', minutes: 7, level: 'Beginner', description: 'See how exchange-traded funds pool investments and trade.', sections: [
    { heading: 'One fund, many holdings', body: 'An ETF pools money from investors and holds a portfolio of assets according to its objectives. That portfolio might include stocks, bonds, or other investments. The fund’s prospectus explains its strategy, holdings approach, risks, and costs.' },
    { heading: 'Exchange-traded during the day', body: 'ETF shares trade on an exchange throughout the trading day. Their market price can be above or below the fund’s net asset value (NAV), which is calculated from the underlying holdings.' },
    { heading: 'A fund is not automatically diversified', body: 'A broad fund may hold many securities, but a narrowly focused fund can concentrate in one industry, theme, or asset. Check its holdings and investment objective instead of relying on the ETF label alone.' },
  ], takeaways: ['Review the fund’s objective, holdings, and prospectus.', 'ETF market price can differ from NAV.', 'Narrowly focused ETFs may not provide broad diversification.'], sources: [{ label: 'Investor.gov: ETFs', url: 'https://www.investor.gov/introduction-investing/investing-basics/investment-products/mutual-funds-and-exchange-traded-2' }, { label: 'SEC: ETF characteristics', url: 'https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-24' }] },
  { id: 'fees', path: 'etfs', title: 'ETF fees and the prospectus', minutes: 5, level: 'Beginner', description: 'Find common fund costs and where they are disclosed.', sections: [
    { heading: 'Costs affect returns', body: 'Funds have operating expenses and may have other shareholder or transaction costs. These expenses reduce the return investors receive. Compare funds using the fee table in each prospectus and look beyond a headline expense ratio.' },
    { heading: 'Where to look', body: 'A fund’s prospectus includes standardized fee disclosures and describes its objectives, strategies, and risks. Brokerage or intermediary charges may be separate from fund operating expenses.' },
  ], takeaways: ['Fund expenses reduce the returns investors receive.', 'Read the prospectus fee table and risk disclosures.', 'Costs can come from the fund and from the brokerage account.'], sources: [{ label: 'SEC: Fund fees and expenses', url: 'https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins/mutual-fund-and-etf-fees-and-expenses-investor-bulletin' }] },
  { id: 'diversification', path: 'investing', title: 'Risk, time horizon & diversification', minutes: 8, level: 'Beginner', description: 'Explore ways investors think about risk and spreading exposure.', sections: [
    { heading: 'Risk depends on the goal', body: 'Investment risk includes the possibility that an investment loses value or that its return does not meet a goal. Time horizon, financial situation, and ability to tolerate losses matter when evaluating risk.' },
    { heading: 'Spread exposure thoughtfully', body: 'Diversification means spreading investments across assets and sectors. It can reduce the impact of one holding performing poorly, but it cannot guarantee a profit or prevent losses in a broad market decline.' },
    { heading: 'Look through funds', body: 'Owning multiple funds does not necessarily mean owning different underlying investments. Compare holdings, sectors, and asset classes to understand where exposures overlap.' },
  ], takeaways: ['Match risk considerations to the goal and time horizon.', 'Diversification can reduce concentration risk, not eliminate risk.', 'Check fund holdings for overlap.'], sources: [{ label: 'Investor.gov: Asset allocation & diversification', url: 'https://www.investor.gov/introduction-investing/getting-started/asset-allocation' }] },
  { id: 'orders', path: 'trading', title: 'Market orders and limit orders', minutes: 6, level: 'Beginner', description: 'Compare execution priority with price control.', sections: [
    { heading: 'Market orders', body: 'A market order generally prioritizes execution, but the execution price is not guaranteed. In a fast or thinly traded market, the final price can differ from the quote you saw when placing the order.' },
    { heading: 'Limit orders', body: 'A limit order sets the highest price you are willing to pay to buy, or the lowest price you are willing to accept to sell. It may not execute if the market does not reach your limit.' },
    { heading: 'Check the order details', body: 'Order behavior can depend on the order type, duration, venue, and market conditions. Make sure you understand the instructions shown by your brokerage before submitting an order.' },
  ], takeaways: ['Market orders do not guarantee a specific execution price.', 'Limit orders set a price boundary but may remain unfilled.', 'Order types can behave differently in fast-moving markets.'], sources: [{ label: 'FINRA: Order types', url: 'https://www.finra.org/investors/investing/investment-products/stocks/order-types' }, { label: 'FINRA: Market liquidity', url: 'https://syndication.finra.org/content/understanding-market-liquidity-and-your-investments' }] },
  { id: 'liquidity', path: 'trading', title: 'Liquidity, volume & the bid-ask spread', minutes: 5, level: 'Beginner', description: 'Understand how easy it may be to trade near a quoted price.', sections: [
    { heading: 'What liquidity means', body: 'Liquidity describes how readily an asset can be bought or sold near a fair market price. Trading volume is one clue about activity, but it does not guarantee that a large order can be filled without affecting price.' },
    { heading: 'The spread is a cost to notice', body: 'The bid is the highest displayed price buyers are offering and the ask is the lowest displayed price sellers are requesting. The difference is the bid-ask spread. A wider spread can make entering or exiting a position more costly.' },
  ], takeaways: ['Liquidity can vary by security and market conditions.', 'Volume alone does not capture all liquidity risk.', 'Pay attention to the bid-ask spread as well as the last-traded price.'], sources: [{ label: 'FINRA: Understanding market liquidity', url: 'https://syndication.finra.org/content/understanding-market-liquidity-and-your-investments' }] },
  { id: 'trading-risk', path: 'risk', title: 'Trading risk and common pitfalls', minutes: 8, level: 'Beginner', description: 'Build a checklist for volatility, leverage, and emotional decisions.', sections: [
    { heading: 'Volatility cuts both ways', body: 'A price that moves quickly can create gains or losses quickly. A plan should account for the possibility that a trade moves against you, gaps past a desired exit price, or cannot be closed at the price you expected.' },
    { heading: 'Know what leverage changes', body: 'Borrowing to invest or using leveraged products can magnify both gains and losses. You may lose more than your initial contribution in some leveraged arrangements. Understand the product and account terms before considering them.' },
    { heading: 'Slow down the decision', body: 'Avoid making decisions from a headline or a single chart pattern. Write down the reason for a trade, what would change your view, and the maximum loss you can accept before acting.' },
  ], takeaways: ['Fast price moves can make execution and losses less predictable.', 'Leverage increases exposure and can magnify losses.', 'A written thesis can help separate a plan from an impulse.'], sources: [{ label: 'Investor.gov: Investment products and risks', url: 'https://www.investor.gov/introduction-investing/investing-basics/investment-products' }] },
  { id: 'filings', path: 'research', title: 'Start with company filings', minutes: 7, level: 'Beginner', description: 'Use primary documents to verify what a company reports.', sections: [
    { heading: 'What filings can tell you', body: 'Public companies file periodic reports and other disclosures. Annual and quarterly reports describe the business, financial results, risk factors, and management’s discussion. These documents are a useful starting point for company research.' },
    { heading: 'Read beyond the headline', body: 'Compare results across periods, note changes in reported risks, and check how management explains the numbers. A filing is not a forecast or a guarantee; it is one source to weigh alongside other evidence.' },
    { heading: 'Keep a source trail', body: 'Record the filing type, reporting period, and publication date. This helps distinguish current information from older material when reviewing a company over time.' },
  ], takeaways: ['Use company filings as primary-source material.', 'Compare periods and read reported risks, not just headlines.', 'Track the date and period for each source.'], sources: [{ label: 'SEC EDGAR company filings', url: 'https://www.sec.gov/edgar/search/' }] },
  { id: 'statements', path: 'research', title: 'A first look at financial statements', minutes: 9, level: 'Beginner', description: 'Learn what the income statement, balance sheet, and cash flow statement show.', sections: [
    { heading: 'Income statement', body: 'The income statement summarizes revenue, expenses, and profit or loss over a period. Compare trends and margins over time, and remember that accounting profit is not the same as cash generated.' },
    { heading: 'Balance sheet', body: 'The balance sheet reports assets, liabilities, and shareholders’ equity at a point in time. It can help you understand a company’s resources and obligations.' },
    { heading: 'Cash flow statement', body: 'The cash flow statement groups cash movements from operating, investing, and financing activities. Read the three statements together; no single line item tells the whole story.' },
  ], takeaways: ['The three statements describe different but connected views.', 'Compare figures over time and in context.', 'Financial statements are historical reporting, not a promise of future performance.'], sources: [{ label: 'SEC EDGAR company filings', url: 'https://www.sec.gov/edgar/search/' }] },
  { id: 'news-context', path: 'research', title: 'Put market news in context', minutes: 5, level: 'Beginner', description: 'Check sources, dates, and the difference between facts and interpretation.', sections: [
    { heading: 'Find the original source', body: 'When an article describes a company announcement, look for the original filing, earnings release, or transcript. Headlines can compress nuance, and summaries may omit important context.' },
    { heading: 'Separate fact from opinion', body: 'Identify which statements are reported facts, which are company guidance, and which are an author’s interpretation. Verify dates and reporting periods before comparing claims.' },
  ], takeaways: ['Verify important claims against original documents.', 'Check publication dates and reporting periods.', 'Treat commentary as interpretation, not confirmed fact.'], sources: [{ label: 'SEC EDGAR company filings', url: 'https://www.sec.gov/edgar/search/' }] },
]

const core = (id: string) => coreLessons.filter((l) => l.id === id)
/** Reading order: each core lesson sits next to the foundation lesson it builds on or introduces. */
export const lessons: Lesson[] = [
  ...foundationLessons.flatMap((l) => l.id === 'orders' ? [...core('market-mechanics'), l, ...core('stop-orders')]
    : l.id === 'trading-risk' ? [l, ...core('position-sizing'), ...core('trading-plan')]
    : l.id === 'news-context' ? [l, ...core('chart-reading'), ...core('indicators')]
    : l.id === 'fees' ? [l, ...core('trading-costs'), ...core('capital-gains')] : [l]),
  ...advancedLessons,
].sort((a, b) => topics.findIndex((t) => t.id === a.path) - topics.findIndex((t) => t.id === b.path))

export const quizBank: Record<string, QuizQuestion[]> = {
  'stock-basics': [
    { prompt: 'What does a share of common stock represent?', options: ['A small ownership interest in a company', 'A guaranteed payment from a company', 'A loan that must be repaid on a set date'], answer: 0, explanation: 'Common stock represents an ownership interest. Dividends and gains are not guaranteed.' },
    { prompt: 'A stock rose over the past year. What can you conclude about next year?', options: ['It will rise by at least the same amount', 'Past performance alone cannot predict future returns', 'It cannot lose value now'], answer: 1, explanation: 'Past performance does not guarantee future results. A stock can rise or fall.' },
  ],
  'etf-basics': [
    { prompt: 'What does an ETF generally do?', options: ['Pool investor money into a portfolio of assets', 'Guarantee a fixed return', 'Hold only cash'], answer: 0, explanation: 'ETFs pool investors’ money into a portfolio. The assets and risks depend on the specific fund.' },
    { prompt: 'Can you assume every ETF is broadly diversified?', options: ['Yes, every ETF holds the whole market', 'No, some ETFs focus narrowly on a sector or theme', 'Yes, if it trades during the day'], answer: 1, explanation: 'Some ETFs are concentrated. Check the fund’s holdings and investment objective.' },
  ],
  fees: [
    { prompt: 'Where can you find a fund’s standardized fee disclosures?', options: ['In its prospectus fee table', 'Only in a daily price chart', 'Fees are never disclosed'], answer: 0, explanation: 'The prospectus includes a standardized fee table. Other brokerage charges may be separate.' },
    { prompt: 'What happens to returns when a fund has expenses?', options: ['Expenses can reduce the investor’s return', 'Expenses increase the fund’s return', 'Expenses only apply when the fund loses money'], answer: 0, explanation: 'Fund expenses are paid from fund assets or by investors and reduce returns.' },
  ],
  diversification: [
    { prompt: 'What is diversification intended to do?', options: ['Reduce concentration in one investment or area', 'Guarantee that a portfolio cannot lose money', 'Make every investment move the same way'], answer: 0, explanation: 'Diversification can reduce concentration risk, but it cannot guarantee a profit or prevent losses.' },
    { prompt: 'You own three funds. What is a useful next research step?', options: ['Assume they hold different companies', 'Compare their underlying holdings for overlap', 'Choose the fund with the highest recent return'], answer: 1, explanation: 'Funds can own many of the same securities. Comparing holdings helps reveal overlap.' },
  ],
  orders: [
    { prompt: 'What is a trade-off of a limit order?', options: ['It may not execute if the market never reaches its limit', 'It always executes immediately', 'It guarantees the best available price'], answer: 0, explanation: 'A limit order sets a price boundary, but may remain unfilled.' },
  ],
  liquidity: [
    { prompt: 'What does a wider bid-ask spread usually signal?', options: ['A larger gap between displayed buyer and seller prices', 'A guaranteed price increase', 'That the asset has no risk'], answer: 0, explanation: 'The spread is the gap between the bid and ask. A wider spread can make trading more costly.' },
    { prompt: 'Does high trading volume guarantee that a large order will have no price impact?', options: ['Yes, volume eliminates liquidity risk', 'No, liquidity can vary and orders can still affect price', 'Yes, if the asset is an ETF'], answer: 1, explanation: 'Volume is only one clue. Liquidity and price impact also depend on conditions and order size.' },
  ],
  'trading-risk': [
    { prompt: 'What can leverage do to investment outcomes?', options: ['Magnify gains and losses', 'Remove the possibility of loss', 'Guarantee a fixed return'], answer: 0, explanation: 'Leverage increases exposure and can magnify losses as well as gains.' },
    { prompt: 'Which is a useful step before making a trade?', options: ['Write down the reason and what would change your view', 'Trade immediately after seeing a headline', 'Assume a stop price guarantees the final exit price'], answer: 0, explanation: 'A written thesis can help you make deliberate decisions. Execution prices are not always guaranteed.' },
  ],
  filings: [
    { prompt: 'What is a company filing useful for?', options: ['Reviewing company-reported results, risks, and disclosures', 'Knowing a stock’s guaranteed future price', 'Replacing all other research'], answer: 0, explanation: 'Filings are primary-source disclosures, not forecasts or guarantees.' },
    { prompt: 'When comparing two company reports, what should you note?', options: ['The reporting period and publication date', 'Only the headline', 'The order in which search results appear'], answer: 0, explanation: 'Dates and reporting periods help keep comparisons accurate and current.' },
  ],
  statements: [
    { prompt: 'Which statement summarizes revenue and expenses over a period?', options: ['Income statement', 'Balance sheet', 'Watchlist'], answer: 0, explanation: 'The income statement reports revenue, expenses, and profit or loss over a period.' },
    { prompt: 'How should you read a company’s three main financial statements?', options: ['Together, because each shows a different connected view', 'Use just one and ignore the rest', 'As a guarantee of future performance'], answer: 0, explanation: 'Income, balance sheet, and cash flow statements provide complementary information.' },
  ],
  'news-context': [
    { prompt: 'A headline describes a major company announcement. What is a strong next step?', options: ['Look for the original filing or company release', 'Trade based only on the headline', 'Assume the headline includes every important detail'], answer: 0, explanation: 'Original documents help verify what was announced and provide context a headline may omit.' },
    { prompt: 'When reading commentary, what should you distinguish?', options: ['Reported facts from interpretation or opinion', 'The page color from the headline', 'Today’s price from a guaranteed future price'], answer: 0, explanation: 'Commentary is analysis. Separate it from reported facts and verify important claims.' },
  ],
}

for (const extra of [additionalQuizQuestions, advancedQuizBank, expandedQuizBank, coreQuizBank]) {
  Object.entries(extra).forEach(([lessonId, questions]) => {
    quizBank[lessonId] = [...(quizBank[lessonId] || []), ...questions]
  })
}
