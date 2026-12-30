// src/company.ts
// Finds the Wikipedia article and price for a company, or anything else that is traded, the AI has identified.
import { getBenchmark, isStockIndex } from './explanation';
import { fetchImage, findArticle, getJson, words, type ArticleQuery, type Claim, type Claims } from './wiki';

interface Quote {
  symbol: string;
  quoteType: string;
  longname?: string;
  shortname?: string;
}

export interface StockInfo {
  symbol: string;
  label: string; // names the price on the card
  price: string; // formatted with its currency; indexes have none
  changePercent: number; // over the charted month
  change: string; // the same, formatted
  points: number[];
  url: string;
}

export interface CompanyInfo {
  wikiUrl: string | null;
  photo: string | null; // data: URL
  stock: StockInfo | null; // null for private companies
}

const LEGAL_SUFFIX = /[\s,]+(inc|incorporated|corp|corporation|co|company|ltd|limited|plc|llc|ag|se|sa|nv|holdings?)\.?$/i;

function baseName(name: string): string {
  let result = name.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  while (LEGAL_SUFFIX.test(result)) result = result.replace(LEGAL_SUFFIX, '');
  return result;
}
const sameName = (a: string, b: string) => words(baseName(a)).join(' ') === words(baseName(b)).join(' ');

const usable = (claims: Claims, property: string) =>
  (claims[property] || []).filter((c) => c.rank !== 'deprecated' && c.mainsnak?.datavalue);
const hasEnded = (claim: Claim) => Boolean(claim.qualifiers?.P582);

const isCompanyItem = (claims: Claims) =>
  // stock exchange, industry, legal form
  ['P414', 'P452', 'P1454'].some((property) => usable(claims, property).length > 0);

async function fetchLogo(claims: Claims): Promise<string | null> {
  const logos = usable(claims, 'P154').filter((c) => !hasEnded(c));
  const logo = logos.find((c) => c.rank === 'preferred') || logos[0];
  if (!logo) return null;
  const data = await getJson('commons.wikimedia.org', {
    action: 'query',
    titles: `File:${logo.mainsnak?.datavalue?.value}`,
    prop: 'imageinfo',
    iiprop: 'url',
    iiurlwidth: '330',
  });
  const url = data.query?.pages?.[0]?.imageinfo?.[0]?.thumburl;
  return url ? fetchImage(url) : null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped API response
async function getYahoo(path: string): Promise<any> {
  const res = await fetch(`https://query1.finance.yahoo.com${path}`, {
    credentials: 'omit',
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`Yahoo Finance error (${res.status})`);
  return res.json();
}

/** Wikidata must confirm the listing, so a private company never gets a namesake's price. */
async function findSymbol(name: string, claims: Claims): Promise<string | null> {
  const listings = usable(claims, 'P414');
  if (listings.length === 0) return null;
  // Ended listings count too: Google's symbol lives on under Alphabet
  const tickers = new Set(
    listings.flatMap((c) => (c.qualifiers?.P249 || []).map((q) => String(q.datavalue?.value).toUpperCase()))
  );
  const data = await getYahoo(`/v1/finance/search?quotesCount=10&newsCount=0&q=${encodeURIComponent(baseName(name))}`);
  const shares = ((data.quotes || []) as Quote[]).filter((q) => q.quoteType === 'EQUITY');
  const match =
    // Yahoo adds the exchange after a dot, e.g. RELIANCE.NS
    shares.find((q) => tickers.has(q.symbol.toUpperCase()) || tickers.has(q.symbol.toUpperCase().split('.')[0])) ||
    // The symbol can be missing or out of date on Wikidata
    (listings.some((c) => !hasEnded(c)) &&
      shares.find((q) => sameName(q.longname || q.shortname || '', name)));
  return match ? match.symbol : null;
}

// Some exchanges quote in hundredths, e.g. pence in London
const MINOR_UNITS: Record<string, string> = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS', USX: 'USD' };

function formatPrice(price: number, currency: string, decimals = 2): string {
  const major = MINOR_UNITS[currency];
  // Some coins cost a tiny fraction of a cent
  const digits = price < 0.01 ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: decimals };
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: major || currency, ...digits })
      .format(major ? price / 100 : price);
  } catch {
    return `${price.toFixed(2)} ${currency || ''}`.trim();
  }
}

const nameWords = (name: string) =>
  words(name.replace(/\(.*?\)/g, ' ')).filter((w) => !['the', 'index', 'stock', 'market'].includes(w));

async function findIndexSymbol(name: string): Promise<string | null> {
  const wanted = nameWords(name);
  // Yahoo's search depends on word order: Bank Nifty is listed as NIFTY BANK
  return (await searchIndex(wanted)) || (wanted.length === 2 ? searchIndex([...wanted].reverse()) : null);
}

