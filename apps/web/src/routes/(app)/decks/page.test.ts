/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";
import { getImageDimensions } from "#lib/utils/image-processing.js";
import { randomSources } from "#lib/features/random/index.js";
import Page from "./+page.svelte";

const vaultMock = vi.hoisted(() => ({
  activeVaultId: null as string | null,
  getActiveVaultHandle: vi.fn(async () => undefined),
  saveImageToVault: vi.fn(),
  resolveImageUrl: vi.fn(async () => ""),
}));
vi.mock("#lib/stores/vault.svelte.js", () => ({ vault: vaultMock }));
vi.mock("$app/state", () => ({
  page: { url: new URL("http://localhost/decks?mode=build") },
}));
vi.mock("$app/paths", () => ({
  base: "",
  asset: (path: string) => path,
  resolve: (path: string) => path,
}));
vi.mock("#lib/utils/image-processing.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getImageDimensions: vi.fn(),
}));

const deck = (id: string, name: string) => ({
  id,
  name,
  kind: "deck" as const,
  labels: [],
  cards: [{ id: `${id}-card`, title: `${name} card`, body: "" }],
});

it("keeps a pending card picture out of the next deck", async () => {
  randomSources.sources = [deck("a", "Alpha"), deck("b", "Beta")];
  const size = Promise.withResolvers<{ width: number; height: number }>();
  vi.mocked(getImageDimensions).mockReturnValueOnce(size.promise);
  render(Page);
  await fireEvent.click(screen.getByText("Alpha"));
  await fireEvent.click(await screen.findByTestId("toggle-card"));
  await fireEvent.change(screen.getByTestId("card-image-input"), {
    target: { files: [new File(["x"], "a.png", { type: "image/png" })] },
  });
  expect(getImageDimensions).toHaveBeenCalledOnce();

  await fireEvent.click(screen.getByText("Beta"));
  await screen.findByDisplayValue("Beta card");
  size.resolve({ width: 20_000, height: 20_000 });
  await new Promise((resolve) => setTimeout(resolve));
  expect(screen.queryByTestId("card-image-error")).toBeNull();
  expect(vaultMock.saveImageToVault).not.toHaveBeenCalled();
});
