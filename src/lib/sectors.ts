// Sector and asset type for common US tickers, used by the portfolio view. Anything not listed shows as
// "Unclassified" rather than a guess. Sectors follow the 11 GICS sectors; ETFs are grouped by what they hold.
export type AssetType = 'Stock' | 'ETF'
export type Classification = { sector: string; type: AssetType | 'Unclassified' }

const S = (sector: string, symbols: string) => symbols.split(' ').map((s) => [s, { sector, type: 'Stock' as const }] as const)
const E = (sector: string, symbols: string) => symbols.split(' ').map((s) => [s, { sector, type: 'ETF' as const }] as const)

const table = new Map<string, Classification>([
  ...S('Information Technology', 'AAPL MSFT NVDA AMD AVGO ORCL CRM ADBE CSCO INTC QCOM TXN IBM NOW INTU AMAT MU LRCX KLAC ADI PANW SNPS CDNS ANET PLTR SMCI DELL HPQ HPE MRVL CRWD FTNT WDAY SNOW NET SHOP ARM TSM ASML ACN'),
  ...S('Communication Services', 'GOOGL GOOG META NFLX DIS CMCSA T VZ TMUS CHTR EA TTWO SPOT RBLX PINS SNAP WBD PARA'),
  ...S('Consumer Discretionary', 'AMZN TSLA HD MCD NKE SBUX LOW BKNG TJX CMG ABNB GM F MAR ORLY AZO ROST YUM LULU DPZ UBER DASH EBAY ETSY RIVN LCID'),
  ...S('Consumer Staples', 'COST WMT PG KO PEP PM MO MDLZ CL KHC GIS TGT KR DG DLTR EL STZ'),
  ...S('Financials', 'JPM V MA BAC WFC GS MS C SCHW BLK AXP SPGI PYPL COF USB PNC TFC CB MMC PGR BRK.B BRK.A HOOD SOFI COIN'),
  ...S('Health Care', 'UNH JNJ LLY ABBV MRK PFE TMO ABT DHR BMY AMGN GILD CVS ISRG MDT SYK VRTX REGN ZTS CI ELV HCA MRNA BIIB NVO'),
  ...S('Industrials', 'BA CAT GE HON UPS RTX LMT DE UNP MMM ADP FDX NOC GD CSX ETN EMR WM ITW'),
  ...S('Energy', 'XOM CVX COP SLB EOG OXY PSX MPC VLO KMI WMB HAL'),
  ...S('Utilities', 'NEE DUK SO D AEP EXC SRE XEL PCG'),
  ...S('Real Estate', 'PLD AMT EQIX CCI SPG O PSA WELL DLR'),
  ...S('Materials', 'LIN SHW APD FCX NEM ECL DOW NUE DD'),
  ...E('Broad market (ETF)', 'SPY VOO IVV VTI ITOT SCHB DIA RSP VT VXUS VEA VWO EFA EEM IWM IJH MDY'),
  ...E('Growth & tech (ETF)', 'QQQ QQQM VGT XLK SMH SOXX ARKK VUG IWF SCHG'),
  ...E('Sector (ETF)', 'XLF XLE XLV XLY XLP XLI XLB XLU XLRE XLC VNQ KRE XBI'),
  ...E('Dividend & value (ETF)', 'SCHD VYM DVY VTV IWD HDV JEPI'),
  ...E('Bonds (ETF)', 'BND AGG TLT IEF SHY LQD HYG TIP VCIT BIL SGOV'),
  ...E('Commodities (ETF)', 'GLD IAU SLV USO DBC'),
  ...E('Volatility (ETF)', 'VIXY UVXY'),
])

export function classify(symbol: string): Classification {
  return table.get(symbol.toUpperCase()) ?? { sector: 'Unclassified', type: 'Unclassified' }
}
export const isKnown = (symbol: string) => table.has(symbol.toUpperCase())
