import {
  SOLO_LIBRARY_PAGE_SIZE,
  SoloAdventureSaveStore,
  SoloSaveError,
} from "./solo-adventure-saves.js";
import type { SoloAdventureSessionController } from "./solo-session-runtime.svelte.js";

export function isLibraryRequestCurrent(
  this: SoloAdventureSessionController,
  request?: number,
): boolean {
  if (this.disposed || this.isGuestBlocked()) return false;
  return request === undefined || this.isOpenCurrent(request);
}

export function applyLibraryListing(
  this: SoloAdventureSessionController,
  listing: Awaited<ReturnType<SoloAdventureSaveStore["listSavedAdventures"]>>,
): void {
  this.savedAdventures = listing.items;
  this.hasMoreSavedAdventures = listing.hasMore;
  this.nextLibraryCursor = listing.nextCursor;
  this.loadMoreError = null;
  this.missingSave = listing.missingLastPlayed;
  this.activeEntry = listing.continueItem
    ? {
        vaultId: listing.continueItem.vaultId,
        entry: listing.continueItem.entry,
      }
    : null;
  if (!this.manager.session) this.status = "ready";
}

export async function refreshLibrary(
  this: SoloAdventureSessionController,
  request?: number,
): Promise<void> {
  if (!this.isLibraryRequestCurrent(request)) return;
  try {
    const listing = await this.saveStore.listSavedAdventures({
      cursor: null,
      limit: SOLO_LIBRARY_PAGE_SIZE,
    });
    if (!this.isLibraryRequestCurrent(request)) return;
    this.applyLibraryListing(listing);
  } catch (cause) {
    if (!this.isLibraryRequestCurrent(request)) return;
    this.activeEntry = null;
    this.hasMoreSavedAdventures = false;
    this.nextLibraryCursor = null;
    this.loadError =
      cause instanceof SoloSaveError
        ? cause.message
        : "Unable to read your saved solo adventures right now.";
    if (!this.manager.session) this.status = "error";
  }
}

export async function loadMoreSavedAdventures(
  this: SoloAdventureSessionController,
): Promise<void> {
  if (
    this.loadingMoreSavedAdventures ||
    !this.hasMoreSavedAdventures ||
    !this.isLibraryRequestCurrent()
  ) {
    return;
  }
  const request = this.openRequest;
  this.loadingMoreSavedAdventures = true;
  this.loadMoreError = null;
  try {
    const page = await this.saveStore.listSavedAdventures({
      cursor: this.nextLibraryCursor,
      limit: SOLO_LIBRARY_PAGE_SIZE,
    });
    if (!this.isOpenCurrent(request)) return;
    const seen = new Set(
      this.savedAdventures.map((item) => `${item.vaultId}:${item.entry.id}`),
    );
    const appended = page.items.filter((item) => {
      const key = `${item.vaultId}:${item.entry.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    this.savedAdventures = [...this.savedAdventures, ...appended];
    this.hasMoreSavedAdventures = page.hasMore;
    this.nextLibraryCursor = page.nextCursor;
  } catch (cause) {
    if (!this.isOpenCurrent(request)) return;
    this.loadMoreError =
      cause instanceof SoloSaveError
        ? cause.message
        : "Unable to load more saved adventures right now.";
  } finally {
    this.loadingMoreSavedAdventures = false;
  }
}

export async function exportBackup(
  this: SoloAdventureSessionController,
  vaultId: string,
  sessionId: string,
) {
  return this.saveStore.exportSessionBackup(vaultId, sessionId);
}

export function dismissMissingSave(this: SoloAdventureSessionController): void {
  if (!this.missingSave) return;
  this.saveStore.clearMissingLastPlayed(this.missingSave);
  this.missingSave = null;
}

export async function ensureAllSavedAdventuresLoaded(
  this: SoloAdventureSessionController,
): Promise<boolean> {
  const MAX_SCAN_PAGES = 5;
  let pages = 0;
  while (
    this.hasMoreSavedAdventures &&
    !this.disposed &&
    pages < MAX_SCAN_PAGES
  ) {
    pages += 1;
    const beforeCount = this.savedAdventures.length;
    await this.loadMoreSavedAdventures();
    if (this.loadMoreError) return false;
    if (this.savedAdventures.length === beforeCount) break;
  }
  return !this.loadMoreError;
}
