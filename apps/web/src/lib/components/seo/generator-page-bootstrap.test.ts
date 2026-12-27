import { describe, expect, it } from "vitest";
import {
  languageConfig,
  nationConfig,
  newsSheetConfig,
  starSystemConfig,
} from "#lib/services/seo/generator-config.js";
import { resolveGeneratorBootstrapConfig } from "./generator-page-bootstrap";
import {
  LANGUAGE_GENRES,
  NATION_GENRES,
  NEWS_SHEET_DEFAULT_PUBLICATION_TYPES_BY_GENRE,
  NEWS_SHEET_GENRES,
  STAR_SYSTEM_GENRES,
} from "./generator-page-hub-state";

describe("resolveGeneratorBootstrapConfig", () => {
  it("returns none when isThemeCustomizable is false", () => {
    for (const slug of [
      "urban-fantasy-faction",
      "comic-book-event-generator",
      "origin-generator",
      "villain-scheme-generator",
    ]) {
      expect(
        resolveGeneratorBootstrapConfig({
          slug,
          isThemeCustomizable: false,
        }),
      ).toEqual({ mode: "none" });
      expect(
        resolveGeneratorBootstrapConfig({
          slug,
          urlHubTheme: "cyberpunk",
          isThemeCustomizable: false,
        }),
      ).toEqual({ mode: "none" });
    }
  });

  it("forces the settled hub theme on themed URLs including mismatched or unsupported hubs", () => {
    expect(
      resolveGeneratorBootstrapConfig({
        slug: "npc",
        urlHubTheme: "space-western",
        isThemeCustomizable: true,
      }),
    ).toEqual({ mode: "force", themeId: "space-western" });

    expect(
      resolveGeneratorBootstrapConfig({
        slug: "npc",
        urlHubTheme: "space-opera-resistance",
        isThemeCustomizable: true,
      }),
    ).toEqual({ mode: "force", themeId: "space-opera-resistance" });

    expect(
      resolveGeneratorBootstrapConfig({
        slug: "vampire-clan",
        urlHubTheme: "cyberpunk",
        isThemeCustomizable: true,
      }),
    ).toEqual({ mode: "force", themeId: "vampire" });

    expect(
      resolveGeneratorBootstrapConfig({
        slug: "language-generator",
        urlHubTheme: "western",
        isThemeCustomizable: true,
      }),
    ).toEqual({ mode: "force", themeId: "fantasy" });
  });

  it("falls back safely when urlHubTheme is invalid or unknown", () => {
    expect(
      resolveGeneratorBootstrapConfig({
        slug: "npc",
        urlHubTheme: "not-a-valid-hub",
        isThemeCustomizable: true,
      }),
    ).toEqual({ mode: "force", themeId: "fantasy" });

    expect(
      resolveGeneratorBootstrapConfig({
        slug: "star-system",
        urlHubTheme: "__proto__",
        isThemeCustomizable: true,
      }),
    ).toEqual({ mode: "force", themeId: "scifi" });
  });

  it("returns force mode for the 8 truly fixed flat slugs", () => {
    const fixedExpectations: Record<string, string> = {
      "vampire-clan": "vampire",
      "nomad-clan": "cyberpunk",
      tavern: "fantasy",
      "dark-fantasy-faction": "fantasy",
      "fantasy-names": "fantasy",
      "dnd-npc": "fantasy",
      "pantheon-generator": "fantasy",
      "god-generator": "fantasy",
    };

    for (const [slug, themeId] of Object.entries(fixedExpectations)) {
      expect(
        resolveGeneratorBootstrapConfig({ slug, isThemeCustomizable: true }),
      ).toEqual({ mode: "force", themeId });
    }
  });

  it("returns fallback with allowStored:false and publicMap for star-system", () => {
    expect(
      resolveGeneratorBootstrapConfig({
        slug: "star-system",
        isThemeCustomizable: true,
      }),
    ).toEqual({
      mode: "fallback",
      themeId: "scifi",
      allowStored: false,
      publicMap: {
        cyberpunk: "cyberpunk",
        apocalyptic: "apocalyptic",
        "space-western": "space-western",
      },
    });
  });

  it("returns fallback with allowStored:false and publicMap for settlement", () => {
    const settlement = resolveGeneratorBootstrapConfig({
      slug: "settlement",
      isThemeCustomizable: true,
    });
    expect(settlement).toMatchObject({
      mode: "fallback",
      themeId: "fantasy",
      allowStored: false,
    });
    if (settlement.mode === "fallback") {
      expect(settlement.publicMap?.cyberpunk).toBe("cyberpunk");
      expect(settlement.publicMap?.lancer).toBe("lancer");
      expect(settlement.publicMap?.superhero).toBe("superhero");
      expect(settlement.publicMap?.fallout).toBeUndefined();
    }
  });

  it("returns fallback with allowStored:false and publicMap for one-shot-adventure-generator", () => {
    const oneShot = resolveGeneratorBootstrapConfig({
      slug: "one-shot-adventure-generator",
      isThemeCustomizable: true,
    });
    expect(oneShot).toMatchObject({
      mode: "fallback",
      themeId: "fantasy",
      allowStored: false,
    });
    if (oneShot.mode === "fallback") {
      expect(oneShot.publicMap?.fallout).toBe("apocalyptic");
      expect(oneShot.publicMap?.starwars).toBe("scifi");
      expect(oneShot.publicMap?.["space-opera-resistance"]).toBe("scifi");
      expect(oneShot.publicMap?.["space-western"]).toBe("space-western");
    }
  });

  it("returns full fallback mode for the 30 stored-theme-aware slugs", () => {
    for (const slug of ["npc", "kingdom", "quest", "magic-system"]) {
      expect(
        resolveGeneratorBootstrapConfig({ slug, isThemeCustomizable: true }),
      ).toEqual({
        mode: "fallback",
        themeId: "fantasy",
        allowStored: true,
      });
    }
  });

  it("keeps lightweight hub genre constants in sync with generator-engine configs", () => {
    expect(NATION_GENRES).toEqual(nationConfig.genres);
    expect(LANGUAGE_GENRES).toEqual(languageConfig.genres);
    expect(STAR_SYSTEM_GENRES).toEqual(starSystemConfig.genres);
    expect(NEWS_SHEET_GENRES).toEqual(newsSheetConfig.genres);
    for (const genre of newsSheetConfig.genres) {
      expect(NEWS_SHEET_DEFAULT_PUBLICATION_TYPES_BY_GENRE[genre]).toBe(
        newsSheetConfig.publicationTypesByGenre[genre][0],
      );
    }
  });
});
