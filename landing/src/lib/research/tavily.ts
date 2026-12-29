import type { SearchProvider } from "./search-provider.ts";
import { domainOf, parseDate, postSearch } from "./search-utils.ts";

/** Tavily returns the cleaned page text with each result, so most pages need no second fetch. */
export function createTavilyProvider(apiKey: string): SearchProvider {
  return {
    name: "tavily",
    async search(query, { maxResults, news, signal }) {
      const data = await postSearch(
        "https://api.tavily.com/search",
        { Authorization: `Bearer ${apiKey}` },
        {
          query: query.slice(0, 380),
          topic: news ? "news" : "general",
          search_depth: "basic",
          max_results: maxResults,
          include_raw_content: "markdown",
          include_published_date: true,
        },
        signal
      );
      const results: any[] = Array.isArray(data?.results) ? data.results : [];
      return results.map((r) => ({
        title: String(r.title || r.url || ""),
        url: String(r.url || ""),
        snippet: String(r.content || ""),
        content: String(r.raw_content || ""),
        publisher: domainOf(String(r.url || "")),
        publishedDate: parseDate(r.published_date),
        providerScore: Math.min(1, Math.max(0, Number(r.score) || 0)),
      }));
    },
  };
}
