/** @vitest-environment jsdom */

import { tick } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSoloSession } from "solo-session-engine";
import {
  SoloSessionStore,
  type JournalPort,
  type MapPort,
} from "#lib/stores/solo-session.svelte.js";
import { sessionModeStore } from "./session-mode.svelte.js";
import { modalUIStore } from "./modal-ui.svelte.js";
import { notificationStore } from "./notification.svelte.js";
import {
  createSoloPlayGuard,
  SHARED_SOLO_NOTE,
  SOLO_SESSION_KEY_PREFIX,
  SOLO_SHARED_NOTE,
  soloSessionKey,
} from "./solo-play-guard.js";
import {
  hasActiveStoredSoloSession,
  SoloPlayState,
  soloPlayGuard,
  soloPlayState,
} from "./solo-play-state.svelte.js";

function memoryStorage(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: vi.fn((k: string) => data.get(k) ?? null),
    setItem: vi.fn((k: string, v: string) => void data.set(k, v)),
    removeItem: vi.fn((k: string) => void data.delete(k)),
  };
}

function makeStorageEvents() {
  const listeners = new Set<(key: string | null) => void>();
  return {
    subscribe(cb: (key: string | null) => void) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    emit(key: string | null) {
      for (const cb of [...listeners]) cb(key);
    },
    get count() {
      return listeners.size;
    },
  };
}

function makeJournal(): JournalPort {
  let current: JournalPort["current"] = null;
  return {
    get current() {
      return current;
    },
    start: vi.fn(async () => {
      current = { id: "j1", status: "active", sections: [] };
      return { id: "j1" };
    }),
    end: vi.fn(async () => {
      if (current) current.status = "ended";
    }),
    createSection: vi.fn(async () => ({ id: "sec1" })),
    renameSection: vi.fn(async () => {}),
    setActiveSection: vi.fn(),
  };
}

function makeMaps(): MapPort {
  return {
    activeMapId: null,
    selectMap: vi.fn(),
    setSoloFog: vi.fn(),
  };
}

const VALID_SESSION = {
  version: 1,
  id: "sess-1",
  vaultId: "v1",
  startedAt: 1000,
  mapId: null,
  journalId: null,
  sceneName: "",
  sceneSectionId: null,
  lastRoll: null,
  partyIds: [],
  scenes: [],
  tension: 5,
};

