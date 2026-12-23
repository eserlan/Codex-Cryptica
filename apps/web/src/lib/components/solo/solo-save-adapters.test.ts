import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createStrictLocalStorage,
  createDefaultDurableIndex,
  defaultHasVault,
} from "./solo-save-adapters.js";
const registry = vi.hoisted(() => ({
  rootHandle: null as FileSystemDirectoryHandle | null,
}));
vi.mock("#lib/stores/vault-registry.svelte.js", () => ({
  vaultRegistry: registry,
}));
afterEach(() => {
  registry.rootHandle = null;
  vi.unstubAllGlobals();
});
describe("solo browser storage adapters", () => {
  it("reads and writes browser local storage", () => {
    const map = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => map.set(k, v),
      removeItem: (k: string) => map.delete(k),
      length: 1,
      key: () => "a",
    });
    const storage = createStrictLocalStorage();
    storage.setItem("a", "b");
    expect(storage.getItem("a")).toBe("b");
    expect(storage.length).toBe(1);
    expect(storage.key?.(0)).toBe("a");
    storage.removeItem("a");
    expect(storage.getItem("a")).toBeNull();
  });
  it("handles unavailable roots and local storage", async () => {
    vi.stubGlobal("localStorage", undefined);
    const storage = createStrictLocalStorage();
    expect(storage.getItem("a")).toBeNull();
    expect(() => storage.setItem("a", "b")).toThrow();
    expect(await createDefaultDurableIndex().read()).toBeNull();
    await expect(createDefaultDurableIndex().write("{}")).rejects.toMatchObject(
      { code: "storage-unavailable" },
    );
    expect(await defaultHasVault("v")).toBe(false);
  });
  it("closes durable writes and aborts failed writes", async () => {
    const write = vi.fn(async (_json: string) => {}),
      close = vi.fn(async () => {}),
      abort = vi.fn(async () => {});
    registry.rootHandle = {
      getFileHandle: async () => ({
        getFile: async () => ({ text: async () => "saved" }),
        createWritable: async () => ({ write, close, abort }),
      }),
    } as unknown as FileSystemDirectoryHandle;
    const port = createDefaultDurableIndex();
    expect(await port.read()).toBe("saved");
    await port.write("next");
    expect(close).toHaveBeenCalledOnce();
    write.mockRejectedValueOnce(Error("failed"));
    await expect(port.write("bad")).rejects.toThrow("failed");
    expect(abort).toHaveBeenCalledOnce();
  });
});