async function searchIndex(wanted: string[]): Promise<string | null> {
  if (wanted.length === 0) return null;
  const data = await getYahoo(`/v1/finance/search?quotesCount=10&newsCount=0&q=${encodeURIComponent(wanted.join(' '))}`);
  const matches = ((data.quotes || []) as Quote[])
    .filter((q) => q.quoteType === 'INDEX')
    .map((q) => ({ symbol: q.symbol, found: nameWords(q.longname || q.shortname || '') }))
    .filter(({ symbol, found }) =>
      symbol.toUpperCase() === `^${wanted.join('').toUpperCase()}` || wanted.every((w) => found.includes(w)))
    // Fewest extra words first, so variants like "Total Return" lose to the main index
    .sort((a, b) => a.found.length - b.found.length);
  return matches[0]?.symbol ?? null;
}

// Quoted as an interest rate rather than a price
const YIELDS = new Set(['^IRX', '^FVX', '^TNX', '^TYX', '2YY=F', '5YY=F', '10Y=F', '30Y=F']);

interface Chart {
  meta: {
    symbol: string;
    instrumentType: string;
    currency: string;
    regularMarketPrice: number;
    priceHint?: number;
    longName?: string;
    shortName?: string;
  };
  points: number[];
}

async function fetchChart(symbol: string): Promise<Chart | null> {
  const data = await getYahoo(`/v8/finance/chart/${encodeURIComponent(symbol)}?range=1mo&interval=1d`);
  const result = data.chart?.result?.[0];
  const price = result?.meta?.regularMarketPrice;
  // Days without trading come back as null
  const points: number[] = (result?.indicators?.quote?.[0]?.close || []).filter((p: unknown) => typeof p === 'number');
  if (typeof price !== 'number' || points.length < 2) return null;
  points[points.length - 1] = price;
  return { meta: result.meta, points };
}

const cleanSymbol = (symbol: string) =>
  // Yahoo's codes for funds without a symbol mean nothing to a reader
  /^0P/.test(symbol) ? 'NAV' : symbol.replace(/^\^|=[XF]$/g, '').replace(/\d+(?=-USD$)/, ''); // UNI7083-USD

