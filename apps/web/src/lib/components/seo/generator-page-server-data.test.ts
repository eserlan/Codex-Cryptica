// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { GENERATOR_SLUGS, type ValidSlug } from "./generator-slugs";
import { slugMeta } from "./generator-page-meta";
import { getGeneratorGuide } from "./generator-page-guides";

const generatePointCrawlMock = vi.hoisted(() => vi.fn());

vi.mock("generator-engine/public-point-crawl", async () => {
  const actual = await vi.importActual<
    typeof import("generator-engine/public-point-crawl")
  >("generator-engine/public-point-crawl");
  return {
    ...actual,
    generatePointCrawlLocal: generatePointCrawlMock.mockImplementation(
      actual.generatePointCrawlLocal,
    ),
  };
});

import { getSlugDraft, slugDrafts } from "./generator-page-drafts";
import { loadGeneratorPageData } from "./generator-page-server-data";

describe("generator-page-server-data and lazy point-crawl draft", () => {
  it("does not execute generatePointCrawlLocal at module evaluation time", () => {
    expect(generatePointCrawlMock).not.toHaveBeenCalled();
    expect(slugDrafts["point-crawl"]).toBeUndefined();
    expect(slugDrafts.npc).toBeDefined();
  });

  it("does not evaluate point-crawl when loading other slugs", () => {
    const npcData = loadGeneratorPageData("npc");
    expect(generatePointCrawlMock).not.toHaveBeenCalled();
    expect(npcData.meta).toEqual(slugMeta.npc);
    expect(npcData.guide).toEqual(
      slugMeta.npc.guide ?? getGeneratorGuide("npc", slugMeta.npc.introTitle),
    );
    expect(npcData.initialDraft).toEqual(slugDrafts.npc);
  });

  it("lazily generates and caches the point-crawl draft only when requested", () => {
    const first = getSlugDraft("point-crawl");
    expect(generatePointCrawlMock).toHaveBeenCalledTimes(1);
    expect(first).toBeTruthy();
    expect(first?.type).toBe("note");
    expect(first?.pointCrawl).toBeDefined();

    const second = getSlugDraft("point-crawl");
    expect(generatePointCrawlMock).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);

    const serverData = loadGeneratorPageData("point-crawl");
    expect(generatePointCrawlMock).toHaveBeenCalledTimes(1);
    expect(serverData.initialDraft).toBe(first);
  });

  it("returns null from getSlugDraft and throws from loadGeneratorPageData for unknown slugs", () => {
    for (const invalidSlug of [
      "not-a-real-generator",
      "constructor",
      "toString",
    ]) {
      expect(getSlugDraft(invalidSlug as ValidSlug)).toBeNull();
      expect(() => loadGeneratorPageData(invalidSlug as ValidSlug)).toThrow(
        `Unknown generator slug: ${invalidSlug}`,
      );
    }
  });

  it("includes themeBootstrapConfig for flat and themed URLs and falls back on unknown themes", () => {
    expect(loadGeneratorPageData("npc").themeBootstrapConfig).toEqual({
      mode: "fallback",
      themeId: "fantasy",
      allowStored: true,
    });
    expect(
      loadGeneratorPageData("npc", "cyberpunk").themeBootstrapConfig,
    ).toEqual({
      mode: "force",
      themeId: "cyberpunk",
    });
    expect(
      loadGeneratorPageData("origin-generator", "cyberpunk")
        .themeBootstrapConfig,
    ).toEqual({
      mode: "none",
    });
    expect(
      loadGeneratorPageData("npc", "not-a-theme").themeBootstrapConfig,
    ).toEqual({
      mode: "force",
      themeId: "fantasy",
    });
  });

  it("returns JSON-serialisable data including per-slug initialFormDefaults for every valid generator slug", () => {
    const validSlugs = GENERATOR_SLUGS.filter(
      (slug): slug is ValidSlug => slug !== "random",
    );
    for (const slug of validSlugs) {
      const data = loadGeneratorPageData(slug);
      expect(data.meta.canonicalPath).toBe(slugMeta[slug].canonicalPath);
      expect(data.guide.summary.length).toBeGreaterThan(0);
      expect(data.initialDraft).toBeTruthy();
      expect(data.themeBootstrapConfig).toBeDefined();
      expect(Object.keys(data.initialFormDefaults)).toHaveLength(1);
      expect(JSON.parse(JSON.stringify(data))).toEqual(data);
    }

    const lancerWorld = loadGeneratorPageData("world", "lancer");
    expect(lancerWorld.initialFormDefaults.world?.genre).toBe("Lancer");

    const fantasyNpc = loadGeneratorPageData("npc");
    expect(fantasyNpc.initialFormDefaults.npc?.theme).toBe("Classic Fantasy");
  });
});
