import { buildReport } from "./citations.ts";
import { dedupeByContent, dedupeByUrl, urlKey } from "./deduplicator.ts";
import { ResearchError } from "./errors.ts";
import type { FetchPage } from "./extractor.ts";
import type { Llm } from "./llm.ts";
import { cleanText, keyTerms, selectPassages } from "./passages.ts";
import { fallbackPlan, planResearch } from "./planner.ts";
import { MIN_FULL_TEXT, readPages } from "./read-pages.ts";
import type { SearchProvider } from "./search-provider.ts";
import { domainOf } from "./search-utils.ts";
import { classifySource, rankSources } from "./source-ranker.ts";
import { PROMPT_OVERHEAD_TOKENS, synthesize, type SourceMaterial } from "./synthesizer.ts";
import type { Candidate, ResearchEvent, ResearchMode, ResearchRequest, ResearchResult, Source, Usage } from "./types.ts";

export interface ResearchDeps {
  search: SearchProvider;
  llm: Llm;
  fetchPage: FetchPage;
  /** Reads pages that fetchPage could not. Optional: without it their previews are used. */
  fetchBlockedPage?: FetchPage;
  plannerModel: string;
  reportModel: string;
  /** The AI account's tokens-per-minute limit. One request must fit inside it. */
  tokensPerMinute: number;
}

const MODES: Record<ResearchMode, { resultsPerQuery: number; sources: number; reportTokens: number; maxEvidenceTokens: number }> = {
  quick: { resultsPerQuery: 4, sources: 5, reportTokens: 2000, maxEvidenceTokens: 6000 },
  standard: { resultsPerQuery: 5, sources: 7, reportTokens: 2800, maxEvidenceTokens: 14_000 },
  deep: { resultsPerQuery: 8, sources: 12, reportTokens: 3400, maxEvidenceTokens: 36_000 },
  comparative: { resultsPerQuery: 6, sources: 9, reportTokens: 3200, maxEvidenceTokens: 20_000 },
};
// Conservative: English averages about 4, other scripts fewer
const CHARS_PER_TOKEN = 3.3;
const MIN_CHARS_PER_SOURCE = 1100;

