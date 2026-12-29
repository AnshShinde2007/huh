/** An error whose message is safe and useful to show to the user. */
export class ResearchError extends Error {
  code: string;
  retryable: boolean;
  status: number;

  constructor(code: string, message: string, options: { retryable?: boolean; status?: number } = {}) {
    super(message);
    this.name = "ResearchError";
    this.code = code;
    this.retryable = options.retryable ?? true;
    this.status = options.status ?? 500;
  }
}

/** Waits, but rejects as soon as the signal aborts. */
export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
