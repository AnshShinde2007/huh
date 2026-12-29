import { ResearchError } from "./errors.ts";
import { RESEARCH_MODES, type ResearchContext, type ResearchMode, type ResearchRequest } from "./types.ts";

export const LIMITS = {
  body: 64_000,
  query: 1000,
  selectedText: 2000,
  surroundingText: 1500,
  pageText: 8000,
  pageTitle: 300,
  pageUrl: 2048,
};

const ID = /^[A-Za-z0-9_-]{8,64}$/;

const invalid = (message: string) =>
  new ResearchError("invalid_request", message, { retryable: false, status: 400 });

function text(source: Record<string, unknown>, key: string, max: number): string {
  const value = source[key];
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw invalid(`"${key}" must be text.`);
  return value.replace(/\u0000/g, "").trim().slice(0, max);
}

export function isHttpUrl(value: string): boolean {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function parseContext(value: unknown): ResearchContext | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) throw invalid('"context" must be an object.');
  const raw = value as Record<string, unknown>;
  const context: ResearchContext = {
    selectedText: text(raw, "selectedText", LIMITS.selectedText),
    surroundingText: text(raw, "surroundingText", LIMITS.surroundingText),
    pageText: text(raw, "pageText", LIMITS.pageText),
    pageUrl: text(raw, "pageUrl", LIMITS.pageUrl),
    pageTitle: text(raw, "pageTitle", LIMITS.pageTitle),
  };
  if (context.pageUrl && !isHttpUrl(context.pageUrl)) context.pageUrl = "";
  return Object.values(context).some(Boolean) ? context : null;
}

export function parseId(value: unknown, name: string): string {
  if (typeof value !== "string" || !ID.test(value)) throw invalid(`"${name}" is missing or invalid.`);
  return value;
}

export function parseResearchRequest(body: unknown): ResearchRequest {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw invalid("Request body must be a JSON object.");
  const raw = body as Record<string, unknown>;

  if (typeof raw.query !== "string" || !raw.query.trim()) throw invalid("Enter something to research.");
  const query = raw.query.trim();
  if (query.length > LIMITS.query) throw invalid(`Keep the question under ${LIMITS.query} characters.`);

  const mode = raw.mode ?? "standard";
  if (!RESEARCH_MODES.includes(mode as ResearchMode)) throw invalid("Unknown research mode.");

  return {
    requestId: parseId(raw.requestId, "requestId"),
    sessionId: raw.sessionId === undefined || raw.sessionId === null ? null : parseId(raw.sessionId, "sessionId"),
    query,
    mode: mode as ResearchMode,
    context: parseContext(raw.context),
  };
}
