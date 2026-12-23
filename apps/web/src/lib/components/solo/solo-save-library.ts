import type {
  AdventureSessionRepository,
  AdventureArchiveEntry,
} from "#lib/services/adventure/adventure-session-repository.js";
import type { SoloSessionIdentity } from "./solo-adventure-eligibility.js";
import {
  SOLO_LIBRARY_PAGE_SIZE,
  SOLO_VAULT_ENTRY_LIMIT,
  SoloSaveError,
  isPermissionError,
  isSafeId,
  type SoloSaveIndex,
  type SoloSavedAdventureItem,
  type SoloLibraryCursor,
  type SoloLibraryListing,
} from "./solo-save-model.js";
import { orderedSoloVaultIds } from "./solo-save-index.js";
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

export class SoloSaveLibrary {
  constructor(
    private readonly repository: Pick<
      AdventureSessionRepository,
      "list" | "load"
    >,
    private readonly readMergedIndex: () => Promise<SoloSaveIndex>,
    private readonly isGuest: () => boolean,
    private readonly vaultProbeBudget: number,
  ) {}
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
        items: result.entries.map((entry) =>
          libraryItem(vaultId, entry, lastPlayed),
        ),
        hasMore: Boolean(result.hasMore),
        nextOffset: result.nextOffset ?? options.offset + result.entries.length,
      };
    } catch (cause) {
      rethrowLibraryPermission(cause);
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
      return emptyListing();
    }
    const index = await this.readMergedIndex();
    const orderedVaultIds = orderedSoloVaultIds(index);
    if (orderedVaultIds.length === 0) {
      return emptyListing();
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
    return this.loadSavedAdventure(identity, index.lastPlayed);
  }

  private async loadSavedAdventure(
    identity: SoloSessionIdentity,
    lastPlayed: SoloSaveIndex["lastPlayed"],
  ): Promise<SoloSavedAdventureItem | null> {
    try {
      const loaded = await this.repository.load(
        identity.vaultId,
        identity.sessionId,
      );
      if (!loaded || loaded.condition === "unreadable") return null;
      const entry = archiveEntryFromLoad(loaded);
      return libraryItem(identity.vaultId, entry, lastPlayed);
    } catch (cause) {
      rethrowLibraryPermission(cause);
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
      return listed.entries
        .filter((entry) => matchesPackage(entry, packageId))
        .map((entry) => libraryItem(vaultId, entry, lastPlayed));
    } catch (cause) {
      rethrowLibraryPermission(cause);
      return [];
    }
  }

  async findActiveAdventuresByPackageId(
    packageId: string,
    options?: { shouldContinue?: () => boolean },
  ): Promise<SoloSavedAdventureItem[]> {
    if (this.isGuest() || !packageId.trim()) return [];
    const index = await this.readMergedIndex();
    const orderedVaultIds = orderedSoloVaultIds(index);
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
}

function libraryItem(
  vaultId: string,
  entry: AdventureArchiveEntry,
  lastPlayed: SoloSaveIndex["lastPlayed"],
): SoloSavedAdventureItem {
  return {
    vaultId,
    entry,
    isLastPlayed:
      lastPlayed?.vaultId === vaultId && lastPlayed?.sessionId === entry.id,
  };
}
function rethrowLibraryPermission(cause: unknown): void {
  if (isPermissionError(cause))
    throw new SoloSaveError(
      "storage-permission",
      "Browser storage permissions blocked reading your solo library.",
      { cause },
    );
}
function emptyListing(): SoloLibraryListing {
  return {
    items: [],
    continueItem: null,
    missingLastPlayed: null,
    hasMore: false,
    nextCursor: null,
  };
}
function matchesPackage(
  entry: AdventureArchiveEntry,
  packageId: string,
): boolean {
  return (
    entry.status === "active" &&
    entry.loadCondition !== "unreadable" &&
    entry.sourcePackage?.packageId === packageId
  );
}
