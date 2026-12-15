import { describe, expect, it, vi } from "vitest";
import {
  fingerprintOf,
  importMarker,
  ImportProgressJournal,
  PENDING_IMPORT_PROGRESS_KEY,
} from "./import-progress.js";

function setup() {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
  const store = {
    activeVaultId: "v",
    entities: {} as any,
    updateEntity: vi.fn(),
  };
  return {
    data,
    storage,
    store,
    journal: new ImportProgressJournal(store as any, storage),
  };
}
describe("import progress journal", () => {
  it("hashes exact payload identity", async () => {
    expect(await fingerprintOf("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(await fingerprintOf("Ad")).not.toBe(await fingerprintOf("BC"));
  });
  it("stores bounded identity and resumes compatible legacy checkpoints", () => {
    const { journal, data } = setup();
    const progress = {
      fingerprint: "f",
      vaultId: "v",
      created: { 0: { id: "e", title: "Entry" } },
    };
    journal.saveProgress(progress);
    expect(JSON.parse(data.get(PENDING_IMPORT_PROGRESS_KEY)!)).toEqual({
      fingerprint: "f",
      vaultId: "v",
    });
    data.set(PENDING_IMPORT_PROGRESS_KEY, JSON.stringify(progress));
    expect(journal.loadProgress("f")).toEqual(progress);
    expect(journal.loadProgress("other").created).toEqual({});
    data.set(
      PENDING_IMPORT_PROGRESS_KEY,
      JSON.stringify({ ...progress, vaultId: "other" }),
    );
    expect(journal.loadProgress("f").created).toEqual({});
  });
  it("tolerates broken checkpoints and rejects silently lost writes", () => {
    const { journal, data, storage } = setup();
    data.set(PENDING_IMPORT_PROGRESS_KEY, "{");
    expect(journal.loadProgress("f").created).toEqual({});
    storage.setItem = () => {};
    expect(() =>
      journal.saveProgress({ fingerprint: "f", vaultId: "v", created: {} }),
    ).toThrow("could not be saved");
  });
  it("recovers only matching markers and removes only its own label", async () => {
    const { journal, store } = setup();
    const marker = importMarker("f", 0);
    const entity = {
      id: "e",
      title: "Entry",
      labels: [marker, "keep", importMarker("other", 0)],
    };
    store.entities.e = entity;
    expect(journal.findImportedEntities([entity] as any, "f").get(marker)).toBe(
      entity,
    );
    await journal.removeImportMarkers({
      fingerprint: "f",
      vaultId: "v",
      created: { 0: entity, 1: { id: "missing", title: "Missing" } },
    });
    expect(store.updateEntity).toHaveBeenCalledExactlyOnceWith("e", {
      labels: ["keep", importMarker("other", 0)],
    });
  });
});
