import type { VaultToolExecutionResult } from "./vault-tool-contract";

export function assertNotAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const error = new Error("Vault tool execution aborted");
  error.name = "AbortError";
  throw error;
}
export function createToolError(
  name: string,
  error: string,
): VaultToolExecutionResult {
  return { ok: false, name, entityIds: [], response: { error } };
}
