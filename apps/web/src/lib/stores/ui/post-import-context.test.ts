import { describe, it, expect } from "vitest";
import { PostImportContextStore } from "./post-import-context.svelte";

describe("PostImportContextStore", () => {
  it("starts empty and does not match non-import visits", () => {
    const store = new PostImportContextStore();
    expect(store.current).toBeNull();
    expect(store.matches("entity-1", "vault-1")).toBe(false);
    expect(store.matches(null, "vault-1")).toBe(false);
  });

  it("records a freshly imported entity and matches only that entity and vault", () => {
    const store = new PostImportContextStore();
    store.recordImport({
      entityId: "npc-1",
      vaultId: "vault-a",
      sourceGeneratorType: "dnd-npc",
      importedCount: 1,
      isFirstRunVault: true,
    });

    expect(store.matches("npc-1", "vault-a")).toBe(true);
    expect(store.matches("npc-1")).toBe(true);
    expect(store.matches("other-entity", "vault-a")).toBe(false);
    expect(store.matches("npc-1", "vault-b")).toBe(false);
  });

  it("clears context when dismissed", () => {
    const store = new PostImportContextStore();
    store.recordImport({
      entityId: "npc-1",
      vaultId: "vault-a",
      sourceGeneratorType: "npc",
      importedCount: 1,
      isFirstRunVault: false,
    });

    store.dismiss();
    expect(store.current).toBeNull();
    expect(store.matches("npc-1", "vault-a")).toBe(false);
  });

  it("clears context when switching to a different vault, but keeps it for the same vault", () => {
    const store = new PostImportContextStore();
    store.recordImport({
      entityId: "crawl-1",
      vaultId: "vault-a",
      sourceGeneratorType: "point-crawl",
      importedCount: 5,
      isFirstRunVault: false,
    });

    store.clearForVaultChange("vault-a");
    expect(store.matches("crawl-1", "vault-a")).toBe(true);

    store.clearForVaultChange("vault-b");
    expect(store.current).toBeNull();
    expect(store.matches("crawl-1", "vault-a")).toBe(false);
  });
});
