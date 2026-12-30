import type { ExtractedPage, FetchPage } from "./extractor.ts";
import type { Candidate } from "./types.ts";

export const MIN_FULL_TEXT = 200;
const MAX_RETRIES = 2;
const RETRY_TIME_MS = 8000;

export interface ReadOptions {
  fetchPage: FetchPage;
  /** Slower, paid reader for pages that fetchPage could not read properly. */
  fetchBlockedPage?: FetchPage;
  /** Well-read pages the report needs. Once reached, nothing is retried. */
  enough: number;
  signal: AbortSignal;
  retryTimeMs?: number;
}

/** Fills in the text of candidates that only have a preview. Expects the best candidate first. */
export async function readPages(candidates: Candidate[], options: ReadOptions): Promise<void> {
  const { fetchPage, fetchBlockedPage, enough, signal, retryTimeMs = RETRY_TIME_MS } = options;
  const apply = (c: Candidate, page: ExtractedPage) => {
    c.content = page.text;
    c.publisher = page.publisher || c.publisher;
    c.publishedDate = page.publishedDate || c.publishedDate;
  };

  const unread = new Set<Candidate>();
  await Promise.all(
    candidates.filter((c) => c.content.length < MIN_FULL_TEXT).map(async (c) => {
      const page = await fetchPage(c.url, signal);
      if (page) apply(c, page);
      if (!page || page.partial) unread.add(c);
    })
  );
  signal.throwIfAborted();
  if (!fetchBlockedPage || candidates.length - unread.size >= enough) return;

  // Pages with no text at all gain the most, so they go before ones that were partly read
  const isEmpty = (c: Candidate) => c.content.length < MIN_FULL_TEXT;
  const waiting = candidates.filter((c) => unread.has(c));
  const retries = [...waiting.filter(isEmpty), ...waiting.filter((c) => !isEmpty(c))].slice(0, MAX_RETRIES);

  const limited = AbortSignal.any([signal, AbortSignal.timeout(retryTimeMs)]);
  await Promise.all(
    retries.map(async (c) => {
      // Out of time: keep whatever was read before
      const page = await fetchBlockedPage(c.url, limited).catch(() => null);
      if (page) apply(c, page);
    })
  );
  signal.throwIfAborted();
}
