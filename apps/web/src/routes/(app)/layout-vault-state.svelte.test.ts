import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    activeVaultId: "v1",
    isInitialized: true,
    selectedEntityId: null,
    entities: {},
  },
}));
vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    zenModeEntityId: null,
    showZenMode: false,
    zenModeActiveTab: "overview",
    closeZenMode: vi.fn(),
  },
}));
import { vault } from "#lib/stores/vault.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { initializeLayoutVaultState } from "./layout-vault-state.svelte.js";

describe("layout vault view persistence", () => {
  let dispose: (() => void) | undefined;
  const key = "codex_vault_state_v1";
  function initialize() {
    dispose = $effect.root(initializeLayoutVaultState);
    flushSync();
  }
  beforeEach(() => {
    localStorage.clear();
    Object.assign(vault, {
      activeVaultId: "v1",
      isInitialized: true,
      selectedEntityId: null,
      entities: { present: { id: "present" } },
    });
    Object.assign(modalUIStore, {
      zenModeEntityId: null,
      showZenMode: false,
      zenModeActiveTab: "overview",
    });
    vi.mocked(modalUIStore.closeZenMode).mockClear();
  });
  afterEach(() => {
    dispose?.();
    onboardingStore.publicImportHandoff = null;
    vi.restoreAllMocks();
  });

  it("restores existing entities and persists the restored selection and tab", () => {
    const state = {
      selectedEntityId: "present",
      zenModeEntityId: "present",
      showZenMode: true,
      zenModeActiveTab: "connections",
    };
    localStorage.setItem(key, JSON.stringify(state));
    initialize();
    expect(vault.selectedEntityId).toBe("present");
    expect(modalUIStore.zenModeEntityId).toBe("present");
    expect(modalUIStore.showZenMode).toBe(true);
    expect(modalUIStore.zenModeActiveTab).toBe("connections");
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(state);
  });

  it("does not reopen an entry over a waiting import", () => {
    localStorage.setItem(
      key,
      JSON.stringify({
        selectedEntityId: "present",
        zenModeEntityId: "present",
        showZenMode: true,
      }),
    );
    onboardingStore.publicImportHandoff = "pending";
    initialize();
    expect(modalUIStore.closeZenMode).toHaveBeenCalledOnce();
    expect(modalUIStore.showZenMode).toBe(false);
    expect(vault.selectedEntityId).toBe("present");
  });

  it("clears missing entity references and closes Zen Mode", () => {
    localStorage.setItem(
      key,
      JSON.stringify({
        selectedEntityId: "deleted",
        zenModeEntityId: "deleted",
        showZenMode: true,
      }),
    );
    initialize();
    expect(vault.selectedEntityId).toBeNull();
    expect(modalUIStore.closeZenMode).toHaveBeenCalledOnce();
  });

  it("starts with no selection when nothing was saved", () => {
    Object.assign(vault, { selectedEntityId: "present" });
    initialize();
    expect(vault.selectedEntityId).toBeNull();
    expect(modalUIStore.closeZenMode).toHaveBeenCalledOnce();
  });

  it("normalizes legacy Zen tabs", () => {
    localStorage.setItem(
      key,
      JSON.stringify({ zenModeEntityId: "present", zenModeActiveTab: "lore" }),
    );
    initialize();
    expect(modalUIStore.zenModeActiveTab).toBe("overview");
  });

  it("contains malformed saved JSON and storage write failures", () => {
    localStorage.setItem(key, "{broken");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(initialize).not.toThrow();
    expect(warn).toHaveBeenCalledWith(
      "[StateSync] Failed to restore state for vault v1:",
      expect.any(SyntaxError),
    );
    expect(warn).toHaveBeenCalledWith(
      "[StateSync] Failed to persist state for vault v1:",
      expect.any(Error),
    );
  });

  it("does not read or write view state before vault initialization", () => {
    Object.assign(vault, { isInitialized: false });
    const read = vi.spyOn(Storage.prototype, "getItem");
    const write = vi.spyOn(Storage.prototype, "setItem");
    initialize();
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });
});
