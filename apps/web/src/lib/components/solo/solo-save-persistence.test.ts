import { describe, expect, it, vi } from "vitest";
import { SoloSaveIndexPersistence } from "./solo-save-persistence.js";
import { emptyIndex } from "./solo-save-index.js";
describe("solo index persistence", () => {
  it("accepts durable persistence when local writes silently disappear", async () => {
    const write = vi.fn(async () => {});
    const persistence = new SoloSaveIndexPersistence(
      { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      { read: async () => null, write },
    );
    await persistence.persistIndexDurably(emptyIndex());
    expect(write).toHaveBeenCalledWith(JSON.stringify(emptyIndex()));
  });
  it("reports silent drops and recovers from unreadable storage", async () => {
    const persistence = new SoloSaveIndexPersistence(
      {
        getItem: () => {
          throw Error("blocked");
        },
        setItem: () => {},
        removeItem: () => {},
      },
      null,
    );
    expect(persistence.readIndex()).toEqual(emptyIndex());
    await expect(
      persistence.persistIndexDurably(emptyIndex()),
    ).rejects.toMatchObject({ code: "write-failed" });
  });
  it("merges durable-only vaults and tolerates durable read failures", async () => {
    const storage = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    };
    const read = vi.fn(async () =>
      JSON.stringify({ ...emptyIndex(), vaultIds: ["v"] }),
    );
    const persistence = new SoloSaveIndexPersistence(storage, {
      read,
      write: async () => {},
    });
    expect((await persistence.readMergedIndex()).vaultIds).toEqual(["v"]);
    read.mockRejectedValueOnce(Error("unavailable"));
    expect(await persistence.readMergedIndex()).toEqual(emptyIndex());
  });
});
