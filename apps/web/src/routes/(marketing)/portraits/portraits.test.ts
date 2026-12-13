/** @vitest-environment jsdom */

import {
  render,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  buildArtworkRelease,
  compileArtworkVocabulary,
  effectiveArtworkAssets,
  resetActiveArtworkVocabulary,
  setActiveArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
import * as portraitGallery from "#lib/components/portraits/portrait-gallery";

const mockGetCatalogue = vi.hoisted(() => vi.fn());

vi.mock("#lib/services/adventure/artwork/default-artwork-catalogue.js", () => ({
  defaultArtworkCatalogue: {
    get: mockGetCatalogue,
  },
}));

import Page from "./+page.svelte";

if (typeof Element !== "undefined" && !Element.prototype.animate) {
  Element.prototype.animate = () => {
    const anim = {
      cancel() {},
      finish() {
        anim.onfinish?.(new Event("finish") as AnimationPlaybackEvent);
      },
      pause() {},
      play() {},
      reverse() {},
      onfinish: null as ((ev: AnimationPlaybackEvent) => void) | null,
      oncancel: null,
      finished: Promise.resolve(),
    };
    setTimeout(() => {
      anim.onfinish?.(new Event("finish") as AnimationPlaybackEvent);
    }, 0);
    return anim as unknown as Animation;
  };
}

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("$app/environment", () => ({
  browser: true,
}));

const approvedNpcCount = seedArtwork.filter(
  (a) => !a.withdrawn && a.review.status === "approved" && a.type === "npc",
).length;

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe(
  "Public Character Portrait Gallery (/portraits)",
  { timeout: 15000 },
  () => {
    beforeEach(() => {
      vi.restoreAllMocks();
      resetActiveArtworkVocabulary();
      mockGetCatalogue.mockReset();
      mockGetCatalogue.mockResolvedValue(seedArtwork);
      if (!globalThis.URL.createObjectURL) {
        globalThis.URL.createObjectURL = vi
          .fn()
          .mockReturnValue("blob:mock-webp");
      }
      if (!globalThis.URL.revokeObjectURL) {
        globalThis.URL.revokeObjectURL = vi.fn();
      }
    });

    afterEach(() => {
      document.head.innerHTML = "";
      resetActiveArtworkVocabulary();
      vi.unstubAllGlobals();
    });

    it("publishes SEO, Open Graph, and Twitter metadata", () => {
      render(Page);

      expect(document.title).toBe(
        "Illustrated RPG Character & Monster Portraits | Codex Cryptica",
      );
      expect(
        document.querySelector('link[rel="canonical"]')?.getAttribute("href"),
      ).toBe("https://codexcryptica.com/portraits");
      expect(
        document
          .querySelector('meta[property="og:url"]')
          ?.getAttribute("content"),
      ).toBe("https://codexcryptica.com/portraits");

      const ogImage = document
        .querySelector('meta[property="og:image"]')
        ?.getAttribute("content");
      expect(ogImage).toBe(
        "https://assets.codexcryptica.com/screenshots/feature-connect.jpg",
      );
      expect(ogImage).not.toBe("https://codexcryptica.com/og-image.png");
      expect(ogImage).not.toBe("");
    });

    it("renders all approved NPC portraits with natural aspect ratios and hides single-type chips", () => {
      const { container } = render(Page);

      const heading = screen.getByRole("heading", { level: 1 });
      expect(heading.textContent).toContain(
        "Tabletop Character & Monster Portraits",
      );

      const cards = container.querySelectorAll('[data-testid="portrait-card"]');
      expect(cards).toHaveLength(approvedNpcCount);

      // No empty Monsters (0) or single-type Type filter row
      expect(screen.queryByTestId("type-filter-npc")).toBeNull();
      expect(screen.queryByTestId("type-filter-monster")).toBeNull();

      const firstImg = cards[0]?.querySelector(
        "img",
      ) as HTMLImageElement | null;
      expect(firstImg).toBeTruthy();
      expect(firstImg?.getAttribute("width")).toBe("240");
      expect(firstImg?.getAttribute("height")).toBe("320");
      expect(firstImg?.getAttribute("loading")).toBe("lazy");
      expect(firstImg?.className).toContain("h-auto");
      expect(firstImg?.className).toContain("w-full");
      expect(firstImg?.className).not.toContain("aspect-square");
      expect(firstImg?.className).not.toContain("object-cover");
    });

    it("filters portraits by genre, role, ancestry, demographic cue, and text search, and resets cleanly", async () => {
      const { container } = render(Page);

      expect(screen.getByRole("group", { name: "Genre" })).toBeTruthy();
      expect(
        screen.getByRole("group", { name: "Presentation / Age" }),
      ).toBeTruthy();

      // Genre filter
      await fireEvent.click(screen.getByTestId("genre-filter-contemporary"));
      expect(
        container.querySelector(
          '[data-portrait-id="npc-contemporary-traveller-01"]',
        ),
      ).toBeTruthy();
      expect(
        container.querySelector(
          '[data-portrait-id="npc-fantasy-traveller-01"]',
        ),
      ).toBeNull();

      // Reset
      await fireEvent.click(
        screen.getByRole("button", { name: /Reset filters/i }),
      );
      expect(
        container.querySelectorAll('[data-testid="portrait-card"]'),
      ).toHaveLength(approvedNpcCount);

      // Ancestry + Role + Demographic filters
      const ancestrySelect = screen.getByLabelText("Filter by ancestry");
      await fireEvent.change(ancestrySelect, { target: { value: "elf" } });

      const roleSelect = screen.getByLabelText("Filter by role or subject");
      await fireEvent.change(roleSelect, { target: { value: "ranger" } });

      await fireEvent.click(screen.getByTestId("demographic-filter-female"));

      expect(
        container.querySelector(
          '[data-portrait-id="npc-fantasy-elf-ranger-01"]',
        ),
      ).toBeTruthy();
      expect(
        container.querySelector(
          '[data-portrait-id="npc-fantasy-elf-wizard-01"]',
        ),
      ).toBeNull();

      // Search query yielding empty state
      const searchInput = screen.getByRole("searchbox", {
        name: "Search portraits",
      });
      await fireEvent.input(searchInput, {
        target: { value: "nonexistent-xyz-999" },
      });
      expect(screen.getByText("No portraits match your filters")).toBeTruthy();

      // Empty state reset button
      const resetButtons = screen.getAllByRole("button", {
        name: /Reset filters/i,
      });
      await fireEvent.click(resetButtons[resetButtons.length - 1]);
      expect(screen.queryByText("No portraits match your filters")).toBeNull();
      expect(
        container.querySelectorAll('[data-testid="portrait-card"]'),
      ).toHaveLength(approvedNpcCount);
    });

    it("opens and closes an accessible lightbox with display art, attribution, and CTAs", async () => {
      const { container } = render(Page);

      const card = container.querySelector(
        '[data-portrait-id="npc-fantasy-traveller-01"]',
      ) as HTMLButtonElement;
      expect(card).toBeTruthy();
      await fireEvent.click(card);

      const dialog = screen.getByRole("dialog");
      expect(dialog).toBeTruthy();
      expect(dialog.getAttribute("aria-modal")).toBe("true");

      const displayImg = dialog.querySelector("img") as HTMLImageElement;
      expect(displayImg.src).toContain(
        "npc-fantasy-traveller-01-display-719b03cc0e1a.webp",
      );
      expect(displayImg.getAttribute("width")).toBe("768");
      expect(displayImg.getAttribute("height")).toBe("1024");

      expect(dialog.textContent).toContain("Codex Cryptica Team (AI-assisted)");
      expect(
        within(dialog)
          .getByRole("link", { name: /Generate an NPC/i })
          .getAttribute("href"),
      ).toBe("/generators/npc");
      expect(
        within(dialog)
          .getByRole("link", { name: /Use in Codex Cryptica/i })
          .getAttribute("href"),
      ).toBe("/");

      // Close via Escape
      await fireEvent.keyDown(window, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

      // Reopen and close via close button
      await fireEvent.click(card);
      expect(screen.getByRole("dialog")).toBeTruthy();
      await fireEvent.click(
        screen.getByRole("button", { name: "Close portrait preview" }),
      );
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

      // Reopen and close via backdrop click
      await fireEvent.click(card);
      expect(screen.getByRole("dialog")).toBeTruthy();
      await fireEvent.click(
        screen.getByRole("button", { name: "Close portrait preview backdrop" }),
      );
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("downloads <id>.webp on success and surfaces a fallback link when download fails", async () => {
      const blob = new Blob(["webp-data"], { type: "image/webp" });
      const fetchMock = vi.fn(async () => new Response(blob, { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      const createUrlSpy = vi
        .spyOn(URL, "createObjectURL")
        .mockReturnValue("blob:portrait-dl");
      const revokeUrlSpy = vi
        .spyOn(URL, "revokeObjectURL")
        .mockImplementation(() => {});
      const clickSpy = vi
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(() => {});

      const { container } = render(Page);
      const card = container.querySelector(
        '[data-portrait-id="npc-fantasy-traveller-01"]',
      ) as HTMLButtonElement;
      await fireEvent.click(card);

      await fireEvent.click(
        screen.getByRole("button", { name: /Download WebP/i }),
      );
      await waitFor(() =>
        expect(
          screen.getByText(/Downloaded npc-fantasy-traveller-01\.webp/i),
        ).toBeTruthy(),
      );
      expect(createUrlSpy).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revokeUrlSpy).toHaveBeenCalledWith("blob:portrait-dl");

      // Negative path: simulate failed fetch
      fetchMock.mockResolvedValueOnce(
        new Response("Forbidden", { status: 403 }),
      );
      await fireEvent.click(
        screen.getByRole("button", { name: /Download WebP/i }),
      );

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain("403");
      const fallbackLink = screen.getByRole("link", {
        name: /Open image in new tab/i,
      });
      expect(fallbackLink.getAttribute("href")).toContain(
        "npc-fantasy-traveller-01-display-719b03cc0e1a.webp",
      );
      expect(fallbackLink.getAttribute("target")).toBe("_blank");
      expect(fallbackLink.getAttribute("rel")).toContain("noopener");
    });

    it("aborts an in-flight download cleanly when the lightbox closes", async () => {
      let capturedSignal: AbortSignal | undefined;
      const fetchMock = vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            capturedSignal = init?.signal;
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("Aborted", "AbortError"));
            });
          }),
      );
      vi.stubGlobal("fetch", fetchMock);
      const clickSpy = vi
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(() => {});

      const { container } = render(Page);
      const card = container.querySelector(
        '[data-portrait-id="npc-fantasy-traveller-01"]',
      ) as HTMLButtonElement;
      await fireEvent.click(card);

      await fireEvent.click(
        screen.getByRole("button", { name: /Download WebP/i }),
      );
      expect(capturedSignal?.aborted).toBe(false);

      await fireEvent.click(
        screen.getByRole("button", { name: "Close portrait preview" }),
      );
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(capturedSignal?.aborted).toBe(true);
      expect(clickSpy).not.toHaveBeenCalled();
    });

    it("marks the closing lightbox inert and aria-hidden during outro transitions", async () => {
      const pendingFinishers: Array<() => void> = [];
      const originalAnimate = Element.prototype.animate;
      Element.prototype.animate = () => {
        const anim = {
          cancel() {},
          finish() {
            anim.onfinish?.(new Event("finish") as AnimationPlaybackEvent);
          },
          pause() {},
          play() {},
          reverse() {},
          onfinish: null as ((ev: AnimationPlaybackEvent) => void) | null,
          oncancel: null,
          finished: Promise.resolve(),
        };
        pendingFinishers.push(() => {
          anim.onfinish?.(new Event("finish") as AnimationPlaybackEvent);
        });
        return anim as unknown as Animation;
      };

      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      try {
        const { container } = render(Page);
        const card = container.querySelector(
          '[data-portrait-id="npc-fantasy-traveller-01"]',
        ) as HTMLButtonElement;
        await fireEvent.click(card);
        for (const finish of pendingFinishers.splice(0)) finish();

        const dialog = screen.getByRole("dialog");
        expect(dialog.hasAttribute("inert")).toBe(false);
        expect(dialog.getAttribute("aria-hidden")).toBeNull();
        const downloadBtn = within(dialog).getByRole("button", {
          name: /Download WebP/i,
        });

        await fireEvent.click(
          screen.getByRole("button", { name: "Close portrait preview" }),
        );

        // Outro is in progress (not yet finished): dialog must be inert and hidden from AT
        expect(dialog.hasAttribute("inert")).toBe(true);
        expect(dialog.getAttribute("aria-hidden")).toBe("true");
        expect(
          within(dialog).queryByRole("button", { name: /Download WebP/i }),
        ).toBeNull();

        // Controls inside the closing dialog must not start a download
        await fireEvent.click(downloadBtn);
        expect(fetchMock).not.toHaveBeenCalled();

        await waitFor(() => {
          for (const finish of pendingFinishers.splice(0)) finish();
          expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
        });
      } finally {
        Element.prototype.animate = originalAnimate;
      }
    });

    it("renders seedArtwork immediately while runtime catalogue loading is pending", () => {
      const deferred = createDeferred<readonly ArtworkAsset[] | null>();
      mockGetCatalogue.mockReturnValueOnce(deferred.promise);

      const { container, unmount } = render(Page);

      expect(
        container.querySelectorAll('[data-testid="portrait-card"]'),
      ).toHaveLength(approvedNpcCount);
      expect(mockGetCatalogue).toHaveBeenCalledTimes(1);

      unmount();
    });

    it("hydrates newly published runtime assets and assetTags overrides cleanly", async () => {
      const deferred = createDeferred<readonly ArtworkAsset[] | null>();
      const baseGuard = seedArtwork.find(
        (a) => a.id === "npc-fantasy-guard-03",
      )!;
      const studioNpc: ArtworkAsset = {
        ...structuredClone(baseGuard),
        id: "npc-fantasy-bard-99",
        genres: ["fantasy"],
        primaryCues: ["elf", "bard"],
        alt: "Newly published Studio portrait of an elven bard.",
      };
      const studioMonster: ArtworkAsset = {
        ...structuredClone(baseGuard),
        id: "monster-horror-dragon-99",
        type: "monster",
        genres: ["horror"],
        primaryCues: ["dragon"],
        demographicCues: undefined,
        alt: "Newly published Studio portrait of a bone dragon.",
      };

      const { document: releaseDoc, issues } = await buildArtworkRelease({
        bundled: BUNDLED_ARTWORK_VOCABULARY,
        words: [],
        tags: [
          {
            assetId: baseGuard.id,
            version: baseGuard.version,
            tags: {
              ...baseGuard,
              primaryCues: ["dwarf", "noble"],
            },
          },
        ],
        assets: [studioNpc, studioMonster],
        seed: seedArtwork,
        release: 1,
      });
      expect(issues).toEqual([]);

      const vocabulary = compileArtworkVocabulary(releaseDoc);
      const effectiveAssets = effectiveArtworkAssets(seedArtwork, vocabulary);

      mockGetCatalogue.mockImplementationOnce(async () => {
        setActiveArtworkVocabulary(vocabulary);
        return deferred.promise;
      });

      const { container } = render(Page);

      // Before hydration, only seed NPCs are visible and type filter is hidden
      expect(
        container.querySelectorAll('[data-testid="portrait-card"]'),
      ).toHaveLength(approvedNpcCount);
      expect(
        container.querySelector('[data-portrait-id="npc-fantasy-bard-99"]'),
      ).toBeNull();
      expect(screen.queryByTestId("type-filter-monster")).toBeNull();

      // Open lightbox on the guard before hydration completes to verify live tag refresh
      const guardCard = container.querySelector(
        `[data-portrait-id="${baseGuard.id}"]`,
      ) as HTMLButtonElement;
      await fireEvent.click(guardCard);
      expect(screen.getByRole("dialog").textContent).toContain("Guard");

      deferred.resolve(effectiveAssets);

      await waitFor(() => {
        expect(
          container.querySelectorAll('[data-testid="portrait-card"]'),
        ).toHaveLength(approvedNpcCount + 2);
      });

      expect(
        container.querySelector('[data-portrait-id="npc-fantasy-bard-99"]'),
      ).toBeTruthy();
      expect(
        container.querySelector(
          '[data-portrait-id="monster-horror-dragon-99"]',
        ),
      ).toBeTruthy();
      expect(screen.getByTestId("type-filter-monster")).toBeTruthy();

      // Retagged guard card and open lightbox reflect the assetTags override
      expect(guardCard.textContent).toContain("Dwarf Noble");
      expect(screen.getByRole("dialog").textContent).toContain("Dwarf Noble");
    });

    it("reclassifies newly added ancestry vocabulary cues and reconciles active filters", async () => {
      const deferred = createDeferred<readonly ArtworkAsset[] | null>();
      const seedFacets = portraitGallery.extractGalleryFacets(
        portraitGallery.selectGalleryAssets(seedArtwork),
      );
      const rareRole = seedFacets.roles.find((role) => role.count === 1);
      expect(rareRole).toBeTruthy();

      const targetAsset = seedArtwork.find(
        (asset) =>
          !asset.withdrawn &&
          asset.review.status === "approved" &&
          asset.type === "npc" &&
          asset.primaryCues.includes(rareRole!.value),
      )!;
      const studioAasimar: ArtworkAsset = {
        ...structuredClone(targetAsset),
        id: "npc-fantasy-aasimar-99",
        genres: ["fantasy"],
        primaryCues: ["paladin", "aasimar"],
        alt: "Aasimar paladin wearing gilded plate.",
      };

      const { document: releaseDoc, issues } = await buildArtworkRelease({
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
            assetId: targetAsset.id,
            version: targetAsset.version,
            tags: {
              ...targetAsset,
              primaryCues: ["human", "scholar"],
            },
          },
        ],
        assets: [studioAasimar],
        seed: seedArtwork,
        release: 1,
      });
      expect(issues).toEqual([]);

      const vocabulary = compileArtworkVocabulary(releaseDoc);
      const effectiveAssets = effectiveArtworkAssets(seedArtwork, vocabulary);

      mockGetCatalogue.mockImplementationOnce(async () => {
        const assets = await deferred.promise;
        setActiveArtworkVocabulary(vocabulary);
        return assets;
      });

      const { container } = render(Page);

      // User selects Fantasy genre (stays valid) and the rare role (disappears after override)
      await fireEvent.click(screen.getByTestId("genre-filter-fantasy"));
      const roleSelect = screen.getByLabelText(
        "Filter by role or subject",
      ) as HTMLSelectElement;
      await fireEvent.change(roleSelect, {
        target: { value: rareRole!.value },
      });
      expect(roleSelect.value).toBe(rareRole!.value);

      deferred.resolve(effectiveAssets);

      // Disappeared role resets to "all" while valid genre selection is preserved
      await waitFor(() => {
        expect(roleSelect.value).toBe("all");
      });
      expect(
        screen.getByTestId("genre-filter-fantasy").getAttribute("aria-pressed"),
      ).toBe("true");

      // New ancestry word appears in Ancestry select, not Role select
      const ancestrySelect = screen.getByLabelText(
        "Filter by ancestry",
      ) as HTMLSelectElement;
      const ancestryValues = Array.from(ancestrySelect.options).map(
        (opt) => opt.value,
      );
      const roleValues = Array.from(roleSelect.options).map((opt) => opt.value);
      expect(ancestryValues).toContain("aasimar");
      expect(roleValues).not.toContain("aasimar");

      await fireEvent.change(ancestrySelect, { target: { value: "aasimar" } });
      const cards = container.querySelectorAll('[data-testid="portrait-card"]');
      expect(cards).toHaveLength(1);
      expect(cards[0]?.getAttribute("data-portrait-id")).toBe(
        "npc-fantasy-aasimar-99",
      );
      expect(cards[0]?.textContent).toContain("Aasimar Paladin");
    });

    it("falls back cleanly to seedArtwork when runtime catalogue rejects or returns empty", async () => {
      mockGetCatalogue.mockRejectedValueOnce(new Error("Offline"));
      const firstView = render(Page);
      await waitFor(() => expect(mockGetCatalogue).toHaveBeenCalledTimes(1));
      expect(
        firstView.container.querySelectorAll('[data-testid="portrait-card"]'),
      ).toHaveLength(approvedNpcCount);
      firstView.unmount();

      mockGetCatalogue.mockResolvedValueOnce([]);
      const secondView = render(Page);
      await waitFor(() => expect(mockGetCatalogue).toHaveBeenCalledTimes(2));
      expect(
        secondView.container.querySelectorAll('[data-testid="portrait-card"]'),
      ).toHaveLength(approvedNpcCount);
      secondView.unmount();

      mockGetCatalogue.mockResolvedValueOnce(null);
      const thirdView = render(Page);
      await waitFor(() => expect(mockGetCatalogue).toHaveBeenCalledTimes(3));
      expect(
        thirdView.container.querySelectorAll('[data-testid="portrait-card"]'),
      ).toHaveLength(approvedNpcCount);
    });

    it("does not process or mutate state if unmounted before runtime catalogue resolves or rejects", async () => {
      const resolveDeferred = createDeferred<readonly ArtworkAsset[] | null>();
      const selectSpy = vi.spyOn(portraitGallery, "selectGalleryAssets");
      const facetsSpy = vi.spyOn(portraitGallery, "extractGalleryFacets");
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      mockGetCatalogue.mockReturnValueOnce(resolveDeferred.promise);
      const firstView = render(Page);
      const initialSelectCalls = selectSpy.mock.calls.length;
      const initialFacetCalls = facetsSpy.mock.calls.length;

      firstView.unmount();

      const extraPortrait: ArtworkAsset = {
        ...structuredClone(seedArtwork.find((a) => a.type === "npc")!),
        id: "npc-post-unmount-01",
      };
      resolveDeferred.resolve([...seedArtwork, extraPortrait]);
      await Promise.resolve();
      await Promise.resolve();

      expect(selectSpy).toHaveBeenCalledTimes(initialSelectCalls);
      expect(facetsSpy).toHaveBeenCalledTimes(initialFacetCalls);
      expect(
        firstView.container.querySelectorAll('[data-testid="portrait-card"]'),
      ).toHaveLength(0);

      const rejectDeferred = createDeferred<readonly ArtworkAsset[] | null>();
      mockGetCatalogue.mockReturnValueOnce(rejectDeferred.promise);
      const secondView = render(Page);
      secondView.unmount();
      rejectDeferred.reject(new Error("Network cancelled"));
      await Promise.resolve();
      await Promise.resolve();

      expect(errorSpy).not.toHaveBeenCalled();
    });
  },
);
