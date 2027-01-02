import { describe, expect, it, vi } from "vitest";
import { FrontPageController } from "./front-page-controller";

const { deleteFile } = vi.hoisted(() => ({
  deleteFile: vi.fn(async (_path: string[]) => undefined),
}));
vi.mock("#lib/stores/vault/adapters.svelte.js", () => ({
  assetIOAdapter: { deleteFile },
}));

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
    getActiveVaultHandle: vi.fn(async () => ({ name: "vault-1" })),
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
    controller: new FrontPageController({
      worldStore,
      vault,
      themeStore,
      checkImage: overrides.checkImage ?? (async () => null),
    }),
    worldStore,
    vault,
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

describe("FrontPageController.uploadCover", () => {
  const file = new File(["x"], "cover.png", { type: "image/png" });
  const saveImageToVault = () =>
    vi.fn().mockResolvedValue({ image: "images/cover.webp" });

  it("saves a cover that is within the limits", async () => {
    const { controller, worldStore } = makeController({
      vault: { saveImageToVault: saveImageToVault() },
    });
    expect(await controller.uploadCover(file)).toEqual({ success: true });
    expect(worldStore.setCoverImage).toHaveBeenCalledWith("images/cover.webp");
  });

  it("uses the shared limits by default", async () => {
    const big = new File(["x"], "big.png", { type: "image/png" });
    Object.defineProperty(big, "size", { value: 25_000_001 });
    const { vault, worldStore } = makeController();
    const controller = new FrontPageController({
      worldStore,
      vault,
      themeStore: { activeTheme: { name: "", description: "" } },
    });
    expect(await controller.uploadCover(big)).toEqual({
      success: false,
      error: "This image is too large. The limit is 25 MB.",
    });
    expect(vault.saveImageToVault).not.toHaveBeenCalled();
    expect(worldStore.setCoverImage).not.toHaveBeenCalled();
  });

  it.each(["check", "save"])(
    "changes nothing when another vault opens during the %s",
    async (step) => {
      deleteFile.mockClear();
      const vault: Record<string, unknown> = {
        saveImageToVault: vi.fn(async () => {
          made.vault.activeVaultId = "vault-2";
          return { image: "images/cover.webp" };
        }),
      };
      const made = makeController({
        vault,
        checkImage: async () => {
          if (step === "check") made.vault.activeVaultId = "vault-2";
          return null;
        },
      });
      expect(await made.controller.uploadCover(file)).toEqual({
        success: false,
      });
      expect(vault.saveImageToVault).toHaveBeenCalledTimes(
        step === "check" ? 0 : 1,
      );
      expect(made.worldStore.setCoverImage).not.toHaveBeenCalled();
      expect(deleteFile.mock.calls.map(([path]) => path.join("/"))).toEqual(
        step === "check" ? [] : ["images/cover.webp"],
      );
    },
  );

  it("reports a failed save", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { controller } = makeController({
      vault: { saveImageToVault: vi.fn().mockRejectedValue(new Error("full")) },
    });
    expect(await controller.uploadCover(file)).toEqual({
      success: false,
      error: "Failed to upload cover image.",
    });
    logged.mockRestore();
  });
});
