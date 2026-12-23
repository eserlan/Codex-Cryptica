import { describe, expect, it, vi } from "vitest";
import { SoloSaveLibrary } from "./solo-save-library.js";
import { emptyIndex } from "./solo-save-index.js";
describe("solo library queries", () => {
  it("maps matching packages and cancels before probing another vault", async () => {
    const list = vi.fn(async () => ({
      effectiveActiveId: "s",
      entries: [
        {
          id: "s",
          title: "Run",
          status: "active" as const,
          updatedAt: "now",
          loadCondition: "normal" as const,
          sourcePackage: {
            formatVersion: "adventure-json/v1" as const,
            packageId: "p",
            version: "1",
            hash: "a".repeat(64),
          },
        },
      ],
    }));
    const library = new SoloSaveLibrary(
      { list, load: vi.fn() },
      async () => ({ ...emptyIndex(), vaultIds: ["a", "b"] }),
      () => false,
      25,
    );
    expect(
      (await library.findActiveAdventuresByPackageId("p")).map(
        (i) => i.vaultId,
      ),
    ).toEqual(["a", "b"]);
    list.mockClear();
    expect(
      await library.findActiveAdventuresByPackageId("p", {
        shouldContinue: () => false,
      }),
    ).toEqual([]);
    expect(list).not.toHaveBeenCalled();
  });
  it("propagates permission failures but skips other unreadable vaults", async () => {
    const list = vi
      .fn()
      .mockRejectedValueOnce({ name: "NotAllowedError" })
      .mockRejectedValueOnce(Error("missing"));
    const library = new SoloSaveLibrary(
      { list, load: vi.fn() },
      async () => ({ ...emptyIndex(), vaultIds: ["a"] }),
      () => false,
      25,
    );
    await expect(library.listSavedAdventures()).rejects.toMatchObject({
      code: "storage-permission",
    });
    expect((await library.listSavedAdventures()).items).toEqual([]);
  });
  it("refuses identity lookups outside registered vaults", async () => {
    const load = vi.fn();
    const library = new SoloSaveLibrary(
      { list: vi.fn(), load },
      async () => emptyIndex(),
      () => false,
      25,
    );
    expect(
      await library.findSavedAdventureByIdentity({
        vaultId: "other",
        sessionId: "s",
      }),
    ).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });
});
