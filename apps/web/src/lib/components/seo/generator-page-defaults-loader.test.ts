import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { GENERATOR_SLUGS, type ValidSlug } from "./generator-slugs";
import {
  SLUG_FORM_KEY,
  createDefaultsLoader,
  createEmptyFormsState,
} from "./generator-page-defaults-loader";

const ALL_VALID_SLUGS = GENERATOR_SLUGS.filter(
  (slug): slug is ValidSlug => slug !== "random",
);

describe("generator-page-defaults-loader", () => {
  it("maps every valid slug to a form key in SLUG_FORM_KEY", () => {
    expect(ALL_VALID_SLUGS).toHaveLength(52);
    expect(Object.keys(SLUG_FORM_KEY).sort()).toEqual(
      [...ALL_VALID_SLUGS].sort(),
    );
  });

  it("does not statically import defaults modules or generator-config", () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        "src/lib/components/seo/generator-page-defaults-loader.ts",
      ),
      "utf8",
    );
    expect(source).not.toMatch(
      /^\s*import\s+(?!type\b)[^;]*generator-page-(?:character|setting|adventure)-defaults/m,
    );
    expect(source).not.toMatch(
      /from\s+["']#lib\/services\/seo\/generator-config/,
    );
  });

  it("loads defaults for every valid slug and preserves handoff and hub genre context", async () => {
    const loader = createDefaultsLoader();

    for (const slug of ALL_VALID_SLUGS) {
      const result = await loader.load(slug, {
        initialHubGenre: "Sci-Fi",
        handoff: {
          npcContext: "Scout from the outer rim",
          factionContext: "The Star Wardens",
          questPremise: "A drifting beacon",
        },
      });
      expect(result.formKey).toBe(SLUG_FORM_KEY[slug]);
      expect(result.defaults).toBeTypeOf("object");
      expect(Object.keys(result.defaults).length).toBeGreaterThan(0);
    }

    const npc = await loader.load("npc", {
      initialHubGenre: null,
      handoff: {
        npcContext: "Scout from the outer rim",
        factionContext: "",
        questPremise: "",
      },
    });
    expect(npc.defaults).toMatchObject({
      campaignContext: "Scout from the outer rim",
    });

    const world = await loader.load("world", {
      initialHubGenre: "Lancer",
      handoff: { npcContext: "", factionContext: "", questPremise: "" },
    });
    expect(world.defaults).toMatchObject({ genre: "Lancer" });
  });

  it("reuses cached defaults module loaders and evicts rejected promises on failure so retry succeeds", async () => {
    const importCharacter = vi
      .fn<() => Promise<typeof import("./generator-page-character-defaults")>>()
      .mockRejectedValueOnce(new Error("defaults chunk failed"))
      .mockImplementation(() => import("./generator-page-character-defaults"));

    const loader = createDefaultsLoader({
      character: importCharacter,
      setting: () => import("./generator-page-setting-defaults"),
      adventure: () => import("./generator-page-adventure-defaults"),
    });

    await expect(
      loader.load("npc", {
        initialHubGenre: null,
        handoff: { npcContext: "", factionContext: "", questPremise: "" },
      }),
    ).rejects.toThrow("defaults chunk failed");

    const retry = await loader.load("npc", {
      initialHubGenre: null,
      handoff: { npcContext: "", factionContext: "", questPremise: "" },
    });
    expect(retry.formKey).toBe("npc");
    expect(importCharacter).toHaveBeenCalledTimes(2);

    await loader.load("faction", {
      initialHubGenre: null,
      handoff: { npcContext: "", factionContext: "", questPremise: "" },
    });
    expect(importCharacter).toHaveBeenCalledTimes(2);
  });

  it("rejects unknown slugs and builds safe empty forms state with optional slices unset", () => {
    const empty = createEmptyFormsState();
    expect(empty.npc).toEqual({});
    expect(empty.world).toEqual({});
    expect(empty.tome).toBeUndefined();
    expect(empty.magicSystem).toBeUndefined();
    expect(empty.pointCrawl).toBeUndefined();
    expect(empty.business).toBeUndefined();

    const loader = createDefaultsLoader();
    return expect(
      loader.load("unknown-slug" as ValidSlug, {
        initialHubGenre: null,
        handoff: { npcContext: "", factionContext: "", questPremise: "" },
      }),
    ).rejects.toThrow("Unknown generator slug: unknown-slug");
  });
});