export async function runResearch(
  request: ResearchRequest,
  previous: string,
  deps: ResearchDeps,
  emit: (event: ResearchEvent) => void,
  signal: AbortSignal,
  usage: Usage = { searches: 0, inputTokens: 0, outputTokens: 0 }
): Promise<ResearchResult> {
  const { query, mode, context } = request;
  const settings = MODES[mode];
  const today = new Date().toISOString().slice(0, 10);
  const notes: string[] = [];
  const onWait = (seconds: number) =>
    emit({ type: "notice", message: `The AI service is busy. Continuing in about ${seconds} seconds.` });
  const track = (r: { inputTokens: number; outputTokens: number }) => {
    usage.inputTokens += r.inputTokens;
    usage.outputTokens += r.outputTokens;
  };

  // 1. Plan
  emit({ type: "planning_queries" });
  let plan;
  try {
    const planned = await planResearch(deps.llm, deps.plannerModel, { query, mode, context, previous, today }, signal, onWait);
    track(planned);
    plan = planned.plan;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof ResearchError && !error.retryable) throw error;
    console.error("Research planning failed, using basic queries:", error);
    plan = fallbackPlan(query, context);
  }

  // 2. Search
  emit({ type: "searching", queries: plan.queries });
  usage.searches += plan.queries.length;
  const searches = await Promise.allSettled(
    plan.queries.map((q) => deps.search.search(q, { maxResults: settings.resultsPerQuery, news: plan.news, signal }))
  );
  signal.throwIfAborted();
  const failed = searches.filter((s) => s.status === "rejected");
  if (failed.length === searches.length) throw failed[0].reason;
  if (failed.length > 0) notes.push(`${failed.length} of ${searches.length} searches failed, so some sources may be missing.`);

  const found: Candidate[] = searches.flatMap((s) => (s.status === "fulfilled" ? s.value : []));
  const pageKey = context?.pageUrl ? urlKey(context.pageUrl) : "";
  const currentPage: Candidate | null = context?.pageUrl && context.pageText.length >= MIN_FULL_TEXT
    ? {
        title: context.pageTitle || context.pageUrl, url: context.pageUrl, snippet: context.pageText.slice(0, 300),
        content: context.pageText, publisher: domainOf(context.pageUrl), publishedDate: null, providerScore: 1, isCurrentPage: true,
      }
    : null;
  const unique = dedupeByUrl(found).filter((c) => !currentPage || urlKey(c.url) !== pageKey);
  if (unique.length === 0) {
    throw new ResearchError("no_results", "No sources were found. Try rewording the question or making it broader.");
  }

  // 3. Shortlist, then read the pages the search service didn't return
  emit({ type: "extracting_sources", found: unique.length });
  const terms = keyTerms(query, plan.subject, plan.queries.join(" "), context?.selectedText.slice(0, 300) || "");
  const ranking = { timeSensitive: plan.timeSensitive };
  const shortlist = rankSources(unique, terms, { ...ranking, limit: Math.ceil(settings.sources * 1.6) });
  await readPages(shortlist, {
    fetchPage: deps.fetchPage,
    // Quick mode favours speed
    fetchBlockedPage: mode === "quick" ? undefined : deps.fetchBlockedPage,
    enough: settings.sources - (currentPage ? 1 : 0),
    signal,
  });

  // The report request has to fit inside the AI account's per-minute limit
  const reportTokens = Math.min(settings.reportTokens, Math.floor(deps.tokensPerMinute * 0.45));
  const overhead = PROMPT_OVERHEAD_TOKENS + Math.ceil((previous.length + query.length + (context?.selectedText.length || 0)) / CHARS_PER_TOKEN);
  let evidenceTokens = Math.max(800, Math.min(settings.maxEvidenceTokens, Math.floor(deps.tokensPerMinute * 0.95) - reportTokens - overhead));

  // 4. Rank again now that the content is known. Fewer sources read properly beat many barely read.
  const sourceCount = Math.max(3, Math.min(settings.sources, Math.floor((evidenceTokens * CHARS_PER_TOKEN) / MIN_CHARS_PER_SOURCE)));
  const limit = sourceCount - (currentPage ? 1 : 0);
  const best = rankSources(dedupeByContent(rankSources(shortlist, terms, { ...ranking, limit: shortlist.length })), terms, { ...ranking, limit });
  const chosen = currentPage ? [currentPage, ...best] : best;

  const buildMaterial = (evidenceTokens: number): SourceMaterial[] => {
    const perSource = Math.floor((evidenceTokens * CHARS_PER_TOKEN) / chosen.length) - 150;
    return chosen.map((c, i) => {
      const full = c.content.length >= MIN_FULL_TEXT;
      const passages = (full && selectPassages(c.content, terms, perSource)) || cleanText(c.snippet).slice(0, perSource);
      const source: Source = {
        id: i + 1,
        title: c.title.slice(0, 200),
        publisher: c.publisher || domainOf(c.url),
        url: c.url,
        publishedDate: c.publishedDate,
        excerpt: selectPassages(passages, terms, 320).slice(0, 320) || passages.slice(0, 320),
        sourceType: c.isCurrentPage ? "current_page" : classifySource(c.url),
        access: full ? "full" : "snippet",
      };
      return { source, passages };
    });
  };

  // 5. Write the report
  let material = buildMaterial(evidenceTokens);
  emit({ type: "analysing", sources: material.map((m) => m.source) });
  emit({ type: "generating_report" });

  let output: unknown;
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await synthesize(
        deps.llm, deps.reportModel,
        { query, mode, plan, selectedText: context?.selectedText || "", previous, material, today, maxTokens: reportTokens },
        signal, onWait
      );
      track(response);
      output = response.data;
      break;
    } catch (error) {
      const canShrink = error instanceof ResearchError && ["llm_too_large", "llm_bad_output"].includes(error.code);
      if (!canShrink || attempt > 0) throw error;
      evidenceTokens = Math.max(600, Math.floor(evidenceTokens * 0.6));
      material = buildMaterial(evidenceTokens);
    }
  }

  const report = buildReport(output, material, plan.subject);
  if (report.summary.length === 0 && report.keyFindings.length === 0) {
    throw new ResearchError("no_supported_findings", "The sources found didn't contain a supported answer. Try rewording the question.");
  }

  const unread = material.filter((m) => m.source.access === "snippet").length;
  if (unread > 0) {
    notes.push(`${unread} of ${material.length} sources could not be opened. Only their search previews were used.`);
  }
  report.limitations.push(...notes);
  return { searchQueries: plan.queries, sources: material.map((m) => m.source), report, usage };
}
