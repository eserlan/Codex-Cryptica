/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Page from "./+page.svelte";

const getShareMock = vi.hoisted(() => vi.fn());
const hasManagementTokenMock = vi.hoisted(() => vi.fn(() => false));
const revokeShareMock = vi.hoisted(() => vi.fn());
const trackMock = vi.hoisted(() => vi.fn());

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("$app/environment", () => ({
  browser: true,
}));

vi.mock("#lib/services/sharing/GeneratorShareService.js", () => ({
  generatorShareService: {
    get: getShareMock,
    revoke: revokeShareMock,
    hasManagementToken: hasManagementTokenMock,
  },
}));

vi.mock("#lib/services/sharing/generator-share-tracking.js", () => ({
  trackGeneratorShareClicked: trackMock,
  trackGeneratorShareGenerateClicked: trackMock,
  trackGeneratorShareLinkCopied: trackMock,
  trackGeneratorShareOpened: trackMock,
  trackGeneratorShareRemixClicked: trackMock,
  trackGeneratorShareCompleted: trackMock,
}));

const PORTRAIT_URL =
  "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-02-display-ebc65926c657.webp";

describe("Public share page (/share/[shareId])", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.head.innerHTML = "";
  });

  afterEach(() => {
    document.head.innerHTML = "";
  });

  it("renders a matched 3:4 portrait and sets SeoHead OG tags with portrait dimensions", async () => {
    getShareMock.mockResolvedValue({
      shareId: "npc-mara-venn-abc123",
      generatorId: "npc",
      title: "Mara Venn",
      createdAt: "2026-12-14T12:00:00Z",
      content: "*A watchful guide.*\n\nKnows every trail.",
      metadata: {
        description: "A watchful guide.",
        theme: "fantasy",
        labels: ["npc"],
        generatorPath: "/generators/npc",
        imageUrl: PORTRAIT_URL,
        portraitUrl: PORTRAIT_URL,
        portraitAlt: "Young ranger-scout in forest-green tunic.",
        imageWidth: 768,
        imageHeight: 1024,
        illustrationId: "npc-fantasy-traveller-02",
        silhouette: "character",
      },
    });

    render(Page, { props: { data: { shareId: "npc-mara-venn-abc123" } } });

    const img = await screen.findByRole("img", {
      name: "Young ranger-scout in forest-green tunic.",
    });
    expect(img.getAttribute("src")).toBe(PORTRAIT_URL);
    expect(img.getAttribute("width")).toBe("768");
    expect(img.getAttribute("height")).toBe("1024");
    expect(img.closest("figure")?.className).toContain("aspect-[3/4]");

    expect(
      document
        .querySelector('meta[property="og:image"]')
        ?.getAttribute("content"),
    ).toBe(PORTRAIT_URL);
    expect(
      document
        .querySelector('meta[property="og:image:width"]')
        ?.getAttribute("content"),
    ).toBe("768");
    expect(
      document
        .querySelector('meta[property="og:image:height"]')
        ?.getAttribute("content"),
    ).toBe("1024");
    expect(
      document.querySelector('meta[name="robots"]')?.getAttribute("content"),
    ).toBe("noindex, follow");
  });

  it("falls back cleanly to the silhouette glyph when the portrait image fails to load", async () => {
    getShareMock.mockResolvedValue({
      shareId: "npc-mara-broken-abc123",
      generatorId: "npc",
      title: "Mara Broken",
      createdAt: "2026-12-14T12:00:00Z",
      content: "Knows every trail.",
      metadata: {
        description: "Watchful guide.",
        theme: "fantasy",
        labels: ["npc"],
        generatorPath: "/generators/npc",
        imageUrl: PORTRAIT_URL,
        portraitUrl: PORTRAIT_URL,
        portraitAlt: "Portrait of Mara Broken.",
        imageWidth: 768,
        imageHeight: 1024,
        illustrationId: "npc-fantasy-traveller-02",
        silhouette: "character",
      },
    });

    render(Page, {
      props: { data: { shareId: "npc-mara-broken-abc123" } },
    });

    const img = await screen.findByRole("img", {
      name: "Portrait of Mara Broken.",
    });
    await fireEvent.error(img);

    await waitFor(() => {
      expect(
        screen.queryByRole("img", { name: "Portrait of Mara Broken." }),
      ).toBeNull();
      expect(screen.getByTestId("silhouette-glyph")).toBeTruthy();
    });
  });

  it("uses LibraryPicture illustrations-first mode when illustrationId is present without portraitUrl", async () => {
    getShareMock.mockResolvedValue({
      shareId: "tavern-green-lion-123456",
      generatorId: "tavern",
      title: "The Green Lion",
      createdAt: "2026-12-14T12:00:00Z",
      content: "A warm inn.",
      metadata: {
        description: "A warm inn.",
        theme: "fantasy",
        labels: ["tavern"],
        generatorPath: "/generators/tavern",
        imageUrl:
          "https://assets.codexcryptica.com/screenshots/generator-tavern.jpg",
        illustrationId: "loc-fantasy-castle-02",
        silhouette: "location",
      },
    });

    render(Page, { props: { data: { shareId: "tavern-green-lion-123456" } } });

    const img = await screen.findByRole("img", {
      name: /AI illustration · Torchlit great hall/,
    });
    expect(img.getAttribute("src")).toBe(
      "https://assets.codexcryptica.com/adventure-artwork/loc-fantasy-castle-02-display-22295dabe9e8.webp",
    );
  });

  it("rejects untrusted portraitUrl and imageUrl in runtime data and falls back to safe OG metadata", async () => {
    getShareMock.mockResolvedValue({
      shareId: "npc-evil-123456",
      generatorId: "npc",
      title: "Untrusted Share",
      createdAt: "2026-12-14T12:00:00Z",
      content: "Body",
      metadata: {
        description: "Body",
        theme: "fantasy",
        labels: ["npc"],
        generatorPath: "/generators/npc",
        imageUrl: "https://evil.example/og.jpg",
        portraitUrl: "https://evil.example/adventure-artwork/npc.webp",
        silhouette: "character",
      },
    });

    render(Page, { props: { data: { shareId: "npc-evil-123456" } } });
    await screen.findByRole("heading", { name: "Untrusted Share" });

    expect(screen.queryByRole("img", { name: /Untrusted Share/i })).toBeNull();
    expect(
      document
        .querySelector('meta[property="og:image"]')
        ?.getAttribute("content"),
    ).toBe(
      "https://assets.codexcryptica.com/screenshots/living-lore-graph.png",
    );
  });
});
