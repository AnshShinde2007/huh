import type { SearchProvider } from "./search-provider.ts";
import type { Candidate } from "./types.ts";
import { domainOf, parseDate, postSearch } from "./search-utils.ts";

/** Google's direct answers. Those without a link are left out, because every claim must cite a page. */
function directAnswers(data: any): Candidate[] {
  const box = data?.answerBox;
  const graph = data?.knowledgeGraph;
  return [
    { title: box?.title, url: box?.link, snippet: box?.snippet || box?.answer },
    { title: graph?.title, url: graph?.descriptionLink, snippet: graph?.description },
  ].filter((a) => a.url && a.snippet).map((a) => ({
    title: String(a.title || a.url),
    url: String(a.url),
    snippet: String(a.snippet),
    content: "",
    publisher: domainOf(String(a.url)),
    publishedDate: null,
    providerScore: 1,
  }));
}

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
      const organic = results.slice(0, maxResults).map((r, i) => ({
        title: String(r.title || r.link || ""),
        url: String(r.link || ""),
        snippet: String(r.snippet || ""),
        content: "",
        publisher: String(r.source || "") || domainOf(String(r.link || "")),
        publishedDate: parseDate(r.date),
        providerScore: 1 - i / (maxResults + 2),
      }));
      return news ? organic : [...directAnswers(data), ...organic];
    },
  };
}
