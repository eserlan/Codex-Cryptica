import {
  adventureSessionRepository,
  type AdventureArchiveEntry,
  type AdventureSessionRepository,
} from "#lib/services/adventure/adventure-session-repository.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
import { type StorageLike } from "#lib/utils/runtime-deps.js";
import type { SoloSessionIdentity } from "./solo-adventure-eligibility.js";

export const SOLO_SAVE_INDEX_KEY = "codex_solo_adventure_library_v1";
export const SOLO_LIBRARY_PAGE_SIZE = 20;
export const SOLO_VAULT_ENTRY_LIMIT = 20;
export const SOLO_LIBRARY_VAULT_PROBE_BUDGET = 25;
const SOLO_DURABLE_INDEX_FILENAME = "solo-adventure-library.json";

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

export interface SoloLibraryCursor {
  vaultIndex: number;
  entryOffset: number;
}

export interface SoloLibraryListing {
  items: SoloSavedAdventureItem[];
  continueItem: SoloSavedAdventureItem | null;
  missingLastPlayed: SoloSessionIdentity | null;
  hasMore: boolean;
  nextCursor: SoloLibraryCursor | null;
}

export interface SoloDurableIndexPort {
  read(): Promise<string | null>;
  write(json: string): Promise<void>;
}

export interface SoloAdventureSaveStoreDeps {
  storage?: StorageLike;
  durableIndex?: SoloDurableIndexPort | null;
  repository?: Pick<AdventureSessionRepository, "list" | "load">;
  createVault?: (name: string) => Promise<string>;
  hasVault?: (vaultId: string) => Promise<boolean>;
  isGuest?: () => boolean;
  vaultProbeBudget?: number;
}

