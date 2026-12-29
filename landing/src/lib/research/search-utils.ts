import { ResearchError } from "./errors.ts";

/** POSTs JSON to a search API and turns failures into user-facing errors. */
export async function postSearch(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal
): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]),
    });
  } catch {
    signal.throwIfAborted();
    throw new ResearchError("search_unavailable", "The search service could not be reached. Try again in a moment.");
  }
  if (res.ok) return res.json();

  console.error("Research search error:", res.status, (await res.text().catch(() => "")).slice(0, 300));
  if (res.status === 401 || res.status === 403) {
    throw new ResearchError("search_misconfigured", "The search service rejected the server's key.", { retryable: false });
  }
  if (res.status === 429) throw new ResearchError("search_rate_limited", "The search service is busy. Try again in a minute.");
  // Tavily: 432 plan limit, 433 pay-as-you-go limit
  if (res.status === 402 || res.status === 432 || res.status === 433) {
    throw new ResearchError("search_quota", "The search service has reached its usage limit.", { retryable: false });
  }
  throw new ResearchError("search_failed", "The search service failed. Try again.");
}

/** Accepts only complete dates, so "2 days ago" or a bare year is never guessed at. */
export function parseDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const iso = value.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  if (!iso && !(/\b\d{4}\b/.test(value) && /[a-z]{3}/i.test(value) && /\b\d{1,2}\b/.test(value))) return null;
  const time = Date.parse(iso ?? (/\d:\d/.test(value) ? value : `${value} UTC`));
  if (Number.isNaN(time) || time > Date.now() + 86_400_000) return null;
  return new Date(time).toISOString().slice(0, 10);
}

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
