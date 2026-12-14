import { AdminConsoleError } from "./admin-console";

const GENERATION_CODE_MESSAGES: Record<string, string> = {
  GENERATION_CANCELLED:
    "Image generation was cancelled before finishing. Try again.",
  UPSTREAM_TIMEOUT:
    "Image generation timed out. Try again or switch quality to medium.",
  CLIENT_TIMEOUT:
    "Image generation timed out. Try again or switch quality to medium.",
  NETWORK_ERROR:
    "Could not reach the worker due to a network error. Check your connection and try again.",
};

const GENERATION_STATUS_CODES: Record<number, string> = {
  499: "GENERATION_CANCELLED",
  504: "UPSTREAM_TIMEOUT",
  524: "UPSTREAM_TIMEOUT",
};

/** Maps a failed Studio generation error into an actionable operator message. */
export function formatGenerationFailure(cause: unknown): string {
  if (cause instanceof AdminConsoleError) {
    const code =
      cause.details?.code ?? GENERATION_STATUS_CODES[cause.status ?? 0];
    if (code && code in GENERATION_CODE_MESSAGES) {
      return GENERATION_CODE_MESSAGES[code];
    }
    if (cause.status === 502 || code === "UPSTREAM_ERROR") {
      return cause.message || "The image service returned an error.";
    }
    return cause.message;
  }
  if (cause instanceof Error) {
    if (cause.name === "AbortError") {
      return GENERATION_CODE_MESSAGES.GENERATION_CANCELLED;
    }
    if (cause.name === "TimeoutError") {
      return GENERATION_CODE_MESSAGES.CLIENT_TIMEOUT;
    }
    return cause.message;
  }
  return "Generation failed.";
}

/** Extracts an operator-readable message from an admin request failure. */
export function formatAdminFailure(cause: unknown, fallback: string): string {
  return cause instanceof AdminConsoleError || cause instanceof Error
    ? cause.message
    : fallback;
}
