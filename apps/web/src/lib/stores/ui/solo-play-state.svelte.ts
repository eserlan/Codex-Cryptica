import { untrack } from "svelte";
import { browserStorage, type StorageLike } from "#lib/utils/runtime-deps.js";
import { vaultRegistry } from "../vault-registry.svelte";
import { sessionModeStore } from "./session-mode.svelte";
import { modalUIStore } from "./modal-ui.svelte";
import { notificationStore } from "./notification.svelte";
import { isSharedPlayOn } from "./shared-play-state";
import { createSoloPlayGuard, soloSessionKey } from "./solo-play-guard";

export interface SoloPlayStateDeps {
  storage: StorageLike;
  storageEvents: { subscribe(cb: (key: string | null) => void): () => void };
  vaultId(): string | null;
}

const defaultStorageEvents = {
  subscribe(cb: (key: string | null) => void) {
    if (typeof window === "undefined") return () => {};
    const handler = (e: StorageEvent) => {
      cb(e.key);
    };
    window.addEventListener("storage", handler);
    return () => window.removeEventListener("storage", handler);
  },
};

/**
 * Lightweight read-only check of the persisted solo session key without pulling
 * solo-session-engine into the /(app) entry bundle.
 */
export function hasActiveStoredSoloSession(
  storage: StorageLike,
  vaultId: string,
): boolean {
  if (!vaultId) return false;
  try {
    const raw = storage.getItem(soloSessionKey(vaultId));
    if (!raw) return false;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return false;
    }
    const record = parsed as Record<string, unknown>;
    if (record.status !== undefined && record.status !== "active") {
      return false;
    }
    return (
      record.version === 1 &&
      record.vaultId === vaultId &&
      typeof record.id === "string" &&
      record.id.length > 0 &&
      typeof record.startedAt === "number" &&
      Number.isFinite(record.startedAt) &&
      record.startedAt > 0
    );
  } catch {
    return false;
  }
}

export class SoloPlayState {
  private storedActive = $state(false);
  private liveActiveReader = $state<(() => boolean) | null>(null);
  private readonly deps: SoloPlayStateDeps;
  private readonly unsubscribeStorage: () => void;
  private readonly stopEffectRoot: () => void;

  constructor(deps: Partial<SoloPlayStateDeps> = {}) {
    this.deps = {
      storage: deps.storage ?? browserStorage,
      storageEvents: deps.storageEvents ?? defaultStorageEvents,
      vaultId: deps.vaultId ?? (() => vaultRegistry.activeVaultId),
    };
    this.refresh();
    this.unsubscribeStorage = this.deps.storageEvents.subscribe((key) => {
      const vaultId = this.deps.vaultId();
      if (vaultId && (key === null || key === soloSessionKey(vaultId))) {
        this.refresh();
      }
    });
    this.stopEffectRoot = $effect.root(() => {
      $effect(() => {
        this.deps.vaultId();
        untrack(() => this.refresh());
      });
    });
  }

  get hasActiveSession(): boolean {
    return this.liveActiveReader ? this.liveActiveReader() : this.storedActive;
  }

  refresh(): void {
    const vaultId = this.deps.vaultId();
    this.storedActive = vaultId
      ? hasActiveStoredSoloSession(this.deps.storage, vaultId)
      : false;
  }

  setLiveActiveReader(reader: (() => boolean) | null): void {
    this.liveActiveReader = reader;
  }

  destroy(): void {
    this.unsubscribeStorage();
    this.stopEffectRoot();
  }
}

export const soloPlayState = new SoloPlayState();

/** Production guard. Call sites use these, never sessionModeStore.sharedMode directly. */
export const soloPlayGuard = createSoloPlayGuard({
  soloActive: () => soloPlayState.hasActiveSession,
  isSharedPlayOn: () => isSharedPlayOn(),
  sharedMode: () => sessionModeStore.sharedMode,
  setSharedMode: (on) => {
    sessionModeStore.sharedMode = on;
  },
  openShare: () => modalUIStore.openShare(),
  notify: (message) => notificationStore.notify(message, "info"),
});
