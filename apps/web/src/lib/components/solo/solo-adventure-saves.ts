import {
  adventureSessionRepository,
  type AdventureArchiveEntry,
  type AdventureSessionRepository,
} from "#lib/services/adventure/adventure-session-repository.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import { browserStorage, type StorageLike } from "#lib/utils/runtime-deps.js";
import type { SoloSessionIdentity } from "./solo-adventure-eligibility.js";

export const SOLO_SAVE_INDEX_KEY = "codex_solo_adventure_library_v1";

const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,160}$/;

type SoloSaveErrorCode =
  | "guest-restricted"
  | "storage-unavailable"
  | "storage-full"
  | "storage-permission"
  | "missing-save"
  | "write-failed";

export class SoloSaveError extends Error {
  constructor(
    readonly code: SoloSaveErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "SoloSaveError";
  }
}

interface SoloSaveIndex {
  version: 1;
  vaultIds: string[];
  lastPlayed: { vaultId: string; sessionId: string; updatedAt?: string } | null;
  pendingVault: { key: string; vaultId: string } | null;
  launchedTokens?: Record<string, SoloSessionIdentity>;
}

export interface SoloSavedAdventureItem {
  vaultId: string;
  entry: AdventureArchiveEntry;
  isLastPlayed: boolean;
}

export interface SoloLibraryListing {
  items: SoloSavedAdventureItem[];
  continueItem: SoloSavedAdventureItem | null;
  missingLastPlayed: SoloSessionIdentity | null;
}

export interface SoloAdventureSaveStoreDeps {
  storage?: StorageLike;
  repository?: Pick<AdventureSessionRepository, "list" | "load">;
  createVault?: (name: string) => Promise<string>;
  hasVault?: (vaultId: string) => Promise<boolean>;
  isGuest?: () => boolean;
}

const MAX_LAUNCHED_TOKENS = 10;

function normalizeLaunchedTokens(
  raw: unknown,
): Record<string, SoloSessionIdentity> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const entries: Array<[string, SoloSessionIdentity]> = [];
  for (const [token, value] of Object.entries(raw)) {
    if (!isSafeId(token) || !value || typeof value !== "object") continue;
    const rec = value as { vaultId?: unknown; sessionId?: unknown };
    if (isSafeId(rec.vaultId) && isSafeId(rec.sessionId)) {
      entries.push([token, { vaultId: rec.vaultId, sessionId: rec.sessionId }]);
    }
  }
  if (entries.length === 0) return undefined;
  return Object.fromEntries(entries.slice(-MAX_LAUNCHED_TOKENS));
}

function emptyIndex(): SoloSaveIndex {
  return {
    version: 1,
    vaultIds: [],
    lastPlayed: null,
    pendingVault: null,
  };
}

function isSafeId(value: unknown): value is string {
  return typeof value === "string" && SAFE_ID_PATTERN.test(value);
}

function errorNameOf(cause: unknown): string {
  return cause && typeof cause === "object" && "name" in cause
    ? String((cause as { name: unknown }).name)
    : "";
}

function isPermissionError(cause: unknown): boolean {
  const name = errorNameOf(cause);
  return name === "NotAllowedError" || name === "SecurityError";
}

function isNotFoundError(cause: unknown): boolean {
  return errorNameOf(cause) === "NotFoundError";
}