function createStrictLocalStorage(): StorageLike {
  return {
    getItem(key) {
      if (typeof globalThis.localStorage === "undefined") return null;
      try {
        return globalThis.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      if (typeof globalThis.localStorage === "undefined") {
        throw new Error("localStorage unavailable");
      }
      globalThis.localStorage.setItem(key, value);
    },
    removeItem(key) {
      if (typeof globalThis.localStorage === "undefined") return;
      try {
        globalThis.localStorage.removeItem(key);
      } catch {
        // ignore cleanup failure
      }
    },
    get length() {
      if (typeof globalThis.localStorage === "undefined") return 0;
      try {
        return globalThis.localStorage.length;
      } catch {
        return 0;
      }
    },
    key(index) {
      if (typeof globalThis.localStorage === "undefined") return null;
      try {
        return globalThis.localStorage.key(index);
      } catch {
        return null;
      }
    },
  };
}

function createDefaultDurableIndex(): SoloDurableIndexPort {
  return {
    async read() {
      const root = vaultRegistry.rootHandle;
      if (!root) return null;
      try {
        const handle = await root.getFileHandle(SOLO_DURABLE_INDEX_FILENAME, {
          create: false,
        });
        const file = await handle.getFile();
        return await file.text();
      } catch (cause) {
        if (isNotFoundError(cause)) return null;
        throw cause;
      }
    },
    async write(json) {
      const root = vaultRegistry.rootHandle;
      if (!root) {
        throw new SoloSaveError(
          "storage-unavailable",
          "Local storage root is not open yet.",
        );
      }
      const handle = await root.getFileHandle(SOLO_DURABLE_INDEX_FILENAME, {
        create: true,
      });
      const writable = await handle.createWritable();
      try {
        await writable.write(json);
        await writable.close();
      } catch (cause) {
        await writable.abort?.().catch(() => {});
        throw cause;
      }
    },
  };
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

function promoteUniqueId(ids: string[], id: string): string[] {
  return [id, ...ids.filter((existing) => existing !== id)];
}

function parseIndexJson(raw: string | null): SoloSaveIndex {
  if (!raw) return emptyIndex();
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || parsed.version !== 1) {
      return emptyIndex();
    }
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

function mergeIndexes(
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

function sortLibraryItems(
  items: SoloSavedAdventureItem[],
): SoloSavedAdventureItem[] {
  return items.sort((a, b) => {
    const aActiveLast = a.isLastPlayed && a.entry.status === "active" ? 1 : 0;
    const bActiveLast = b.isLastPlayed && b.entry.status === "active" ? 1 : 0;
    if (aActiveLast !== bActiveLast) return bActiveLast - aActiveLast;
    return (b.entry.updatedAt ?? "").localeCompare(a.entry.updatedAt ?? "");
  });
}

function archiveEntryFromLoad(
  loaded: Exclude<
    Awaited<ReturnType<AdventureSessionRepository["load"]>>,
    { condition: "unreadable" }
  >,
): AdventureArchiveEntry {
  const { session } = loaded;
  const lastLocation = session.visibleState?.location?.text?.trim();
  return {
    id: session.id,
    title: session.title,
    status: session.status,
    updatedAt: session.updatedAt,
    loadCondition: loaded.condition,
    revision: session.revision,
    premise: session.premise,
    ...(session.sourcePackage ? { sourcePackage: session.sourcePackage } : {}),
    ...(lastLocation ? { lastLocation } : {}),
  };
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
  private readonly durableIndex: SoloDurableIndexPort | null;
  private readonly repository: Pick<
    AdventureSessionRepository,
    "list" | "load"
  >;
  private readonly createVault: (name: string) => Promise<string>;
  private readonly hasVault: (vaultId: string) => Promise<boolean>;
  private readonly isGuest: () => boolean;
  private readonly vaultProbeBudget: number;
  private readonly inMemoryPendingVaults = new Map<string, string>();

  constructor(deps: SoloAdventureSaveStoreDeps = {}) {
    this.storage = deps.storage ?? createStrictLocalStorage();
    this.durableIndex =
      deps.durableIndex === undefined
        ? createDefaultDurableIndex()
        : deps.durableIndex;
    this.repository = deps.repository ?? adventureSessionRepository;
    this.createVault =
      deps.createVault ?? ((name) => vaultRegistry.createVault(name));
    this.hasVault = deps.hasVault ?? defaultHasVault;
    this.isGuest = deps.isGuest ?? (() => sessionModeStore.isGuestMode);
    this.vaultProbeBudget = Math.max(
      1,
      Math.floor(deps.vaultProbeBudget ?? SOLO_LIBRARY_VAULT_PROBE_BUDGET),
    );
  }

  readIndex(): SoloSaveIndex {
    try {
      return parseIndexJson(this.storage.getItem(SOLO_SAVE_INDEX_KEY));
    } catch {
      return emptyIndex();
    }
  }

  private writeStorageIndexVerified(
    serialized: string,
  ): { ok: true } | { ok: false; error: unknown } {
    try {
      this.storage.setItem(SOLO_SAVE_INDEX_KEY, serialized);
      if (this.storage.getItem(SOLO_SAVE_INDEX_KEY) !== serialized) {
        return { ok: false, error: new Error("index-write-not-persisted") };
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, error };
    }
  }

  private writeIndexBestEffort(index: SoloSaveIndex): void {
    const serialized = JSON.stringify(index);
    this.writeStorageIndexVerified(serialized);
    void this.durableIndex?.write(serialized).catch(() => {});
  }

  private async persistIndexDurably(index: SoloSaveIndex): Promise<void> {
    const serialized = JSON.stringify(index);
    let durableOk = false;
    let durableError: unknown = null;
    if (this.durableIndex) {
      try {
        await this.durableIndex.write(serialized);
        durableOk = true;
      } catch (cause) {
        durableError = cause;
      }
    }
    const storageResult = this.writeStorageIndexVerified(serialized);
    if (durableOk || storageResult.ok) return;
    const cause = storageResult.error ?? durableError;
    throw new SoloSaveError(
      errorNameOf(cause) === "QuotaExceededError"
        ? "storage-full"
        : isPermissionError(cause)
          ? "storage-permission"
          : "write-failed",
      "Could not persist your solo library index on this device. Your new save slot was kept so retrying won't create a duplicate.",
      { cause },
    );
  }

  registerSoloVault(vaultId: string): void {
    if (this.isGuest() || !isSafeId(vaultId)) return;
    const index = this.readIndex();
    this.writeIndexBestEffort({
      ...index,
      vaultIds: promoteUniqueId(index.vaultIds, vaultId),
    });
  }

  async isSoloVault(vaultId: string): Promise<boolean> {
    if (this.isGuest() || !isSafeId(vaultId)) return false;
    for (const pendingId of this.inMemoryPendingVaults.values()) {
      if (pendingId === vaultId) return true;
    }
    const index = await this.readMergedIndex();
    return (
      index.vaultIds.includes(vaultId) ||
      index.pendingVault?.vaultId === vaultId
    );
  }

  private async tryReusePendingVault(
    index: SoloSaveIndex,
    draftKey: string,
  ): Promise<string | null> {
    const cachedId = this.inMemoryPendingVaults.get(draftKey);
    const pendingId =
      cachedId ??
      (index.pendingVault?.key === draftKey
        ? index.pendingVault.vaultId
        : null);
    if (!pendingId) return null;
    const exists = await this.hasVault(pendingId).catch(() => false);
    if (!exists) return null;
    if (cachedId) {
      await this.persistIndexDurably({
        ...index,
        vaultIds: promoteUniqueId(index.vaultIds, cachedId),
        pendingVault: { key: draftKey, vaultId: cachedId },
      });
      this.inMemoryPendingVaults.delete(draftKey);
    }
    return pendingId;
  }

  private async readMergedIndex(): Promise<SoloSaveIndex> {
    const localIndex = this.readIndex();
    const durableRaw = await this.durableIndex?.read().catch(() => null);
    return mergeIndexes(
      localIndex,
      durableRaw ? parseIndexJson(durableRaw) : null,
    );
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
    const index = await this.readMergedIndex();
    const reused = await this.tryReusePendingVault(index, input.draftKey);
    if (reused) return reused;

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

    this.inMemoryPendingVaults.set(input.draftKey, vaultId);
    await this.persistIndexDurably({
      ...index,
      vaultIds: promoteUniqueId(index.vaultIds, vaultId),
      pendingVault: { key: input.draftKey, vaultId },
    });
    this.inMemoryPendingVaults.delete(input.draftKey);
    return vaultId;
  }

  recordSessionOpened(
    vaultId: string,
    sessionId: string,
    updatedAt?: string,
  ): void {
    if (this.isGuest() || !isSafeId(vaultId) || !isSafeId(sessionId)) return;
    const index = this.readIndex();
    const isKnownSoloVault =
      index.vaultIds.includes(vaultId) ||
      index.pendingVault?.vaultId === vaultId;
    if (!isKnownSoloVault) return;
    for (const [key, pendingVaultId] of this.inMemoryPendingVaults.entries()) {
      if (pendingVaultId === vaultId) this.inMemoryPendingVaults.delete(key);
    }
    this.writeIndexBestEffort({
      ...index,
      vaultIds: promoteUniqueId(index.vaultIds, vaultId),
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

  getLastLaunchedTokenSession(): SoloSessionIdentity | null {
    const entries = Object.values(this.readIndex().launchedTokens ?? {});
    return entries.at(-1) ?? null;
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
    this.writeIndexBestEffort({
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
    this.writeIndexBestEffort({ ...index, lastPlayed: null });
  }

  private async listVaultEntries(
    vaultId: string,
    lastPlayed: SoloSaveIndex["lastPlayed"],
    options: { offset: number; limit: number },
  ): Promise<{
    items: SoloSavedAdventureItem[];
    hasMore: boolean;
    nextOffset: number;
  }> {
    try {
      const result = await this.repository.list(vaultId, {
        offset: options.offset,
        limit: options.limit,
      });
      return {
        items: result.entries.map((entry) => ({
          vaultId,
          entry,
          isLastPlayed:
            lastPlayed?.vaultId === vaultId &&
            lastPlayed?.sessionId === entry.id,
        })),
        hasMore: Boolean(result.hasMore),
        nextOffset: result.nextOffset ?? options.offset + result.entries.length,
      };
    } catch (cause) {
      if (isPermissionError(cause)) {
        throw new SoloSaveError(
          "storage-permission",
          "Browser storage permissions blocked reading your solo library.",
          { cause },
        );
      }
      return { items: [], hasMore: false, nextOffset: options.offset };
    }
  }

  private async collectLibraryPage(
    orderedVaultIds: string[],
    lastPlayed: SoloSaveIndex["lastPlayed"],
    cursor: SoloLibraryCursor,
    pageLimit: number,
  ): Promise<{
    items: SoloSavedAdventureItem[];
    nextCursor: SoloLibraryCursor | null;
  }> {
    const collected: SoloSavedAdventureItem[] = [];
    let vaultIndex = Math.max(0, Math.floor(cursor.vaultIndex));
    let entryOffset = Math.max(0, Math.floor(cursor.entryOffset));
    let probedVaults = 0;

    while (
      vaultIndex < orderedVaultIds.length &&
      collected.length < pageLimit &&
      probedVaults < this.vaultProbeBudget
    ) {
      probedVaults += 1;
      const remaining = Math.min(
        SOLO_VAULT_ENTRY_LIMIT,
        pageLimit - collected.length,
      );
      const page = await this.listVaultEntries(
        orderedVaultIds[vaultIndex],
        lastPlayed,
        { offset: entryOffset, limit: remaining },
      );
      collected.push(...page.items);
      if (page.hasMore && page.nextOffset > entryOffset) {
        return {
          items: sortLibraryItems(collected),
          nextCursor: { vaultIndex, entryOffset: page.nextOffset },
        };
      }
      vaultIndex += 1;
      entryOffset = 0;
    }

    const nextCursor =
      vaultIndex < orderedVaultIds.length
        ? { vaultIndex, entryOffset: 0 }
        : null;
    return { items: sortLibraryItems(collected), nextCursor };
  }

  private async resolveMissingLastPlayedOnPage1(
    items: SoloSavedAdventureItem[],
    lastPlayed: SoloSaveIndex["lastPlayed"],
  ): Promise<{
    items: SoloSavedAdventureItem[];
    continueItem: SoloSavedAdventureItem | null;
    missingLastPlayed: SoloSessionIdentity | null;
  }> {
    const initial = pickContinueItem(items, lastPlayed);
    if (!lastPlayed || !initial.missingLastPlayed) {
      return { items, ...initial };
    }
    try {
      const loaded = await this.repository.load(
        lastPlayed.vaultId,
        lastPlayed.sessionId,
      );
      if (!loaded || loaded.condition === "unreadable") {
        return { items, ...initial };
      }
      const entry = archiveEntryFromLoad(loaded);
      const item: SoloSavedAdventureItem = {
        vaultId: lastPlayed.vaultId,
        entry,
        isLastPlayed: true,
      };
      return {
        items: sortLibraryItems([item, ...items]),
        continueItem: entry.status === "active" ? item : initial.continueItem,
        missingLastPlayed: null,
      };
    } catch {
      return { items, ...initial };
    }
  }

  async listSavedAdventures(options?: {
    limit?: number;
    cursor?: SoloLibraryCursor | null;
  }): Promise<SoloLibraryListing> {
    if (this.isGuest()) {
      return {
        items: [],
        continueItem: null,
        missingLastPlayed: null,
        hasMore: false,
        nextCursor: null,
      };
    }
    const index = await this.readMergedIndex();
    const orderedVaultIds = index.lastPlayed
      ? promoteUniqueId(index.vaultIds, index.lastPlayed.vaultId)
      : index.vaultIds;
    if (orderedVaultIds.length === 0) {
      return {
        items: [],
        continueItem: null,
        missingLastPlayed: null,
        hasMore: false,
        nextCursor: null,
      };
    }

    const cursor = options?.cursor ?? { vaultIndex: 0, entryOffset: 0 };
    const limit = Math.max(
      1,
      Math.floor(options?.limit ?? SOLO_LIBRARY_PAGE_SIZE),
    );
    const page = await this.collectLibraryPage(
      orderedVaultIds,
      index.lastPlayed,
      cursor,
      limit,
    );
    if (options?.cursor) {
      return {
        items: page.items,
        continueItem: null,
        missingLastPlayed: null,
        hasMore: page.nextCursor !== null,
        nextCursor: page.nextCursor,
      };
    }
    const resolved = await this.resolveMissingLastPlayedOnPage1(
      page.items,
      index.lastPlayed,
    );
    return {
      items: resolved.items,
      continueItem: resolved.continueItem,
      missingLastPlayed: resolved.missingLastPlayed,
      hasMore: page.nextCursor !== null,
      nextCursor: page.nextCursor,
    };
  }

  async findSavedAdventureByIdentity(
    identity: SoloSessionIdentity,
  ): Promise<SoloSavedAdventureItem | null> {
    if (
      this.isGuest() ||
      !isSafeId(identity.vaultId) ||
      !isSafeId(identity.sessionId)
    ) {
      return null;
    }
    const index = await this.readMergedIndex();
    if (!index.vaultIds.includes(identity.vaultId)) return null;
    try {
      const loaded = await this.repository.load(
        identity.vaultId,
        identity.sessionId,
      );
      if (!loaded || loaded.condition === "unreadable") return null;
      const entry = archiveEntryFromLoad(loaded);
      return {
        vaultId: identity.vaultId,
        entry,
        isLastPlayed:
          index.lastPlayed?.vaultId === identity.vaultId &&
          index.lastPlayed?.sessionId === entry.id,
      };
    } catch (cause) {
      if (isPermissionError(cause)) {
        throw new SoloSaveError(
          "storage-permission",
          "Browser storage permissions blocked reading your solo library.",
          { cause },
        );
      }
      return null;
    }
  }

  private async collectVaultPackageMatches(
    vaultId: string,
    packageId: string,
    lastPlayed: SoloSaveIndex["lastPlayed"],
  ): Promise<SoloSavedAdventureItem[]> {
    try {
      const listed = await this.repository.list(vaultId, { useCache: true });
      const found: SoloSavedAdventureItem[] = [];
      for (const entry of listed.entries) {
        if (
          entry.status === "active" &&
          entry.loadCondition !== "unreadable" &&
          entry.sourcePackage?.packageId === packageId
        ) {
          found.push({
            vaultId,
            entry,
            isLastPlayed:
              lastPlayed?.vaultId === vaultId &&
              lastPlayed?.sessionId === entry.id,
          });
        }
      }
      return found;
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

  async findActiveAdventuresByPackageId(
    packageId: string,
    options?: { shouldContinue?: () => boolean },
  ): Promise<SoloSavedAdventureItem[]> {
    if (this.isGuest() || !packageId.trim()) return [];
    const index = await this.readMergedIndex();
    const orderedVaultIds = index.lastPlayed
      ? promoteUniqueId(index.vaultIds, index.lastPlayed.vaultId)
      : index.vaultIds;
    const matches: SoloSavedAdventureItem[] = [];
    for (const vaultId of orderedVaultIds) {
      if (options?.shouldContinue && !options.shouldContinue()) {
        return [];
      }
      matches.push(
        ...(await this.collectVaultPackageMatches(
          vaultId,
          packageId,
          index.lastPlayed,
        )),
      );
    }
    return sortLibraryItems(matches);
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
