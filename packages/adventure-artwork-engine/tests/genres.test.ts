import { describe, expect, it } from "vitest";
import { seedArtwork } from "../src/catalogue/seed";
import {
  ARTWORK_GENRES,
  AWAITING_ART_GENRES,
  GENRE_FALLBACKS,
  THEME_ARTWORK_GENRE,
  artworkGenreForLabel,
  artworkGenreForTheme,
  artworkGenreForThemeId,
  genreFallbackAllows,
  matchedFallbackGenre,
} from "../src/genres";
import { matchArtworkWithEvidence } from "../src/matching";
import { selectIllustration } from "../src/library";
import type { ArtworkAsset } from "../src/catalogue";

const asset = (
  id: string,
  type: ArtworkAsset["type"],
  genres: ArtworkAsset["genres"],
  primaryCues = ["innkeeper"],
): ArtworkAsset =>
  ({
    id,
    type,
    genres,
    primaryCues,
    settingCues: [],
    moodCues: [],
    timeCues: [],
    demographicCues: [],
    excludes: [],
    review: {
      status: "approved",
      reviewer: "a",
      date: "2026-01-01",
      notes: "",
    },
  }) as ArtworkAsset;

describe("theme to genre", () => {
  it("maps every theme family to a catalogue genre", () => {
    for (const [theme, genre] of Object.entries(THEME_ARTWORK_GENRE)) {
      expect(ARTWORK_GENRES).toContain(genre);
      expect(artworkGenreForThemeId(theme)).toBe(genre);
      expect(artworkGenreForThemeId(`${theme}_dark`)).toBe(genre);
      expect(artworkGenreForThemeId(`${theme}_light`)).toBe(genre);
    }
  });

  it("keeps each themed genre apart instead of folding it into a neighbour", () => {
    expect(artworkGenreForThemeId("pirate")).toBe("pirate");
    expect(artworkGenreForThemeId("cyberpunk")).toBe("cyberpunk");
    expect(artworkGenreForThemeId("lancer")).toBe("mecha");
    expect(artworkGenreForThemeId("fallout")).toBe("post-apocalyptic");
    expect(artworkGenreForThemeId("apocalyptic_light")).toBe(
      "post-apocalyptic",
    );
    expect(artworkGenreForThemeId("starwars")).toBe("science-fiction");
    expect(artworkGenreForThemeId("vampire")).toBe("urban-noir");
    expect(artworkGenreForThemeId("vampire_light")).toBe("urban-noir");
    expect(artworkGenreForThemeId("horror")).toBe("horror");
    expect(artworkGenreForThemeId("workspace")).toBe("neutral");
  });

  it("does not guess for missing or unknown ids", () => {
    expect(artworkGenreForThemeId(undefined)).toBe("unknown");
    expect(artworkGenreForThemeId("")).toBe("unknown");
    expect(artworkGenreForThemeId("not-a-theme")).toBe("unknown");
    expect(artworkGenreForThemeId("constructor")).toBe("unknown");
  });

  it("resolves display labels and leaves unreviewed text unmapped", () => {
    expect(artworkGenreForLabel(" Cyberpunk / Corporate ")).toBe("cyberpunk");
    expect(artworkGenreForLabel("Space Western")).toBe("space-western");
    expect(artworkGenreForLabel("Gothic Horror")).toBe("horror");
    expect(artworkGenreForLabel("Vampire / Gothic Noir")).toBe("horror");
    expect(artworkGenreForLabel("Blood & Noir")).toBe("horror");
    expect(artworkGenreForLabel("Archival Dossier")).toBe("horror");
    expect(artworkGenreForLabel("Vampire / Urban Noir")).toBe("urban-noir");
    expect(artworkGenreForLabel("Crimson Velvet")).toBe("urban-noir");
    expect(artworkGenreForLabel("Nocturne Dossier")).toBe("urban-noir");
    expect(artworkGenreForLabel("Unknown Fantasy")).toBeNull();
    expect(artworkGenreForTheme("Classic Fantasy")).toBe("fantasy");
    expect(artworkGenreForTheme("Vampire / Urban Noir")).toBe("urban-noir");
    expect(artworkGenreForTheme("gibberish")).toBe("unsupported");
    expect(artworkGenreForTheme(undefined)).toBe("unknown");
  });
});

describe("reviewed fallbacks", () => {
  it("only reference known genres", () => {
    for (const [genre, fallbacks] of Object.entries(GENRE_FALLBACKS)) {
      expect(ARTWORK_GENRES).toContain(genre);
      for (const fallback of fallbacks ?? [])
        expect(ARTWORK_GENRES).toContain(fallback.genre);
    }
  });

  it("limits the sci-fi stand-in to people and places", () => {
    for (const genre of ["cyberpunk", "mecha", "space-western"] as const) {
      expect(genreFallbackAllows(genre, ["science-fiction"], "npc")).toBe(true);
      expect(genreFallbackAllows(genre, ["science-fiction"], "location")).toBe(
        true,
      );
      for (const type of ["scene", "atmosphere", "monster"])
        expect(genreFallbackAllows(genre, ["science-fiction"], type)).toBe(
          false,
        );
    }
    expect(matchedFallbackGenre("cyberpunk", ["fantasy"], "npc")).toBeNull();
    expect(genreFallbackAllows("urban-noir", ["contemporary"], "npc")).toBe(
      true,
    );
    expect(genreFallbackAllows("urban-noir", ["horror"], "location")).toBe(
      true,
    );
    expect(genreFallbackAllows("urban-noir", ["fantasy"], "npc")).toBe(false);
    expect(
      matchedFallbackGenre("urban-noir", ["contemporary", "horror"], "npc"),
    ).toBe("contemporary");
    expect(matchedFallbackGenre("urban-noir", ["horror"], "npc")).toBe(
      "horror",
    );
  });

  it("gives pirate, western, steampunk, post-apocalyptic and superhero no borrowed art", () => {
    for (const genre of [
      "pirate",
      "western",
      "steampunk",
      "post-apocalyptic",
      "superhero",
    ] as const)
      expect(
        genreFallbackAllows(
          genre,
          ["fantasy", "contemporary", "science-fiction"],
          "npc",
        ),
      ).toBe(false);
    expect(genreFallbackAllows("unsupported", ["fantasy"], "npc")).toBe(false);
    expect(genreFallbackAllows("unknown", ["fantasy"], "npc")).toBe(false);
  });
});

