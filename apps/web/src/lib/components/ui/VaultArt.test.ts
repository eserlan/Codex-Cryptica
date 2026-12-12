import { render } from "@testing-library/svelte";
import { beforeEach, expect, it, vi } from "vitest";
import VaultArt from "./VaultArt.svelte";

const state = vi.hoisted(() => ({
  record: undefined as { artworkMode?: string } | undefined,
  picture: vi.fn(),
}));

vi.mock("#lib/stores/vault-registry.svelte.js", () => ({
  vaultRegistry: {
    get activeVaultRecord() {
      return state.record;
    },
  },
}));
vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: { activeTheme: { id: "workspace" } },
}));
vi.mock("#lib/stores/categories.svelte.js", () => ({
  categories: { getCategory: () => undefined },
}));
vi.mock("#lib/services/library-artwork", () => ({
  resolveLibraryArt: (...args: unknown[]) => {
    state.picture(...args);
    return Promise.resolve({});
  },
}));

beforeEach(() => state.picture.mockClear());

const subject = { title: "Old Mill", type: "location" };

it("prefers illustrations when the vault has no saved art setting", () => {
  state.record = {};
  render(VaultArt, { subject });
  expect(state.picture.mock.calls[0]?.[2]).toBe("illustrations-first");
});

it("respects a vault's explicit silhouettes-only or off choice", () => {
  for (const mode of ["silhouettes-only", "off"]) {
    state.picture.mockClear();
    state.record = { artworkMode: mode };
    render(VaultArt, { subject });
    expect(state.picture.mock.calls[0]?.[2]).toBe(mode);
  }
});
