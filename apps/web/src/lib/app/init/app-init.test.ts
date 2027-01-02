import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CHAT_BRIDGE_ACCEPTED_KEY } from "#lib/config/chat-bridge.js";

vi.mock("$app/environment", () => ({
  browser: true,
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: vi.fn((p: string) => p),
}));

// Mock debugStore to avoid actual logging during tests
vi.mock("../../stores/debug.svelte", () => ({
  debugStore: {
    log: vi.fn(),
    warn: vi.fn(),
  },
}));

// Mock config to avoid actual env dependency
vi.mock("../../config", () => ({
  IS_STAGING: true,
}));

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: {
    setGlobalError: vi.fn(),
    confirm: vi.fn(),
  },
}));

vi.mock("#lib/stores/ui/session-mode.svelte.js", () => ({
  sessionModeStore: {
    isStaging: false,
  },
}));

vi.mock("#lib/stores/calendar.svelte.js", () => ({
  calendarStore: {
    init: vi.fn(),
  },
}));

vi.mock("#lib/stores/system-profile.svelte.js", () => ({
  systemProfileStore: { init: vi.fn().mockResolvedValue(undefined) },
}));

vi.mock("#lib/stores/timeline.svelte.js", () => ({
  timelineStore: {
    resetVaultGuard: vi.fn(),
    init: vi.fn().mockResolvedValue(undefined),
  },
}));

const waitingChanges = vi.hoisted(() => ({
  count: 0,
  start: vi.fn(),
  clearForVault: vi.fn(),
  deleteKey: vi.fn(async () => {}),
  getKey: vi.fn(async (_key: string): Promise<unknown> => undefined),
  pendingVaultId: null as string | null,
}));
vi.mock("#lib/utils/entity-db.js", async (original) => {
  const real = await original<typeof import("#lib/utils/entity-db.js")>();
  const count = async () => waitingChanges.count;
  const appSettings = {
    where: () => ({ startsWith: () => ({ count }) }),
    get: (key: string) => waitingChanges.getKey(key),
    delete: waitingChanges.deleteKey,
  };
  return { ...real, entityDb: { ...real.entityDb, appSettings } };
});
vi.mock("#lib/stores/chat-bridge-changes.svelte.js", () => ({
  chatBridgeChanges: {
    start: waitingChanges.start,
    stop: vi.fn(),
    clearForVault: waitingChanges.clearForVault,
    get pendingVaultId() {
      return waitingChanges.pendingVaultId;
    },
  },
}));

const resumeChatBridge = vi.hoisted(() => vi.fn(() => () => {}));
vi.mock("#lib/stores/chat-bridge.svelte.js", () => ({
  chatBridgeStore: { resume: resumeChatBridge },
}));

import { initializeGlobalListeners, setupWindowGlobals } from "./app-init";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { calendarStore } from "#lib/stores/calendar.svelte.js";
import { timelineStore } from "#lib/stores/timeline.svelte.js";
import { systemProfileStore } from "#lib/stores/system-profile.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { resolve } from "$app/paths";

