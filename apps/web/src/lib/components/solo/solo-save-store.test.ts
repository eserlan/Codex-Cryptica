import { describe, expect, it, vi } from "vitest";
import { SoloAdventureSaveStore } from "./solo-save-store.js";
describe("solo save lifecycle launch tokens", () => {
  it("preserves launch identities used by intake after extraction", () => {
    const data = new Map<string, string>();
    const store = new SoloAdventureSaveStore({
      storage: {
        getItem: (k) => data.get(k) ?? null,
        setItem: (k, v) => {
          data.set(k, v);
        },
        removeItem: (k) => {
          data.delete(k);
        },
      },
      durableIndex: null,
      isGuest: () => false,
      repository: { list: vi.fn(), load: vi.fn() },
    });
    const identity = { vaultId: "v", sessionId: "s" };
    store.recordLaunchedToken("token", identity);
    expect(store.getLaunchedTokenSession("token")).toEqual(identity);
    expect(store.getLastLaunchedTokenSession()).toEqual(identity);
    store.recordLaunchedToken("../invalid", {
      vaultId: "other",
      sessionId: "other",
    });
    expect(store.getLaunchedTokenSession("../invalid")).toBeNull();
    expect(store.getLastLaunchedTokenSession()).toEqual(identity);
  });
});
