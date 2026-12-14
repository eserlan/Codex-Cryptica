/** Shared timeout and caller-cancellation AbortSignal wiring for buffered LLM adaptors. */

export interface AdaptorSignalHandle {
  readonly signal: AbortSignal;
  readonly cleanup: () => void;
  readonly classifyError: (
    err: unknown,
  ) => "aborted" | "timeout" | "transport-error";
}

export function createAdaptorSignal(
  callerSignal: AbortSignal | undefined,
  timeoutMs: number,
): AdaptorSignalHandle {
  const timeoutController = new AbortController();
  const timeout = setTimeout(() => {
    timeoutController.abort(new DOMException("Timeout", "TimeoutError"));
  }, timeoutMs);
  const signal = callerSignal
    ? AbortSignal.any([callerSignal, timeoutController.signal])
    : timeoutController.signal;

  return {
    signal,
    cleanup: () => clearTimeout(timeout),
    classifyError(err: unknown) {
      if (callerSignal?.aborted) return "aborted";
      const name = (err as { name?: string } | undefined)?.name;
      if (
        timeoutController.signal.aborted ||
        name === "AbortError" ||
        name === "TimeoutError"
      ) {
        return "timeout";
      }
      return "transport-error";
    },
  };
}
