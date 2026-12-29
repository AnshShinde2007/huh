import { ResearchError, sleep } from "./errors.ts";

export interface LlmRequest {
  model: string;
  system: string;
  user: string;
  schemaName: string;
  schema: Record<string, unknown>;
  maxTokens: number;
  signal: AbortSignal;
  onWait?: (seconds: number) => void;
}

export interface LlmResponse {
  data: unknown;
  inputTokens: number;
  outputTokens: number;
}

export type Llm = (request: LlmRequest) => Promise<LlmResponse>;

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
// Per-minute limits clear within this; a longer wait means a daily limit
const MAX_WAIT_SECONDS = 65;

export function createGroqLlm(apiKey: string): Llm {
  return async (request) => {
    let rateLimitRetries = 2;
    let failureRetries = 1;

    for (;;) {
      let res: Response;
      try {
        res = await fetch(GROQ_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model: request.model,
            messages: [
              { role: "system", content: request.system },
              { role: "user", content: request.user },
            ],
            max_completion_tokens: request.maxTokens,
            reasoning_effort: "low",
            include_reasoning: false,
            temperature: 0.2,
            response_format: {
              type: "json_schema",
              json_schema: { name: request.schemaName, strict: true, schema: request.schema },
            },
          }),
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(90_000)]),
        });
      } catch {
        request.signal.throwIfAborted();
        if (failureRetries-- > 0) {
          await sleep(1000, request.signal);
          continue;
        }
        throw new ResearchError("llm_unavailable", "The AI service could not be reached. Try again in a moment.");
      }

      if (res.status === 429) {
        const seconds = Math.ceil(Number(res.headers.get("retry-after")) || 20);
        if (seconds > MAX_WAIT_SECONDS || rateLimitRetries-- <= 0) {
          throw new ResearchError(
            "llm_rate_limited",
            seconds > MAX_WAIT_SECONDS
              ? "The AI service has reached its usage limit. Try again later."
              : "The AI service is busy. Try again in a minute."
          );
        }
        request.onWait?.(seconds);
        await sleep(seconds * 1000, request.signal);
        continue;
      }

      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const code = body?.error?.code;
        console.error("Research LLM error:", res.status, code, String(body?.error?.message || "").slice(0, 300));
        if (res.status === 413) throw new ResearchError("llm_too_large", "There was too much material to analyse at once.");
        if (code === "json_validate_failed") throw new ResearchError("llm_bad_output", "The AI returned an unusable report.");
        if (res.status >= 500 && failureRetries-- > 0) {
          await sleep(1000, request.signal);
          continue;
        }
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          throw new ResearchError("llm_misconfigured", "The research AI is not set up correctly on the server.", { retryable: false });
        }
        throw new ResearchError("llm_failed", "The AI service failed to respond. Try again.");
      }

      const choice = body?.choices?.[0];
      try {
        if (choice.finish_reason === "length") throw new Error("cut off");
        return {
          data: JSON.parse(choice.message.content),
          inputTokens: body.usage?.prompt_tokens || 0,
          outputTokens: body.usage?.completion_tokens || 0,
        };
      } catch {
        throw new ResearchError("llm_bad_output", "The AI returned an unusable report.");
      }
    }
  };
}
