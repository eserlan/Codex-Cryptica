import { describe, expect, it, vi } from "vitest";
import { FrontPageController } from "./front-page-controller";

function makeController(overrides: Partial<any> = {}) {
  const worldStore = {
    load: vi.fn().mockResolvedValue(undefined),
    saveDescription: vi.fn().mockResolvedValue(undefined),
    generateBriefing: vi.fn().mockResolvedValue("Generated briefing"),
    generateCoverImage: vi.fn().mockResolvedValue("cover.webp"),
    setCoverImage: vi.fn().mockResolvedValue(undefined),
    metadata: { name: "Moonfall", description: "" },
    frontPageEntity: null,
    error: null,
    isLoading: false,
    isSaving: false,
    ...overrides.worldStore,
  };
  const vault = {
    activeVaultId: "vault-1",
    vaultName: "Moonfall",
    allEntities: [],
    entities: {},
    saveImageToVault: vi.fn(),
    resolveImageUrl: vi.fn(),
    ...overrides.vault,
  };
  const themeStore = {
    activeTheme: {
      id: "fantasy",
      name: "Classic Fantasy",
      description: "High adventure",
    },
    ...overrides.themeStore,
  };

  return {
    controller: new FrontPageController({ worldStore, vault, themeStore }),
    worldStore,
  };
}

describe("FrontPageController", () => {
  it("forwards AbortSignal to worldStore.generateBriefing when provided", async () => {
    const { controller, worldStore } = makeController();
    const abortController = new AbortController();

    const result = await controller.generateBriefing("Retrieved lore", {
      signal: abortController.signal,
    });

    expect(result).toEqual({ success: true });
    expect(worldStore.generateBriefing).toHaveBeenCalledWith(
      expect.stringContaining("Retrieved lore"),
      { signal: abortController.signal },
    );
  });

  it("returns success: false cleanly when aborted before or during briefing generation", async () => {
    const abortController = new AbortController();
    const { controller, worldStore } = makeController({
      worldStore: {
        generateBriefing: vi.fn().mockImplementation(async () => {
          abortController.abort();
          return "";
        }),
      },
    });

    const result = await controller.generateBriefing("Retrieved lore", {
      signal: abortController.signal,
    });
    expect(result).toEqual({ success: false });

    const preAborted = new AbortController();
    preAborted.abort();
    worldStore.generateBriefing.mockClear();

    const skipped = await controller.generateBriefing("Retrieved lore", {
      signal: preAborted.signal,
    });
    expect(skipped).toEqual({ success: false });
    expect(worldStore.generateBriefing).not.toHaveBeenCalled();
  });

  it("aborts tracked briefing signals on cancelBriefing and stale vault/AI checks", () => {
    const { controller } = makeController();
    const tracked = controller.beginBriefingSignal("vault-1");

    expect(tracked.aborted).toBe(false);
    controller.cancelBriefingIfStale("vault-1", false);
    expect(tracked.aborted).toBe(false);

    controller.cancelBriefingIfStale("vault-2", false);
    expect(tracked.aborted).toBe(true);

    const second = controller.beginBriefingSignal("vault-2");
    controller.cancelBriefingIfStale("vault-2", true);
    expect(second.aborted).toBe(true);

    const third = controller.beginBriefingSignal("vault-2");
    controller.cancelBriefing();
    expect(third.aborted).toBe(true);
  });
});
