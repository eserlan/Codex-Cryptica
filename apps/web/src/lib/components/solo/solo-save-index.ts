import type { SoloSessionIdentity } from "./solo-adventure-eligibility.js";
import { isSafeId, type SoloSaveIndex } from "./solo-save-model.js";
export function emptyIndex(): SoloSaveIndex {
  return {
    version: 1,
    vaultIds: [],
    lastPlayed: null,
    pendingVault: null,
  };
}

function normalizeLastPlayed(raw: unknown): SoloSaveIndex["lastPlayed"] {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as {
    vaultId?: unknown;
    sessionId?: unknown;
    updatedAt?: unknown;
  };
  if (!isSafeId(rec.vaultId) || !isSafeId(rec.sessionId)) return null;
  return {
    vaultId: rec.vaultId,
    sessionId: rec.sessionId,
    ...(typeof rec.updatedAt === "string" ? { updatedAt: rec.updatedAt } : {}),
  };
}

export const MAX_LAUNCHED_TOKENS = 10;

function normalizeLaunchedTokens(
  raw: unknown,
): Record<string, SoloSessionIdentity> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const entries: Array<[string, SoloSessionIdentity]> = [];
  for (const [token, value] of Object.entries(raw)) {
    if (!isSafeId(token)) continue;
    const identity = normalizeLastPlayed(value);
    if (identity) {
      entries.push([
        token,
        { vaultId: identity.vaultId, sessionId: identity.sessionId },
      ]);
    }
  }
  if (entries.length === 0) return undefined;
  return Object.fromEntries(entries.slice(-MAX_LAUNCHED_TOKENS));
}

function normalizePendingVault(raw: unknown): SoloSaveIndex["pendingVault"] {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as { key?: unknown; vaultId?: unknown };
  if (
    typeof rec.key !== "string" ||
    !rec.key.trim() ||
    !isSafeId(rec.vaultId)
  ) {
    return null;
  }
  return { key: rec.key, vaultId: rec.vaultId };
}

export function promoteUniqueId(ids: string[], id: string): string[] {
  return [id, ...ids.filter((existing) => existing !== id)];
}

export function parseIndexJson(raw: string | null): SoloSaveIndex {
  if (!raw) return emptyIndex();
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || parsed.version !== 1) {
      return emptyIndex();
    }
    return normalizeIndex(parsed);
  } catch {
    return emptyIndex();
  }
}

function pickNewerLastPlayed(
  primary: SoloSaveIndex["lastPlayed"],
  durable: SoloSaveIndex["lastPlayed"],
  validVaultIds: string[],
): SoloSaveIndex["lastPlayed"] {
  let chosen = primary;
  if (!chosen) {
    chosen = durable;
  } else if (durable && (durable.updatedAt ?? "") > (chosen.updatedAt ?? "")) {
    chosen = durable;
  }
  return chosen && validVaultIds.includes(chosen.vaultId) ? chosen : null;
}

export function mergeIndexes(
  primary: SoloSaveIndex,
  durable: SoloSaveIndex | null,
): SoloSaveIndex {
  if (!durable) return primary;
  const seen = new Set(primary.vaultIds);
  const vaultIds = [...primary.vaultIds];
  for (const id of durable.vaultIds) {
    if (!seen.has(id)) {
      seen.add(id);
      vaultIds.push(id);
    }
  }
  const mergedTokens = Object.entries({
    ...(durable.launchedTokens ?? {}),
    ...(primary.launchedTokens ?? {}),
  }).slice(-MAX_LAUNCHED_TOKENS);
  return {
    version: 1,
    vaultIds,
    lastPlayed: pickNewerLastPlayed(
      primary.lastPlayed,
      durable.lastPlayed,
      vaultIds,
    ),
    pendingVault: primary.pendingVault ?? durable.pendingVault,
    ...(mergedTokens.length > 0
      ? { launchedTokens: Object.fromEntries(mergedTokens) }
      : {}),
  };
}

function normalizeIndex(parsed: Record<string, unknown>): SoloSaveIndex {
  const vaultIds = Array.isArray(parsed.vaultIds)
    ? [...new Set(parsed.vaultIds.filter(isSafeId))]
    : [];
  const rawLastPlayed = normalizeLastPlayed(parsed.lastPlayed);
  const lastPlayed =
    rawLastPlayed && vaultIds.includes(rawLastPlayed.vaultId)
      ? rawLastPlayed
      : null;
  const launchedTokens = normalizeLaunchedTokens(parsed.launchedTokens);
  return {
    version: 1,
    vaultIds,
    lastPlayed,
    pendingVault: normalizePendingVault(parsed.pendingVault),
    ...(launchedTokens ? { launchedTokens } : {}),
  };
}

export function orderedSoloVaultIds(index: SoloSaveIndex): string[] {
  return index.lastPlayed
    ? promoteUniqueId(index.vaultIds, index.lastPlayed.vaultId)
    : index.vaultIds;
}