function classifyProvisionError(cause: unknown): SoloSaveError {
  if (cause instanceof SoloSaveError) return cause;
  const name = errorNameOf(cause);
  if (name === "QuotaExceededError") {
    return new SoloSaveError(
      "storage-full",
      "Device storage is full. Free some space and try again.",
      { cause },
    );
  }
  if (isPermissionError(cause)) {
    return new SoloSaveError(
      "storage-permission",
      "Browser storage permissions blocked creating a solo save.",
      { cause },
    );
  }
  return new SoloSaveError(
    "storage-unavailable",
    "Local storage on this device is unavailable right now.",
    { cause },
  );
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

function safeBackupSlug(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "solo-adventure";
}

function addUniqueId(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids : [...ids, id];
}

function pickContinueItem(
  items: SoloSavedAdventureItem[],
  lastPlayed: SoloSaveIndex["lastPlayed"],
): {
  continueItem: SoloSavedAdventureItem | null;
  missingLastPlayed: SoloSessionIdentity | null;
} {
  const readableActive = items.filter(
    (item) =>
      item.entry.status === "active" &&
      item.entry.loadCondition !== "unreadable",
  );
  if (lastPlayed) {
    const exactMatch = items.find(
      (item) =>
        item.vaultId === lastPlayed.vaultId &&
        item.entry.id === lastPlayed.sessionId,
    );
    if (
      exactMatch &&
      exactMatch.entry.status === "active" &&
      exactMatch.entry.loadCondition !== "unreadable"
    ) {
      return { continueItem: exactMatch, missingLastPlayed: null };
    }
    if (!exactMatch) {
      return {
        continueItem: readableActive[0] ?? null,
        missingLastPlayed: {
          vaultId: lastPlayed.vaultId,
          sessionId: lastPlayed.sessionId,
        },
      };
    }
  }
  return {
    continueItem: readableActive[0] ?? null,
    missingLastPlayed: null,
  };
}

async function defaultHasVault(vaultId: string): Promise<boolean> {
  const root = vaultRegistry.rootHandle;
  if (!root || !isSafeId(vaultId)) return false;
  try {
    const vaultsDir = await root.getDirectoryHandle("vaults", {
      create: false,
    });
    await vaultsDir.getDirectoryHandle(vaultId, { create: false });
    return true;
  } catch (cause) {
    if (isNotFoundError(cause)) return false;
    throw cause;
  }
}

/**
 * Manages isolated local vault/session tracking exclusively for solo
 * adventures, never scanning or taking over unrelated workspace vaults.
 */
export class SoloAdventureSaveStore {
  private readonly storage: StorageLike;
  private readonly repository: Pick<
    AdventureSessionRepository,
    "list" | "load"
  >;
  private readonly createVault: (name: string) => Promise<string>;
  private readonly hasVault: (vaultId: string) => Promise<boolean>;
  private readonly isGuest: () => boolean;

  constructor(deps: SoloAdventureSaveStoreDeps = {}) {
    this.storage = deps.storage ?? browserStorage;
    this.repository = deps.repository ?? adventureSessionRepository;
    this.createVault =
      deps.createVault ?? ((name) => vaultRegistry.createVault(name));
    this.hasVault = deps.hasVault ?? defaultHasVault;
    this.isGuest = deps.isGuest ?? (() => sessionModeStore.isGuestMode);
  }

  readIndex(): SoloSaveIndex {
    try {
      const raw = this.storage.getItem(SOLO_SAVE_INDEX_KEY);
      if (!raw) return emptyIndex();
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== "object" || parsed.version !== 1) {
        return emptyIndex();
      }
      const vaultIds = Array.isArray(parsed.vaultIds)
        ? [...new Set(parsed.vaultIds.filter(isSafeId))]
        : [];
      const launchedTokens = normalizeLaunchedTokens(parsed.launchedTokens);
      return {
        version: 1,
        vaultIds,
        lastPlayed: normalizeLastPlayed(parsed.lastPlayed),
        pendingVault: normalizePendingVault(parsed.pendingVault),
        ...(launchedTokens ? { launchedTokens } : {}),
      };
    } catch {
      return emptyIndex();
    }
  }

  private writeIndex(index: SoloSaveIndex): void {
    try {
      this.storage.setItem(SOLO_SAVE_INDEX_KEY, JSON.stringify(index));
    } catch {
      // Restricted storage must not block local play; saves stay intact in OPFS.
    }
  }

  async provisionCampaignVault(input: {
    title: string;
    draftKey: string;
  }): Promise<string> {
    if (this.isGuest()) {
      throw new SoloSaveError(
        "guest-restricted",
        "Solo adventures are not available in guest mode.",
      );
    }
    const index = this.readIndex();
    const pending = index.pendingVault;
    if (pending && pending.key === input.draftKey) {
      const exists = await this.hasVault(pending.vaultId).catch(() => false);
      if (exists) return pending.vaultId;
    }

    const name = input.title.trim().slice(0, 80) || "Solo Adventure";
    let vaultId: string;
    try {
      vaultId = await this.createVault(name);
    } catch (cause) {
      throw classifyProvisionError(cause);
    }
    if (!isSafeId(vaultId)) {
      throw new SoloSaveError(
        "storage-unavailable",
        "Created vault identifier was invalid.",
      );
    }

    this.writeIndex({
      ...index,
      vaultIds: addUniqueId(index.vaultIds, vaultId),
      pendingVault: { key: input.draftKey, vaultId },
    });
    return vaultId;
  }

  recordSessionOpened(
    vaultId: string,
    sessionId: string,
    updatedAt?: string,
  ): void {
    if (this.isGuest() || !isSafeId(vaultId) || !isSafeId(sessionId)) return;
    const index = this.readIndex();
    this.writeIndex({
      ...index,
      vaultIds: addUniqueId(index.vaultIds, vaultId),
      lastPlayed: {
        vaultId,
        sessionId,
        ...(updatedAt ? { updatedAt } : {}),
      },
      pendingVault:
        index.pendingVault?.vaultId === vaultId ? null : index.pendingVault,
    });
  }

  markCampaignCommitted(
    vaultId: string,
    sessionId: string,
    updatedAt?: string,
  ): void {
    this.recordSessionOpened(vaultId, sessionId, updatedAt);
  }

  getLaunchedTokenSession(ownerToken: string): SoloSessionIdentity | null {
    if (!isSafeId(ownerToken)) return null;
    return this.readIndex().launchedTokens?.[ownerToken] ?? null;
  }

  recordLaunchedToken(ownerToken: string, identity: SoloSessionIdentity): void {
    if (
      this.isGuest() ||
      !isSafeId(ownerToken) ||
      !isSafeId(identity.vaultId) ||
      !isSafeId(identity.sessionId)
    ) {
      return;
    }
    const index = this.readIndex();
    const nextEntries = Object.entries({
      ...(index.launchedTokens ?? {}),
      [ownerToken]: {
        vaultId: identity.vaultId,
        sessionId: identity.sessionId,
      },
    }).slice(-MAX_LAUNCHED_TOKENS);
    this.writeIndex({
      ...index,
      launchedTokens: Object.fromEntries(nextEntries),
    });
  }

  clearMissingLastPlayed(identity: SoloSessionIdentity): void {
    const index = this.readIndex();
    if (
      index.lastPlayed?.vaultId !== identity.vaultId ||
      index.lastPlayed?.sessionId !== identity.sessionId
    ) {
      return;
    }
    this.writeIndex({ ...index, lastPlayed: null });
  }

  private async listVaultEntries(
    vaultId: string,
    lastPlayed: SoloSaveIndex["lastPlayed"],
  ): Promise<SoloSavedAdventureItem[]> {
    try {
      const { entries } = await this.repository.list(vaultId);
      return entries.map((entry) => ({
        vaultId,
        entry,
        isLastPlayed:
          lastPlayed?.vaultId === vaultId && lastPlayed?.sessionId === entry.id,
      }));
    } catch (cause) {
      if (isPermissionError(cause)) {
        throw new SoloSaveError(
          "storage-permission",
          "Browser storage permissions blocked reading your solo library.",
          { cause },
        );
      }
      return [];
    }
  }

  async listSavedAdventures(): Promise<SoloLibraryListing> {
    if (this.isGuest()) {
      return { items: [], continueItem: null, missingLastPlayed: null };
    }
    const index = this.readIndex();
    const candidateVaultIds = index.lastPlayed
      ? addUniqueId(index.vaultIds, index.lastPlayed.vaultId)
      : index.vaultIds;
    if (candidateVaultIds.length === 0) {
      return { items: [], continueItem: null, missingLastPlayed: null };
    }

    const nested = await Promise.all(
      candidateVaultIds.map((vaultId) =>
        this.listVaultEntries(vaultId, index.lastPlayed),
      ),
    );
    const items = nested.flat().sort((a, b) => {
      const aActiveLast = a.isLastPlayed && a.entry.status === "active" ? 1 : 0;
      const bActiveLast = b.isLastPlayed && b.entry.status === "active" ? 1 : 0;
      if (aActiveLast !== bActiveLast) return bActiveLast - aActiveLast;
      return (b.entry.updatedAt ?? "").localeCompare(a.entry.updatedAt ?? "");
    });
    const { continueItem, missingLastPlayed } = pickContinueItem(
      items,
      index.lastPlayed,
    );
    return { items, continueItem, missingLastPlayed };
  }

  async exportSessionBackup(
    vaultId: string,
    sessionId: string,
  ): Promise<{ filename: string; json: string }> {
    if (this.isGuest()) {
      throw new SoloSaveError(
        "guest-restricted",
        "Backups are not available in guest mode.",
      );
    }
    const loaded = await this.repository.load(vaultId, sessionId);
    if (loaded.condition === "unreadable") {
      throw new SoloSaveError(
        "missing-save",
        "This adventure save could not be read for backup.",
        { cause: loaded.error },
      );
    }
    const payload =
      loaded.condition === "migration-recovery"
        ? loaded.exportDocument
        : loaded.session;
    const slug = safeBackupSlug(loaded.session.title);
    const filename = `${slug}-${sessionId.slice(0, 12)}.solo-adventure.json`;
    return { filename, json: JSON.stringify(payload, null, 2) };
  }
}

export function formatSoloLastPlayed(iso?: string, nowMs = Date.now()): string {
  if (!iso) return "";
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return "";
  const delta = Math.max(0, nowMs - timestamp);
  if (delta < 60_000) return "Just now";
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}m ago`;
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}h ago`;
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
  }).format(new Date(timestamp));
}

export function downloadSoloBackupFile(payload: {
  filename: string;
  json: string;
}): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([payload.json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = payload.filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
