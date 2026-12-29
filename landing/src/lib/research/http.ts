import { jsonWithCors } from "@/lib/firebaseAdmin";
import { ResearchError } from "./errors.ts";

/** JSON error for failures that happen before a stream starts. */
export function errorResponse(error: unknown): Response {
  const e = error as { status?: number; message?: string; code?: unknown };
  const known = error instanceof ResearchError || (typeof e.status === "number" && e.status < 500);
  if (!known) console.error("Research request failed:", error);
  return jsonWithCors(
    {
      error: known ? e.message : "Something went wrong on the server. Try again.",
      code: error instanceof ResearchError ? error.code : e.status === 401 ? "unauthorized" : "failed",
      retryable: error instanceof ResearchError ? error.retryable : !known,
    },
    { status: known ? e.status : 500 }
  );
}