describe("matching with a reviewed fallback", () => {
  const sciFiNpc = asset("sf", "npc", ["science-fiction"]);
  const query = { type: "npc", primaryCues: ["innkeeper"] } as const;

  it("lets a cyberpunk NPC borrow sci-fi art and reports it as partial", () => {
    const hit = matchArtworkWithEvidence([sciFiNpc], {
      ...query,
      genre: "cyberpunk",
    });
    expect(hit?.asset.id).toBe("sf");
    expect(hit?.evidence).toMatchObject({
      genre: "reviewed-fallback",
      coverage: "partial",
    });
  });

  it("prefers an exact-genre asset even when the stand-in scores higher", () => {
    const exact = asset("zz-exact", "npc", ["cyberpunk"], ["innkeeper"]);
    const richer = {
      ...sciFiNpc,
      moodCues: ["quiet"],
      settingCues: ["city"],
    } as ArtworkAsset;
    const hit = matchArtworkWithEvidence([richer, exact], {
      ...query,
      genre: "cyberpunk",
      settingCues: ["city"],
      moodCues: ["quiet"],
    });
    expect(hit?.asset.id).toBe("zz-exact");
    expect(hit?.evidence.genre).toBe("exact");
  });

  it("does not stand in for a cyberpunk scene or an unrequested genre", () => {
    const scene = asset("sf-scene", "scene", ["science-fiction"], ["market"]);
    expect(
      matchArtworkWithEvidence([scene], {
        type: "scene",
        genre: "cyberpunk",
        primaryCues: ["market"],
      }),
    ).toBeNull();
    expect(
      matchArtworkWithEvidence([sciFiNpc], { ...query, genre: "pirate" }),
    ).toBeNull();
  });

  it("lets the neutral workspace borrow fantasy only when a genre was requested", () => {
    const fantasy = asset("fa", "npc", ["fantasy"]);
    expect(
      matchArtworkWithEvidence([fantasy], { ...query, genre: "neutral" })
        ?.evidence.genre,
    ).toBe("reviewed-fallback");
    expect(matchArtworkWithEvidence([fantasy], query)).toBeNull();
  });

  it("never lets a stand-in atmosphere with better cue coverage beat an exact one", () => {
    const exact = asset("zz-neutral", "atmosphere", ["neutral"], ["rain"]);
    const richer = {
      ...asset("aa-fantasy", "atmosphere", ["fantasy"], ["rain", "storm"]),
      moodCues: ["ominous"],
    } as ArtworkAsset;
    const hit = matchArtworkWithEvidence([richer, exact], {
      type: "atmosphere",
      genre: "neutral",
      primaryCues: ["rain", "storm"],
    });
    expect(hit?.asset.id).toBe("zz-neutral");
    expect(hit?.evidence.genre).toBe("exact");
  });

  it("ranks neutral art above a stand-in for the workspace", () => {
    const neutral = asset("zz-neutral", "location", ["neutral"], ["river"]);
    const fantasy = asset("aa-fantasy", "location", ["fantasy"], ["river"]);
    const hit = matchArtworkWithEvidence([fantasy, neutral], {
      type: "location",
      genre: "neutral",
      primaryCues: ["river"],
    });
    expect(hit?.asset.id).toBe("zz-neutral");
  });
});

describe("library selection by theme", () => {
  const innkeeper = { type: "character", title: "Mira the innkeeper" };
  it("keeps sci-fi art for cyberpunk, lancer and space-western people", () => {
    const sciFi = selectIllustration(seedArtwork, innkeeper, "scifi");
    for (const theme of ["cyberpunk", "lancer", "space-western"])
      expect(selectIllustration(seedArtwork, innkeeper, theme)).toEqual(sciFi);
  });
  it("no longer lends fantasy art to pirate, steampunk or western", () => {
    for (const theme of ["pirate", "steampunk", "western", "superhero"])
      expect(selectIllustration(seedArtwork, innkeeper, theme)).toBeNull();
  });
});

describe("catalogue coverage", () => {
  it("lists every genre without art as awaiting art, and no genre with art", () => {
    const withArt = new Set(seedArtwork.flatMap((item) => item.genres));
    for (const genre of ARTWORK_GENRES) {
      if (withArt.has(genre)) expect(AWAITING_ART_GENRES).not.toContain(genre);
      else expect(AWAITING_ART_GENRES).toContain(genre);
    }
  });
});
