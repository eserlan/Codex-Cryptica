import { describe, expect, it, vi } from "vitest";
import { WorldStore } from "./world.svelte";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("WorldStore", () => {
  it("ignores stale load results when a newer vault load finishes first", async () => {
    const firstMetadata = deferred<any>();
    const firstFrontPage = deferred<any>();
    const firstRecent = deferred<any>();
    const secondMetadata = deferred<any>();
    const secondFrontPage = deferred<any>();
    const secondRecent = deferred<any>();

    const store = new WorldStore(
      {
        getMetadata: vi.fn((vaultId: string) =>
          vaultId === "vault-1"
            ? firstMetadata.promise
            : secondMetadata.promise,
        ),
        getFrontPageEntity: vi.fn((vaultId: string) =>
          vaultId === "vault-1"
            ? firstFrontPage.promise
            : secondFrontPage.promise,
        ),
        getRecentActivity: vi.fn((vaultId: string) =>
          vaultId === "vault-1" ? firstRecent.promise : secondRecent.promise,
        ),
        updateMetadata: vi.fn(),
        generateCampaignDescription: vi.fn(),
        generateCoverImage: vi.fn(),
      } as any,
      {
        getRecentActivity: vi.fn((vaultId: string) =>
          vaultId === "vault-1" ? firstRecent.promise : secondRecent.promise,
        ),
      } as any,
    );

    const firstLoad = store.load("vault-1", 6);
    const secondLoad = store.load("vault-2", 6);

    secondMetadata.resolve({
      id: "vault-2",
      name: "Vault Two",
    });
    secondFrontPage.resolve(null);
    secondRecent.resolve([]);
    await secondLoad;

    expect(store.metadata?.id).toBe("vault-2");
    expect(store.activeVaultId).toBe("vault-2");

    firstMetadata.resolve({
      id: "vault-1",
      name: "Vault One",
    });
    firstFrontPage.resolve(null);
    firstRecent.resolve([]);
    await firstLoad;

    expect(store.metadata?.id).toBe("vault-2");
    expect(store.activeVaultId).toBe("vault-2");
  });

  it("clears the previous vault content immediately when switching vaults", async () => {
    const firstMetadata = deferred<any>();
    const firstFrontPage = deferred<any>();
    const firstRecent = deferred<any>();
    const secondMetadata = deferred<any>();
    const secondFrontPage = deferred<any>();
    const secondRecent = deferred<any>();

    const store = new WorldStore(
      {
        getMetadata: vi.fn((vaultId: string) =>
          vaultId === "vault-1"
            ? firstMetadata.promise
            : secondMetadata.promise,
        ),
        getFrontPageEntity: vi.fn((vaultId: string) =>
          vaultId === "vault-1"
            ? firstFrontPage.promise
            : secondFrontPage.promise,
        ),
        getRecentActivity: vi.fn((vaultId: string) =>
          vaultId === "vault-1" ? firstRecent.promise : secondRecent.promise,
        ),
        updateMetadata: vi.fn(),
        generateCampaignDescription: vi.fn(),
        generateCoverImage: vi.fn(),
      } as any,
      {
        getRecentActivity: vi.fn((vaultId: string) =>
          vaultId === "vault-1" ? firstRecent.promise : secondRecent.promise,
        ),
      } as any,
    );

    const firstLoad = store.load("vault-1", 6);
    firstMetadata.resolve({
      id: "vault-1",
      name: "Vault One",
      description: "First vault",
    });
    firstFrontPage.resolve({ id: "front-1", content: "First front page" });
    firstRecent.resolve([
      { id: "entity-1", title: "First", lastModified: 1 } as any,
    ]);
    await firstLoad;

    expect(store.metadata?.id).toBe("vault-1");
    expect(store.frontPageEntity?.id).toBe("front-1");
    expect(store.recentActivity).toHaveLength(1);

    const secondLoad = store.load("vault-2", 6);

    expect(store.activeVaultId).toBe("vault-2");
    expect(store.isLoading).toBe(true);
    expect(store.metadata).toBeNull();
    expect(store.frontPageEntity).toBeNull();
    expect(store.recentActivity).toEqual([]);

    secondMetadata.resolve({
      id: "vault-2",
      name: "Vault Two",
      description: "Second vault",
    });
    secondFrontPage.resolve({
      id: "front-2",
      content: "Second front page",
    });
    secondRecent.resolve([
      { id: "entity-2", title: "Second", lastModified: 2 } as any,
    ]);
    await secondLoad;

    expect(store.metadata?.id).toBe("vault-2");
    expect(store.frontPageEntity?.id).toBe("front-2");
    expect(store.recentActivity).toHaveLength(1);
    expect(store.isLoading).toBe(false);
  });

  it("generates a briefing with AbortSignal support and refreshes metadata", async () => {
    const generateWorldBriefing = vi
      .fn()
      .mockResolvedValue("A grounded three-paragraph briefing.");
    const getMetadata = vi
      .fn()
      .mockResolvedValueOnce({ id: "vault-1", name: "Moonfall" })
      .mockResolvedValueOnce({
        id: "vault-1",
        name: "Moonfall",
        description: "A grounded three-paragraph briefing.",
      });
    const store = new WorldStore(
      {
        getMetadata,
        getFrontPageEntity: vi.fn().mockResolvedValue(null),
        getRecentActivity: vi.fn().mockResolvedValue([]),
        updateMetadata: vi.fn(),
        generateWorldBriefing,
        generateCoverImage: vi.fn(),
      } as any,
      { getRecentActivity: vi.fn().mockResolvedValue([]) } as any,
    );

    await store.load("vault-1", 6);
    const controller = new AbortController();
    const generated = await store.generateBriefing("Prompt", {
      signal: controller.signal,
    });

    expect(generated).toBe("A grounded three-paragraph briefing.");
    expect(store.error).toBeNull();
    expect(store.isSaving).toBe(false);
    expect(generateWorldBriefing).toHaveBeenCalledWith(
      "vault-1",
      "Prompt",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("handles AbortError gracefully without setting store.error and aborts on vault switch", async () => {
    let capturedSignal: AbortSignal | undefined;
    const pendingBriefing = deferred<string>();
    const generateWorldBriefing = vi.fn(
      (
        _vaultId: string,
        _prompt: string,
        options?: { signal?: AbortSignal },
      ) => {
        capturedSignal = options?.signal;
        return pendingBriefing.promise;
      },
    );

    const store = new WorldStore(
      {
        getMetadata: vi.fn().mockImplementation(async (vaultId: string) => ({
          id: vaultId,
          name: vaultId,
        })),
        getFrontPageEntity: vi.fn().mockResolvedValue(null),
        getRecentActivity: vi.fn().mockResolvedValue([]),
        updateMetadata: vi.fn(),
        generateWorldBriefing,
        generateCoverImage: vi.fn(),
      } as any,
      { getRecentActivity: vi.fn().mockResolvedValue([]) } as any,
    );

    await store.load("vault-1", 6);
    const externalController = new AbortController();
    const inFlight = store.generateBriefing("Prompt", {
      signal: externalController.signal,
    });

    await vi.waitFor(() => expect(capturedSignal).toBeDefined());
    expect(store.isSaving).toBe(true);

    // Switching vaults aborts the in-flight briefing generation cleanly.
    const switchLoad = store.load("vault-2", 6);
    expect(capturedSignal?.aborted).toBe(true);

    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    pendingBriefing.reject(abortErr);

    await expect(inFlight).resolves.toBe("");
    await switchLoad;
    expect(store.error).toBeNull();
    expect(store.isSaving).toBe(false);
  });

  it("sets store.error when generation returns empty without aborting", async () => {
    const store = new WorldStore(
      {
        getMetadata: vi
          .fn()
          .mockResolvedValue({ id: "vault-1", name: "Moonfall" }),
        getFrontPageEntity: vi.fn().mockResolvedValue(null),
        getRecentActivity: vi.fn().mockResolvedValue([]),
        updateMetadata: vi.fn(),
        generateWorldBriefing: vi.fn().mockResolvedValue(""),
        generateCoverImage: vi.fn(),
      } as any,
      { getRecentActivity: vi.fn().mockResolvedValue([]) } as any,
    );

    await store.load("vault-1", 6);
    const result = await store.generateBriefing("Prompt");

    expect(result).toBe("");
    expect(store.error).toBe("AI returned an empty world briefing.");
    expect(store.isSaving).toBe(false);
  });

  it("prepares Oracle lazily before briefing and cover image generation and surfaces load failures", async () => {
    const generateWorldBriefing = vi.fn().mockResolvedValue("Briefing");
    const generateCoverImage = vi.fn().mockResolvedValue("cover.webp");
    const prepareOracle = vi
      .fn()
      .mockRejectedValueOnce(new Error("oracle chunk failed"))
      .mockResolvedValue(undefined);

    const store = new WorldStore(
      {
        getMetadata: vi
          .fn()
          .mockResolvedValue({ id: "vault-1", name: "Moonfall" }),
        getFrontPageEntity: vi.fn().mockResolvedValue(null),
        getRecentActivity: vi.fn().mockResolvedValue([]),
        updateMetadata: vi.fn(),
        generateWorldBriefing,
        generateCoverImage,
      } as any,
      { getRecentActivity: vi.fn().mockResolvedValue([]) } as any,
      prepareOracle,
    );

    await store.load("vault-1", 6);

    const failed = await store.generateBriefing("Prompt");
    expect(failed).toBe("");
    expect(store.error).toBe("oracle chunk failed");
    expect(store.isSaving).toBe(false);
    expect(generateWorldBriefing).not.toHaveBeenCalled();

    const image = await store.generateCoverImage("Cover prompt");
    expect(image).toBe("cover.webp");
    expect(prepareOracle).toHaveBeenCalledTimes(2);
    expect(generateCoverImage).toHaveBeenCalledWith("vault-1", "Cover prompt");
    expect(store.error).toBeNull();
  });
});
