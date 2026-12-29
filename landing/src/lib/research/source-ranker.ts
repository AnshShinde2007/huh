import { coverage } from "./passages.ts";
import { domainOf } from "./search-utils.ts";
import type { Candidate, SourceType } from "./types.ts";

const under = (host: string, domains: string[]) => domains.some((d) => host === d || host.endsWith(`.${d}`));

const NEWS = ["reuters.com", "apnews.com", "bbc.com", "bbc.co.uk", "nytimes.com", "theguardian.com", "washingtonpost.com",
  "wsj.com", "ft.com", "economist.com", "bloomberg.com", "npr.org", "aljazeera.com", "cnn.com", "thehindu.com",
  "indianexpress.com", "theverge.com", "arstechnica.com", "wired.com", "techcrunch.com", "cnbc.com"];
const ACADEMIC = ["arxiv.org", "nature.com", "science.org", "pubmed.ncbi.nlm.nih.gov", "ncbi.nlm.nih.gov", "sciencedirect.com",
  "springer.com", "ieee.org", "acm.org", "jstor.org", "plos.org", "semanticscholar.org", "cell.com", "thelancet.com", "nejm.org"];
const REFERENCE = ["wikipedia.org", "britannica.com", "wikidata.org", "merriam-webster.com"];
const COMMUNITY = ["reddit.com", "quora.com", "stackoverflow.com", "stackexchange.com", "medium.com", "substack.com",
  "x.com", "twitter.com", "facebook.com", "youtube.com", "tiktok.com", "instagram.com", "linkedin.com", "pinterest.com",
  "news.ycombinator.com", "dev.to"];
const OFFICIAL = ["who.int", "un.org", "europa.eu", "worldbank.org", "imf.org", "oecd.org", "w3.org", "ietf.org", "iso.org"];

export function classifySource(url: string): SourceType {
  const host = domainOf(url);
  if (under(host, ACADEMIC)) return "academic";
  if (/(^|\.)(gov|mil)(\.[a-z]{2})?$/.test(host) || /(^|\.)(gob|gouv|nic)\.[a-z]{2}$/.test(host) || under(host, OFFICIAL)) return "official";
  if (/(^|\.)(edu|ac)(\.[a-z]{2})?$/.test(host)) return "academic";
  if (under(host, REFERENCE)) return "reference";
  if (under(host, NEWS)) return "news";
  if (under(host, COMMUNITY)) return "community";
  if (/^(docs|developer|developers|support|help|learn)\./.test(host) || /\/(docs|documentation|reference)\//.test(url)) return "documentation";
  return "web";
}

const AUTHORITY: Record<SourceType, number> = {
  official: 1, academic: 0.95, documentation: 0.85, reference: 0.8, news: 0.8, web: 0.5, community: 0.25, current_page: 1,
};

export function scoreSource(candidate: Candidate, terms: Set<string>, timeSensitive: boolean): number {
  const relevance =
    0.5 * candidate.providerScore +
    0.3 * coverage(terms, `${candidate.title} ${candidate.snippet}`) +
    0.2 * coverage(terms, candidate.title);
  let score = 0.65 * relevance + 0.35 * AUTHORITY[classifySource(candidate.url)];
  // A page we could read beats one we only saw a preview of
  if (candidate.content.length >= 200) score += 0.1;
  if (timeSensitive && candidate.publishedDate) {
    const days = (Date.now() - Date.parse(candidate.publishedDate)) / 86_400_000;
    score += days < 30 ? 0.12 : days < 365 ? 0.05 : -0.05;
  }
  return score;
}

/** Best first. At most `perDomain` from one site, so a single publisher can't dominate. */
export function rankSources(
  candidates: Candidate[],
  terms: Set<string>,
  { timeSensitive, limit, perDomain = 2 }: { timeSensitive: boolean; limit: number; perDomain?: number }
): Candidate[] {
  const counts = new Map<string, number>();
  return candidates
    .map((candidate) => ({ candidate, score: scoreSource(candidate, terms, timeSensitive) }))
    .sort((a, b) => b.score - a.score)
    .filter(({ candidate }) => {
      const host = domainOf(candidate.url);
      const count = counts.get(host) || 0;
      counts.set(host, count + 1);
      return count < perDomain;
    })
    .slice(0, limit)
    .map(({ candidate }) => candidate);
}
