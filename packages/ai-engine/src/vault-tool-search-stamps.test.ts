import { describe, expect, it } from "vitest";
import type { Entity } from "schema";
import {
  createSourceStamp,
  isEntityStampEqual,
} from "./vault-tool-search-stamps";
import { makeEntity } from "./vault-tools.test-fixtures";

describe("vault search source stamps", () => {
  it("tracks biome reference counts without treating lore as indexed content", () => {
    const entity = makeEntity({
      biome: {
        version: 1,
        reference: null,
        own: {
          climate: {},
          terrain: "",
          vegetation: "",
          water: "",
          pressures: "",
          notes: "",
        },
        alterations: [],
        referenceLinks: [],
      },
    });
    const stamp = createSourceStamp(entity);
    entity.lore = "Different private lore";
    expect(isEntityStampEqual(entity, stamp)).toBe(true);
    entity.biome!.referenceLinks!.push({
      url: "https://example.com",
      label: "Reference",
    });
    expect(isEntityStampEqual(entity, stamp)).toBe(false);
  });

  it("recognises an unchanged source and rejects a replacement object", () => {
    const entity = makeEntity({});
    const stamp = createSourceStamp(entity);
    expect(isEntityStampEqual(entity, stamp)).toBe(true);
    expect(isEntityStampEqual({ ...entity }, stamp)).toBe(false);
  });

  it.each<Partial<Entity>>([
    { id: "different" },
    { title: "Changed" },
    { type: "location" },
    { status: "draft" },
    { kind: "report" },
    { visibility: "hidden" },
    { content: "abcxef" },
    { content: "longer content" },
    { labels: ["changed"] },
    { aliases: ["changed"] },
    { contentLoaded: true } as Partial<Entity>,
    { updatedAt: 10 } as Partial<Entity>,
  ])("detects an in-place source change: %j", (change) => {
    const entity = makeEntity({ content: "abcdef" });
    const stamp = createSourceStamp(entity);
    Object.assign(entity, change);
    expect(isEntityStampEqual(entity, stamp)).toBe(false);
  });

  it("bounds alias tracking to the same prefix as indexing and handles missing content", () => {
    const entity = makeEntity({
      aliases: Array.from({ length: 17 }, (_, i) => `alias-${i}`),
      content: undefined,
    });
    const stamp = createSourceStamp(entity);
    expect(stamp.contentLen).toBe(0);
    expect(isEntityStampEqual(entity, stamp)).toBe(true);
    entity.aliases[16] = "outside the indexed prefix";
    expect(isEntityStampEqual(entity, stamp)).toBe(true);
    entity.aliases[15] = "inside the indexed prefix";
    expect(isEntityStampEqual(entity, stamp)).toBe(false);
  });
});
