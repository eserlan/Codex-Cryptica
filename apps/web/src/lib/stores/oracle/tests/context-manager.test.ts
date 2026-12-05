import { describe, it, expect, beforeEach, vi } from "vitest";
import { OracleContextManager } from "../context-manager.svelte";
import type { IOracleStore } from "../types";

describe("OracleContextManager", () => {
  let manager: OracleContextManager;
  let mockStore: any;

  beforeEach(() => {
    mockStore = {
      vault: {
        activeVaultId: "v1",
        entities: {},
        inboundConnections: {},
        defaultVisibility: "public",
        isGuest: false,
      },
      discoveryPolicyStore: {
        aiDisabled: false,
        oracleAutomationPolicy: {},
      },
      sessionModeStore: { isDemoMode: false },
      themeStore: { activeTheme: { id: "default" } },
      chatHistoryService: { messages: [] },
      contextRetrieval: { retrieveContext: vi.fn() },
      imageGeneration: { distillVisualSubject: vi.fn() },
      textGeneration: { expandQuery: vi.fn() },
      searchService: { search: vi.fn() },
      diceParser: { parse: vi.fn() },
      diceEngine: { execute: vi.fn() },
      diceHistory: { addResult: vi.fn() },
      graph: { requestFit: vi.fn() },
      undoRedo: { pushUndoAction: vi.fn() },
      tier: "advanced",
      effectiveApiKey: "key",
      modelName: "model",
      categories: { list: [] },
      draftingEngine: {},
      sessionActivity: { addEvent: vi.fn() },
    };
    manager = new OracleContextManager(mockStore as IOracleStore);
  });

  it("should assemble execution context", () => {
    // This is a complex object, we'll just check some key properties
    const context = manager.getExecutionContext();
    expect(context.vaultId).toBe("v1");
    expect(context.tier).toBe("advanced");
  });

  it("should expose active theme id for art direction resolution", () => {
    mockStore.themeStore.activeTheme = { id: "gothic_horror" };

    const context = manager.getExecutionContext();

    expect(context.uiStore.activeThemeId).toBe("gothic_horror");
  });

  it("should preserve AI gating flags in the draw execution context", () => {
    mockStore.discoveryPolicyStore.aiDisabled = true;
    mockStore.sessionModeStore.isDemoMode = true;

    const context = manager.getExecutionContext();

    expect(context.uiStore.aiDisabled).toBe(true);
    expect(context.uiStore.isDemoMode).toBe(true);
    expect(context.isDemoMode).toBe(true);
  });

  it("blocks getAdventurePlayContext in Guest or Demo mode", async () => {
    const { OracleAdventureContextSelection } =
      await import("../adventure-context-selection.svelte");
    const repo = {
      list: vi.fn().mockResolvedValue({ effectiveActiveId: null, entries: [] }),
      load: vi.fn(),
    };
    const selection = new OracleAdventureContextSelection(repo, {
      getItem: vi.fn().mockReturnValue(null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });
    const guardedManager = new OracleContextManager(
      mockStore as IOracleStore,
      selection,
    );

    mockStore.vault.isGuest = true;
    expect(
      await guardedManager.getExecutionContext().getAdventurePlayContext?.(),
    ).toBeUndefined();
    expect(repo.list).not.toHaveBeenCalled();

    mockStore.vault.isGuest = false;
    mockStore.sessionModeStore.isGuestMode = true;
    expect(
      await guardedManager.getExecutionContext().getAdventurePlayContext?.(),
    ).toBeUndefined();
    expect(repo.list).not.toHaveBeenCalled();

    mockStore.sessionModeStore.isGuestMode = false;
    mockStore.sessionModeStore.isDemoMode = true;
    expect(
      await guardedManager.getExecutionContext().getAdventurePlayContext?.(),
    ).toBeUndefined();
    expect(repo.list).not.toHaveBeenCalled();
  });

  it("captures request vaultId and discards Adventure context if Vault switches before or during resolution", async () => {
    const { OracleAdventureContextSelection } =
      await import("../adventure-context-selection.svelte");
    let resolveList!: (val: any) => void;
    const repo = {
      list: vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveList = resolve;
          }),
      ),
      load: vi.fn(),
    };
    const selection = new OracleAdventureContextSelection(repo, {
      getItem: vi.fn().mockReturnValue(null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });
    const guardedManager = new OracleContextManager(
      mockStore as IOracleStore,
      selection,
    );

    // Case 1: Vault switches before getter is invoked
    const ctxBeforeSwitch = guardedManager.getExecutionContext();
    mockStore.vault.activeVaultId = "v2";
    expect(await ctxBeforeSwitch.getAdventurePlayContext?.()).toBeUndefined();
    expect(repo.list).not.toHaveBeenCalled();

    // Case 2: Vault switches mid-flight while repository.list is pending
    mockStore.vault.activeVaultId = "v1";
    const ctxMidFlight = guardedManager.getExecutionContext();
    const pending = ctxMidFlight.getAdventurePlayContext?.();
    expect(repo.list).toHaveBeenCalledWith("v1");
    mockStore.vault.activeVaultId = "v2";
    resolveList({
      effectiveActiveId: "adv-1",
      entries: [
        {
          id: "adv-1",
          title: "Vault 1 Adventure",
          status: "active",
          loadCondition: "normal",
        },
      ],
    });
    expect(await pending).toBeUndefined();
    expect(repo.load).not.toHaveBeenCalled();
  });

  it("discards Adventure context if Guest or Demo mode activates mid-flight", async () => {
    const { OracleAdventureContextSelection } =
      await import("../adventure-context-selection.svelte");
    let resolveList!: (val: any) => void;
    const repo = {
      list: vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveList = resolve;
          }),
      ),
      load: vi.fn(),
    };
    const selection = new OracleAdventureContextSelection(repo, {
      getItem: vi.fn().mockReturnValue(null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });
    const guardedManager = new OracleContextManager(
      mockStore as IOracleStore,
      selection,
    );

    const ctx = guardedManager.getExecutionContext();
    const pending = ctx.getAdventurePlayContext?.();
    mockStore.sessionModeStore.isGuestMode = true;
    resolveList({
      effectiveActiveId: "adv-1",
      entries: [
        {
          id: "adv-1",
          title: "Secret Adventure",
          status: "active",
          loadCondition: "normal",
        },
      ],
    });
    expect(await pending).toBeUndefined();
    expect(repo.load).not.toHaveBeenCalled();
  });
});
