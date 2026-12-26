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
});
