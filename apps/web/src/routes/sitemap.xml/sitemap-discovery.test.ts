import { describe, expect, it } from "vitest";
import { GET } from "./+server";
import { entries } from "#lib/content/discovery/entries/index.js";

const ORIGIN = "https://codexcryptica.com";

async function sitemapPaths(): Promise<Set<string>> {
  const xml = await (await GET()).text();
  return new Set(
    [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
      (match) => match[1].replace(ORIGIN, "").replace(/\/$/, "") || "/",
    ),
  );
}

describe("sitemap and discovery registry", () => {
  it("lists every live, indexable discovery page", async () => {
    const listed = await sitemapPaths();
    const missing = entries
      .filter((entry) => entry.status === "live" && entry.indexable)
      .map((entry) => entry.canonicalPath)
      .filter((path) => !listed.has(path));

    expect(missing).toEqual([]);
  });

  it("leaves retired /tools/* redirect paths out of sitemap.xml and marks them non-indexable", async () => {
    const listed = await sitemapPaths();

    for (const retiredPath of [
      "/tools/dnd-npc-generator",
      "/tools/faction-generator",
      "/tools/fantasy-name-generator",
      "/tools/rpg-npc-generator",
      "/tools/vampire-clan-generator",
      "/tools/cyberpunk-nomad-clan-generator",
      "/tools/quest-hook-generator",
    ]) {
      expect(listed.has(retiredPath)).toBe(false);
      const entry = entries.find((item) => item.canonicalPath === retiredPath);
      expect(entry?.indexable).toBe(false);
      expect(entry?.status).toBe("retired");
    }
  });

  it("excludes noindex Batch 1 answers from sitemap.xml while keeping other answers indexable", async () => {
    const listed = await sitemapPaths();

    for (const noindexPath of [
      "/answers/how-do-i-find-a-tabletop-rpg-group-to-play-with",
      "/answers/which-dice-do-i-roll-in-dnd-and-when",
      "/answers/where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
    ]) {
      expect(listed.has(noindexPath)).toBe(false);
      const entry = entries.find((item) => item.canonicalPath === noindexPath);
      expect(entry?.indexable).toBe(false);
      expect(entry?.status).toBe("live");
    }

    for (const keptPath of [
      "/answers/how-do-you-make-travel-interesting-in-a-tabletop-rpg",
      "/answers/how-do-i-run-common-character-roles-in-a-fantasy-rpg",
      "/answers/how-do-i-track-monsters-initiative-and-hit-points-in-dnd-combat",
    ]) {
      expect(listed.has(keptPath)).toBe(true);
      const entry = entries.find((item) => item.canonicalPath === keptPath);
      expect(entry?.indexable).toBe(true);
    }
  });
});
