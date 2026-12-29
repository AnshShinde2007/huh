import type { SearchProvider } from "./search-provider.ts";
import { domainOf, parseDate, postSearch } from "./search-utils.ts";

/** Serper returns Google results with snippets only; extractor.ts reads the pages. */
export function createSerperProvider(apiKey: string): SearchProvider {
  return {
    name: "serper",
    async search(query, { maxResults, news, signal }) {
      const data = await postSearch(
        `https://google.serper.dev/${news ? "news" : "search"}`,
        { "X-API-KEY": apiKey },
        { q: query, num: maxResults },
        signal
      );
      const results: any[] = (news ? data?.news : data?.organic) || [];
      return results.slice(0, maxResults).map((r, i) => ({
        title: String(r.title || r.link || ""),
        url: String(r.link || ""),
        snippet: String(r.snippet || ""),
        content: "",
        publisher: String(r.source || "") || domainOf(String(r.link || "")),
        publishedDate: parseDate(r.date),
        providerScore: 1 - i / (maxResults + 2),
      }));
    },
  };
}
