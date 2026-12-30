/// <reference types="chrome" />
// Shared by the in-page card (content.tsx) and the result window (explain.tsx)

export interface ExplanationResponse {
  title: string;
  type: string;
  subtitle: string;
  description: string;
  isAplace: boolean;
  pronunciation?: string;
  ticker?: string; // Yahoo Finance symbol, or '' if it isn't traded
}

export const isPerson = (e: ExplanationResponse | null) => e?.type?.toLowerCase() === 'person';
export const isCompany = (e: ExplanationResponse | null) => e?.type?.toLowerCase() === 'company';

// The AI has no category for stock indexes, but its wording gives them away
const INDEX_SUBTITLE = /\bindex\b(?! (fund|etf))/i;
const INDEX_DESCRIPTION = /\b(stock|share|equity|market|benchmark|volatility)\b[^.]{0,40}\bindex\b(?! (fund|etf))/i;
const MARKET_WORDS = /\b(stocks?|shares?|equity|equities|markets?|exchange|volatility)\b/i;
export const isStockIndex = (e: ExplanationResponse | null) => {
  if (!e || isPerson(e)) return false;
  if (INDEX_SUBTITLE.test(e.subtitle || '') && MARKET_WORDS.test(`${e.subtitle} ${e.description}`)) return true;
  // Index providers mention indexes in their description too
  return !isCompany(e) && INDEX_DESCRIPTION.test(e.description || '');
};

// General terms have no price of their own, so they show a well-known example, labelled as one
const BENCHMARKS: [RegExp, symbol: string, name: string][] = [
  [/^((common |capital )?stocks?|shares?|equity|equities|(stock|share|equity) markets?)$/, '^GSPC', 'S&P 500'],
  [/^((stock |share |equity )?(market )?(index|indexes|indices|indice))$/, '^GSPC', 'S&P 500'],
  [/^(etfs?|exchange[- ]traded funds?)$/, 'SPY', 'SPY'],
  [/^(mutual funds?|index (mutual )?funds?)$/, 'VFIAX', 'VFIAX'],
  [/^((fixed[- ]income )?bonds?|bond markets?|fixed[- ]income( securities)?)$/, 'BND', 'BND'],
  [/^(commodity|commodities|commodity markets?)$/, 'DBC', 'DBC'],
  [/^(cryptos?|crypto ?currency|crypto ?currencies)$/, 'BTC-USD', 'Bitcoin'],
  [/^(forex|fx|foreign exchange|(forex|foreign exchange|currency) (markets?|trading))$/, 'EURUSD=X', 'EUR/USD'],
  [/^(reits?|real estate investment trusts?)$/, 'VNQ', 'VNQ'],
  [/^(futures?|futures? contracts?)$/, 'ES=F', 'S&P 500 futures'],
  // Contracts expire; the VIX is worked out from the prices of S&P 500 options
  [/^((stock |call |put |financial )?options?( contracts?)?)$/, '^VIX', 'VIX'],
  [/^(treasury bills?|t-?bills?)$/, '^IRX', '13-week T-bill'],
  [/^(g-?secs?|(government|treasury|sovereign) (securities|security|bonds?|notes?)|treasuries|gilts?)$/, '^TNX', 'US 10-year'],
];
// Tells an option you trade from an option in a menu
const FINANCE_WORDS = /\b(financ\w*|invest\w*|securit(y|ies)|stocks?|trad(ed|ing|ers?)|debt|assets?|currenc(y|ies)|exchange|derivatives?)\b/i;

export function getBenchmark(e: Pick<ExplanationResponse, 'title'> & Partial<ExplanationResponse>) {
  if (!FINANCE_WORDS.test(`${e.subtitle || ''} ${e.description || ''}`)) return null;
  const title = (e.title || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(the )?(u\.?s\.?|united states) /, '');
  const match = BENCHMARKS.find(([pattern]) => pattern.test(title));
  return match ? { symbol: match[1], name: match[2] } : null;
}

// Anything with a price that isn't looked up as a company
export const isMarket = (e: ExplanationResponse | null) =>
  Boolean(e) && !isPerson(e) && (isStockIndex(e) || Boolean(getBenchmark(e!)) || (!isCompany(e) && Boolean(e!.ticker)));

export const hasStockGraph = (e: ExplanationResponse | null) => isCompany(e) || isMarket(e);

// These cards need room for a price and graph. Matches .huh-card and .huh-card-wide in content.css.
export const getCardWidth = (e: ExplanationResponse | null) => (hasStockGraph(e) ? 360 : 290);

// Returns the selection as a single speakable word, or '' for phrases, code, URLs, etc.
export const toSpokenWord = (text: string) => {
  const word = text.replace(/^[\s"'“”‘’.,;:!?()[\]]+|[\s"'“”‘’.,;:!?()[\]]+$/g, '');
  return word.length <= 40 && /\p{L}/u.test(word) && /^[\p{L}\p{M}\p{N}'’.&-]+$/u.test(word) ? word : '';
};

export const speak = (word: string) => {
  window.speechSynthesis.cancel(); // restart instead of queueing on repeated clicks
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(word));
};

// Ask the background worker for an explanation; rejects with a user-readable message
export async function requestExplanation(
  text: string,
  context: string
): Promise<{ data: ExplanationResponse; cached: boolean }> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    throw new Error('Extension context not available. Please ensure the extension is installed and refresh the page.');
  }
  const response = await chrome.runtime.sendMessage({ type: 'EXPLAIN_TEXT', payload: { text, context } });
  if (!response?.success) {
    throw new Error(response?.error || 'Failed to fetch description. Make sure API key is configured.');
  }
  return { data: response.data, cached: !!response.cached };
}
