import type { SearchResult } from "schema";
import type { SearchIndexProgress } from "@codex/search-engine";
import { isEntityVisible } from "schema";
import { searchService as defaultSearchService } from "@codex/search-orchestrator";
import { debugStore } from "./debug.svelte";
import { entityDb } from "../utils/entity-db";
import { appEventBus } from "@codex/events";
import { quickNoteStore } from "./quicknote.svelte";
if (typeof window !== "undefined") {
  (globalThis as any).__searchWorkerFactory__ = () =>
    import("../workers/search.worker?worker").then(
      (module) => new module.default(),
    );
  (globalThis as any).__entityDb__ = entityDb;
  (globalThis as any).__debugStore__ = debugStore;
  (globalThis as any).__appEventBus__ = appEventBus;
  (globalThis as any).__quickNoteStore__ = quickNoteStore;
}

import { vault as defaultVault } from "./vault.svelte";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { browserStorage, type StorageLike } from "#lib/utils/runtime-deps.js";
import { guestVault } from "./guest-vault.svelte";

export class SearchStore {
  query = $state("");
  results = $state<SearchResult[]>([]);
  isOpen = $state(false);
  selectedIndex = $state(0);
  isLoading = $state(false);
  recents = $state<SearchResult[]>([]);
  indexProgress = $state<SearchIndexProgress>({
    status: "idle",
    vaultId: null,
    runId: null,
    indexedCount: 0,
    totalCount: null,
    isPartial: false,
    canRetry: false,
    message: "Search is idle.",
    error: null,
  });

  /**
   * A live player's picks. A live session has no vault ID of its own, so
   * saving them would mix them with the player's local vault, both ways.
   */
  private liveRecents: SearchResult[] = [];

  // Dependencies
  private vault: typeof defaultVault;
  private sessionModeStore: typeof sessionModeStore;
  private searchService: typeof defaultSearchService;
  private unsubscribeIndexProgress: (() => void) | null = null;
  private onVaultSwitched = () => this.reset();

  private storage: StorageLike;

  constructor(
    vault: typeof defaultVault = defaultVault,
    sessionStore: typeof sessionModeStore = sessionModeStore,
    searchService: typeof defaultSearchService = defaultSearchService,
    storage: StorageLike = browserStorage,
  ) {
    this.vault = vault;
    this.sessionModeStore = sessionStore;
    this.searchService = searchService;
    this.storage = storage;
    this.recents = this.loadRecents();
    if (this.searchService.subscribeIndexProgress) {
      this.unsubscribeIndexProgress = this.searchService.subscribeIndexProgress(
        (progress) => {
          this.indexProgress = progress;
        },
      );
    }
    if (typeof window !== "undefined") {
      window.addEventListener("vault-switched", this.onVaultSwitched);
    }
  }

  private normalizeRecent(entry: SearchResult): SearchResult | null {
    if (entry.id !== undefined && entry.id !== null && entry.id !== "")
      return entry;
    if (!entry.path) return null;
    const pathSegments = entry.path.split("/");
    const basename = pathSegments[pathSegments.length - 1] || entry.path;
    const derivedId = basename.replace(/\.md$/, "");
    if (!derivedId) return null;
    return { ...entry, id: derivedId };
  }

  private getStorageKey(): string {
    return `search_recents_${this.vault.activeVaultId || "default"}`;
  }

  private loadRecents(): SearchResult[] {
    try {
      const key = this.getStorageKey();
      const raw = this.storage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as SearchResult[];
      if (!Array.isArray(parsed)) return [];

      // ⚡ Bolt Optimization: Replace chained .map().filter() with a single imperative loop.
      const normalized: SearchResult[] = [];
      const len = parsed.length;
      for (let i = 0; i < len; i++) {
        const entry = this.normalizeRecent(parsed[i]);
        if (entry && entry.path) {
          normalized.push(entry);
        }
      }
      return normalized;
    } catch (error) {
      console.warn("SearchStore: Failed to parse recent searches.", error);
      return [];
    }
  }

  reset() {
    this.query = "";
    this.results = [];
    this.selectedIndex = 0;
    this.isLoading = false;
    this.isOpen = false;
    this.liveRecents = [];
    this.recents = this.currentRecents();
    this.indexProgress = {
      status: "idle",
      vaultId: this.vault.activeVaultId,
      runId: null,
      indexedCount: 0,
      totalCount: null,
      isPartial: false,
      canRetry: false,
      message: "Search is idle.",
      error: null,
    };
  }

  /** Recent picks this viewer may see now. */
  private currentRecents(): SearchResult[] {
    if (!this.isLiveSessionPlayer()) return this.loadRecents();
    if (this.isLiveSessionAwaitingSharedVault()) return [];
    return this.visibleOnly(this.liveRecents);
  }

