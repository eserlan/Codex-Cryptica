/** @vitest-environment jsdom */
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publicThemeStore } from "#lib/stores/public-theme.svelte.js";
import * as libraryArtwork from "#lib/services/library-artwork.js";
import { pendingAdventurePackageService } from "#lib/services/adventure/pending-adventure-package.js";
import { ADVENTURE_JSON_V1_FORMAT_VERSION } from "@codex/adventure-engine";
import ShareAdventureModule from "./ShareAdventureModule.svelte";
import Page from "./+page.svelte";

const getShareMock = vi.hoisted(() => vi.fn());
const listPublicMock = vi.hoisted(() =>
  vi.fn(async () => ({ items: [] as unknown[], cursor: null })),
);
const hasManagementTokenMock = vi.hoisted(() => vi.fn(() => false));
const revokeShareMock = vi.hoisted(() => vi.fn());
const updateVisibilityMock = vi.hoisted(() => vi.fn());
const trackMock = vi.hoisted(() => vi.fn());
const gotoMock = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("$app/navigation", () => ({
  goto: gotoMock,
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("$app/environment", () => ({
  browser: true,
  dev: false,
}));

vi.mock("$app/env", () => ({
  browser: true,
  dev: false,
}));

vi.mock("#lib/services/sharing/GeneratorShareService.js", () => ({
  generatorShareService: {
    get: getShareMock,
    listPublic: listPublicMock,
    revoke: revokeShareMock,
    updateVisibility: updateVisibilityMock,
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
    listPublicMock.mockResolvedValue({ items: [], cursor: null });
    localStorage.clear();
    sessionStorage.clear();
    publicThemeStore.clear();
    document.head.innerHTML = "";
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    publicThemeStore.clear();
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

    const img = await screen.findByRole(
      "img",
      {
        name: /AI illustration · Torchlit great hall/,
      },
      { timeout: 5000 },
    );
    expect(img.getAttribute("src")).toMatch(
      /^https:\/\/assets\.codexcryptica\.com\/adventure-artwork\/loc-fantasy-castle-02-preview-/,
    );
    // A bounded thumbnail beside the title, so phones keep the title in view.
    const thumb = screen.getByTestId("share-illustration-thumb");
    expect(thumb.contains(img)).toBe(true);
    expect(thumb.className).toContain("w-28");
    expect(thumb.className).toContain("shrink-0");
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

  it("applies the shared result theme when metadata.theme is a theme ID", async () => {
    const setThemeSpy = vi.spyOn(publicThemeStore, "setTheme");
    getShareMock.mockResolvedValue({
      shareId: "npc-id-theme-123456",
      generatorId: "npc",
      title: "Elara Vance",
      createdAt: "2026-12-14T12:00:00Z",
      content: "A wandering mage.",
      metadata: {
        description: "A wandering mage.",
        theme: "fantasy",
        labels: ["npc"],
        generatorPath: "/generators/npc",
      },
    });

    render(Page, { props: { data: { shareId: "npc-id-theme-123456" } } });
    await screen.findByRole("heading", { name: "Elara Vance" });

    await waitFor(() => {
      expect(setThemeSpy).toHaveBeenCalledWith("fantasy");
      expect(publicThemeStore.themeId).toBe("fantasy");
    });
    setThemeSpy.mockRestore();
  });

  it("resolves and applies the shared result theme when metadata.theme is a display label", async () => {
    const setThemeSpy = vi.spyOn(publicThemeStore, "setTheme");
    const resolveArtSpy = vi.spyOn(libraryArtwork, "resolveLibraryArt");
    getShareMock.mockResolvedValue({
      shareId: "tavern-label-theme-123456",
      generatorId: "tavern",
      title: "The Rusty Flagon",
      createdAt: "2026-12-14T12:00:00Z",
      content: "A lantern-lit tavern.",
      metadata: {
        description: "A lantern-lit tavern.",
        theme: "Classic Fantasy",
        labels: ["tavern"],
        generatorPath: "/generators/tavern",
        illustrationId: "loc-fantasy-castle-02",
        silhouette: "location",
      },
    });

    render(Page, { props: { data: { shareId: "tavern-label-theme-123456" } } });
    await screen.findByRole("heading", { name: "The Rusty Flagon" });

    await waitFor(() => {
      expect(setThemeSpy).toHaveBeenCalledWith("fantasy");
      expect(publicThemeStore.themeId).toBe("fantasy");
      expect(resolveArtSpy).toHaveBeenCalledWith(
        expect.objectContaining({ illustrationId: "loc-fantasy-castle-02" }),
        "fantasy",
        "illustrations-first",
      );
    });
    resolveArtSpy.mockRestore();
    setThemeSpy.mockRestore();
  });

  it.each([
    { label: "missing", theme: undefined },
    { label: "unknown", theme: "Not A Real Theme" },
  ])(
    "does not crash or apply an invalid theme when metadata.theme is $label",
    async ({ theme }) => {
      publicThemeStore.setTheme("pirate");
      const setThemeSpy = vi.spyOn(publicThemeStore, "setTheme");
      getShareMock.mockResolvedValue({
        shareId: "npc-fallback-theme-123456",
        generatorId: "npc",
        title: "Nameless Guide",
        createdAt: "2026-12-14T12:00:00Z",
        content: "Body",
        metadata: {
          description: "Body",
          ...(theme !== undefined ? { theme } : {}),
          labels: ["npc"],
          generatorPath: "/generators/npc",
        },
      });

      render(Page, {
        props: { data: { shareId: "npc-fallback-theme-123456" } },
      });
      await screen.findByRole("heading", { name: "Nameless Guide" });

      expect(setThemeSpy).not.toHaveBeenCalled();
      expect(publicThemeStore.themeId).toBe("pirate");
      setThemeSpy.mockRestore();
    },
  );

  it("gives Morgwen's share the winter villain skin and no other share", async () => {
    getShareMock.mockResolvedValue({
      shareId: "bbeg-generator-morgwen-the-unmaking-d9145a",
      generatorId: "bbeg-generator",
      title: "Morgwen, the Unmaking",
      createdAt: "2026-12-18T12:00:00Z",
      content: "A winter demon.",
      metadata: {
        description: "A winter demon.",
        theme: "Classic Fantasy",
        labels: ["villain"],
        generatorPath: "/generators/bbeg-generator",
      },
    });

    render(Page, {
      props: {
        data: { shareId: "bbeg-generator-morgwen-the-unmaking-d9145a" },
      },
    });
    await screen.findByRole("heading", { name: "Morgwen, the Unmaking" });

    expect(document.querySelector("main")?.className).toContain(
      "winter-villain-share",
    );
    expect(
      screen.getByText("Winter villain · Naughty-list edition"),
    ).toBeTruthy();
  });

  it("does not apply the winter villain skin to other shares", async () => {
    getShareMock.mockResolvedValue({
      shareId: "bbeg-generator-other-villain-a1b2c3",
      generatorId: "bbeg-generator",
      title: "Other Villain",
      createdAt: "2026-12-18T12:00:00Z",
      content: "A summer demon.",
      metadata: {
        description: "A summer demon.",
        theme: "Classic Fantasy",
        labels: ["villain"],
        generatorPath: "/generators/bbeg-generator",
      },
    });

    render(Page, {
      props: { data: { shareId: "bbeg-generator-other-villain-a1b2c3" } },
    });
    await screen.findByRole("heading", { name: "Other Villain" });

    expect(document.querySelector("main")?.className).not.toContain(
      "winter-villain-share",
    );
    expect(
      screen.queryByText("Winter villain · Naughty-list edition"),
    ).toBeNull();
  });

  it("renders links to related shares in the content and strips unsafe ones", async () => {
    getShareMock.mockResolvedValue({
      shareId: "bbeg-generator-linked-villain-a1b2c3",
      generatorId: "bbeg-generator",
      title: "Linked Villain",
      createdAt: "2026-12-18T12:00:00Z",
      content:
        "The trail leads to [Dorin Vask](/share/bbeg-generator-dorin-vask-de8103) and [a trap](javascript:alert(1)).",
      metadata: {
        description: "A villain with friends.",
        theme: "Classic Fantasy",
        labels: ["villain"],
        generatorPath: "/generators/bbeg-generator",
      },
    });

    render(Page, {
      props: { data: { shareId: "bbeg-generator-linked-villain-a1b2c3" } },
    });
    await screen.findByRole("heading", { name: "Linked Villain" });

    const content = screen.getByRole("region", {
      name: "Shared generated result",
    });
    const npcLink = within(content).getByRole("link", { name: "Dorin Vask" });
    expect(npcLink.getAttribute("href")).toBe(
      "/share/bbeg-generator-dorin-vask-de8103",
    );
    expect(content.querySelector('a[href^="javascript:"]')).toBeNull();
  });

  it("lets the share owner toggle public visibility when management token exists and hides controls otherwise", async () => {
    hasManagementTokenMock.mockReturnValue(true);
    getShareMock.mockResolvedValue({
      shareId: "npc-owner-123456",
      generatorId: "npc",
      title: "Owner Guide",
      createdAt: "2026-12-16T12:00:00Z",
      content: "Body",
      isPublic: false,
      moderationStatus: "none",
      metadata: {
        description: "Body",
        theme: "fantasy",
        generatorPath: "/generators/npc",
      },
    });
    updateVisibilityMock
      .mockResolvedValueOnce({
        shareId: "npc-owner-123456",
        isPublic: true,
        moderationStatus: "approved",
      })
      .mockRejectedValueOnce(new Error("Request failed"));

    render(Page, { props: { data: { shareId: "npc-owner-123456" } } });
    await screen.findByRole("heading", { name: "Owner Guide" });
    expect(screen.getByText("Unlisted")).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "Make public" }));
    expect(updateVisibilityMock).toHaveBeenCalledWith("npc-owner-123456", true);
    expect(await screen.findByText("Public gallery")).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("button", { name: "Make unlisted" }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Request failed",
    );
  });

  it("hides gallery visibility controls for legacy R2-only shares while keeping revoke available", async () => {
    hasManagementTokenMock.mockReturnValue(true);
    getShareMock.mockResolvedValue({
      shareId: "npc-legacy-abc123",
      generatorId: "npc",
      title: "Legacy Guide",
      createdAt: "2026-10-01T00:00:00Z",
      content: "Body",
      metadata: {
        description: "Body",
        generatorPath: "/generators/npc",
      },
    });

    render(Page, { props: { data: { shareId: "npc-legacy-abc123" } } });
    await screen.findByRole("heading", { name: "Legacy Guide" });

    expect(
      screen.getByRole("button", { name: "Revoke this share" }),
    ).toBeTruthy();
    expect(screen.queryByText("Unlisted")).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Make public|Make unlisted/i }),
    ).toBeNull();
  });
  describe("adventure cover banner (#6092)", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    const adventureShare = (metadata: Record<string, unknown> = {}) => ({
      shareId: "adventure-generator-bell-45e374",
      generatorId: "adventure-generator",
      title: "The Bell Beneath the Crown",
      createdAt: "2026-12-19T12:00:00Z",
      content: "A cursed bell.",
      metadata: {
        description: "A cursed bell.",
        theme: "fantasy",
        labels: ["adventure"],
        generatorPath: "/generators/adventure-generator",
        silhouette: "location",
        ...metadata,
      },
    });
    const banner = () =>
      screen.findByRole(
        "img",
        { name: /AI illustration ·/ },
        { timeout: 5000 },
      );

    it("shows the stored location illustration as a wide banner", async () => {
      getShareMock.mockResolvedValue(
        adventureShare({ illustrationId: "loc-fantasy-castle-02" }),
      );
      render(Page, {
        props: { data: { shareId: "adventure-generator-bell-45e374" } },
      });
      const img = await banner();
      expect(img.getAttribute("src")).toContain(
        "loc-fantasy-castle-02-display",
      );
      expect(img.className).toContain("aspect-video");
      expect(screen.queryByTestId("silhouette-glyph")).toBeNull();
    });

    it("falls back to a genre atmosphere cover when the share has no illustration", async () => {
      getShareMock.mockResolvedValue(adventureShare());
      render(Page, {
        props: { data: { shareId: "adventure-generator-bell-45e374" } },
      });
      const img = await banner();
      expect(img.getAttribute("src")).toMatch(
        /\/adventure-artwork\/atmo-fantasy-/,
      );
    });

    it("returns to the usual thumbnail when the banner image fails to load", async () => {
      getShareMock.mockResolvedValue(adventureShare());
      render(Page, {
        props: { data: { shareId: "adventure-generator-bell-45e374" } },
      });
      await fireEvent.error(await banner());
      await waitFor(() =>
        expect(
          screen.queryByRole("img", { name: /AI illustration ·/ }),
        ).toBeNull(),
      );
      expect(await screen.findByTestId("silhouette-glyph")).toBeTruthy();
    });

    it("returns to the usual thumbnail when no cover resolves", async () => {
      vi.spyOn(libraryArtwork, "resolveAdventureCover").mockResolvedValue(
        undefined,
      );
      getShareMock.mockResolvedValue(adventureShare());
      render(Page, {
        props: { data: { shareId: "adventure-generator-bell-45e374" } },
      });
      expect(await screen.findByTestId("silhouette-glyph")).toBeTruthy();
      expect(
        screen.queryByRole("img", { name: /AI illustration ·/ }),
      ).toBeNull();
    });

    it("keeps non-adventure shares on the thumbnail without a banner", async () => {
      const spy = vi.spyOn(libraryArtwork, "resolveAdventureCover");
      getShareMock.mockResolvedValue({
        ...adventureShare(),
        generatorId: "tavern",
        shareId: "tavern-green-lion-123456",
      });
      render(Page, {
        props: { data: { shareId: "tavern-green-lion-123456" } },
      });
      await screen.findByRole("heading", {
        name: "The Bell Beneath the Crown",
      });
      expect(spy).not.toHaveBeenCalled();
    });

    it("renders ShareBanner for one-shot-adventure-generator shares (stored, legacy fallback, and error fallback)", async () => {
      const oneShotShare = (metadata: Record<string, unknown> = {}) => ({
        ...adventureShare(metadata),
        shareId: "one-shot-adventure-generator-waterwright-04196b",
        generatorId: "one-shot-adventure-generator",
        metadata: {
          ...adventureShare(metadata).metadata,
          generatorPath: "/generators/one-shot-adventure-generator",
        },
      });

      getShareMock.mockResolvedValueOnce(
        oneShotShare({ illustrationId: "loc-fantasy-castle-02" }),
      );
      const view = render(Page, {
        props: {
          data: {
            shareId: "one-shot-adventure-generator-waterwright-04196b",
          },
        },
      });
      const storedImg = await banner();
      expect(storedImg.getAttribute("src")).toContain(
        "loc-fantasy-castle-02-display",
      );
      expect(storedImg.className).toContain("aspect-video");

      getShareMock.mockResolvedValueOnce(oneShotShare());
      await view.rerender({
        data: { shareId: "one-shot-adventure-generator-legacy-111111" },
      });
      const legacyImg = await banner();
      expect(legacyImg.getAttribute("src")).toMatch(
        /\/adventure-artwork\/atmo-fantasy-/,
      );

      await fireEvent.error(legacyImg);
      await waitFor(() =>
        expect(
          screen.queryByRole("img", { name: /AI illustration ·/ }),
        ).toBeNull(),
      );
      expect(await screen.findByTestId("silhouette-glyph")).toBeTruthy();
    });
  });

  describe("More like this discovery links (#6235)", () => {
    function publicItem(shareId: string, title: string, generatorId = "npc") {
      return {
        shareId,
        generatorId,
        title,
        createdAt: "2026-12-16T12:00:00.000Z",
        viewCount: 3,
        featured: false,
        metadata: {
          description: `${title} summary.`,
          theme: "fantasy",
          labels: [generatorId],
          generatorPath: `/generators/${generatorId}`,
        },
      };
    }

    it("renders up to 3 other public shares from the same generator, excludes current share, and links to filtered gallery", async () => {
      getShareMock.mockResolvedValue({
        shareId: "npc-current-111111",
        generatorId: "npc",
        title: "Current NPC",
        createdAt: "2026-12-16T12:00:00.000Z",
        content: "Body",
        isPublic: true,
        moderationStatus: "approved",
        metadata: {
          description: "Body",
          theme: "fantasy",
          generatorPath: "/generators/npc",
        },
      });
      listPublicMock.mockResolvedValueOnce({
        items: [
          publicItem("npc-current-111111", "Current NPC"),
          publicItem("npc-one-222222", "First Match"),
          publicItem("npc-two-333333", "Second Match"),
          publicItem("npc-three-444444", "Third Match"),
          publicItem("npc-four-555555", "Fourth Match"),
        ],
        cursor: null,
      });

      render(Page, { props: { data: { shareId: "npc-current-111111" } } });

      const heading = await screen.findByRole("heading", {
        name: "More like this",
      });
      const section = heading.closest("section")!;
      expect(listPublicMock).toHaveBeenCalledWith({
        generatorId: "npc",
        limit: 4,
      });
      expect(within(section).queryByText("Current NPC")).toBeNull();
      expect(within(section).getByText("First Match")).toBeTruthy();
      expect(within(section).getByText("Second Match")).toBeTruthy();
      expect(within(section).getByText("Third Match")).toBeTruthy();
      expect(within(section).queryByText("Fourth Match")).toBeNull();

      const browseLink = within(section).getByRole("link", {
        name: /Browse the gallery/i,
      });
      expect(browseLink.getAttribute("href")).toBe("/shares?generator=npc");
    });

    it("shows public matches on unlisted share pages while excluding the unlisted share itself", async () => {
      getShareMock.mockResolvedValue({
        shareId: "npc-unlisted-111111",
        generatorId: "npc",
        title: "Unlisted NPC",
        createdAt: "2026-12-16T12:00:00.000Z",
        content: "Body",
        isPublic: false,
        moderationStatus: "none",
        metadata: {
          description: "Body",
          theme: "fantasy",
          generatorPath: "/generators/npc",
        },
      });
      listPublicMock.mockResolvedValueOnce({
        items: [publicItem("npc-public-222222", "Public Sibling")],
        cursor: null,
      });

      render(Page, { props: { data: { shareId: "npc-unlisted-111111" } } });

      const heading = await screen.findByRole("heading", {
        name: "More like this",
      });
      const section = heading.closest("section")!;
      expect(within(section).getByText("Public Sibling")).toBeTruthy();
    });

    it("hides More like this when only the current share matches or when listPublic fails", async () => {
      getShareMock.mockResolvedValue({
        shareId: "npc-solo-111111",
        generatorId: "npc",
        title: "Solo NPC",
        createdAt: "2026-12-16T12:00:00.000Z",
        content: "Body",
        metadata: {
          description: "Body",
          theme: "fantasy",
          generatorPath: "/generators/npc",
        },
      });
      listPublicMock.mockResolvedValueOnce({
        items: [publicItem("npc-solo-111111", "Solo NPC")],
        cursor: null,
      });

      const view = render(Page, {
        props: { data: { shareId: "npc-solo-111111" } },
      });
      await screen.findByRole("heading", { name: "Solo NPC" });
      await Promise.resolve();
      expect(
        screen.queryByRole("heading", { name: "More like this" }),
      ).toBeNull();
      expect(
        screen.queryByRole("link", { name: /Browse the gallery/i }),
      ).toBeNull();

      listPublicMock.mockRejectedValueOnce(new Error("Network failure"));
      getShareMock.mockResolvedValueOnce({
        shareId: "npc-error-222222",
        generatorId: "npc",
        title: "Error Fallback NPC",
        createdAt: "2026-12-16T12:00:00.000Z",
        content: "Body",
        metadata: {
          description: "Body",
          theme: "fantasy",
          generatorPath: "/generators/npc",
        },
      });
      await view.rerender({ data: { shareId: "npc-error-222222" } });
      await screen.findByRole("heading", { name: "Error Fallback NPC" });
      await Promise.resolve();
      expect(
        screen.queryByRole("heading", { name: "More like this" }),
      ).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("discards stale listPublic responses on rapid route navigation", async () => {
      let resolveFirst!: (value: { items: unknown[]; cursor: null }) => void;
      listPublicMock
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveFirst = resolve;
            }),
        )
        .mockResolvedValueOnce({
          items: [publicItem("tavern-two-222222", "Fresh Tavern", "tavern")],
          cursor: null,
        });

      getShareMock
        .mockResolvedValueOnce({
          shareId: "npc-first-111111",
          generatorId: "npc",
          title: "First Share",
          createdAt: "2026-12-16T12:00:00.000Z",
          content: "Body",
          metadata: {
            description: "Body",
            theme: "fantasy",
            generatorPath: "/generators/npc",
          },
        })
        .mockResolvedValueOnce({
          shareId: "tavern-second-111111",
          generatorId: "tavern",
          title: "Second Share",
          createdAt: "2026-12-16T12:00:00.000Z",
          content: "Body",
          metadata: {
            description: "Body",
            theme: "fantasy",
            generatorPath: "/generators/tavern",
          },
        });

      const view = render(Page, {
        props: { data: { shareId: "npc-first-111111" } },
      });
      await screen.findByRole("heading", { name: "First Share" });

      await view.rerender({ data: { shareId: "tavern-second-111111" } });
      await screen.findByRole("heading", { name: "Second Share" });
      await screen.findByText("Fresh Tavern");

      resolveFirst({
        items: [publicItem("npc-stale-999999", "Stale NPC", "npc")],
        cursor: null,
      });
      await Promise.resolve();
      await Promise.resolve();

      expect(screen.getByText("Fresh Tavern")).toBeTruthy();
      expect(screen.queryByText("Stale NPC")).toBeNull();
    });
  });

  describe("structured #6420 adventure spoiler gate (#6422)", () => {
    const STRUCTURED_SHARE_CONTENT = [
      "# The Drowned Quay",
      "*A desperate harbour rescue before midnight high tide.*",
      "Labels: adventure, classic-fantasy",
      "",
      "## Initial Situation",
      "**Cold Open:** Salt spray whips across Ash Pier as the warning bell tolls.",
      "",
      "## Primary Objective & Pressure",
      "Reach Tide Vault and seal the floodgate before midnight.",
      "",
      "| Clock | Value |",
      "| --- | --- |",
      "| Mode | time (hours) |",
      "| Length | 8 hours |",
      "",
      "| From | To | Dir | Cost | Status |",
      "| --- | --- | --- | --- | --- |",
      "| Ash Pier | Tide Vault | -> | 4h | locked (Brass Tide-Key) |",
      "",
      "*Fastest route to Tide Vault: 4 hours (4 hours spare).*",
      "",
      "## Adventure Hooks",
      "- **Sinking Berth**: Your cutter is chained inside the lower harbour.",
      "",
      "## GM Briefing",
      "**GM Note:** GM_CANARY_NOTE",
      "",
      "**Hidden Truth:** GM_CANARY_TRUTH",
      "",
      "**Villain Motive:** GM_CANARY_MOTIVE",
      "",
      "**Midpoint Turn:** GM_CANARY_MIDPOINT",
      "",
      "## Key Locations",
      "- **Secret Cavern**: GM_CANARY_LOCATION",
      "",
      "## Important NPCs & Factions",
      "- **Harbourmaster Pell**: Port official.",
      "  - **Secret:** GM_CANARY_NPC_SECRET",
      "  - **Leverage:** Owes sixty sovereigns to the Dock Guild.",
      "",
      "## Threats & Antagonists",
      "- **Rising Tide**: GM_CANARY_THREAT",
      "",
      "## Clues, Secrets & Discoveries",
      "- **Brass Tide-Key**: GM_CANARY_CLUE",
      "",
      "### Escalation & Act Beats",
      "- **Act I**: GM_CANARY_ESCALATION",
      "",
      "### Climax Crucible",
      "- **Flooded Vault**: GM_CANARY_CLIMAX",
      "",
      "### Complications & Escalating Pressures",
      "- **Welded Bulkheads**: GM_CANARY_COMPLICATION",
      "",
      "### Rewards & Stakes",
      "- **Harbour Charter**: GM_CANARY_REWARD",
      "",
      "### Possible Outcomes",
      "- **Vault Sealed**: GM_CANARY_OUTCOME",
    ].join("\n");

    it("mounts only player pitch, hooks, objective, and clock before reveal and hides GM text + Routes", async () => {
      getShareMock.mockResolvedValue({
        shareId: "adventure-drowned-quay-abc123",
        generatorId: "adventure-generator",
        title: "The Drowned Quay",
        createdAt: "2026-12-26T12:00:00Z",
        content: STRUCTURED_SHARE_CONTENT,
        metadata: {
          description: "A desperate harbour rescue before midnight high tide.",
          theme: "fantasy",
          labels: ["adventure", "classic-fantasy"],
          generatorPath: "/generators/adventure-generator",
        },
      });

      const { container } = render(Page, {
        props: { data: { shareId: "adventure-drowned-quay-abc123" } },
      });

      const gate = await screen.findByTestId("share-spoiler-gate");
      expect(gate.textContent).toContain(
        "Visual only — the full module text is sent to this browser.",
      );

      // Player pitch is visible
      expect(container.textContent).toContain(
        "Salt spray whips across Ash Pier",
      );
      expect(container.textContent).toContain(
        "Reach Tide Vault and seal the floodgate before midnight.",
      );
      expect(container.textContent).toContain("8 hours");
      expect(container.textContent).toContain("Sinking Berth");

      // Routes & GM material are NOT mounted in DOM before reveal
      for (const canary of [
        "Fastest route to Tide Vault",
        "From",
        "GM_CANARY_NOTE",
        "GM_CANARY_TRUTH",
        "GM_CANARY_MOTIVE",
        "GM_CANARY_MIDPOINT",
        "GM_CANARY_LOCATION",
        "GM_CANARY_NPC_SECRET",
        "GM_CANARY_THREAT",
        "GM_CANARY_CLUE",
        "GM_CANARY_ESCALATION",
        "GM_CANARY_CLIMAX",
        "GM_CANARY_COMPLICATION",
        "GM_CANARY_REWARD",
        "GM_CANARY_OUTCOME",
      ]) {
        expect(container.textContent).not.toContain(canary);
      }

      // Click reveal -> full structured module mounts with GM Briefing toggle & NPC secrets
      await fireEvent.click(
        screen.getByRole("button", { name: "Reveal GM material (Spoilers)" }),
      );

      const revealed = await screen.findByTestId("share-adventure-revealed");
      expect(revealed.textContent).toContain("GM_CANARY_TRUTH");
      expect(revealed.textContent).toContain("GM_CANARY_NPC_SECRET");
      expect(revealed.textContent).toContain("Fastest route to Tide Vault");
      expect(revealed.textContent).toContain("GM_CANARY_OUTCOME");

      // One control covers all GM material: the briefing has no second toggle
      expect(
        screen.queryByRole("button", { name: "Hide GM Spoilers" }),
      ).toBeNull();
      expect(revealed.textContent).toContain("Owes sixty sovereigns");

      // Re-hide gate removes GM material from DOM again
      await fireEvent.click(
        screen.getByRole("button", { name: "Hide GM material again" }),
      );
      expect(await screen.findByTestId("share-spoiler-gate")).toBeTruthy();
      expect(container.textContent).not.toContain("GM_CANARY_OUTCOME");
    });

    it("mounts zero handoff links pre-reveal and live spoiler-safe links post-reveal (#6423)", async () => {
      getShareMock.mockResolvedValue({
        shareId: "adventure-drowned-quay-handoffs",
        generatorId: "adventure-generator",
        title: "The Drowned Quay",
        createdAt: "2026-12-26T12:00:00Z",
        content: STRUCTURED_SHARE_CONTENT,
        metadata: {
          description: "A desperate harbour rescue before midnight high tide.",
          theme: "fantasy",
          labels: ["adventure", "classic-fantasy"],
          generatorPath: "/generators/adventure-generator",
        },
      });

      render(Page, {
        props: { data: { shareId: "adventure-drowned-quay-handoffs" } },
      });

      await screen.findByTestId("share-spoiler-gate");
      expect(
        screen.queryByRole("link", { name: /Flesh out .* in NPC Generator/i }),
      ).toBeNull();
      expect(
        screen.queryByRole("link", { name: /Build Encounter/i }),
      ).toBeNull();
      expect(screen.queryByRole("link", { name: /Build Dungeon/i })).toBeNull();

      await fireEvent.click(
        screen.getByRole("button", { name: "Reveal GM material (Spoilers)" }),
      );
      await screen.findByTestId("share-adventure-revealed");

      const npcLink = screen.getByRole("link", {
        name: "Flesh out Harbourmaster Pell in NPC Generator",
      });
      const encLink = screen.getByRole("link", {
        name: "Build Encounter at Secret Cavern in Encounter Generator",
      });
      const dunLink = screen.getByRole("link", {
        name: "Build Dungeon for Secret Cavern in Dungeon Generator",
      });

      expect(npcLink.getAttribute("href")).toMatch(/^\/generators\/npc\?/);
      expect(npcLink.getAttribute("href")).toContain(
        "handoffTheme=Classic+Fantasy",
      );
      expect(npcLink.getAttribute("href")).toContain("GM_CANARY_NPC_SECRET");
      expect(encLink.getAttribute("href")).toMatch(
        /^\/generators\/encounter\?/,
      );
      expect(dunLink.getAttribute("href")).toMatch(
        /^\/generators\/dungeon-generator\?/,
      );

      expect(npcLink.getAttribute("href")).toContain("Owes+sixty+sovereigns");

      // Re-hiding GM material unmounts all handoff links again
      await fireEvent.click(
        screen.getByRole("button", { name: "Hide GM material again" }),
      );
      await screen.findByTestId("share-spoiler-gate");
      expect(
        screen.queryByRole("link", { name: /Flesh out .* in NPC Generator/i }),
      ).toBeNull();
    });

    it("renders legacy flat-Markdown adventure shares and one-shot shares without spoiler gates", async () => {
      getShareMock.mockResolvedValueOnce({
        shareId: "adventure-legacy-111111",
        generatorId: "adventure-generator",
        title: "Legacy Harbour",
        createdAt: "2026-12-10T12:00:00Z",
        content: [
          "# Legacy Harbour",
          "*Old format.*",
          "Labels: adventure",
          "",
          "## Initial Situation",
          "Storm hits the bay.",
          "",
          "## Primary Objective & Pressure",
          "Stop the cult.",
          "",
          "### Hidden Truth & Midpoint Turn",
          "Legacy GM truth stays rendered as-is.",
        ].join("\n"),
        metadata: {
          description: "Old format.",
          theme: "fantasy",
          labels: ["adventure"],
          generatorPath: "/generators/adventure-generator",
        },
      });

      const view = render(Page, {
        props: { data: { shareId: "adventure-legacy-111111" } },
      });

      await screen.findByRole("heading", { name: "Legacy Harbour" });
      expect(screen.queryByTestId("share-spoiler-gate")).toBeNull();
      expect(
        screen.getByText("Legacy GM truth stays rendered as-is."),
      ).toBeTruthy();

      getShareMock.mockResolvedValueOnce({
        shareId: "one-shot-mystery-222222",
        generatorId: "one-shot-adventure-generator",
        title: "One-Shot Mystery",
        createdAt: "2026-12-10T12:00:00Z",
        content: [
          "# One-Shot Mystery",
          "*Three-hour session.*",
          "Labels: one-shot, adventure, one-shot-generator",
          "",
          "## The Premise",
          "Recover the missing will.",
          "",
          "## GM Briefing",
          "Daxthas stole the will.",
        ].join("\n"),
        metadata: {
          description: "Three-hour session.",
          theme: "fantasy",
          labels: ["one-shot", "adventure", "one-shot-generator"],
          generatorPath: "/generators/one-shot-adventure-generator",
        },
      });

      await view.rerender({ data: { shareId: "one-shot-mystery-222222" } });
      await screen.findByRole("heading", { name: "One-Shot Mystery" });
      expect(screen.queryByTestId("share-spoiler-gate")).toBeNull();
      expect(screen.getByText("Daxthas stole the will.")).toBeTruthy();
    });
  });

  describe("shared scenario map & structured badges (#6421)", () => {
    const MAP_SHARE_CONTENT = [
      "# The Drowned Quay",
      "*A desperate harbour rescue before midnight high tide.*",
      "Labels: adventure, classic-fantasy",
      "",
      "## Initial Situation",
      "**Cold Open:** Salt spray whips across Ash Pier as the warning bell tolls.",
      "",
      "## Primary Objective & Pressure",
      "Reach Tide Vault and seal the floodgate before midnight.",
      "",
      "| Clock | Value |",
      "| --- | --- |",
      "| Mode | Time |",
      "| Length | 8 hours |",
      "| Fastest route | 4 hours |",
      "",
      "| From | To | Dir | Cost | Status |",
      "| --- | --- | --- | --- | --- |",
      "| Ash Pier | Lantern Gate | ↔ | 2 hours | Open |",
      "| Lantern Gate | Tide Vault | → | 2 hours | Locked |",
      "",
      "*Fastest route from Ash Pier to Tide Vault: 4 hours.*",
      "",
      "## Adventure Hooks",
      "- **Sinking Berth**: Your cutter is chained inside the lower harbour.",
      "",
      "## GM Briefing",
      "**Hidden Truth:** GM_CANARY_TRUTH",
      "",
      "## Key Locations",
      "- **Tide Vault**: GM_CANARY_LOCATION",
      "",
      "## Clues, Secrets & Discoveries",
      "| Discovery | Found at | Opens |",
      "| --- | --- | --- |",
      "| Brass Tide-Key | Ash Pier | Tide Vault |",
      "",
      "- **Brass Tide-Key**: GM_CANARY_CLUE",
      "",
      "### Possible Outcomes",
      "- **Vault Sealed**: GM_CANARY_OUTCOME",
    ].join("\n");

    const SAMPLE_TOPOLOGY = {
      shapeLabel: "Guarded Gate",
      hasTravelTimes: true,
      unit: "hours",
      clock: {
        mode: "time" as const,
        unit: "hours",
        length: 8,
        fastestRouteCost: 4,
        spareBudget: 4,
        delayCost: 1,
        hasTravelTimes: true,
      },
      nodes: [
        {
          id: "loc-0",
          title: "Ash Pier",
          act: 1 as const,
          tier: "entry" as const,
          detailState: "detailed" as const,
          isEntry: true,
          isCrucible: false,
          connectsTo: ["Lantern Gate"],
        },
        {
          id: "loc-1",
          title: "Lantern Gate",
          act: 2 as const,
          tier: "core" as const,
          detailState: "horizon" as const,
          isEntry: false,
          isCrucible: false,
          connectsTo: ["Ash Pier", "Tide Vault"],
        },
        {
          id: "loc-2",
          title: "Tide Vault",
          act: 3 as const,
          tier: "crucible" as const,
          detailState: "detailed" as const,
          isEntry: false,
          isCrucible: true,
          gatedBy: "Brass Tide-Key",
          connectsTo: ["Lantern Gate"],
        },
      ],
      edges: [
        {
          id: "edge-0",
          from: "loc-0",
          to: "loc-1",
          twoWay: true,
          status: "open" as const,
          cost: 2,
          unit: "hours",
        },
        {
          id: "edge-1",
          from: "loc-1",
          to: "loc-2",
          twoWay: false,
          status: "locked" as const,
          cost: 2,
          unit: "hours",
          gatedBy: "Brass Tide-Key",
        },
      ],
      discoveries: [
        {
          id: "clue-0",
          title: "Brass Tide-Key",
          foundAt: ["Ash Pier"],
          opens: "Tide Vault",
        },
      ],
    };

    it("renders only clock chips pre-reveal, lazily mounts map & full badges post-reveal, and tears them down on re-hide", async () => {
      getShareMock.mockResolvedValue({
        shareId: "adventure-drowned-quay-map-123456",
        generatorId: "adventure-generator",
        title: "The Drowned Quay",
        createdAt: "2026-12-26T12:00:00Z",
        content: MAP_SHARE_CONTENT,
        metadata: {
          description: "A desperate harbour rescue before midnight high tide.",
          theme: "fantasy",
          labels: ["adventure", "classic-fantasy"],
          generatorPath: "/generators/adventure-generator",
          adventureTopology: SAMPLE_TOPOLOGY,
        },
      });

      const { container } = render(Page, {
        props: { data: { shareId: "adventure-drowned-quay-map-123456" } },
      });

      await screen.findByTestId("share-spoiler-gate");

      // Pre-reveal: clock badge group renders and Clock + Routes tables are stripped
      const objective = await screen.findByTestId(
        "share-pitch-primary-objective",
      );
      await waitFor(() => {
        expect(
          objective.querySelector('[data-adventure-badge-group="clock"]'),
        ).toBeTruthy();
        expect(objective.querySelectorAll("table")).toHaveLength(0);
      });
      expect(objective.textContent).toContain("Length: 8 hours");
      expect(objective.textContent).toContain("Fastest route: 4 hours");

      // Map, locations, and discoveries are NOT mounted before reveal
      expect(screen.queryByTestId("adventure-scenario-map")).toBeNull();
      expect(
        container.querySelector('[data-adventure-badge-group="locations"]'),
      ).toBeNull();
      expect(
        container.querySelector('[data-adventure-badge-group="discoveries"]'),
      ).toBeNull();
      expect(container.textContent).not.toContain("Lantern Gate");
      expect(container.textContent).not.toContain("GM_CANARY_TRUTH");

      // Post-reveal: lazily mounts AdventureScenarioMap + full badges and strips Clock/Routes/Discovery tables
      await fireEvent.click(
        screen.getByRole("button", { name: "Reveal GM material (Spoilers)" }),
      );

      const revealed = await screen.findByTestId("share-adventure-revealed");
      await waitFor(() => {
        expect(
          within(revealed).getByTestId("adventure-scenario-map"),
        ).toBeTruthy();
        expect(
          revealed.querySelector('[data-adventure-badge-group="clock"]'),
        ).toBeTruthy();
        expect(
          revealed.querySelector('[data-adventure-badge-group="locations"]'),
        ).toBeTruthy();
        expect(
          revealed.querySelector('[data-adventure-badge-group="discoveries"]'),
        ).toBeTruthy();
        expect(revealed.querySelectorAll(".seo-md table, table")).toHaveLength(
          0,
        );
      });

      expect(within(revealed).getByText("Horizon sketch — Act 2")).toBeTruthy();
      expect(revealed.textContent).toContain("GM_CANARY_TRUTH");

      // Re-hide removes map and location/discovery badges again while restoring clock-only pitch
      await fireEvent.click(
        screen.getByRole("button", { name: "Hide GM material again" }),
      );
      await screen.findByTestId("share-spoiler-gate");
      expect(screen.queryByTestId("adventure-scenario-map")).toBeNull();
      expect(
        container.querySelector('[data-adventure-badge-group="locations"]'),
      ).toBeNull();
      expect(
        container.querySelector('[data-adventure-badge-group="discoveries"]'),
      ).toBeNull();
      await waitFor(() => {
        expect(
          container.querySelector('[data-adventure-badge-group="clock"]'),
        ).toBeTruthy();
      });
    });

    it("renders clockless adventures without an empty badge wrapper pre-reveal and reveals map + locations post-reveal", async () => {
      const { clock: _omitted, ...clocklessTopology } = SAMPLE_TOPOLOGY;
      getShareMock.mockResolvedValue({
        shareId: "adventure-clockless-map-123456",
        generatorId: "adventure-generator",
        title: "The Drowned Quay",
        createdAt: "2026-12-26T12:00:00Z",
        content: MAP_SHARE_CONTENT,
        metadata: {
          description: "Clockless rescue.",
          theme: "fantasy",
          labels: ["adventure"],
          generatorPath: "/generators/adventure-generator",
          adventureTopology: {
            ...clocklessTopology,
            hasTravelTimes: false,
            edges: clocklessTopology.edges.map(
              ({ cost: _c, unit: _u, ...e }) => e,
            ),
          },
        },
      });

      const { container } = render(Page, {
        props: { data: { shareId: "adventure-clockless-map-123456" } },
      });

      await screen.findByTestId("share-spoiler-gate");
      await Promise.resolve();
      expect(screen.queryByTestId("adventure-summary-badges")).toBeNull();
      expect(screen.queryByTestId("adventure-scenario-map")).toBeNull();

      await fireEvent.click(
        screen.getByRole("button", { name: "Reveal GM material (Spoilers)" }),
      );
      const revealed = await screen.findByTestId("share-adventure-revealed");
      await waitFor(() => {
        expect(
          within(revealed).getByTestId("adventure-scenario-map"),
        ).toBeTruthy();
        expect(
          revealed.querySelector('[data-adventure-badge-group="locations"]'),
        ).toBeTruthy();
      });
      expect(
        container.querySelector('[data-adventure-badge-group="clock"]'),
      ).toBeNull();
    });
  });

  describe("zero-login Play & gated Export CTAs (#6444)", () => {
    const FUNNEL_SHARE_CONTENT = [
      "# The Drowned Quay",
      "*A desperate harbour rescue before midnight high tide.*",
      "Labels: adventure, classic-fantasy",
      "",
      "## Initial Situation",
      "**Cold Open:** Salt spray whips across Ash Pier as the warning bell tolls.",
      "",
      "## Primary Objective & Pressure",
      "Reach Tide Vault and seal the floodgate before midnight.",
      "",
      "## Adventure Hooks",
      "- **Sinking Berth**: Your cutter is chained inside the lower harbour.",
      "",
      "## GM Briefing",
      "**GM Note:** GM_CANARY_NOTE",
      "",
      "**Hidden Truth:** GM_CANARY_TRUTH",
      "",
      "## Key Locations",
      "- **Ash Pier**: Timber wharf lashed by spray.",
      "  - **Connections:** Tide Vault",
      "- **Tide Vault**: Flooded chamber below the seawall.",
      "",
      "### Escalation & Act Beats",
      "- **Act I**: Harbour sirens sound as the lower sluice cracks.",
      "",
      "### Possible Outcomes",
      "- **Vault Sealed**: The town survives the surge.",
    ].join("\n");

    it("renders Play pre-reveal, hides Export until reveal, and stages gmRevealed accurately", async () => {
      const longShareId =
        "one-shot-adventure-generator-the-tower-of-endless-whispering-shadows-04196b";
      getShareMock.mockResolvedValue({
        shareId: longShareId,
        generatorId: "adventure-generator",
        title: "The Drowned Quay",
        createdAt: "2026-12-26T12:00:00Z",
        content: FUNNEL_SHARE_CONTENT,
        metadata: {
          description: "A desperate harbour rescue before midnight high tide.",
          theme: "Sci-Fi",
          labels: ["adventure", "classic-fantasy"],
          generatorPath: "/generators/adventure-generator",
        },
      });

      render(Page, { props: { data: { shareId: longShareId } } });

      const gate = await screen.findByTestId("share-spoiler-gate");
      const preRevealPlay = within(gate).getByTestId("share-play-adventure");
      expect(preRevealPlay).toBeTruthy();
      expect(screen.queryByTestId("share-export-v1-json")).toBeNull();

      await fireEvent.click(preRevealPlay);

      await waitFor(() => {
        expect(gotoMock).toHaveBeenCalledWith("/play/solo?launch=pending");
      });
      const stagedPre = pendingAdventurePackageService.peek();
      expect(stagedPre).not.toBeNull();
      expect(stagedPre!.gmRevealed).toBe(false);
      expect(stagedPre!.pkg.formatVersion).toBe(
        ADVENTURE_JSON_V1_FORMAT_VERSION,
      );
      expect(stagedPre!.pkg.id).toMatch(/^[a-zA-Z0-9_-]{3,64}$/);
      expect(stagedPre!.pkg.id.endsWith("-04196b")).toBe(true);
      expect(stagedPre!.pkg.premise.theme).toContain("Sci-Fi");

      // Reveal GM material -> Export .v1.json mounts and Play stages gmRevealed: true
      await fireEvent.click(
        screen.getByRole("button", { name: "Reveal GM material (Spoilers)" }),
      );
      const revealed = await screen.findByTestId("share-adventure-revealed");
      const exportBtn = within(revealed).getByTestId("share-export-v1-json");
      expect(exportBtn).toBeTruthy();

      const createObjectUrlSpy = vi
        .spyOn(URL, "createObjectURL")
        .mockReturnValue("blob:share-export");
      const revokeObjectUrlSpy = vi
        .spyOn(URL, "revokeObjectURL")
        .mockImplementation(() => {});
      const anchorClickSpy = vi
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(() => {});

      await fireEvent.click(exportBtn);
      const status = await screen.findByTestId("share-action-status");
      expect(status.textContent).toContain(
        "the-drowned-quay.adventure.v1.json",
      );

      createObjectUrlSpy.mockRestore();
      revokeObjectUrlSpy.mockRestore();
      anchorClickSpy.mockRestore();

      gotoMock.mockClear();
      await fireEvent.click(
        within(revealed).getByTestId("share-play-adventure"),
      );
      await waitFor(() => {
        expect(gotoMock).toHaveBeenCalledWith("/play/solo?launch=pending");
      });
      expect(pendingAdventurePackageService.peek()?.gmRevealed).toBe(true);
    });

    it("surfaces compile failures inline without staging or navigating", async () => {
      getShareMock.mockResolvedValue({
        shareId: "adventure-empty-123456",
        generatorId: "adventure-generator",
        title: "Empty Share",
        createdAt: "2026-12-26T12:00:00Z",
        content: "",
        metadata: {
          description: "Missing adventure sections.",
          theme: "fantasy",
          labels: ["adventure"],
          generatorPath: "/generators/adventure-generator",
        },
      });

      const { rerender } = render(ShareAdventureModule, {
        props: {
          shareId: "adventure-empty-123456",
          title: "",
          content: "",
          onNavigateSolo: gotoMock,
        },
      });

      await fireEvent.click(screen.getByTestId("share-play-adventure"));
      const alert = await screen.findByTestId("share-action-error");
      expect(alert.getAttribute("role")).toBe("alert");
      expect(pendingAdventurePackageService.peek()).toBeNull();
      expect(gotoMock).not.toHaveBeenCalled();

      // Changing shareId mid-flight cancels navigation and clears owned pending package
      let resolveStage!: (res: { ok: true }) => void;
      const onStagePending = vi.fn(
        (_pkg: unknown, _slug: string, _ownerToken?: string) =>
          new Promise<{ ok: true }>((resolve) => {
            resolveStage = resolve;
          }),
      );
      const onClearOwnedPending = vi.fn();
      await rerender({
        shareId: "adventure-first-111111",
        title: "First Share",
        content: FUNNEL_SHARE_CONTENT,
        onStagePending,
        onClearOwnedPending,
        onNavigateSolo: gotoMock,
      });

      await fireEvent.click(screen.getByTestId("share-play-adventure"));
      await waitFor(() => expect(onStagePending).toHaveBeenCalledTimes(1));
      const ownerToken = onStagePending.mock.calls[0]![2];

      await rerender({
        shareId: "adventure-second-222222",
        title: "Second Share",
        content: FUNNEL_SHARE_CONTENT,
        onStagePending,
        onClearOwnedPending,
        onNavigateSolo: gotoMock,
      });
      resolveStage({ ok: true });
      await new Promise((r) => setTimeout(r, 0));

      expect(onClearOwnedPending).toHaveBeenCalledWith(ownerToken);
      expect(gotoMock).not.toHaveBeenCalled();
    });
  });
});