function toStock(symbol: string, { meta, points }: Chart, name?: string): StockInfo {
  const { instrumentType: type, regularMarketPrice: price, shortName } = meta;
  const isYield = YIELDS.has(symbol);
  const changePercent = (price / points[0] - 1) * 100;
  const difference = price - points[0];
  const plain = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const isRate = type === 'CURRENCY' || type === 'CRYPTOCURRENCY';
  // Symbols like GC=F say little, and Yahoo's names for these are short
  const isCryptic = (type === 'FUTURE' || type === 'CURRENCY') && shortName && shortName.length <= 24;
  return {
    symbol,
    label: name ? `e.g. ${name}` : isCryptic ? shortName : cleanSymbol(symbol),
    price: isYield
      ? `${plain.format(price)}%`
      : type === 'INDEX'
        ? plain.format(price)
        : formatPrice(price, meta.currency, isRate && price < 10 ? Math.max(2, meta.priceHint ?? 2) : 2),
    changePercent,
    // A yield going from 4% to 5% is up by 1 point, not by 25%
    change: (difference >= 0 ? '+' : '−') +
      (isYield ? `${Math.abs(difference).toFixed(2)} pts` : `${Math.abs(changePercent).toFixed(1)}%`),
    points,
    url: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`,
  };
}

async function fetchStock(symbol: string | null, name?: string): Promise<StockInfo | null> {
  const chart = symbol ? await fetchChart(symbol) : null;
  return chart && toStock(symbol!, chart, name);
}

const FUND_WORDS = new Set(['fund', 'funds', 'etf', 'trust', 'reit', 'inc', 'ltd', 'limited', 'corp', 'corporation', 'coin', 'token', 'usd']);
const mainWords = (name: string) => nameWords(name).filter((w) => w.length > 1 && !FUND_WORDS.has(w));

/** Whether most words of the shorter name are in the other. Ether counts as Ethereum. */
function similarName(a: string, b: string): boolean {
  const [short, long] = [mainWords(a), mainWords(b)].sort((x, y) => x.length - y.length);
  const same = (x: string, y: string) =>
    x === y || (Math.min(x.length, y.length) > 3 && (x.startsWith(y) || y.startsWith(x)));
  return short.filter((x) => long.some((y) => same(x, y))).length > short.length / 2;
}

/** The AI can misremember a symbol, so what Yahoo calls it has to fit the title. */
async function fetchTicker(ticker: string | undefined, title: string): Promise<{ stock: StockInfo; type: string } | null> {
  const symbol = (ticker || '').trim().toUpperCase();
  if (!/^[A-Z0-9^][A-Z0-9.=&-]{0,24}$/.test(symbol)) return null;
  const chart = await fetchChart(symbol);
  if (!chart) return null;
  const { instrumentType: type, longName = '', shortName = '' } = chart.meta;
  const trusted =
    // Named after a contract or currency pair, which can look nothing like the title
    type === 'FUTURE' || type === 'CURRENCY' || YIELDS.has(symbol) ||
    words(title).join('') === words(symbol.split(/[.-]/)[0]).join('') ||
    similarName(title, longName) || similarName(title, shortName);
  return trusted ? { stock: toStock(symbol, chart), type } : null;
}

/** For funds and coins whose symbol the AI doesn't know, such as Indian mutual funds. */
async function findSymbolByName({ title, subtitle = '' }: ArticleQuery): Promise<string | null> {
  const wanted = mainWords(title);
  if (wanted.length === 0) return null;
  const types = /\b(funds?|etfs?|trust)\b/i.test(`${title} ${subtitle}`) ? ['ETF', 'MUTUALFUND'] : ['CRYPTOCURRENCY'];
  // Yahoo often finds nothing when the name includes "Fund"
  for (const q of new Set([title.replace(/\(.*?\)/g, ' ').trim(), wanted.join(' ')])) {
    const data = await getYahoo(`/v1/finance/search?quotesCount=10&newsCount=0&q=${encodeURIComponent(q)}`);
    const matches = ((data.quotes || []) as Quote[])
      .filter((quote) => types.includes(quote.quoteType))
      .map((quote) => ({ symbol: quote.symbol, found: mainWords(quote.longname || quote.shortname || '') }))
      .filter(({ found }) => wanted.every((w) => found.includes(w)))
      .sort((a, b) => a.found.length - b.found.length);
    if (matches.length) return matches[0].symbol;
  }
  return null;
}

export interface MarketQuery extends ArticleQuery {
  ticker?: string;
}

/** The article must match both the name and the explanation. */
export async function lookupCompany(query: MarketQuery): Promise<CompanyInfo | null> {
  const shortName = baseName(query.title);
  const byTicker = fetchTicker(query.ticker, query.title).catch(() => null);
  const findCompany = async () =>
    // "Inc." and the like tell namesakes apart, e.g. Apple Inc. and Apple Corps
    (await findArticle(query, isCompanyItem)) ||
    (shortName !== query.title ? findArticle({ ...query, title: shortName }, isCompanyItem) : null);
  // The price can still be shown when Wikipedia is unavailable
  const found = await findCompany().catch(() => null);
  if (!found) {
    const stock = (await byTicker)?.stock;
    return stock ? { wikiUrl: null, photo: null, stock } : null;
  }
  const { page, claims } = found;
  // The card is still useful if either of these fails
  const [logo, listed, other] = await Promise.all([
    fetchLogo(claims).catch(() => null),
    findSymbol(page.title, claims).then((symbol) => fetchStock(symbol)).catch(() => null),
    byTicker,
  ]);
  // Without a listing on Wikidata, shares found by symbol probably belong to a namesake
  const isListed = usable(claims, 'P414').some((c) => !hasEnded(c));
  const stock = listed || (other && (isListed || other.type !== 'EQUITY') ? other.stock : null);
  const photo = logo || (page.thumbnail ? await fetchImage(page.thumbnail.source).catch(() => null) : null);
  return { wikiUrl: page.fullurl, photo, stock };
}

/** Funds, indexes, commodities, currencies and so on. The price can appear without an article. */
export async function lookupMarket(query: MarketQuery): Promise<CompanyInfo | null> {
  const article = findArticle(query, () => true, 'P31').catch(() => null);

  const findStock = async (): Promise<StockInfo | null> => {
    const benchmark = getBenchmark(query);
    if (benchmark) return fetchStock(benchmark.symbol, benchmark.name);

    const byTicker = await fetchTicker(query.ticker, query.title).catch(() => null);
    if (byTicker) return byTicker.stock;

    if (isStockIndex({ type: '', subtitle: '', description: '', isAplace: false, ...query })) {
      const symbol =
        (await findIndexSymbol(query.title).catch(() => null)) ||
        // Wikipedia may use a more common name
        (await article.then((found) => (found ? findIndexSymbol(found.page.title) : null)));
      return fetchStock(symbol);
    }
    return fetchStock(await findSymbolByName(query));
  };

  const [found, stock] = await Promise.all([article, findStock().catch(() => null)]);
  return found || stock ? { wikiUrl: found?.page.fullurl ?? null, photo: null, stock } : null;
}
