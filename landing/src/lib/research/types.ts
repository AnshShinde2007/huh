// Shared shapes for the research engine and API.
// extension/src/sidebar/types.ts mirrors the parts sent to the browser: change both together.

export const RESEARCH_MODES = ["quick", "standard", "deep", "comparative"] as const;
export type ResearchMode = (typeof RESEARCH_MODES)[number];

export interface ResearchContext {
  selectedText: string;
  surroundingText: string;
  pageText: string;
  pageUrl: string;
  pageTitle: string;
}

export interface ResearchRequest {
  /** Made by the client, so a repeated submission can be recognised. */
  requestId: string;
  /** Set for follow-up questions. */
  sessionId: string | null;
  query: string;
  mode: ResearchMode;
  context: ResearchContext | null;
}

export type SourceType =
  | "official"
  | "academic"
  | "news"
  | "reference"
  | "documentation"
  | "community"
  | "web"
  | "current_page";

export interface Source {
  id: number;
  title: string;
  publisher: string;
  url: string;
  /** YYYY-MM-DD as reported by the provider or the page, never guessed. */
  publishedDate: string | null;
  excerpt: string;
  sourceType: SourceType;
  /** "snippet": only the search engine's preview could be read. */
  access: "full" | "snippet";
}

export interface Claim {
  text: string;
  citations: number[];
}

export interface Evidence extends Claim {
  /** Only present when found word for word in a cited source. */
  quote: string | null;
}

export interface ComparisonRow {
  criterion: string;
  entries: (Claim & { option: string })[];
}

export interface Report {
  title: string;
  summary: Claim[];
  keyFindings: Claim[];
  explanation: { heading: string; paragraphs: Claim[] }[];
  supportingEvidence: Evidence[];
  contradictions: Evidence[];
  comparison: ComparisonRow[];
  limitations: string[];
  openQuestions: string[];
}

export interface Usage {
  searches: number;
  inputTokens: number;
  outputTokens: number;
}

export interface ResearchResult {
  searchQueries: string[];
  sources: Source[];
  report: Report;
  usage: Usage;
}

export type TurnStatus = "running" | "completed" | "error" | "cancelled";

export interface Turn {
  id: string;
  query: string;
  mode: ResearchMode;
  status: TurnStatus;
  error: string | null;
  searchQueries: string[];
  sources: Source[];
  report: Report | null;
  createdAt: number;
}

export type ResearchEvent =
  | { type: "research_started"; requestId: string; sessionId: string }
  | { type: "planning_queries" }
  | { type: "searching"; queries: string[] }
  | { type: "extracting_sources"; found: number }
  | { type: "analysing"; sources: Source[] }
  | { type: "generating_report" }
  | { type: "notice"; message: string }
  | { type: "research_completed"; sessionId: string; turn: Turn }
  | { type: "research_error"; code: string; message: string; retryable: boolean };

/** A search hit or page before it is chosen and numbered. */
export interface Candidate {
  title: string;
  url: string;
  snippet: string;
  content: string;
  publisher: string;
  publishedDate: string | null;
  /** 0 to 1: the provider's relevance, or one derived from result order. */
  providerScore: number;
  isCurrentPage?: boolean;
}
