import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Entity } from "schema";
import { VTTMediaManager } from "./vtt-media-manager.svelte";
import type { Token } from "../../../types/vtt";

vi.mock("../debug.svelte", () => ({ debugStore: { log: vi.fn() } }));

const entity = (overrides: Partial<Entity> = {}) =>
  ({
    id: "vex",
    title: "Vex",
    labels: ["hidden"],
    tags: [],
    image: "images/vex.webp",
    thumbnail: "images/vex_thumb.webp",
    ...overrides,
  }) as unknown as Entity;

function setup(
  entities: Record<string, Entity>,
  defaultVisibility: "visible" | "hidden" = "visible",
) {
  const vault = {
    entities,
    defaultVisibility,
    updateEntity: vi.fn(async (): Promise<boolean> => true),
  };
  const deps = {
    emit: vi.fn(),
    getTokens: () =>
      ({
        t1: { id: "t1", name: "Vex token", entityId: "vex" },
        t2: { id: "t2", name: "Rock", imageUrl: "images/rock.webp" },
      }) as unknown as Record<string, Token>,
    getVault: () => vault as never,
    onReveal: vi.fn(),
  };
  return { manager: new VTTMediaManager(deps), deps, vault };
}

describe("VTTMediaManager sharing reveals the entity", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup({ vex: entity() });
  });

  it("reveals a hidden entity when its image is shared by id", async () => {
    expect(
      ctx.manager.showImageToPlayers("Vex", "images/vex.webp", "vex"),
    ).toBe(true);
    expect(ctx.deps.emit).toHaveBeenCalledWith({
      type: "SHOW_TOKEN_IMAGE",
      title: "Vex",
      imagePath: "images/vex.webp",
    });
    expect(ctx.vault.updateEntity).toHaveBeenCalledWith("vex", { labels: [] });
    // The GM hears about it only once the change is saved.
    expect(ctx.deps.onReveal).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(ctx.deps.onReveal).toHaveBeenCalledWith("Vex", true),
    );
  });

  it.each([
    ["is refused", () => Promise.resolve(false)],
    ["throws", () => Promise.reject(new Error("disk full"))],
  ])("tells the GM when saving the reveal %s", async (_c, result) => {
    ctx.vault.updateEntity.mockImplementation(result as never);
    expect(
      ctx.manager.showImageToPlayers("Vex", "images/vex.webp", "vex"),
    ).toBe(true);
    await vi.waitFor(() =>
      expect(ctx.deps.onReveal).toHaveBeenCalledWith("Vex", false),
    );
  });

  it("finds the entity by its image or thumbnail when no id is given", () => {
    ctx.manager.showImageToPlayers("Vex", "images/vex_thumb.webp");
    expect(ctx.vault.updateEntity).toHaveBeenCalledWith("vex", { labels: [] });
  });

  it("reveals the token's entity when a token image is shared", () => {
    expect(ctx.manager.showTokenImageToPlayers("t1")).toBe(true);
    expect(ctx.vault.updateEntity).toHaveBeenCalledWith("vex", { labels: [] });
  });

  it("adds revealed when entities are hidden by default", () => {
    ctx = setup({ vex: entity({ labels: [] }) }, "hidden");
    ctx.manager.showImageToPlayers("Vex", "images/vex.webp", "vex");
    expect(ctx.vault.updateEntity).toHaveBeenCalledWith("vex", {
      labels: ["revealed"],
    });
  });

  it("changes nothing for an entity guests can already see", () => {
    ctx = setup({ vex: entity({ labels: ["revealed"] }) });
    ctx.manager.showImageToPlayers("Vex", "images/vex.webp", "vex");
    expect(ctx.vault.updateEntity).not.toHaveBeenCalled();
    expect(ctx.deps.onReveal).not.toHaveBeenCalled();
  });

  it("changes nothing for an image no entity owns, or a token without one", () => {
    ctx.manager.showImageToPlayers("Map", "images/handout.webp");
    ctx.manager.showTokenImageToPlayers("t2");
    expect(ctx.deps.emit).toHaveBeenCalledTimes(2);
    expect(ctx.vault.updateEntity).not.toHaveBeenCalled();
  });

  it("neither shares nor reveals without an image", () => {
    expect(ctx.manager.showImageToPlayers("Vex", "", "vex")).toBe(false);
    expect(ctx.deps.emit).not.toHaveBeenCalled();
    expect(ctx.vault.updateEntity).not.toHaveBeenCalled();
  });

  it("tracks activeSharedImagePath when sharing and clears it on reset or clear", () => {
    expect(ctx.manager.activeSharedImagePath).toBeNull();
    ctx.manager.showImageToPlayers("Map", "images/handout.webp");
    expect(ctx.manager.activeSharedImagePath).toBe("images/handout.webp");

    ctx.manager.showTokenImageToPlayers("t2");
    expect(ctx.manager.activeSharedImagePath).toBe("images/rock.webp");

    ctx.manager.clearSharedTokenImage();
    expect(ctx.manager.activeSharedImagePath).toBeNull();

    ctx.manager.showImageToPlayers("Map", "images/handout.webp");
    ctx.manager.reset();
    expect(ctx.manager.activeSharedImagePath).toBeNull();
  });
});
