import { after } from "next/server";
import { authenticateRequest, corsHeaders, getAdminDb, jsonWithCors } from "@/lib/firebaseAdmin";
import { ResearchError } from "@/lib/research/errors.ts";
import { fetchPage } from "@/lib/research/extractor.ts";
import { createFirecrawlFetcher } from "@/lib/research/firecrawl.ts";
import { errorResponse } from "@/lib/research/http.ts";
import { createGroqLlm } from "@/lib/research/llm.ts";
import { runResearch, type ResearchDeps } from "@/lib/research/pipeline.ts";
import { createSearchProvider } from "@/lib/research/search-provider.ts";
import { beginTurn, completeTurn, failTurn, listSessions, recordUsage } from "@/lib/research/store.ts";
import type { ResearchEvent } from "@/lib/research/types.ts";
import { LIMITS, parseResearchRequest } from "@/lib/research/validate.ts";

export const maxDuration = 300;
const TIME_LIMIT_MS = 280_000;

const positive = (value: string | undefined, fallback: number) => (Number(value) > 0 ? Number(value) : fallback);

function createDeps(): ResearchDeps {
  const env = process.env;
  if (!env.GROQ_API_KEY) {
    throw new ResearchError("llm_misconfigured", "Research is not set up on the server yet (GROQ_API_KEY is missing).", {
      retryable: false, status: 503,
    });
  }
  return {
    search: createSearchProvider(env),
    llm: createGroqLlm(env.GROQ_API_KEY),
    fetchPage,
    fetchBlockedPage: env.FIRECRAWL_API_KEY ? createFirecrawlFetcher(env.FIRECRAWL_API_KEY) : undefined,
    // Separate models have separate per-minute limits on Groq
    plannerModel: env.RESEARCH_PLANNER_MODEL || "openai/gpt-oss-20b",
    reportModel: env.RESEARCH_MODEL || "openai/gpt-oss-120b",
    tokensPerMinute: positive(env.RESEARCH_TOKENS_PER_MINUTE, 8000),
  };
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

/** Lists the user's research sessions. */
export async function GET(req: Request) {
  try {
    const { uid } = await authenticateRequest(req);
    return jsonWithCors({ sessions: await listSessions(getAdminDb(), uid) });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Runs research and streams its progress as Server-Sent Events. */
export async function POST(req: Request) {
  let started;
  try {
    const { uid } = await authenticateRequest(req);
    const body = await req.text();
    if (body.length > LIMITS.body) {
      throw new ResearchError("invalid_request", "That request is too large.", { retryable: false, status: 413 });
    }
    let json: unknown = null;
    try {
      json = JSON.parse(body);
    } catch {
      // Rejected with a clear message below
    }
    const request = parseResearchRequest(json);
    const deps = createDeps();
    const db = getAdminDb();
    const turn = await beginTurn(db, uid, request, positive(process.env.RESEARCH_DAILY_LIMIT, 20));
    started = { uid, request, deps, db, ...turn };
  } catch (error) {
    return errorResponse(error);
  }

  const { uid, request, deps, db, sessionId, previous } = started;
  const cancel = new AbortController();
  const signal = AbortSignal.any([cancel.signal, req.signal, AbortSignal.timeout(TIME_LIMIT_MS)]);
  const encoder = new TextEncoder();
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  // Writing fails once the reader has gone, which means the user closed or cancelled
  const write = (text: string) => void writer.write(encoder.encode(text)).catch(() => cancel.abort());
  const emit = (event: ResearchEvent) => write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  writer.closed.catch(() => cancel.abort());

  const run = async () => {
    const heartbeat = setInterval(() => write(": keep-alive\n\n"), 15_000);
    const usage = { searches: 0, inputTokens: 0, outputTokens: 0 };
    let refund = false;
    try {
      emit({ type: "research_started", requestId: request.requestId, sessionId });
      const result = await runResearch(request, previous, deps, emit, signal, usage);
      signal.throwIfAborted();
      const turn = await completeTurn(db, uid, sessionId, request, result);
      emit({ type: "research_completed", sessionId, turn });
    } catch (error) {
      const cancelled = cancel.signal.aborted || req.signal.aborted;
      const known = error instanceof ResearchError
        ? error
        : signal.aborted
          ? new ResearchError("timeout", "The research took too long. Try Quick mode or a narrower question.")
          : new ResearchError("failed", "Something went wrong during the research. Try again.");
      if (!cancelled && known !== error) console.error("Research failed:", error);
      // The run counts unless one of the services we rely on failed
      refund = !cancelled && /^(llm|search)_/.test(known.code);
      await failTurn(db, uid, sessionId, request.requestId, cancelled ? "cancelled" : "error", cancelled ? "Cancelled." : known.message)
        .catch((e) => console.error("Could not record failed research:", e));
      if (!cancelled) emit({ type: "research_error", code: known.code, message: known.message, retryable: known.retryable });
    } finally {
      clearInterval(heartbeat);
      await recordUsage(db, uid, usage, refund).catch((e) => console.error("Could not record research usage:", e));
      await writer.close().catch(() => {});
    }
  };
  const finished = run();
  // Keeps the function alive until the result is saved, even if the reader leaves
  after(() => finished);

  return new Response(stream.readable, {
    headers: {
      ...corsHeaders,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
