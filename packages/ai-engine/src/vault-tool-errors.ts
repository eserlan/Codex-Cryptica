export function assertNotAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const error = new Error("Vault tool execution aborted");
  error.name = "AbortError";
  throw error;
}
