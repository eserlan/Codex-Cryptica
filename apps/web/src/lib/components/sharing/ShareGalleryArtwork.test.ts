/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
import type { PublicShareGalleryItem } from "schema";
import * as libraryArtwork from "#lib/services/library-artwork.js";
import { lightboxStore } from "#lib/stores/ui/lightbox.svelte.js";
import ShareGalleryArtwork from "./ShareGalleryArtwork.svelte";
import ShareGalleryCard from "./ShareGalleryCard.svelte";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

const PORTRAIT_URL =
  "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-02-display-ebc65926c657.webp";
const LEGACY_IMAGE_URL =
  "https://assets.codexcryptica.com/screenshots/generator-tavern.jpg";
const PREVIEW_URL =
  "https://assets.codexcryptica.com/adventure-artwork/loc-fantasy-castle-02-preview-111111111111.webp";
const DISPLAY_URL =
  "https://assets.codexcryptica.com/adventure-artwork/loc-fantasy-castle-02-display-222222222222.webp";

function makeItem(
  metadata: Partial<PublicShareGalleryItem["metadata"]> = {},
  overrides: Partial<PublicShareGalleryItem> = {},
): PublicShareGalleryItem {
  return {
    shareId: "npc-mara-venn-abc123",
    generatorId: "npc",
    title: "Mara Venn",
    createdAt: "2026-12-16T12:00:00.000Z",
    viewCount: 7,
    featured: false,
    ...overrides,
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

describe("ShareGalleryArtwork", () => {
  beforeEach(() => {
    lightboxStore.close();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    lightboxStore.close();
    vi.restoreAllMocks();
  });

  it("opens lightboxStore with portraitUrl, alt, and originRect when clicking a portrait", async () => {
    const openSpy = vi.spyOn(lightboxStore, "open");
    render(ShareGalleryArtwork, {
      props: {
        item: makeItem({
          portraitUrl: PORTRAIT_URL,
          portraitAlt: "Ranger portrait",
        }),
        resolvedThemeId: "fantasy",
      },
    });

    const btn = screen.getByRole("button", {
      name: "View Ranger portrait full size",
    });
    expect(btn.className).toContain("pointer-events-auto");
    expect(btn.className).toContain("z-10");
    mockRect(btn, { x: 12, y: 24, width: 320, height: 200 });

    await fireEvent.click(btn);

    expect(openSpy).toHaveBeenCalledWith(PORTRAIT_URL, "Ranger portrait", {
      x: 12,
      y: 24,
      width: 320,
      height: 200,
    });
  });

  it("opens lightboxStore with legacy imageUrl, fallback title, and originRect", async () => {
    const openSpy = vi.spyOn(lightboxStore, "open");
    render(ShareGalleryArtwork, {
      props: {
        item: makeItem(
          { imageUrl: LEGACY_IMAGE_URL },
          {
            shareId: "tavern-anchor-1",
            generatorId: "tavern",
            title: "The Gilded Anchor",
          },
        ),
        resolvedThemeId: "pirate",
      },
    });

    const btn = screen.getByRole("button", {
      name: "View The Gilded Anchor full size",
    });
    mockRect(btn, { x: 40, y: 60, width: 300, height: 188 });

    await fireEvent.click(btn);

    expect(openSpy).toHaveBeenCalledWith(
      LEGACY_IMAGE_URL,
      "The Gilded Anchor",
      {
        x: 40,
        y: 60,
        width: 300,
        height: 188,
      },
    );
  });

  it("opens lightboxStore with display variant URL for LibraryPicture and hides button if image fails", async () => {
    const openSpy = vi.spyOn(lightboxStore, "open");
    vi.spyOn(libraryArtwork, "resolveLibraryArt").mockResolvedValue({
      asset: makeAsset(),
    });

    render(ShareGalleryArtwork, {
      props: {
        item: makeItem(
          { illustrationId: "loc-fantasy-castle-02" },
          { shareId: "tavern-hall-1", generatorId: "tavern" },
        ),
        resolvedThemeId: "fantasy",
      },
    });

    const img = await screen.findByRole("img", {
      name: "AI illustration · Torchlit great hall",
    });
    expect(img.getAttribute("src")).toBe(PREVIEW_URL);

    const btn = await screen.findByRole("button", {
      name: "View Torchlit great hall full size",
    });
    mockRect(btn, { x: 10, y: 20, width: 280, height: 175 });

    await fireEvent.click(btn);

    expect(openSpy).toHaveBeenCalledWith(DISPLAY_URL, "Torchlit great hall", {
      x: 10,
      y: 20,
      width: 280,
      height: 175,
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

  it("falls back to preview variant URL when display variant URL is empty", async () => {
    const openSpy = vi.spyOn(lightboxStore, "open");
    vi.spyOn(libraryArtwork, "resolveLibraryArt").mockResolvedValue({
      asset: makeAsset({ displayUrl: "" }),
    });

    render(ShareGalleryArtwork, {
      props: {
        item: makeItem({ illustrationId: "loc-fantasy-castle-02" }),
        resolvedThemeId: "fantasy",
      },
    });

    const btn = await screen.findByRole("button", {
      name: "View Torchlit great hall full size",
    });
    mockRect(btn, { x: 5, y: 6, width: 100, height: 62 });

    await fireEvent.click(btn);

    expect(openSpy).toHaveBeenCalledWith(PREVIEW_URL, "Torchlit great hall", {
      x: 5,
      y: 6,
      width: 100,
      height: 62,
    });
  });

  it("does not render a lightbox button for silhouette fallback, sparkles fallback, failed portrait load, or glyph-only LibraryPicture", async () => {
    const silhouetteView = render(ShareGalleryArtwork, {
      props: {
        item: makeItem({ silhouette: "location" }),
        resolvedThemeId: "fantasy",
      },
    });
    expect(screen.getByTestId("silhouette-glyph")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    silhouetteView.unmount();

    const sparklesView = render(ShareGalleryArtwork, {
      props: {
        item: makeItem(
          { silhouette: undefined, labels: [] },
          { generatorId: "unknown-generator", title: "Mystery" },
        ),
        resolvedThemeId: "fantasy",
      },
    });
    expect(screen.queryByRole("button")).toBeNull();
    sparklesView.unmount();

    const failedView = render(ShareGalleryArtwork, {
      props: {
        item: makeItem({
          portraitUrl: PORTRAIT_URL,
          portraitAlt: "Broken portrait",
        }),
        resolvedThemeId: "fantasy",
      },
    });
    await fireEvent.error(screen.getByRole("img", { name: "Broken portrait" }));
    await waitFor(() => {
      expect(screen.queryByRole("button")).toBeNull();
    });
    failedView.unmount();

    vi.spyOn(libraryArtwork, "resolveLibraryArt").mockResolvedValue({});
    render(ShareGalleryArtwork, {
      props: {
        item: makeItem({ illustrationId: "missing-asset" }),
        resolvedThemeId: "fantasy",
      },
    });
    await waitFor(() => {
      expect(libraryArtwork.resolveLibraryArt).toHaveBeenCalled();
    });
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("layers the gallery card artwork button above the stretched card link and stops click propagation", async () => {
    const openSpy = vi.spyOn(lightboxStore, "open");
    render(ShareGalleryCard, {
      props: {
        item: makeItem({
          portraitUrl: PORTRAIT_URL,
          portraitAlt: "Ranger portrait",
        }),
      },
    });

    const cardLink = screen.getByRole("link", { name: "Open Mara Venn" });
    const zoomBtn = screen.getByRole("button", {
      name: "View Ranger portrait full size",
    });
    expect(cardLink.className).toContain("z-0");
    expect(zoomBtn.className).toContain("z-10");
    expect(zoomBtn.className).toContain("pointer-events-auto");

    const cardLinkClickSpy = vi.fn((event: MouseEvent) =>
      event.preventDefault(),
    );
    cardLink.addEventListener("click", cardLinkClickSpy);

    const clickEvent = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
    });
    const stopPropagationSpy = vi.spyOn(clickEvent, "stopPropagation");
    zoomBtn.dispatchEvent(clickEvent);
    await waitFor(() => {
      expect(openSpy).toHaveBeenCalledTimes(1);
    });
    expect(stopPropagationSpy).toHaveBeenCalledTimes(1);
    expect(cardLinkClickSpy).not.toHaveBeenCalled();
  });
});
