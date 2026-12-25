/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
import type { GeneratorShare, SilhouetteDefinition } from "schema";
import * as libraryArtwork from "#lib/services/library-artwork.js";
import { lightboxStore } from "#lib/stores/ui/lightbox.svelte.js";
import ShareArtwork from "./ShareArtwork.svelte";
import ShareBanner from "./ShareBanner.svelte";

const PORTRAIT_URL =
  "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-02-display-ebc65926c657.webp";
const PREVIEW_URL =
  "https://assets.codexcryptica.com/adventure-artwork/loc-fantasy-castle-02-preview-111111111111.webp";
const DISPLAY_URL =
  "https://assets.codexcryptica.com/adventure-artwork/loc-fantasy-castle-02-display-222222222222.webp";

function makeShare(
  metadata: Partial<GeneratorShare["metadata"]> = {},
): GeneratorShare {
  return {
    shareId: "npc-mara-venn-abc123",
    generatorId: "npc",
    title: "Mara Venn",
    createdAt: "2026-12-16T12:00:00.000Z",
    content: "A watchful ranger.",
    metadata: {
      description: "A watchful ranger.",
      theme: "fantasy",
      labels: ["npc"],
      generatorPath: "/generators/npc",
      ...metadata,
    },
  };
}

function makeAsset(
  overrides: {
    alt?: string;
    previewUrl?: string;
    displayUrl?: string;
  } = {},
): ArtworkAsset {
  return {
    id: "loc-fantasy-castle-02",
    alt: overrides.alt ?? "Torchlit great hall",
    variants: {
      preview: {
        url: overrides.previewUrl ?? PREVIEW_URL,
        width: 480,
        height: 300,
      },
      display: {
        url: overrides.displayUrl ?? DISPLAY_URL,
        width: 1200,
        height: 750,
      },
    },
  } as unknown as ArtworkAsset;
}

function mockRect(
  el: Element,
  { x = 0, y = 0, width = 0, height = 0 }: DOMRectInit,
) {
  vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
    x,
    y,
    width,
    height,
    left: x,
    top: y,
    right: x + width,
    bottom: y + height,
    toJSON: () => ({}),
  });
}

const dummySilhouette = {
  id: "character",
  name: "Character",
  category: "character",
  tags: ["character"],
  svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>',
} as unknown as SilhouetteDefinition;

describe("ShareArtwork", () => {
  beforeEach(() => {
    lightboxStore.close();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    lightboxStore.close();
    vi.restoreAllMocks();
  });

  it("opens lightboxStore with portraitUrl, alt, and originRect on click", async () => {
    const openSpy = vi.spyOn(lightboxStore, "open");
    render(ShareArtwork, {
      props: {
        share: makeShare({ portraitUrl: PORTRAIT_URL }),
        portraitAlt: "Portrait of Mara Venn",
        silhouette: dummySilhouette,
      },
    });

    const btn = screen.getByRole("button", {
      name: "View Portrait of Mara Venn full size",
    });
    mockRect(btn, { x: 16, y: 32, width: 128, height: 170 });

    await fireEvent.click(btn);

    expect(openSpy).toHaveBeenCalledWith(
      PORTRAIT_URL,
      "Portrait of Mara Venn",
      { x: 16, y: 32, width: 128, height: 170 },
    );
  });

  it("opens lightboxStore with display variant URL for LibraryPicture and removes button when image errors", async () => {
    const openSpy = vi.spyOn(lightboxStore, "open");
    vi.spyOn(libraryArtwork, "resolveLibraryArt").mockResolvedValue({
      asset: makeAsset(),
    });

    render(ShareArtwork, {
      props: {
        share: makeShare({ illustrationId: "loc-fantasy-castle-02" }),
        portraitAlt: "Mara Venn",
        silhouette: dummySilhouette,
      },
    });

    const img = await screen.findByRole("img", {
      name: "AI illustration · Torchlit great hall",
    });
    const btn = await screen.findByRole("button", {
      name: "View Torchlit great hall full size",
    });
    mockRect(btn, { x: 20, y: 40, width: 160, height: 112 });

    await fireEvent.click(btn);

    expect(openSpy).toHaveBeenCalledWith(DISPLAY_URL, "Torchlit great hall", {
      x: 20,
      y: 40,
      width: 160,
      height: 112,
    });

    await fireEvent.error(img);
    await waitFor(() => {
      expect(
        screen.queryByRole("button", {
          name: "View Torchlit great hall full size",
        }),
      ).toBeNull();
    });
  });

  it("keeps silhouettes non-interactive and renders nothing when hidden or portrait load fails", async () => {
    const silhouetteView = render(ShareArtwork, {
      props: {
        share: makeShare(),
        portraitAlt: "Mara Venn",
        silhouette: dummySilhouette,
      },
    });
    expect(screen.getByTestId("silhouette-glyph")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    silhouetteView.unmount();

    const failedView = render(ShareArtwork, {
      props: {
        share: makeShare({ portraitUrl: PORTRAIT_URL }),
        portraitAlt: "Broken Mara",
        silhouette: dummySilhouette,
      },
    });
    await fireEvent.error(screen.getByRole("img", { name: "Broken Mara" }));
    await waitFor(() => {
      expect(screen.queryByRole("button")).toBeNull();
      expect(screen.getByTestId("silhouette-glyph")).toBeTruthy();
    });
    failedView.unmount();

    render(ShareArtwork, {
      props: {
        share: makeShare({ portraitUrl: PORTRAIT_URL }),
        portraitAlt: "Hidden Mara",
        silhouette: dummySilhouette,
        hidden: true,
      },
    });
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });
});

describe("ShareBanner", () => {
  beforeEach(() => {
    lightboxStore.close();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    lightboxStore.close();
    vi.restoreAllMocks();
  });

  it("opens lightboxStore with display URL, alt, and originRect on click, and falls back to title when alt is blank", async () => {
    const openSpy = vi.spyOn(lightboxStore, "open");
    vi.spyOn(libraryArtwork, "resolveAdventureCover").mockResolvedValue(
      makeAsset({ alt: "   " }),
    );
    const onunavailable = vi.fn();

    render(ShareBanner, {
      props: {
        active: true,
        illustrationId: "loc-fantasy-castle-02",
        theme: "fantasy",
        title: "The Bell Beneath the Crown",
        onunavailable,
      },
    });

    const btn = await screen.findByRole("button", {
      name: "View The Bell Beneath the Crown full size",
    });
    mockRect(btn, { x: 8, y: 12, width: 900, height: 386 });

    await fireEvent.click(btn);

    expect(openSpy).toHaveBeenCalledWith(
      DISPLAY_URL,
      "The Bell Beneath the Crown",
      { x: 8, y: 12, width: 900, height: 386 },
    );
    expect(onunavailable).not.toHaveBeenCalled();

    await fireEvent.error(
      screen.getByRole("img", { name: /AI illustration ·/ }),
    );
    await waitFor(() => {
      expect(onunavailable).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("button")).toBeNull();
    });
  });
});
