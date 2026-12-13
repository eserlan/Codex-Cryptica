/** @vitest-environment jsdom */

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  buildArtworkRelease,
  compileArtworkVocabulary,
  effectiveArtworkAssets,
  resetActiveArtworkVocabulary,
  withArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
import {
  PORTRAIT_GALLERY_TYPES,
  selectGalleryAssets,
  extractGalleryFacets,
  filterGalleryAssets,
  reconcileGalleryFilters,
  formatCueLabel,
  formatGenreLabel,
  formatTypeLabel,
  formatPortraitTitle,
  downloadPortraitAsset,
} from "./portrait-gallery";

function makeAsset(overrides: Partial<ArtworkAsset> = {}): ArtworkAsset {
  const baseNpc = seedArtwork.find((a) => a.type === "npc")!;
  return {
    ...baseNpc,
    ...overrides,
    variants: overrides.variants ?? baseNpc.variants,
    provenance: overrides.provenance ?? baseNpc.provenance,
    review: overrides.review ?? baseNpc.review,
  };
}

describe("portrait-gallery", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    resetActiveArtworkVocabulary();
    vi.unstubAllGlobals();
  });

  describe("selectGalleryAssets", () => {
    it("defaults to npc and monster types and selects all approved non-withdrawn seed portraits", () => {
      expect(PORTRAIT_GALLERY_TYPES).toEqual(["npc", "monster"]);
      const selected = selectGalleryAssets(seedArtwork);
      expect(selected.length).toBeGreaterThanOrEqual(73);
      expect(
        selected.every(
          (asset) =>
            (asset.type === "npc" || asset.type === "monster") &&
            asset.review.status === "approved" &&
            !asset.withdrawn,
        ),
      ).toBe(true);
    });

    it("excludes withdrawn and non-approved assets", () => {
      const approved = makeAsset({ id: "npc-approved-01" });
      const withdrawn = makeAsset({ id: "npc-withdrawn-01", withdrawn: true });
      const unapproved = {
        ...makeAsset({ id: "npc-pending-01" }),
        review: {
          status: "pending" as unknown as "approved",
          reviewer: "Reviewer",
          date: "2026-11-13",
          notes: "Pending",
        },
      };

      const selected = selectGalleryAssets([approved, withdrawn, unapproved]);
      expect(selected.map((a) => a.id)).toEqual(["npc-approved-01"]);
    });

    it("includes monster assets automatically and supports custom allowedTypes", () => {
      const npc = makeAsset({ id: "npc-test-01", type: "npc" });
      const monster = makeAsset({
        id: "monster-test-01",
        type: "monster",
        primaryCues: ["dragon"],
        demographicCues: undefined,
      });
      const location = makeAsset({
        id: "loc-test-01",
        type: "location",
        primaryCues: ["tavern"],
        demographicCues: undefined,
      });

      const defaultSelection = selectGalleryAssets([npc, monster, location]);
      expect(defaultSelection.map((a) => a.id)).toEqual([
        "npc-test-01",
        "monster-test-01",
      ]);

      const locationsOnly = selectGalleryAssets(
        [npc, monster, location],
        ["location"],
      );
      expect(locationsOnly.map((a) => a.id)).toEqual(["loc-test-01"]);
    });
  });

  describe("extractGalleryFacets", () => {
    it("hides the type filter when only one asset type has items and shows it when two or more exist", () => {
      const npcOnly = [
        makeAsset({
          id: "npc-1",
          type: "npc",
          genres: ["fantasy"],
          primaryCues: ["elf", "ranger"],
          demographicCues: ["female", "young"],
        }),
      ];

      const singleTypeFacets = extractGalleryFacets(npcOnly);
      expect(singleTypeFacets.showTypeFilter).toBe(false);
      expect(singleTypeFacets.types.map((t) => t.value)).toEqual(["npc"]);

      const withMonster = [
        ...npcOnly,
        makeAsset({
          id: "monster-1",
          type: "monster",
          genres: ["horror"],
          primaryCues: ["wolf"],
          demographicCues: undefined,
        }),
      ];
      const multiTypeFacets = extractGalleryFacets(withMonster);
      expect(multiTypeFacets.showTypeFilter).toBe(true);
      expect(multiTypeFacets.types.map((t) => t.value)).toEqual([
        "npc",
        "monster",
      ]);
    });

    it("separates ancestries from roles and extracts genres and demographics sorted by frequency then name", () => {
      const assets = [
        makeAsset({
          id: "npc-1",
          genres: ["fantasy"],
          primaryCues: ["elf", "ranger"],
          demographicCues: ["female", "young"],
        }),
        makeAsset({
          id: "npc-2",
          genres: ["fantasy", "contemporary"],
          primaryCues: ["human", "ranger"],
          demographicCues: ["male", "adult"],
        }),
        makeAsset({
          id: "npc-3",
          genres: ["contemporary"],
          primaryCues: ["merchant"],
          demographicCues: ["female", "adult"],
        }),
      ];

      const facets = extractGalleryFacets(assets);
      expect(facets.genres.map((g) => [g.value, g.count])).toEqual([
        ["contemporary", 2],
        ["fantasy", 2],
      ]);
      expect(facets.roles.map((r) => [r.value, r.count])).toEqual([
        ["ranger", 2],
        ["merchant", 1],
      ]);
      expect(facets.ancestries.map((a) => [a.value, a.count])).toEqual([
        ["elf", 1],
        ["human", 1],
      ]);
      expect(facets.demographics.map((d) => [d.value, d.count])).toEqual([
        ["adult", 2],
        ["female", 2],
        ["male", 1],
        ["young", 1],
      ]);
    });
  });

  describe("filterGalleryAssets", () => {
    const assets = [
      makeAsset({
        id: "npc-elf-ranger",
        type: "npc",
        genres: ["fantasy"],
        primaryCues: ["elf", "ranger"],
        demographicCues: ["female", "young"],
        settingCues: ["forest"],
        moodCues: ["quiet"],
        alt: "Elven scout watching through mossy pine branches.",
      }),
      makeAsset({
        id: "npc-human-detective",
        type: "npc",
        genres: ["contemporary"],
        primaryCues: ["human", "informant"],
        demographicCues: ["male", "adult"],
        settingCues: ["urban"],
        moodCues: ["tense"],
        alt: "Trench-coated street informant under neon streetlight.",
      }),
      makeAsset({
        id: "monster-crypt-stalker",
        type: "monster",
        genres: ["horror"],
        primaryCues: ["ghoul"],
        demographicCues: undefined,
        settingCues: ["crypt"],
        moodCues: ["ominous"],
        alt: "Gaunt crypt stalker crouching on damp flagstone.",
      }),
    ];

    it("returns all assets when no filters are active", () => {
      expect(filterGalleryAssets(assets, {})).toHaveLength(3);
    });

    it("filters deterministically by type, genre, role, ancestry, demographic, and search query", () => {
      expect(
        filterGalleryAssets(assets, { type: "monster" }).map((a) => a.id),
      ).toEqual(["monster-crypt-stalker"]);

      expect(
        filterGalleryAssets(assets, { genre: "contemporary" }).map((a) => a.id),
      ).toEqual(["npc-human-detective"]);

      expect(
        filterGalleryAssets(assets, { role: "ranger" }).map((a) => a.id),
      ).toEqual(["npc-elf-ranger"]);

      expect(
        filterGalleryAssets(assets, { ancestry: "elf" }).map((a) => a.id),
      ).toEqual(["npc-elf-ranger"]);

      expect(
        filterGalleryAssets(assets, { demographic: "adult" }).map((a) => a.id),
      ).toEqual(["npc-human-detective"]);

      expect(
        filterGalleryAssets(assets, { searchQuery: "mossy pine" }).map(
          (a) => a.id,
        ),
      ).toEqual(["npc-elf-ranger"]);

      expect(
        filterGalleryAssets(assets, {
          genre: "fantasy",
          role: "ranger",
          ancestry: "elf",
          demographic: "female",
          searchQuery: "scout",
        }).map((a) => a.id),
      ).toEqual(["npc-elf-ranger"]);
    });

    it("returns empty array when combined filters match nothing", () => {
      expect(
        filterGalleryAssets(assets, {
          genre: "contemporary",
          ancestry: "elf",
        }),
      ).toEqual([]);
    });
  });

  describe("label formatters", () => {
    it("formats cues, genres, types, and portrait titles in plain British English", () => {
      expect(formatCueLabel("half-elf")).toBe("Half-Elf");
      expect(formatCueLabel("traveller")).toBe("Traveller");
      expect(formatGenreLabel("science-fiction")).toBe("Sci-Fi");
      expect(formatGenreLabel("post-apocalyptic")).toBe("Post-Apocalyptic");
      expect(formatTypeLabel("npc")).toBe("Characters");
      expect(formatTypeLabel("monster")).toBe("Monsters");

      const title = formatPortraitTitle(
        makeAsset({
          primaryCues: ["half-elf", "ranger"],
        }),
      );
      expect(title).toBe("Half-Elf Ranger");
    });
  });

  describe("downloadPortraitAsset", () => {
    it("fetches display WebP, triggers <id>.webp download, and revokes the Blob URL", async () => {
      const asset = makeAsset({ id: "npc-fantasy-traveller-01" });
      const blob = new Blob(["webp-bytes"], { type: "image/webp" });
      const fetchMock = vi.fn(async () => new Response(blob, { status: 200 }));
      const createObjectUrlSpy = vi
        .spyOn(URL, "createObjectURL")
        .mockReturnValue("blob:portrait-1");
      const revokeObjectUrlSpy = vi
        .spyOn(URL, "revokeObjectURL")
        .mockImplementation(() => {});

      const anchorClickSpy = vi
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(() => {});
      const appendSpy = vi.spyOn(document.body, "appendChild");
      const removeSpy = vi.spyOn(document.body, "removeChild");

      await downloadPortraitAsset(asset, fetchMock as unknown as typeof fetch);

      expect(fetchMock).toHaveBeenCalledWith(asset.variants.display.url, {
        signal: undefined,
      });
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
      expect(appendSpy).toHaveBeenCalledTimes(1);
      const anchor = appendSpy.mock.calls[0][0] as HTMLAnchorElement;
      expect(anchor.download).toBe("npc-fantasy-traveller-01.webp");
      expect(anchor.href).toBe("blob:portrait-1");
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      expect(removeSpy).toHaveBeenCalledWith(anchor);
      expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:portrait-1");
    });

    it("throws a clear error on non-OK HTTP responses without leaking an object URL", async () => {
      const asset = makeAsset({ id: "npc-fantasy-traveller-01" });
      const fetchMock = vi.fn(
        async () => new Response("Not found", { status: 404 }),
      );
      const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL");

      await expect(
        downloadPortraitAsset(asset, fetchMock as unknown as typeof fetch),
      ).rejects.toThrow(/404/);
      expect(createObjectUrlSpy).not.toHaveBeenCalled();
    });

    it("propagates network errors cleanly", async () => {
      const asset = makeAsset({ id: "npc-fantasy-traveller-01" });
      const fetchMock = vi.fn(async () => {
        throw new Error("Network failure");
      });

      await expect(
        downloadPortraitAsset(asset, fetchMock as unknown as typeof fetch),
      ).rejects.toThrow("Network failure");
    });
  });

  describe("reconcileGalleryFilters", () => {
    it("preserves valid filter selections and search text while resetting disappeared facets", () => {
      const assets = [
        makeAsset({
          id: "npc-1",
          type: "npc",
          genres: ["fantasy"],
          primaryCues: ["elf", "ranger"],
          demographicCues: ["female"],
        }),
        makeAsset({
          id: "monster-1",
          type: "monster",
          genres: ["horror"],
          primaryCues: ["dragon"],
          demographicCues: undefined,
        }),
      ];
      const multiTypeFacets = extractGalleryFacets(assets);
      expect(
        reconcileGalleryFilters(
          {
            searchQuery: "forest",
            type: "monster",
            genre: "fantasy",
            role: "ranger",
            ancestry: "elf",
            demographic: "female",
          },
          multiTypeFacets,
        ),
      ).toEqual({
        searchQuery: "forest",
        type: "monster",
        genre: "fantasy",
        role: "ranger",
        ancestry: "elf",
        demographic: "female",
      });

      const npcOnlyFacets = extractGalleryFacets([assets[0]]);
      expect(
        reconcileGalleryFilters(
          {
            searchQuery: "forest",
            type: "monster",
            genre: "horror",
            role: "dragon",
            ancestry: "tiefling",
            demographic: "male",
          },
          npcOnlyFacets,
        ),
      ).toEqual({
        searchQuery: "forest",
        type: "all",
        genre: "all",
        role: "all",
        ancestry: "all",
        demographic: "all",
      });

      expect(
        reconcileGalleryFilters(
          {
            searchQuery: "",
            type: "npc",
            genre: "fantasy",
            role: "ranger",
            ancestry: "elf",
            demographic: "female",
          },
          npcOnlyFacets,
        ).type,
      ).toBe("all");
    });
  });

  describe("runtime vocabulary and release asset overrides", () => {
    it("classifies newly added ancestry words and reflects runtime assets and assetTags overrides", async () => {
      const guard = seedArtwork.find((a) => a.id === "npc-fantasy-guard-03")!;
      const studioPortrait = makeAsset({
        id: "npc-fantasy-aasimar-99",
        type: "npc",
        genres: ["fantasy"],
        primaryCues: ["paladin", "aasimar"],
        demographicCues: ["female", "young"],
        alt: "Aasimar paladin holding a lantern.",
      });

      const { document, issues } = await buildArtworkRelease({
        bundled: BUNDLED_ARTWORK_VOCABULARY,
        words: [
          {
            word: "aasimar",
            facets: ["ancestry"],
            synonyms: [],
            status: "active",
            origin: "admin",
            seq: 1,
          },
        ],
        tags: [
          {
            assetId: guard.id,
            version: guard.version,
            tags: {
              ...guard,
              primaryCues: ["aasimar", "guard"],
            },
          },
        ],
        assets: [studioPortrait],
        seed: seedArtwork,
        release: 1,
      });
      expect(issues).toEqual([]);

      const vocabulary = compileArtworkVocabulary(document);
      const effective = effectiveArtworkAssets(seedArtwork, vocabulary);
      const selected = selectGalleryAssets(effective, PORTRAIT_GALLERY_TYPES);

      expect(selected.some((a) => a.id === "npc-fantasy-aasimar-99")).toBe(
        true,
      );

      withArtworkVocabulary(vocabulary, () => {
        const facets = extractGalleryFacets(selected);
        expect(
          facets.ancestries.find((a) => a.value === "aasimar")?.count,
        ).toBe(2);
        expect(facets.roles.some((r) => r.value === "aasimar")).toBe(false);

        const aasimarMatches = filterGalleryAssets(selected, {
          ancestry: "aasimar",
        });
        expect(aasimarMatches.map((a) => a.id)).toContain(
          "npc-fantasy-aasimar-99",
        );
        expect(aasimarMatches.map((a) => a.id)).toContain(guard.id);

        expect(formatPortraitTitle(studioPortrait)).toBe("Aasimar Paladin");
      });
    });
  });
});
