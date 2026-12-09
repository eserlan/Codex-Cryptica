import { describe, expect, it, vi } from "vitest";
import { runGetEntity } from "./vault-tool-entity";
import { makeEntity, makeVault } from "./vault-tools.test-fixtures";

describe("vault entity tool", () => {
  it("returns bounded GM context and provenance for hidden records", async () => {
    const entity = makeEntity({
      visibility: "hidden",
      content: "Public body",
      lore: "Private secret",
      aliases: ["Alias"],
    });
    const result = await runGetEntity(
      { id: entity.id },
      { vault: makeVault([entity]), maxEntityContentChars: 8 },
    );
    expect(result.ok).toBe(true);
    expect(result.privateLore).toBe("Private");
    expect(result.gmOnlyTexts).toEqual([
      "Private",
      entity.title,
      "Alias",
      "Public b",
    ]);
    expect(String(result.response.content)).toHaveLength(8);
  });

  it("re-reads an injected record after lazy loading and rejects a newly hidden record", async () => {
    const entity = makeEntity({ contentLoaded: false } as Partial<
      ReturnType<typeof makeEntity>
    >);
    let current = entity;
    const getEntity = vi.fn(() => current);
    const loadEntityContent = vi.fn(async () => {
      current = { ...entity, visibility: "hidden" };
      return { content: "Loaded", lore: "Private" };
    });
    const result = await runGetEntity(
      { id: entity.id },
      {
        vault: makeVault([]),
        getEntity,
        loadEntityContent,
        secrecyPolicy: "player-visible",
      },
    );
    expect(getEntity).toHaveBeenCalledTimes(2);
    expect(result).toEqual({
      ok: false,
      name: "get_entity",
      entityIds: [],
      response: { error: "Not found" },
    });
  });

  it("merges hydrated content with live metadata and omits private lore in player-visible results", async () => {
    const entity = makeEntity({ contentLoaded: false } as Partial<
      ReturnType<typeof makeEntity>
    >);
    const vault = makeVault([entity]);
    const loadEntityContent = vi.fn(async () => {
      vault.entities[entity.id] = { ...entity, title: "Updated title" };
      return { content: "Loaded body", lore: "Hidden lore" };
    });
    const result = await runGetEntity(
      { id: entity.id },
      { vault, loadEntityContent, secrecyPolicy: "player-visible" },
    );
    expect(result.response).toMatchObject({
      title: "Updated title",
      content: "Loaded body",
    });
    expect(result).not.toHaveProperty("privateLore");
    expect(result).not.toHaveProperty("gmOnlyTexts");
    expect(JSON.stringify(result)).not.toContain("Hidden lore");
  });

  it("reports a missing record before loading and propagates cancellation after loading", async () => {
    const entity = makeEntity({ contentLoaded: false } as Partial<
      ReturnType<typeof makeEntity>
    >);
    const vault = makeVault([entity]);
    const controller = new AbortController();
    const loadEntityContent = vi.fn(async () => {
      controller.abort();
      return { content: "Loaded" };
    });
    expect(
      (await runGetEntity({ id: "missing" }, { vault, loadEntityContent })).ok,
    ).toBe(false);
    expect(loadEntityContent).not.toHaveBeenCalled();
    await expect(
      runGetEntity(
        { id: entity.id },
        { vault, loadEntityContent, signal: controller.signal },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
