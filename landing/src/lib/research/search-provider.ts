import { ResearchError } from "./errors.ts";
import { createSerperProvider } from "./serper.ts";
import { createTavilyProvider } from "./tavily.ts";
import type { Candidate } from "./types.ts";

export interface SearchOptions {
  maxResults: number;
  news: boolean;
  signal: AbortSignal;
}

export interface SearchProvider {
  name: string;
  search(query: string, options: SearchOptions): Promise<Candidate[]>;
}

/** Picks the provider named in RESEARCH_SEARCH_PROVIDER, or whichever has a key (Serper first). */
export function createSearchProvider(env: Record<string, string | undefined>): SearchProvider {
  const name = (env.RESEARCH_SEARCH_PROVIDER || (env.SERPER_API_KEY || !env.TAVILY_API_KEY ? "serper" : "tavily"))
    .trim()
    .toLowerCase();

  const missing = (key: string) =>
    new ResearchError("search_misconfigured", `Research is not set up on the server yet (${key} is missing).`, {
      retryable: false,
      status: 503,
    });

  if (name === "tavily") {
    if (!env.TAVILY_API_KEY) throw missing("TAVILY_API_KEY");
    return createTavilyProvider(env.TAVILY_API_KEY);
  }
  if (name === "serper") {
    if (!env.SERPER_API_KEY) throw missing("SERPER_API_KEY");
    return createSerperProvider(env.SERPER_API_KEY);
  }
  throw new ResearchError("search_misconfigured", `Unknown search provider "${name}".`, { retryable: false, status: 503 });
}
