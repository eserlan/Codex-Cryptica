/** @vitest-environment jsdom */
import { render } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";
import EntityArtThumbnail from "./EntityArtThumbnail.svelte";

const art = vi.hoisted(() => vi.fn());
vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: { resolveImageUrl: vi.fn() },
}));
vi.mock("./VaultArt.svelte", () => ({
  default: (_anchor: unknown, props: unknown) => {
    art(props);
  },
}));

it("mounts library art for entities with no saved artwork or vault mode", () => {
  render(EntityArtThumbnail, {
    entity: { id: "e1", title: "Old Mill", type: "location" } as never,
    icon: "icon-[lucide--map]",
  });
  expect(art).toHaveBeenCalledTimes(1);
});
