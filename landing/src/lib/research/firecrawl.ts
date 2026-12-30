import type { FetchPage } from "./extractor.ts";
import { parseDate } from "./search-utils.ts";

const TIMEOUT_MS = 8000;

/** Reads pages that block our server or need JavaScript. Returns null on any failure, so research can go on without them. */
export function createFirecrawlFetcher(apiKey: string): FetchPage {
  return async (url, signal) => {
    try {
      const res = await fetch("https://api.firecrawl.dev/v2/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          url,
          formats: ["markdown"],
          onlyMainContent: true,
          timeout: TIMEOUT_MS,
          // Leaves out "pdf", which is charged per page of the document
          parsers: ["image"],
        }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
      });
      if (!res.ok) {
        console.error("Firecrawl error:", res.status, (await res.text().catch(() => "")).slice(0, 300));
        return null;
      }
      const data = (await res.json())?.data;
      const meta = data?.metadata || {};
      const text = typeof data?.markdown === "string" ? data.markdown.trim() : "";
      // The site's own error page is not the article
      if (text.length < 200 || Number(meta.statusCode) >= 400) return null;
      return {
        text,
        publisher: typeof meta["og:site_name"] === "string" ? meta["og:site_name"].slice(0, 80) : "",
        publishedDate: parseDate(meta["article:published_time"]) || parseDate(meta.publishedTime),
      };
    } catch {
      signal.throwIfAborted();
      return null;
    }
  };
}