describe("app-init", () => {
  let listenersCleanup: (() => void)[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolve).mockImplementation((path) =>
      path === "/(app)" ? "/" : path,
    );
    listenersCleanup = [];
  });

  afterEach(() => {
    listenersCleanup.forEach((cleanup) => cleanup());
    vi.unstubAllGlobals();
  });

  describe("initializeGlobalListeners", () => {
    it("should add event listeners to window", () => {
      const addSpy = vi.spyOn(window, "addEventListener");
      const mockCalendarStore = { init: vi.fn() };

      const cleanup = initializeGlobalListeners(mockCalendarStore);
      listenersCleanup.push(cleanup);

      expect(addSpy).toHaveBeenCalledWith("error", expect.any(Function));
      expect(addSpy).toHaveBeenCalledWith(
        "unhandledrejection",
        expect.any(Function),
      );
      expect(addSpy).toHaveBeenCalledWith(
        "vault-switched",
        expect.any(Function),
      );
    });

    it("should handle global error and update uiStore", () => {
      const mockCalendarStore = { init: vi.fn() };
      const cleanup = initializeGlobalListeners(mockCalendarStore);
      listenersCleanup.push(cleanup);

      const errorEvent = new ErrorEvent("error", {
        message: "Test Error",
        error: new Error("Test Stack"),
      });
      window.dispatchEvent(errorEvent);

      expect(notificationStore.setGlobalError).toHaveBeenCalledWith(
        "Test Error",
        expect.any(String),
      );
    });

    it("should ignore noisy script/link errors unless they are immutable version assets", () => {
      const mockCalendarStore = { init: vi.fn() };
      const cleanup = initializeGlobalListeners(mockCalendarStore);
      listenersCleanup.push(cleanup);

      const scriptElement = document.createElement("script");
      const errorEvent = new ErrorEvent("error", {
        message: "Script error",
      });
      // Mock target to be script element
      Object.defineProperty(errorEvent, "target", { value: scriptElement });

      window.dispatchEvent(errorEvent);
      expect(notificationStore.setGlobalError).not.toHaveBeenCalled();
    });

    it("should handle version skew error on immutable asset script load failure", () => {
      const mockCalendarStore = { init: vi.fn() };
      const cleanup = initializeGlobalListeners(mockCalendarStore);
      listenersCleanup.push(cleanup);

      const scriptElement = document.createElement("script");
      scriptElement.src =
        "https://codexcryptica.com/_app/immutable/nodes/4.n_OyOYNg.js";
      const errorEvent = new ErrorEvent("error", {
        message: "Load failed",
      });
      Object.defineProperty(errorEvent, "target", { value: scriptElement });

      window.dispatchEvent(errorEvent);
      expect(notificationStore.setGlobalError).not.toHaveBeenCalled();
    });

    it("should ignore specific ignored error messages", () => {
      const mockCalendarStore = { init: vi.fn() };
      const cleanup = initializeGlobalListeners(mockCalendarStore);
      listenersCleanup.push(cleanup);

      window.dispatchEvent(
        new ErrorEvent("error", {
          message: "ResizeObserver loop completed with delivered notifications",
        }),
      );
      window.dispatchEvent(
        new ErrorEvent("error", { message: "Script error" }),
      );
      window.dispatchEvent(
        new ErrorEvent("error", { message: "Failed to fetch" }),
      );

      expect(notificationStore.setGlobalError).not.toHaveBeenCalled();
    });

    it("should handle unhandled rejection", () => {
      const mockCalendarStore = { init: vi.fn() };
      const cleanup = initializeGlobalListeners(mockCalendarStore);
      listenersCleanup.push(cleanup);

      const p = Promise.reject("fail");
      p.catch(() => {}); // Prevent unhandled rejection warning

      const rejectionEvent = new PromiseRejectionEvent("unhandledrejection", {
        promise: p,
        reason: new Error("Rejection Reason"),
      });
      window.dispatchEvent(rejectionEvent);

      expect(notificationStore.setGlobalError).toHaveBeenCalledWith(
        "Rejection Reason",
        expect.any(String),
      );
    });

    it("looks for a ChatGPT share only when one may be running", async () => {
      listenersCleanup.push(initializeGlobalListeners());
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(resumeChatBridge).not.toHaveBeenCalled();

      // Left on by a page that was closed since.
      localStorage.setItem("codex-chat-bridge-background", "on");
      listenersCleanup.push(() => localStorage.clear());
      listenersCleanup.push(initializeGlobalListeners());
      await vi.waitFor(() => expect(resumeChatBridge).toHaveBeenCalledOnce());
    });

    it("takes over in a new tab after the one where Allow was clicked closed", async () => {
      // Allow leaves only this behind. The tab's own copy went with the tab.
      localStorage.setItem(CHAT_BRIDGE_ACCEPTED_KEY, "browser-key");
      listenersCleanup.push(() => localStorage.clear());
      listenersCleanup.push(initializeGlobalListeners());
      await vi.waitFor(() => expect(resumeChatBridge).toHaveBeenCalledOnce());
    });

    it("resumes chat-bridge when only CHAT_BRIDGE_BACKGROUND_KEY exists in IndexedDB", async () => {
      waitingChanges.getKey.mockResolvedValueOnce({
        key: "chat-bridge-background",
        value: { key: "k1", grant: { vaultId: "a", expiresAt: 99999 } },
      });
      listenersCleanup.push(initializeGlobalListeners(null));
      await vi.waitFor(() => expect(resumeChatBridge).toHaveBeenCalledOnce());
      expect(waitingChanges.start).toHaveBeenCalledOnce();
    });

    it("does not resume chat-bridge if disposed before CHAT_BRIDGE_BACKGROUND_KEY lookup finishes", async () => {
      let resolveRow!: (value: unknown) => void;
      waitingChanges.getKey.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRow = resolve;
          }),
      );
      const cleanup = initializeGlobalListeners(null);
      cleanup();
      resolveRow({
        key: "chat-bridge-background",
        value: { key: "k1", grant: { vaultId: "a", expiresAt: 99999 } },
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(resumeChatBridge).not.toHaveBeenCalled();
    });

    it("saves changes from ChatGPT only when some are waiting", async () => {
      listenersCleanup.push(initializeGlobalListeners());
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(waitingChanges.start).not.toHaveBeenCalled();

      waitingChanges.count = 1;
      listenersCleanup.push(() => (waitingChanges.count = 0));
      listenersCleanup.push(initializeGlobalListeners());
      await vi.waitFor(() =>
        expect(waitingChanges.start).toHaveBeenCalledOnce(),
      );
    });

    it("listens for later changes where sharing was used, though none wait", async () => {
      waitingChanges.start.mockClear();
      localStorage.setItem(CHAT_BRIDGE_ACCEPTED_KEY, "[]");
      listenersCleanup.push(() =>
        localStorage.removeItem(CHAT_BRIDGE_ACCEPTED_KEY),
      );
      listenersCleanup.push(initializeGlobalListeners(null));
      await vi.waitFor(() =>
        expect(waitingChanges.start).toHaveBeenCalledOnce(),
      );
    });

    it("clears cached chat-bridge pending state synchronously on VAULT_DELETED and stale vault-switched", async () => {
      const { vaultEventBus } =
        await import("#lib/stores/vault/events.svelte.js");
      waitingChanges.count = 1;
      waitingChanges.pendingVaultId = "vault-old";
      listenersCleanup.push(() => {
        waitingChanges.count = 0;
        waitingChanges.pendingVaultId = null;
      });
      listenersCleanup.push(initializeGlobalListeners(null));
      await vi.waitFor(() =>
        expect(waitingChanges.start).toHaveBeenCalledOnce(),
      );

      vaultEventBus.emit({ type: "VAULT_DELETED", vaultId: "vault-old" });
      expect(waitingChanges.clearForVault).toHaveBeenCalledWith("vault-old");
      expect(waitingChanges.deleteKey).toHaveBeenCalledWith(
        expect.stringContaining("vault-old"),
      );

      waitingChanges.clearForVault.mockClear();
      const spy = vi
        .spyOn(vault, "activeVaultId", "get")
        .mockReturnValue("vault-new");
      window.dispatchEvent(new CustomEvent("vault-switched"));
      expect(waitingChanges.clearForVault).toHaveBeenCalledWith();

      // When the loaded cache already matches the active vault, leave it alone.
      waitingChanges.clearForVault.mockClear();
      waitingChanges.pendingVaultId = "vault-new";
      window.dispatchEvent(new CustomEvent("vault-switched"));
      expect(waitingChanges.clearForVault).not.toHaveBeenCalled();
      spy.mockRestore();
    });

    it("should lazy-load calendar handling for vault-switched event", async () => {
      const mockCalendarStore = { init: vi.fn() };
      const cleanup = initializeGlobalListeners(mockCalendarStore);
      listenersCleanup.push(cleanup);

      window.dispatchEvent(new CustomEvent("vault-switched"));
      await vi.waitFor(() => {
        expect(calendarStore.init).toHaveBeenCalled();
      });

      expect(timelineStore.resetVaultGuard).toHaveBeenCalled();
      expect(timelineStore.init).toHaveBeenCalled();
      expect(mockCalendarStore.init).not.toHaveBeenCalled();
    });

    it("loads the switched-to vault's game system profile (#3943)", async () => {
      const spy = vi
        .spyOn(vault, "activeVaultId", "get")
        .mockReturnValue("vault-7");
      listenersCleanup.push(initializeGlobalListeners({ init: vi.fn() }));

      window.dispatchEvent(new CustomEvent("vault-switched"));
      await vi.waitFor(() => {
        expect(systemProfileStore.init).toHaveBeenCalledWith("vault-7");
      });
      spy.mockRestore();
    });

    it("still loads the calendar when the game system profile fails (negative)", async () => {
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      vi.mocked(systemProfileStore.init).mockRejectedValueOnce(
        new Error("profile read failed"),
      );
      listenersCleanup.push(initializeGlobalListeners({ init: vi.fn() }));

      window.dispatchEvent(new CustomEvent("vault-switched"));
      await vi.waitFor(() => {
        expect(consoleSpy).toHaveBeenCalledWith(
          "[AppInit] Failed to load the vault's game system profile:",
          expect.any(Error),
        );
      });
      expect(calendarStore.init).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it("should remove event listeners on cleanup", () => {
      const removeSpy = vi.spyOn(window, "removeEventListener");
      const mockCalendarStore = { init: vi.fn() };

      const cleanup = initializeGlobalListeners(mockCalendarStore);
      cleanup();

      expect(removeSpy).toHaveBeenCalledWith("error", expect.any(Function));
      expect(removeSpy).toHaveBeenCalledWith(
        "unhandledrejection",
        expect.any(Function),
      );
      expect(removeSpy).toHaveBeenCalledWith(
        "vault-switched",
        expect.any(Function),
      );
    });
  });

  describe("setupWindowGlobals", () => {
    it("should attach context to window in special env (DEV)", () => {
      const mockContext = { searchStore: { name: "search" } };
      setupWindowGlobals(mockContext as any);

      expect((window as any).searchStore).toBe(mockContext.searchStore);
    });

    it("should handle dynamic imports in setupWindowGlobals", async () => {
      // We don't necessarily need to mock the modules if we just want to hit the lines,
      // but wait for the promises to settle.
      setupWindowGlobals({} as any);

      // Wait for dynamic imports to settle
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Just verifying it doesn't crash is often enough for these lazy loads in init
    });
  });
});