  /** Leaves out what this viewer must not see, or no longer exists. */
  private visibleOnly(results: SearchResult[]): SearchResult[] {
    const settings = {
      sharedMode: this.sessionModeStore.sharedMode,
      defaultVisibility: this.vault.defaultVisibility,
    };

    // ⚡ Bolt Optimization: Replace .filter() with an imperative loop
    const visible: SearchResult[] = [];
    const len = results.length;
    for (let i = 0; i < len; i++) {
      const result = results[i];
      if (result.id && result.id.startsWith("quicknote-")) {
        if (!this.isLiveSessionPlayer()) visible.push(result);
        continue;
      }
      const entity = this.vault.entities[result.id];
      if (!entity) {
        debugStore.warn(
          `[SearchStore] Result entity not found in vault: ${result.id}`,
        );
        continue;
      }
      if (isEntityVisible(entity, settings)) visible.push(result);
    }
    return visible;
  }

  open() {
    this.recents = this.currentRecents();
    this.isOpen = true;
    this.query = "";
    this.results = this.recents.length > 0 ? this.recents : [];
    this.selectedIndex = 0;
  }

  close() {
    this.isOpen = false;
  }

  toggle() {
    if (this.isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  /**
   * Only a published world is read from the guest snapshot. A live-session
   * player has a name, and what the host shares is in the search index.
   */
  private isLiveSessionAwaitingSharedVault(): boolean {
    return this.isLiveSessionPlayer() && !this.sessionModeStore.sharedMode;
  }

  private isLiveSessionPlayer(): boolean {
    return (
      this.sessionModeStore.isGuestMode && !!this.sessionModeStore.guestUsername
    );
  }

  private async findMatches(query: string) {
    if (this.vault.isGuest && !this.sessionModeStore.guestUsername) {
      return guestVault.search(query, 20);
    }
    return this.searchService.search(query, { limit: 20, includeDrafts: true });
  }

  async setQuery(query: string) {
    this.query = query;
    this.isLoading = true;
    this.selectedIndex = 0;

    if (this.isLiveSessionAwaitingSharedVault()) {
      this.results = [];
      this.isLoading = false;
      return;
    }

    try {
      if (!query.trim()) {
        if (this.isLiveSessionPlayer()) this.recents = this.currentRecents();
        this.results = this.recents;
        this.isLoading = false;
        return;
      }

      debugStore.log(`[SearchStore] Searching for: "${query}"`);
      const results = await this.findMatches(query);
      debugStore.log(`[SearchStore] Found ${results.length} raw results.`);

      const filteredResults = this.visibleOnly(results);

      debugStore.log(
        `[SearchStore] ${filteredResults.length} results visible.`,
      );
      this.results = filteredResults;
    } catch (error) {
      debugStore.error("[SearchStore] Search failed", error);
      console.error("Search failed:", error);
      this.results = [];
    } finally {
      this.isLoading = false;
    }
  }

  async retryIndexing() {
    if (!this.searchService.retryIndexing) return;
    await this.searchService.retryIndexing();
  }

  destroy() {
    this.unsubscribeIndexProgress?.();
    this.unsubscribeIndexProgress = null;
    if (typeof window !== "undefined") {
      window.removeEventListener("vault-switched", this.onVaultSwitched);
    }
  }

  setSelectedIndex(index: number) {
    if (this.results.length === 0) return;
    let newIndex = index;
    if (newIndex < 0) newIndex = this.results.length - 1;
    if (newIndex >= this.results.length) newIndex = 0;
    this.selectedIndex = newIndex;
  }

  private saveRecents(recents: SearchResult[]) {
    this.recents = recents;
    if (this.isLiveSessionPlayer()) {
      this.liveRecents = recents;
      return;
    }
    this.storage.setItem(this.getStorageKey(), JSON.stringify(recents));
  }

  selectCurrent(): SearchResult | null {
    if (this.results.length > 0 && this.results[this.selectedIndex]) {
      const selected = this.results[this.selectedIndex];
      const normalized = this.normalizeRecent(selected);
      if (!normalized) {
        return null;
      }

      // Add to recents
      // ⚡ Bolt Optimization: Replace spread with .filter() and .slice() with a single imperative loop
      const nextRecents: SearchResult[] = [normalized];
      const previous = this.isLiveSessionPlayer()
        ? this.liveRecents
        : this.recents;
      const len = previous.length;
      for (let i = 0; i < len; i++) {
        const r = previous[i];
        if (r.id !== normalized.id) {
          nextRecents.push(r);
          if (nextRecents.length === 5) break;
        }
      }
      this.saveRecents(nextRecents);
      return selected;
    }
    return null;
  }
}

const SEARCH_KEY = "__codex_search_instance__";
export const searchStore: SearchStore =
  (globalThis as any)[SEARCH_KEY] ??
  ((globalThis as any)[SEARCH_KEY] = new SearchStore());
