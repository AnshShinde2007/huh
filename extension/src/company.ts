// src/company.ts
// Finds the logo, Wikipedia article and share price for a company the AI has identified.
import { fetchImage, findArticle, getJson, words, type ArticleQuery, type Claim, type Claims } from './wiki';

interface Quote {
  symbol: string;
  quoteType: string;
  longname?: string;
  shortname?: string;
}

export interface StockInfo {
  symbol: string;
  price: string; // formatted with its currency
  changePercent: number; // over the charted month
  points: number[];
  url: string;
}

export interface CompanyInfo {
  wikiUrl: string;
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
const MINOR_UNITS: Record<string, string> = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS' };

function formatPrice(price: number, currency: string): string {
  const major = MINOR_UNITS[currency];
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: major || currency })
      .format(major ? price / 100 : price);
  } catch {
    return `${price.toFixed(2)} ${currency || ''}`.trim();
  }
}

async function fetchStock(name: string, claims: Claims): Promise<StockInfo | null> {
  const symbol = await findSymbol(name, claims);
  if (!symbol) return null;
  const data = await getYahoo(`/v8/finance/chart/${encodeURIComponent(symbol)}?range=1mo&interval=1d`);
  const result = data.chart?.result?.[0];
  const price = result?.meta?.regularMarketPrice;
  // Days without trading come back as null
  const points: number[] = (result?.indicators?.quote?.[0]?.close || []).filter((p: unknown) => typeof p === 'number');
  if (typeof price !== 'number' || points.length < 2) return null;
  points[points.length - 1] = price;
  return {
    symbol,
    price: formatPrice(price, result.meta.currency),
    changePercent: (price / points[0] - 1) * 100,
    points,
    url: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`,
  };
}

/** Returns null unless an article matches both the name and the explanation. */
export async function lookupCompany(query: ArticleQuery): Promise<CompanyInfo | null> {
  const shortName = baseName(query.title);
  const found =
    // "Inc." and the like tell namesakes apart, e.g. Apple Inc. and Apple Corps
    (await findArticle(query, isCompanyItem)) ||
    (shortName !== query.title ? await findArticle({ ...query, title: shortName }, isCompanyItem) : null);
  if (!found) return null;
  const { page, claims } = found;
  // The card is still useful if either of these fails
  const [logo, stock] = await Promise.all([
    fetchLogo(claims).catch(() => null),
    fetchStock(page.title, claims).catch(() => null),
  ]);
  const photo = logo || (page.thumbnail ? await fetchImage(page.thumbnail.source).catch(() => null) : null);
  return { wikiUrl: page.fullurl, photo, stock };
}
