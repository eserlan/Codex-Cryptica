/** @vitest-environment jsdom */
import { fireEvent, render } from "@testing-library/svelte";
import { it, expect, vi } from "vitest";
import VaultArtworkSettings from "./VaultArtworkSettings.svelte";
import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
vi.mock("#lib/stores/vault-registry.svelte.js", () => ({
  vaultRegistry: {
    activeVaultRecord: { name: "Old" },
    setArtworkMode: vi.fn(),
  },
}));
vi.mock("#lib/stores/vault.svelte.js", () => ({ vault: { allEntities: [] } }));
it("defaults unset vaults to illustrations first and saves a new order", async () => {
  const view = render(VaultArtworkSettings);
  const select = view.getByRole("combobox") as HTMLSelectElement;
  expect(select.value).toBe("illustrations-first");
  expect(select.options).toHaveLength(5);
  await fireEvent.change(select, { target: { value: "silhouettes-first" } });
  expect(vaultRegistry.setArtworkMode).toHaveBeenCalledWith(
    "silhouettes-first",
  );
});
it("restores the last saved choice on disk failure", async () => {
  vi.mocked(vaultRegistry.setArtworkMode).mockRejectedValueOnce(
    new Error("disk"),
  );
  const view = render(VaultArtworkSettings);
  const select = view.getByRole("combobox") as HTMLSelectElement;
  await fireEvent.change(select, { target: { value: "off" } });
  expect(await view.findByRole("alert")).toBeTruthy();
  expect(select.value).toBe("illustrations-first");
});
