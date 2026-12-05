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
});
