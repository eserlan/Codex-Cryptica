import { describe, expect, it, vi } from "vitest";
import { browserSessionStorage } from "#lib/utils/runtime-deps.js";
import {
  PUBLIC_THEME_STORAGE_KEY,
  PublicThemeStore,
} from "./public-theme.svelte";

function session() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      values.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      values.delete(key);
    }),
  };
}

describe("public browsing theme", () => {
  it("uses the shared session storage adapter by default", () => {
    const storage = session();
    const read = vi
      .spyOn(browserSessionStorage, "getItem")
      .mockImplementation(storage.getItem);
    const write = vi
      .spyOn(browserSessionStorage, "setItem")
      .mockImplementation(storage.setItem);

    try {
      const store = new PublicThemeStore();
      store.setTheme("cyberpunk");

      expect(read).toHaveBeenCalledWith(PUBLIC_THEME_STORAGE_KEY);
      expect(write).toHaveBeenCalledWith(PUBLIC_THEME_STORAGE_KEY, "cyberpunk");
      expect(storage.values.get(PUBLIC_THEME_STORAGE_KEY)).toBe("cyberpunk");
    } finally {
      read.mockRestore();
      write.mockRestore();
    }
  });

  it("inherits the selected genre between otherwise unthemed destinations", () => {
    const storage = session();
    const store = new PublicThemeStore(storage);
    expect(store.themeId).toBeNull();
    store.setTheme("cyberpunk");
    expect(store.themeId).toBe("cyberpunk");
    expect(storage.values.get(PUBLIC_THEME_STORAGE_KEY)).toBe("cyberpunk");
    // No clearing occurs merely because the next page has no theme.
    expect(store.themeId).toBe("cyberpunk");
  });

  it("restores from the current tab after a reload", () => {
    const storage = session();
    new PublicThemeStore(storage).setTheme("pirate");
    expect(new PublicThemeStore(storage).themeId).toBe("pirate");
  });

  it("explicit destinations override the previously browsed genre", () => {
    const store = new PublicThemeStore(session());
    store.setTheme("cyberpunk");
    store.setTheme("pirate");
    expect(store.themeId).toBe("pirate");
  });

  it("ignores unknown and inherited-property theme names", () => {
    const storage = session();
    storage.values.set(PUBLIC_THEME_STORAGE_KEY, "__proto__");
    const store = new PublicThemeStore(storage);
    expect(store.themeId).toBeNull();
    store.setTheme("constructor");
    expect(store.themeId).toBeNull();
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("is isolated from other tabs and supports explicit reset", () => {
    const firstStorage = session();
    const first = new PublicThemeStore(firstStorage);
    const second = new PublicThemeStore(session());
    first.setTheme("fantasy");
    expect(second.themeId).toBeNull();
    first.clear();
    expect(first.themeId).toBeNull();
    expect(firstStorage.removeItem).toHaveBeenCalledWith(
      PUBLIC_THEME_STORAGE_KEY,
    );
  });

  it("degrades gracefully if sessionStorage is blocked", () => {
    const storage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    const store = new PublicThemeStore(storage);
    store.setTheme("cyberpunk");
    expect(store.themeId).toBe("cyberpunk");
    store.clear();
    expect(store.themeId).toBeNull();
  });
});