describe("hasActiveStoredSoloSession", () => {
  it.each([
    ["missing key", null],
    ["empty string", ""],
    ["corrupt json", "{not-json"],
    ["json null", "null"],
    ["json array", "[]"],
    ["json primitive", '"active"'],
    ["empty object", "{}"],
    ["wrong version", JSON.stringify({ ...VALID_SESSION, version: 2 })],
    ["wrong vaultId", JSON.stringify({ ...VALID_SESSION, vaultId: "v2" })],
    ["empty id", JSON.stringify({ ...VALID_SESSION, id: "" })],
    ["zero startedAt", JSON.stringify({ ...VALID_SESSION, startedAt: 0 })],
    ["negative startedAt", JSON.stringify({ ...VALID_SESSION, startedAt: -5 })],
    [
      "string startedAt",
      JSON.stringify({ ...VALID_SESSION, startedAt: "1000" }),
    ],
    ["ended status", JSON.stringify({ ...VALID_SESSION, status: "ended" })],
    ["paused status", JSON.stringify({ ...VALID_SESSION, status: "paused" })],
  ])("rejects invalid or inactive payload: %s", (_label, raw) => {
    const storage = memoryStorage(
      raw === null ? {} : { [soloSessionKey("v1")]: raw },
    );
    expect(hasActiveStoredSoloSession(storage, "v1")).toBe(false);
  });

  it("returns false when storage.getItem throws", () => {
    const throwingStorage = {
      getItem: vi.fn(() => {
        throw new Error("SecurityError");
      }),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    expect(hasActiveStoredSoloSession(throwingStorage, "v1")).toBe(false);
  });

  it("returns false for an empty vaultId", () => {
    const storage = memoryStorage({
      [soloSessionKey("")]: JSON.stringify({ ...VALID_SESSION, vaultId: "" }),
    });
    expect(hasActiveStoredSoloSession(storage, "")).toBe(false);
  });

  it("accepts a valid solo session without explicit status or with status=active", () => {
    const storage = memoryStorage({
      [soloSessionKey("v1")]: JSON.stringify(VALID_SESSION),
      [soloSessionKey("v2")]: JSON.stringify({
        ...VALID_SESSION,
        vaultId: "v2",
        status: "active",
      }),
    });
    expect(hasActiveStoredSoloSession(storage, "v1")).toBe(true);
    expect(hasActiveStoredSoloSession(storage, "v2")).toBe(true);
  });
});

describe("SoloPlayState", () => {
  afterEach(() => {
    soloPlayState.setLiveActiveReader(null);
    sessionModeStore.isGuestMode = false;
    sessionModeStore.sharedMode = false;
    vi.restoreAllMocks();
  });

  it("reads initial session state and updates on cross-tab storage events and vault switches", async () => {
    const storage = memoryStorage({
      [soloSessionKey("v1")]: JSON.stringify(VALID_SESSION),
    });
    const storageEvents = makeStorageEvents();
    let currentVaultId = $state<string | null>("v1");

    const state = new SoloPlayState({
      storage,
      storageEvents,
      vaultId: () => currentVaultId,
    });

    expect(state.hasActiveSession).toBe(true);
    expect(storageEvents.count).toBe(1);

    // Unrelated storage key does not clear or touch v1.
    storage.data.delete(soloSessionKey("v1"));
    storageEvents.emit("unrelated-key");
    expect(state.hasActiveSession).toBe(true);

    // Cross-tab removal for the active vault updates state.
    storageEvents.emit(soloSessionKey("v1"));
    expect(state.hasActiveSession).toBe(false);

    // Cross-tab creation for the active vault updates state.
    storage.data.set(soloSessionKey("v1"), JSON.stringify(VALID_SESSION));
    storageEvents.emit(soloSessionKey("v1"));
    expect(state.hasActiveSession).toBe(true);

    // localStorage.clear() emits key === null.
    storage.data.clear();
    storageEvents.emit(null);
    expect(state.hasActiveSession).toBe(false);

    // Vault switch re-evaluates storage via $effect.
    storage.data.set(
      soloSessionKey("v2"),
      JSON.stringify({ ...VALID_SESSION, vaultId: "v2" }),
    );
    currentVaultId = "v2";
    await tick();
    expect(state.hasActiveSession).toBe(true);

    currentVaultId = null;
    await tick();
    expect(state.hasActiveSession).toBe(false);

    state.destroy();
    expect(storageEvents.count).toBe(0);
  });

  it("delegates to liveActiveReader while registered and falls back when cleared", () => {
    const storage = memoryStorage();
    const state = new SoloPlayState({
      storage,
      storageEvents: makeStorageEvents(),
      vaultId: () => "v1",
    });

    expect(state.hasActiveSession).toBe(false);
    state.setLiveActiveReader(() => true);
    expect(state.hasActiveSession).toBe(true);
    state.setLiveActiveReader(null);
    expect(state.hasActiveSession).toBe(false);
    state.destroy();
  });

  it("contract: stays in sync with real SoloSessionStore across start, end, corrupt JSON, and cross-tab updates", async () => {
    const storage = memoryStorage();
    const storageEvents = makeStorageEvents();
    const vaultId = "v1";

    const state = new SoloPlayState({
      storage,
      storageEvents,
      vaultId: () => vaultId,
    });

    const guard = createSoloPlayGuard({
      soloActive: () => state.hasActiveSession,
      isSharedPlayOn: () => false,
      sharedMode: () => false,
      setSharedMode: vi.fn(),
      openShare: vi.fn(),
      notify: vi.fn(),
    });

    const store = new SoloSessionStore({
      storage,
      storageEvents: {
        subscribe: (cb) =>
          storageEvents.subscribe((key) => {
            if (key) cb(key);
          }),
      },
      ids: { uuid: () => "sess-contract" },
      clock: { now: () => 5000 },
      vaultId: () => vaultId,
      mapIds: () => [],
      journal: makeJournal(),
      maps: makeMaps(),
      navigate: vi.fn(async () => {}),
      isGuest: () => false,
      isSharedPlayOn: () => false,
      notify: vi.fn(),
      characters: () => [],
      publishCapture: vi.fn(),
      onSessionChange: () => state.refresh(),
    });

    expect(store.isActive).toBe(false);
    expect(state.hasActiveSession).toBe(false);
    expect(guard.sharedPlayBlockedReason()).toBeNull();

    // Start session in-tab: SoloSessionStore writes and notifies SoloPlayState.
    await store.start({ mapId: null, journal: false });
    expect(store.isActive).toBe(true);
    expect(state.hasActiveSession).toBe(true);
    expect(guard.sharedPlayBlockedReason()).toBe(SOLO_SHARED_NOTE);
    expect(storage.data.has(`${SOLO_SESSION_KEY_PREFIX}${vaultId}`)).toBe(true);

    // End session in-tab: SoloSessionStore clears and notifies SoloPlayState.
    await store.end({ endJournal: false });
    expect(store.isActive).toBe(false);
    expect(state.hasActiveSession).toBe(false);
    expect(guard.sharedPlayBlockedReason()).toBeNull();

    // Cross-tab start using real createSoloSession payload.
    const remoteSession = createSoloSession(
      vaultId,
      { mapId: null, journal: false },
      null,
      {
        ids: { uuid: () => "remote-1" },
        clock: { now: () => 9000 },
      },
    );
    storage.data.set(soloSessionKey(vaultId), JSON.stringify(remoteSession));
    storageEvents.emit(soloSessionKey(vaultId));
    expect(store.isActive).toBe(true);
    expect(state.hasActiveSession).toBe(true);

    // Corrupt JSON written to storage behaves fail-safe on both sides.
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    storage.data.set(soloSessionKey(vaultId), "{corrupt");
    storageEvents.emit(soloSessionKey(vaultId));
    expect(store.isActive).toBe(false);
    expect(state.hasActiveSession).toBe(false);
    warnSpy.mockRestore();

    state.destroy();
  });

  it("production soloPlayGuard enforces solo/shared constraints and reads cleanly in guest mode", () => {
    const openShareSpy = vi
      .spyOn(modalUIStore, "openShare")
      .mockImplementation(() => {});
    const notifySpy = vi
      .spyOn(notificationStore, "notify")
      .mockImplementation(() => {});

    soloPlayState.setLiveActiveReader(() => true);
    expect(soloPlayGuard.requestShare()).toBe(false);
    expect(openShareSpy).not.toHaveBeenCalled();
    expect(notifySpy).toHaveBeenCalledWith(SOLO_SHARED_NOTE, "info");

    expect(soloPlayGuard.toggleSharedMode()).toBe(false);
    expect(sessionModeStore.sharedMode).toBe(false);

    // Turning sharedMode off remains allowed even while solo is active.
    sessionModeStore.sharedMode = true;
    expect(soloPlayGuard.toggleSharedMode()).toBe(true);
    expect(sessionModeStore.sharedMode).toBe(false);

    // Shared play blocks starting solo.
    soloPlayState.setLiveActiveReader(() => false);
    sessionModeStore.sharedMode = true;
    expect(soloPlayGuard.soloStartBlockedReason()).toBe(SHARED_SOLO_NOTE);

    // Guest mode reads cleanly without throwing.
    sessionModeStore.sharedMode = false;
    sessionModeStore.isGuestMode = true;
    expect(soloPlayGuard.sharedPlayBlockedReason()).toBeNull();
    expect(soloPlayGuard.soloStartBlockedReason()).toBeNull();
  });
});
