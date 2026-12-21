import { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import type { AdventureSession } from "@codex/adventure-engine";
export const pendingSameTabCleanups = new Map<string, Promise<void>>();
export function recoverablePhaseFor(
  session: AdventureSession | null,
): AdventureManager["phase"] {
  if (!session) return "idle";
  if (session.pendingRoll?.suppliedOutcome) return "ready-to-resolve";
  if (session.pendingRoll) return "awaiting-roll";
  return "ready";
}

export function sessionKey(vaultId: string, sessionId: string): string {
  return `${vaultId}:${sessionId}`;
}

export function isMissingSessionError(cause: unknown): boolean {
  if (!cause || typeof cause !== "object") return false;
  const rec = cause as { name?: unknown; message?: unknown };
  return (
    String(rec.name ?? "") === "NotFoundError" ||
    /NotFoundError|not found|vault-not-open/i.test(String(rec.message ?? ""))
  );
}
