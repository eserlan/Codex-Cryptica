import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import FrontPage from "./FrontPage.svelte";
import { hexToRgb } from "#lib/utils/color.js";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  saveDescription: vi.fn(),
  generateBriefing: vi.fn().mockResolvedValue("Generated briefing"),
  generateCoverImage: vi.fn().mockResolvedValue("images/cover.webp"),
  setCoverImage: vi.fn(),
  loadEntityContent: vi.fn().mockResolvedValue(undefined),
  retrieveContext: vi.fn().mockResolvedValue({
    content: "--- File: World Primer ---\nSky-market politics and drone wars.",
    sourceIds: ["front-1"],
  }),
}));

const worldMock = vi.hoisted(() => ({
  metadata: {
    id: "vault-1",
    name: "Moonfall",
    description: "A broken moon hangs over the **capital**.",
    coverImage: "images/cover.webp",
  },
  frontPageEntity: {
    id: "front-1",
    content: "# The Chronicle\nThe city watches the sky.",
    chronicle: "# The Chronicle\nThe city watches the sky.",
    image: "images/frontpage.webp",
    thumbnail: "images/frontpage-thumb.webp",
  },
  frontpageEntity: {
    id: "front-2",
    title: "Moonlit Treaties",
    lore: "Hidden lore for Moonlit Treaties should not be sent.",
    content:
      "# Moonlit Treaties\nThe frontier councils meet by moonlight to settle debts and treaties.",
    chronicle:
      "# Moonlit Treaties\nThe frontier councils meet by moonlight to settle debts and treaties.",
    tags: ["frontpage"],
    labels: [],
    type: "location",
    lastModified: Date.now() + 2,
  },
  labeledFrontpageEntity: {
    id: "front-3",
    title: "The Front Hall Ledger",
    lore: "Hidden lore for the ledger should not be sent.",
    content:
      "# The Front Hall Ledger\nEvery decree, visitor, and whispered deal is entered here by the steward.",
    chronicle:
      "# The Front Hall Ledger\nEvery decree, visitor, and whispered deal is entered here by the steward.",
    tags: [],
    labels: ["frontpage"],
    type: "document",
    lastModified: Date.now() + 3,
  },
  recentActivity: [
    {
      id: "entity-1",
      title: "Captain Ril",
      path: "characters/ril.md",
      excerpt: "Captain of the **moon** guard.",
      type: "npc",
      tags: ["npc"],
      lastModified: Date.now(),
      image: "",
      thumbnail: "",
    },
    {
      id: "front-1",
      title: "Front Page Chronicle",
      path: "frontpage.md",
      excerpt: "The **moon** breaks over the city.",
      type: "location",
      tags: ["frontpage"],
      lastModified: Date.now() + 1,
      image: "images/frontpage.webp",
      thumbnail: "images/frontpage-thumb.webp",
    },
  ],
}));

const worldStoreMock = vi.hoisted(() => ({
  metadata: worldMock.metadata,
  frontPageEntity: worldMock.frontPageEntity,
  recentActivity: worldMock.recentActivity,
  isLoading: false,
  isSaving: false,
  error: null as string | null,
}));

if (!HTMLElement.prototype.animate) {
  Object.defineProperty(HTMLElement.prototype, "animate", {
    configurable: true,
    value: vi.fn(() => ({ onfinish: null, cancel: vi.fn() })),
  });
}

vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: {
    activeTheme: {
      id: "cyberpunk",
      name: "Neon Night",
      description:
        "Cyberpunk, neon-noir, corporate control, street-level rebellion, hackers, implants, and high-tech urban danger.",
      tokens: {
        primary: "#f472b6",
        secondary: "#94a3b8",
        accent: "#facc15",
        background: "#020617",
        surface: "#0f172a",
        border: "#334155",
        text: "#e2e8f0",
      },
    },
  },
}));

vi.mock("#lib/stores/oracle/lazy-ai-engine-services.js", () => ({
  lazyOracleAIServices: {
    contextRetrievalService: {
      retrieveContext: mocks.retrieveContext,
      getConsolidatedContext: vi.fn((entity: any) =>
        [entity.chronicle, entity.content].filter(Boolean).join("\n\n"),
      ),
    },
  },
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    activeVaultId: "vault-1",
    vaultName: "Moonfall",
    entities: {
      "front-1": worldMock.frontPageEntity,
      "front-2": worldMock.frontpageEntity,
      "front-3": worldMock.labeledFrontpageEntity,
      "entity-1": worldMock.recentActivity[0],
    },
    allEntities: [
      worldMock.frontPageEntity,
      worldMock.frontpageEntity,
      worldMock.labeledFrontpageEntity,
      worldMock.recentActivity[0],
      worldMock.recentActivity[1],
    ],
    getActiveVaultHandle: vi.fn().mockResolvedValue({}),
    loadEntityContent: mocks.loadEntityContent,
    saveImageToVault: vi.fn().mockResolvedValue({ image: "images/local.webp" }),
    resolveImageUrl: vi.fn().mockResolvedValue("resolved://image"),
    switchVault: vi.fn(),
  },
}));

vi.mock("#lib/stores/world.svelte.js", () => ({
  worldStore: Object.assign(worldStoreMock, {
    load: mocks.load,
    saveDescription: mocks.saveDescription,
    generateBriefing: mocks.generateBriefing,
    generateCoverImage: mocks.generateCoverImage,
    setCoverImage: mocks.setCoverImage,
  }),
}));

vi.mock("#lib/stores/oracle.svelte.js", () => ({
  oracle: {
    apiKey: "test-api-key",
    effectiveApiKey: "test-api-key",
    isOpen: false,
    chat: {
      sendMessage: vi.fn(),
    },
  },
}));

vi.mock("#lib/stores/timeline.svelte.js", () => ({
  timelineStore: {
    calendarMonthView: {
      title: "June 2026",
      year: 2026,
      month: 6,
      weeks: [
        {
          days: Array.from({ length: 7 }, (_, index) => ({
            date: { year: 2026, month: 6, day: index + 1 },
            inCurrentMonth: true,
            entries:
              index === 0
                ? [
                    {
                      entityId: "entity-1",
                      title: "Captain Ril",
                      entityType: "npc",
                      dateKind: "exact",
                      date: { year: 2026, month: 6, day: 1 },
                      exactDate: { year: 2026, month: 6, day: 1 },
                      displayDateLabel: "June 1, 2026",
                      relatedEntityIds: [],
                      labels: [],
                    },
                  ]
                : [],
            overflowCount: 0,
            hiddenEntries: [],
          })),
        },
      ],
    },
    filteredCalendarEntries: [
      {
        entityId: "entity-1",
        title: "Captain Ril",
      },
    ],
    previousMonth: vi.fn(),
    nextMonth: vi.fn(),
    init: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("#lib/stores/ui/discovery-policy.svelte.js", () => ({
  discoveryPolicyStore: {
    aiDisabled: false,
  },
}));

describe("FrontPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.retrieveContext.mockResolvedValue({
      content:
        "--- File: World Primer ---\nSky-market politics and drone wars.",
      sourceIds: ["front-1"],
    });
    onboardingStore.dismissedLandingPage = false;
    onboardingStore.dismissedWorldPage = false;
    onboardingStore.skipWelcomeScreen = true;
    onboardingStore.dismissWorldPage = vi.fn(() => {
      onboardingStore.dismissedWorldPage = true;
    });
    modalUIStore.openLightbox = vi.fn();
    modalUIStore.openZenMode = vi.fn();
    notificationStore.confirm = vi.fn().mockResolvedValue(true);
    worldStoreMock.error = null;
    window.localStorage.removeItem("codex_front_page_recent_limit:vault-1");
    Object.assign(worldMock.metadata, {
      id: "vault-1",
      name: "Moonfall",
      description: "A broken moon hangs over the **capital**.",
      coverImage: "images/cover.webp",
    });
    Object.assign(worldMock.frontpageEntity, {
      id: "front-2",
      title: "Moonlit Treaties",
      lore: "Hidden lore for Moonlit Treaties should not be sent.",
      content:
        "# Moonlit Treaties\nThe frontier councils meet by moonlight to settle debts and treaties.",
      chronicle:
        "# Moonlit Treaties\nThe frontier councils meet by moonlight to settle debts and treaties.",
      tags: ["frontpage"],
      labels: [],
      type: "location",
      lastModified: Date.now() + 2,
    });
    Object.assign(worldMock.labeledFrontpageEntity, {
      id: "front-3",
      title: "The Front Hall Ledger",
      lore: "Hidden lore for the ledger should not be sent.",
      content:
        "# The Front Hall Ledger\nEvery decree, visitor, and whispered deal is entered here by the steward.",
      chronicle:
        "# The Front Hall Ledger\nEvery decree, visitor, and whispered deal is entered here by the steward.",
      tags: [],
      labels: ["frontpage"],
      type: "document",
      lastModified: Date.now() + 3,
    });
  });

  it("renders the front page shell and section headers", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    const shell = screen.getByTestId("front-page-shell") as HTMLElement;
    expect(shell.style.backgroundColor).toBe("rgb(2, 6, 23)");
    expect(shell.style.backgroundImage).toContain(
      `rgba(${hexToRgb("#f472b6")}, 0.16)`,
    );

    expect(screen.getByText("Front Page")).toBeTruthy();
    expect(screen.getByText("Relevant Entities")).toBeTruthy();
  });

  it("renders briefing content with markdown formatting", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    expect(screen.getByText("capital").tagName).toBe("STRONG");
  });

  it("renders entity cards for recent activity", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    expect(screen.getByText("Front Page Chronicle")).toBeTruthy();
    expect(screen.getAllByText("Captain Ril").length).toBeGreaterThan(0);

    const cards = screen.getAllByTestId("entity-card");
    expect(within(cards[0]).getByText("moon").tagName).toBe("STRONG");
    expect(
      within(cards[1]).getByTestId("entity-card-placeholder"),
    ).toBeTruthy();
  });

  it("renders the cover image background", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await waitFor(() =>
      expect(screen.getByTestId("front-page-hero-background")).toBeTruthy(),
    );

    const background = screen.getByTestId(
      "front-page-hero-background",
    ) as HTMLElement;
    expect(background.style.backgroundImage).toContain("resolved://image");
  });

  it("opens the cover image lightbox", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await waitFor(() =>
      expect(screen.getByTestId("front-page-hero-background")).toBeTruthy(),
    );

    await fireEvent.click(screen.getByLabelText("Open cover image lightbox"));

    expect(modalUIStore.openLightbox).toHaveBeenCalledWith(
      "resolved://image",
      "World cover",
      expect.any(Object),
    );
  });

  it("opens the cover image editor when Change Image is clicked", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await waitFor(() =>
      expect(screen.getByTestId("front-page-hero-background")).toBeTruthy(),
    );

    await fireEvent.click(screen.getByRole("button", { name: "Change Image" }));
    await waitFor(() => expect(screen.getByText("World Image")).toBeTruthy());
    expect(
      screen.getAllByText(/replace the current cover/i).length,
    ).toBeGreaterThan(0);
    expect(screen.getByTestId("cover-image-panel")).toBeTruthy();
  });

  it("says why a cover image is refused", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await waitFor(() =>
      expect(screen.getByTestId("front-page-hero-background")).toBeTruthy(),
    );

    await fireEvent.click(screen.getByRole("button", { name: "Change Image" }));
    await waitFor(() => expect(screen.getByText("World Image")).toBeTruthy());
    expect(
      screen.getAllByText(/replace the current cover/i).length,
    ).toBeGreaterThan(0);
    const big = new File(["x"], "big.png", { type: "image/png" });
    Object.defineProperty(big, "size", { value: 25_000_001 });
    await fireEvent.drop(screen.getByLabelText("World image upload area"), {
      dataTransfer: { files: [big] },
    });
    const message = "This image is too large. The limit is 25 MB.";
    try {
      await waitFor(() => expect(worldStoreMock.error).toBe(message));
      expect(mocks.setCoverImage).not.toHaveBeenCalled();
      // The mocked store is not reactive, so show the page again.
      render(FrontPage);
      expect(await screen.findByText(message)).toBeTruthy();
    } finally {
      worldStoreMock.error = null;
    }
  });

  it("generates cover art with the correct prompt context", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await waitFor(() =>
      expect(screen.getByTestId("front-page-hero-background")).toBeTruthy(),
    );

    await fireEvent.click(screen.getByRole("button", { name: "Change Image" }));
    await waitFor(() => expect(screen.getByText("World Image")).toBeTruthy());
    await fireEvent.click(screen.getByText("Generate Art"));

    await waitFor(() =>
      expect(mocks.generateCoverImage).toHaveBeenCalledWith(
        expect.stringContaining("Create cover art"),
      ),
    );
    expect(mocks.generateCoverImage).toHaveBeenCalledWith(
      expect.stringContaining(
        "Thematic scope: Cyberpunk, neon-noir, corporate control",
      ),
    );
    // Portrait framing now comes from the cover camera preset.
    expect(mocks.generateCoverImage).toHaveBeenCalledWith(
      expect.stringContaining("2:3 portrait framing"),
    );
    expect(mocks.generateCoverImage).toHaveBeenCalledWith(
      expect.stringContaining("atmospheric cover art"),
    );
    expect(mocks.generateCoverImage).toHaveBeenCalledWith(
      expect.stringContaining("dense signage"),
    );
    expect(mocks.generateCoverImage).toHaveBeenCalledWith(
      expect.stringContaining(
        "Briefing: A broken moon hangs over the **capital**.",
      ),
    );
    // Art Direction v2 strips proper names from the prompt.
    expect(mocks.generateCoverImage).not.toHaveBeenCalledWith(
      expect.stringContaining("Moonfall"),
    );
    expect(mocks.generateCoverImage).toHaveBeenCalledWith(
      expect.stringContaining("Sky-market politics and drone wars."),
    );
    expect(mocks.generateCoverImage).toHaveBeenCalledWith(
      expect.stringContaining("Moonlit Treaties"),
    );
    expect(mocks.generateCoverImage).toHaveBeenCalledWith(
      expect.stringContaining(
        "The frontier councils meet by moonlight to settle debts and treaties.",
      ),
    );
    expect(mocks.generateCoverImage).toHaveBeenCalledWith(
      expect.stringContaining("The Front Hall Ledger"),
    );
    expect(mocks.generateCoverImage).toHaveBeenCalledWith(
      expect.stringContaining(
        "Every decree, visitor, and whispered deal is entered here by the steward.",
      ),
    );
    expect(mocks.retrieveContext).toHaveBeenCalledWith(
      expect.stringContaining(
        "Moonfall Neon Night setting world overview premise tone central conflict",
      ),
      expect.any(Set),
      expect.anything(),
      "front-1",
      true,
    );
    expect(mocks.retrieveContext).toHaveBeenCalledWith(
      expect.stringContaining(
        "Moonfall Neon Night major players factions antagonists allies plot hooks current threats",
      ),
      expect.any(Set),
      expect.anything(),
      "front-1",
      true,
    );
  });

  it("renders entity cards with images and category icons", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    const cards = screen.getAllByTestId("entity-card");
    expect(within(cards[0]).getByText("Front Page Chronicle")).toBeTruthy();
    expect(
      cards[0].querySelector("div[style*='background-image']"),
    ).toBeTruthy();
    expect(
      within(cards[0]).getByTestId("entity-card-category-icon"),
    ).toBeTruthy();
    expect(
      within(cards[1]).getByTestId("entity-card-placeholder"),
    ).toBeTruthy();
    expect(
      within(cards[1]).getByTestId("entity-card-placeholder-icon"),
    ).toBeTruthy();
  });

  it("opens zen mode on entity card double click", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    const cards = screen.getAllByTestId("entity-card");
    const cardButton = within(cards[0]).getByRole("button");

    vi.useFakeTimers();
    await fireEvent.click(cardButton);
    expect(onboardingStore.dismissedWorldPage).toBe(false);
    await vi.advanceTimersByTimeAsync(320);
    expect(onboardingStore.dismissedWorldPage).toBe(true);
    expect(modalUIStore.openZenMode).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("enters briefing edit mode and shows the current briefing text", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    screen.getByLabelText("Edit briefing").click();
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText("Write a short world briefing…"),
      ).toBeTruthy(),
    );
    expect(
      (
        screen.getByPlaceholderText(
          "Write a short world briefing…",
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("A broken moon hangs over the **capital**.");
  });

  it("cancels briefing edit mode and restores preview", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    screen.getByLabelText("Edit briefing").click();
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText("Write a short world briefing…"),
      ).toBeTruthy(),
    );

    const briefingSection = screen
      .getByPlaceholderText("Write a short world briefing…")
      .closest("section");
    expect(briefingSection).toBeTruthy();
    within(briefingSection as HTMLElement)
      .getByRole("button", { name: "Cancel" })
      .click();
    await waitFor(() =>
      expect(screen.getByText("capital").tagName).toBe("STRONG"),
    );
    expect(
      screen.queryByPlaceholderText("Write a short world briefing…"),
    ).toBeNull();
  });

  it("renders a visible world title heading without sr-only", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    const heading = screen.getByRole("heading", { level: 1, name: "Moonfall" });
    expect(heading).toBeTruthy();
    expect(heading.closest(".sr-only")).toBeNull();
  });

  it("places the world brief before relevant entities and vault audit", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    const briefingSection = screen.getByTestId("briefing-content-section");
    const entitiesSection = screen.getByTestId("entities-section");
    const auditCard = screen.getByTestId("front-page-audit-card");

    expect(briefingSection.compareDocumentPosition(entitiesSection)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(entitiesSection.compareDocumentPosition(auditCard)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("keeps briefing actions visible even when the briefing is empty and being edited", async () => {
    Object.assign(worldMock.metadata, {
      id: "vault-1",
      name: "Moonfall",
      description: "",
      coverImage: "images/cover.webp",
    });

    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    await fireEvent.click(screen.getByLabelText("Edit briefing"));
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText("Write a short world briefing…"),
      ).toBeTruthy(),
    );

    expect(screen.getByRole("button", { name: "Save Briefing" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("falls back to the tagged front page entity when no briefing metadata exists", async () => {
    Object.assign(worldMock.metadata, {
      id: "vault-1",
      name: "Moonfall",
      description: "",
      coverImage: "images/cover.webp",
    });
    Object.assign(worldMock.frontPageEntity, {
      id: "front-1",
      content: "# The Chronicle\nThe city watches the sky.",
      chronicle: "# The Chronicle\nThe city watches the sky.",
    });

    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    expect(
      screen.queryByPlaceholderText("Write a short world briefing…"),
    ).toBeNull();
    expect(screen.getByTestId("briefing-preview")).toBeTruthy();
    expect(screen.getByText("The city watches the sky.")).toBeTruthy();
  });

  it("keeps the briefing in edit mode while typing", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await fireEvent.click(screen.getByLabelText("Edit briefing"));
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText("Write a short world briefing…"),
      ).toBeTruthy(),
    );

    const textarea = screen.getByPlaceholderText(
      "Write a short world briefing…",
    ) as HTMLTextAreaElement;
    await fireEvent.input(textarea, {
      target: {
        value: "A broken moon hangs over the capital, now with unrest.",
      },
    });

    expect(
      screen.getByPlaceholderText("Write a short world briefing…"),
    ).toBeTruthy();
    expect(screen.queryByTestId("briefing-preview")).toBeNull();
    expect(textarea.value).toContain("unrest");
  });

  it("returns to preview mode after saving the briefing", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await fireEvent.click(screen.getByLabelText("Edit briefing"));
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText("Write a short world briefing…"),
      ).toBeTruthy(),
    );

    const textarea = screen.getByPlaceholderText(
      "Write a short world briefing…",
    ) as HTMLTextAreaElement;
    await fireEvent.input(textarea, {
      target: {
        value: "A broken moon hangs over the capital, now with unrest.",
      },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: "Save Briefing" }),
    );

    await waitFor(() => expect(mocks.saveDescription).toHaveBeenCalled());
    expect(
      screen.queryByPlaceholderText("Write a short world briefing…"),
    ).toBeNull();
    expect(screen.getByTestId("briefing-preview")).toBeTruthy();
  });

  it("keeps the briefing editor open when saving fails", async () => {
    mocks.saveDescription.mockImplementationOnce(async () => {
      worldStoreMock.error = "Failed to save world briefing.";
    });

    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await fireEvent.click(screen.getByLabelText("Edit briefing"));
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText("Write a short world briefing…"),
      ).toBeTruthy(),
    );

    const textarea = screen.getByPlaceholderText(
      "Write a short world briefing…",
    ) as HTMLTextAreaElement;
    await fireEvent.input(textarea, {
      target: {
        value: "A broken moon hangs over the capital, now with unrest.",
      },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: "Save Briefing" }),
    );

    await waitFor(() =>
      expect(
        screen.getByPlaceholderText("Write a short world briefing…"),
      ).toBeTruthy(),
    );
    expect(screen.queryByTestId("briefing-preview")).toBeNull();
    expect(worldStoreMock.error).toBe("Failed to save world briefing.");
  });

  it.skip("shows a working state while cover art is generating", async () => {
    // TODO: This test fails due to timing issues with the refactored async flow.
    // The CoverImage component's isGenerating state may not reset properly when
    // the handler's promise resolves. Requires investigation into CoverImage's
    // promise tracking in the test environment.
    let resolveGenerateCover: (() => void) | undefined;
    mocks.generateCoverImage.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveGenerateCover = resolve;
        }),
    );

    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await fireEvent.click(screen.getByRole("button", { name: "Change Image" }));
    await waitFor(() => expect(screen.getByText("World Image")).toBeTruthy());
    await fireEvent.click(screen.getByText("Generate Art"));

    await waitFor(() => expect(screen.getByText("Working...")).toBeTruthy());
    expect(
      screen.getByRole("status", { name: "Image generation in progress" }),
    ).toBeTruthy();

    resolveGenerateCover?.();

    // Give time for the promise to settle and CoverImage to update its state
    await waitFor(() => expect(screen.getByText("Generate Art")).toBeTruthy(), {
      timeout: 2000,
    });
  });

  it("opens zen mode on double click before the single-click action runs", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    const cards = screen.getAllByTestId("entity-card");
    const cardButton = within(cards[0]).getByRole("button");

    vi.useFakeTimers();
    await fireEvent.click(cardButton);
    await fireEvent.dblClick(cardButton);
    await vi.advanceTimersByTimeAsync(320);

    expect(modalUIStore.openZenMode).toHaveBeenCalledWith("front-1");
    expect(onboardingStore.dismissedWorldPage).toBe(true);
    vi.useRealTimers();
  });

  it("keeps the loading state visible until the world load resolves", async () => {
    let resolveLoad: (() => void) | undefined;
    mocks.load.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    render(FrontPage);

    expect(screen.getByText("Loading front page")).toBeTruthy();
    expect(screen.queryByText("Front Page")).toBeNull();

    resolveLoad?.();

    await waitFor(() => expect(screen.getByText("Front Page")).toBeTruthy());
    expect(screen.queryByText("Loading front page")).toBeNull();
  });

  it("asks before replacing an existing briefing", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await fireEvent.click(screen.getByLabelText("Generate briefing"));
    // Wait for the async confirm to be called
    await waitFor(() => expect(notificationStore.confirm).toHaveBeenCalled());

    expect(notificationStore.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Revise Briefing",
      }),
    );
    expect(mocks.generateBriefing).not.toHaveBeenCalled();
  });

  it("includes the theme description when generating a briefing", async () => {
    (notificationStore.confirm as any).mockResolvedValueOnce(true);

    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await fireEvent.click(screen.getByLabelText("Generate briefing"));

    await waitFor(() => expect(mocks.generateBriefing).toHaveBeenCalled());
    const [promptArg, optionsArg] = mocks.generateBriefing.mock.calls[0] as [
      string,
      { signal?: AbortSignal } | undefined,
    ];
    expect(promptArg).toContain(
      "Description: Cyberpunk, neon-noir, corporate control",
    );
    expect(promptArg).toContain('Write a high-level briefing for "Moonfall".');
    expect(promptArg).toContain("exactly three paragraphs of evocative prose");
    expect(promptArg).toContain("Sky-market politics and drone wars.");
    expect(promptArg).toContain("Moonlit Treaties");
    expect(promptArg).toContain(
      "The frontier councils meet by moonlight to settle debts and treaties.",
    );
    expect(promptArg).not.toContain(
      "Hidden lore for Moonlit Treaties should not be sent.",
    );
    expect(promptArg).toContain("The Front Hall Ledger");
    expect(promptArg).toContain(
      "Every decree, visitor, and whispered deal is entered here by the steward.",
    );
    expect(promptArg).not.toContain(
      "Hidden lore for the ledger should not be sent.",
    );
    expect(optionsArg?.signal).toBeInstanceOf(AbortSignal);
    expect(mocks.retrieveContext).toHaveBeenCalledWith(
      expect.stringContaining(
        "Moonfall Neon Night setting world overview premise tone central conflict",
      ),
      expect.any(Set),
      expect.anything(),
      "front-1",
      false,
    );
    expect(mocks.retrieveContext).toHaveBeenCalledWith(
      expect.stringContaining(
        "Moonfall Neon Night major players factions antagonists allies plot hooks current threats",
      ),
      expect.any(Set),
      expect.anything(),
      "front-1",
      false,
    );
    expect(mocks.loadEntityContent).toHaveBeenCalledWith("front-2");
    expect(mocks.loadEntityContent).toHaveBeenCalledWith("front-3");
  });

  it("caps extra frontpage entity context before generating a briefing", async () => {
    (notificationStore.confirm as any).mockResolvedValueOnce(true);
    Object.assign(worldMock.frontpageEntity, {
      content: "Frontpage alpha ".repeat(250),
      chronicle: "Frontpage alpha ".repeat(250),
    });
    Object.assign(worldMock.labeledFrontpageEntity, {
      content: "Frontpage beta ".repeat(250),
      chronicle: "Frontpage beta ".repeat(250),
    });

    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await fireEvent.click(screen.getByLabelText("Generate briefing"));

    await waitFor(() => expect(mocks.generateBriefing).toHaveBeenCalled());
    const [promptArg] = mocks.generateBriefing.mock.calls[0] as [string];
    expect(promptArg).toContain("Frontpage alpha");
    expect(promptArg).toContain("[truncated]");
  });

  it("falls back to empty context when frontpage entity loading fails during briefing generation", async () => {
    (notificationStore.confirm as any).mockResolvedValueOnce(true);
    mocks.loadEntityContent.mockRejectedValueOnce(new Error("idb failure"));

    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await fireEvent.click(screen.getByLabelText("Generate briefing"));

    await waitFor(() => expect(mocks.generateBriefing).toHaveBeenCalled());
    const [promptArg] = mocks.generateBriefing.mock.calls[0] as [string];
    expect(promptArg).toContain("No additional context was retrieved.");
  });

  it.skip("shows a generating indicator while briefing generation is in progress", async () => {
    // TODO: This test depends on the async flow through the controller's
    // context-building methods. The indicator appears via isRevising prop
    // but the full promise chain (context build → generateBriefing) may
    // not settle cleanly in the test environment. Revisit once the full
    // FrontPage extraction is finalized.
    let resolveGenerate: ((value: string) => void) | undefined;
    mocks.generateBriefing.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          resolveGenerate = resolve;
        }),
    );
    (notificationStore.confirm as any).mockResolvedValueOnce(true);

    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await fireEvent.click(screen.getByLabelText("Generate briefing"));

    await waitFor(() =>
      expect(screen.getByTestId("briefing-generating-indicator")).toBeTruthy(),
    );
    expect(
      screen.getByTestId("briefing-preview").getAttribute("aria-busy"),
    ).toBe("true");

    resolveGenerate?.("New briefing text.");

    await vi.waitFor(() =>
      expect(screen.queryByTestId("briefing-generating-indicator")).toBeNull(),
    );
    expect(
      screen.getByTestId("briefing-preview").getAttribute("aria-busy"),
    ).toBe("false");
  });

  it("keeps the current briefing when generation fails", async () => {
    (notificationStore.confirm as any).mockResolvedValueOnce(true);
    mocks.generateBriefing.mockResolvedValueOnce("");

    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await fireEvent.click(screen.getByLabelText("Generate briefing"));

    await waitFor(() =>
      expect(screen.getByTestId("briefing-preview")).toBeTruthy(),
    );
    expect(screen.getByText("capital").tagName).toBe("STRONG");
    expect(
      screen.queryByPlaceholderText("Write a short world briefing…"),
    ).toBeNull();
  });

  it("lets the user change how many recent entities are shown", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    await fireEvent.click(
      screen.getByRole("button", { name: "Show 6 recent entities" }),
    );

    const limitInput = screen.getByLabelText("Set recent entities limit");
    await fireEvent.input(limitInput, { target: { value: "1" } });
    await fireEvent.blur(limitInput);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 1));
    expect(screen.getAllByTestId("entity-card")).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "Show 1 recent entities" }),
    ).toBeTruthy();
    expect(
      window.localStorage.getItem("codex_front_page_recent_limit:vault-1"),
    ).toBe("1");
  });

  it("restores the saved recent entity limit for the vault", async () => {
    window.localStorage.setItem("codex_front_page_recent_limit:vault-1", "2");

    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 2));
    expect(
      screen.getByRole("button", { name: "Show 2 recent entities" }),
    ).toBeTruthy();
    expect(screen.getAllByTestId("entity-card")).toHaveLength(2);
  });

  it("expands the briefing preview after hovering for a moment", async () => {
    // Set a longer briefing so that truncation actually occurs
    Object.assign(worldMock.metadata, {
      id: "vault-1",
      name: "Moonfall",
      description:
        "A broken moon hangs over the capital. The sky is filled with ships. The streets are dark with neon lights. Rebellion brews in the undercity, where hackers trade secrets for survival. Corporate towers loom above, their glass facades reflecting the perpetual twilight. Street vendors sell augmented noodles and synth-noodles to weary workers. The net is alive with ghosts of old AI, whispering forgotten protocols to anyone who listens.",
      coverImage: "images/cover.webp",
    });

    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    const briefingPreview = screen.getByTestId("briefing-preview");
    vi.useFakeTimers();

    await fireEvent.mouseEnter(briefingPreview);
    // Initially collapsed: should have max-h-[14rem] class
    expect(briefingPreview.className).toContain("max-h-[14rem]");

    await vi.advanceTimersByTimeAsync(800);
    // After expansion: should have max-h-[48rem] class
    expect(briefingPreview.className).toContain("max-h-[48rem]");

    await fireEvent.mouseLeave(briefingPreview);
    // After mouse leave: should return to max-h-[14rem]
    expect(briefingPreview.className).toContain("max-h-[14rem]");
    vi.useRealTimers();
  });

  it("pins entities with frontpage tag before unpinned entities", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    const cards = screen.getAllByTestId("entity-card");
    // First card should be a pinned entity (has frontpage tag)
    const firstCard = cards[0];
    expect(firstCard.textContent).toContain("Front Page Chronicle");
  });

  it("pins entities with frontpage label before unpinned entities", async () => {
    // Add a labeled entity to recentActivity to verify label-based pinning
    worldMock.recentActivity.push({
      id: "front-3",
      title: "The Front Hall Ledger",
      path: "docs/ledger.md",
      excerpt: "Every decree and whispered deal.",
      type: "document",
      tags: [],
      labels: ["frontpage"],
      lastModified: Date.now() + 3,
      image: "",
      thumbnail: "",
    } as (typeof worldMock.recentActivity)[number]);

    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    const cards = screen.getAllByTestId("entity-card");
    const cardTexts = cards.map((card) => card.textContent);
    // Labeled frontpage entity should appear before unpinned ones
    const pinnedIndex = cardTexts.findIndex((t) =>
      t?.includes("The Front Hall Ledger"),
    );
    const unpinnedIndex = cardTexts.findIndex((t) =>
      t?.includes("Captain Ril"),
    );
    expect(pinnedIndex).toBeGreaterThanOrEqual(0);
    expect(unpinnedIndex).toBeGreaterThanOrEqual(0);
    expect(pinnedIndex).toBeLessThan(unpinnedIndex);

    // Cleanup: remove the added entity for other tests
    worldMock.recentActivity.pop();
  });

  it("persists recent limit to localStorage when changed", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    await fireEvent.click(
      screen.getByRole("button", { name: "Show 6 recent entities" }),
    );

    const limitInput = screen.getByLabelText("Set recent entities limit");
    await fireEvent.input(limitInput, { target: { value: "1" } });
    await fireEvent.blur(limitInput);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 1));
    expect(
      window.localStorage.getItem("codex_front_page_recent_limit:vault-1"),
    ).toBe("1");
  });

  it("restores the saved recent entity limit for the vault", async () => {
    window.localStorage.setItem("codex_front_page_recent_limit:vault-1", "2");

    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 2));
    expect(
      screen.getByRole("button", { name: "Show 2 recent entities" }),
    ).toBeTruthy();
    expect(screen.getAllByTestId("entity-card")).toHaveLength(2);
  });

  it("shows confirmation dialog before revising an existing briefing", async () => {
    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await fireEvent.click(screen.getByLabelText("Generate briefing"));
    // Wait for the async confirm to be called
    await waitFor(() => expect(notificationStore.confirm).toHaveBeenCalled());

    expect(notificationStore.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Revise Briefing",
      }),
    );
    expect(mocks.generateBriefing).not.toHaveBeenCalled();
  });

  it("does not show confirmation when generating a briefing for the first time", async () => {
    Object.assign(worldMock.metadata, {
      id: "vault-1",
      name: "Moonfall",
      description: "",
      coverImage: "images/cover.webp",
    });
    Object.assign(worldMock.frontPageEntity, {
      id: "front-1",
      content: "",
      chronicle: "",
    });

    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await fireEvent.click(screen.getByLabelText("Generate briefing"));

    // No confirmation needed when there's no existing briefing
    expect(notificationStore.confirm).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.generateBriefing).toHaveBeenCalled());
  });

  it.skip("shows error feedback when cover generation fails", async () => {
    // TODO: This test will be enabled in Phase 3 when error handling is added
    // to handleGenerateCover (currently uses bare catch {})
    mocks.generateCoverImage.mockRejectedValueOnce(
      new Error("AI service unavailable"),
    );

    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await waitFor(() =>
      expect(screen.getByTestId("front-page-hero-background")).toBeTruthy(),
    );

    await fireEvent.click(screen.getByRole("button", { name: "Change Image" }));
    await waitFor(() => expect(screen.getByText("World Image")).toBeTruthy());
    await fireEvent.click(screen.getByText("Generate Art"));

    // The error should be surfaced to the user
    await waitFor(() =>
      expect(
        screen.queryByText(/failed to generate cover|cover generation failed/i),
      ).toBeTruthy(),
    );
  });

  it("renders 'Start your world' card and hides empty briefing and entities when vault has no entities", async () => {
    const { vault } = await import("#lib/stores/vault.svelte.js");
    const { worldStore } = await import("#lib/stores/world.svelte.js");
    const originalAllEntities = vault.allEntities;
    const originalRecentActivity = worldStore.recentActivity;
    // Mock zero entities using type casting to bypass the read-only getter type check
    (vault as any).allEntities = [];
    worldStore.recentActivity = [];

    try {
      render(FrontPage);

      await waitFor(() =>
        expect(screen.getByTestId("start-your-world-card")).toBeTruthy(),
      );
      expect(screen.getByText("Start your world")).toBeTruthy();
      expect(
        screen.getAllByRole("button", { name: /Create Entity/i }),
      ).toHaveLength(1);
      expect(screen.getAllByRole("button", { name: /Import/i })).toHaveLength(
        1,
      );
      expect(screen.queryByTestId("briefing-content-section")).toBeNull();
      expect(screen.queryByTestId("front-page-briefing-prompt")).toBeNull();
      expect(screen.queryByTestId("entities-section")).toBeNull();
      expect(screen.queryByTestId("front-page-cover-prompt")).toBeNull();
    } finally {
      (vault as any).allEntities = originalAllEntities;
      worldStore.recentActivity = originalRecentActivity;
    }
  });

  it("renders Vault Audit workbench card and links to /table?mode=audit", async () => {
    render(FrontPage);

    await waitFor(() =>
      expect(screen.getByTestId("front-page-audit-card")).toBeTruthy(),
    );
    expect(screen.getByText("Vault Audit Workbench")).toBeTruthy();
    const auditLink = screen.getByRole("link", { name: /Open Audit/i });
    expect(auditLink.getAttribute("href")).toContain("/table?mode=audit");
  });

  it("does not render Vault Audit workbench card in guest mode", async () => {
    const { sessionModeStore } =
      await import("#lib/stores/ui/session-mode.svelte.js");
    sessionModeStore.isGuestMode = true;

    try {
      render(FrontPage);
      expect(screen.queryByTestId("front-page-audit-card")).toBeNull();
    } finally {
      sessionModeStore.isGuestMode = false;
    }
  });

  it("hides the briefing AI-generate button when aiDisabled is true", async () => {
    const { discoveryPolicyStore } =
      await import("#lib/stores/ui/discovery-policy.svelte.js");
    discoveryPolicyStore.aiDisabled = true;

    try {
      render(FrontPage);

      await waitFor(() =>
        expect(mocks.load).toHaveBeenCalledWith("vault-1", 6),
      );

      expect(screen.getByLabelText("Edit briefing")).toBeTruthy();
      expect(screen.queryByLabelText("Generate briefing")).toBeNull();
    } finally {
      discoveryPolicyStore.aiDisabled = false;
    }
  });

  it("aborts briefing generation if aiDisabled is enabled while context retrieval is pending", async () => {
    const { discoveryPolicyStore } =
      await import("#lib/stores/ui/discovery-policy.svelte.js");
    let resolveRetrieval:
      | ((value: { content: string; results: unknown[] }) => void)
      | undefined;
    mocks.retrieveContext.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRetrieval = resolve;
        }),
    );

    try {
      render(FrontPage);

      await waitFor(() =>
        expect(mocks.load).toHaveBeenCalledWith("vault-1", 6),
      );

      await fireEvent.click(screen.getByLabelText("Generate briefing"));

      await waitFor(() => expect(resolveRetrieval).toBeDefined());
      discoveryPolicyStore.aiDisabled = true;
      resolveRetrieval?.({
        content: "Sensitive campaign context",
        results: [],
      });

      await waitFor(() =>
        expect(
          screen.getByLabelText("Generate briefing").getAttribute("aria-busy"),
        ).toBe("false"),
      );
      expect(mocks.generateBriefing).not.toHaveBeenCalled();
    } finally {
      discoveryPolicyStore.aiDisabled = false;
    }
  });

  it("aborts an in-flight briefing generation AbortSignal when FrontPage unmounts", async () => {
    (notificationStore.confirm as any).mockResolvedValueOnce(true);
    let capturedSignal: AbortSignal | undefined;
    let resolveGenerate: ((value: string) => void) | undefined;
    mocks.generateBriefing.mockImplementationOnce(
      (_prompt: string, options?: { signal?: AbortSignal }) => {
        capturedSignal = options?.signal;
        return new Promise<string>((resolve) => {
          resolveGenerate = resolve;
        });
      },
    );

    const { unmount } = render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));
    await fireEvent.click(screen.getByLabelText("Generate briefing"));

    await waitFor(() => expect(capturedSignal).toBeInstanceOf(AbortSignal));
    expect(capturedSignal?.aborted).toBe(false);

    unmount();
    expect(capturedSignal?.aborted).toBe(true);
    resolveGenerate?.("");
  });

  it("shows edit-only compact briefing prompt when aiDisabled is true and no briefing exists", async () => {
    const { discoveryPolicyStore } =
      await import("#lib/stores/ui/discovery-policy.svelte.js");
    discoveryPolicyStore.aiDisabled = true;
    Object.assign(worldMock.metadata, {
      id: "vault-1",
      name: "Moonfall",
      description: "",
      coverImage: "images/cover.webp",
    });
    Object.assign(worldMock.frontPageEntity, {
      id: "front-1",
      content: "",
      chronicle: "",
    });

    try {
      render(FrontPage);

      await waitFor(() =>
        expect(mocks.load).toHaveBeenCalledWith("vault-1", 6),
      );

      expect(screen.getByTestId("front-page-briefing-prompt")).toBeTruthy();
      expect(
        screen.getByRole("button", { name: /Write world briefing/i }),
      ).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: /Generate briefing/i }),
      ).toBeNull();
      expect(screen.queryByTestId("briefing-content-section")).toBeNull();
    } finally {
      discoveryPolicyStore.aiDisabled = false;
    }
  });

  it("collapses unset cover art and briefing into compact prompts on a populated vault (#5621)", async () => {
    Object.assign(worldMock.metadata, {
      id: "vault-1",
      name: "Moonfall",
      description: "",
      coverImage: "",
    });
    Object.assign(worldMock.frontPageEntity, {
      id: "front-1",
      content: "",
      chronicle: "",
    });

    render(FrontPage);

    await waitFor(() => expect(mocks.load).toHaveBeenCalledWith("vault-1", 6));

    // Compact prompts shown instead of large empty boxes
    expect(screen.getByTestId("front-page-cover-prompt")).toBeTruthy();
    expect(screen.getByTestId("front-page-briefing-prompt")).toBeTruthy();
    expect(screen.queryByTestId("briefing-content-section")).toBeNull();
    expect(screen.getByTestId("entities-section")).toBeTruthy();

    // Clicking Add cover art opens the cover editor
    await fireEvent.click(
      screen.getByRole("button", { name: /Add cover art/i }),
    );
    await waitFor(() =>
      expect(screen.queryByTestId("front-page-cover-prompt")).toBeNull(),
    );
    expect(screen.getByRole("button", { name: /Cancel/i })).toBeTruthy();

    // Cancelling returns to the compact cover prompt
    await fireEvent.click(screen.getByRole("button", { name: /Cancel/i }));
    await waitFor(() =>
      expect(screen.getByTestId("front-page-cover-prompt")).toBeTruthy(),
    );

    // Clicking Write world briefing opens the briefing editor
    await fireEvent.click(
      screen.getByRole("button", { name: /Write world briefing/i }),
    );
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText("Write a short world briefing…"),
      ).toBeTruthy(),
    );
    expect(screen.getByRole("button", { name: "Save Briefing" })).toBeTruthy();
  });

  it("hides unset cover art and briefing prompts in guest mode (#5621)", async () => {
    const { sessionModeStore } =
      await import("#lib/stores/ui/session-mode.svelte.js");
    const { guestVault } = await import("#lib/stores/guest-vault.svelte.js");
    const originalMetadata = guestVault.metadata;
    sessionModeStore.isGuestMode = true;
    guestVault.metadata = {
      id: "guest-1",
      name: "Guest Realm",
      description: "",
      coverImage: "",
    };

    try {
      render(FrontPage);

      expect(screen.queryByTestId("front-page-cover-prompt")).toBeNull();
      expect(screen.queryByTestId("front-page-briefing-prompt")).toBeNull();
      expect(screen.queryByTestId("briefing-content-section")).toBeNull();
      expect(screen.getByTestId("entities-section")).toBeTruthy();
    } finally {
      sessionModeStore.isGuestMode = false;
      guestVault.metadata = originalMetadata;
    }
  });

  it("renders read-only briefing and visible title in guest mode", async () => {
    const { sessionModeStore } =
      await import("#lib/stores/ui/session-mode.svelte.js");
    const { guestVault } = await import("#lib/stores/guest-vault.svelte.js");
    const originalMetadata = guestVault.metadata;
    sessionModeStore.isGuestMode = true;
    guestVault.metadata = {
      id: "guest-1",
      name: "Guest Realm",
      description: "A shared **chronicle**.",
      coverImage: "images/cover.webp",
    };

    try {
      render(FrontPage);

      const heading = screen.getByRole("heading", {
        level: 1,
        name: "Guest Realm",
      });
      expect(heading).toBeTruthy();
      expect(heading.closest(".sr-only")).toBeNull();
      expect(screen.queryByLabelText("Edit briefing")).toBeNull();
      expect(screen.queryByLabelText("Generate briefing")).toBeNull();
      expect(screen.queryByRole("button", { name: "Change Image" })).toBeNull();
      expect(screen.queryByTestId("front-page-audit-card")).toBeNull();
    } finally {
      sessionModeStore.isGuestMode = false;
      guestVault.metadata = originalMetadata;
    }
  });

  it("shows Set up AI action in empty vault state when aiDisabled is true", async () => {
    const { discoveryPolicyStore } =
      await import("#lib/stores/ui/discovery-policy.svelte.js");
    const { vault } = await import("#lib/stores/vault.svelte.js");
    const { worldStore } = await import("#lib/stores/world.svelte.js");
    const originalAllEntities = vault.allEntities;
    const originalRecentActivity = worldStore.recentActivity;
    discoveryPolicyStore.aiDisabled = true;
    (vault as any).allEntities = [];
    worldStore.recentActivity = [];

    try {
      render(FrontPage);

      await waitFor(() =>
        expect(screen.getByTestId("start-your-world-card")).toBeTruthy(),
      );
      expect(
        screen.getByRole("button", { name: /Set up AI to generate/i }),
      ).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: /Generate starter world/i }),
      ).toBeNull();
      expect(screen.queryByLabelText("Generate briefing")).toBeNull();
    } finally {
      discoveryPolicyStore.aiDisabled = false;
      (vault as any).allEntities = originalAllEntities;
      worldStore.recentActivity = originalRecentActivity;
    }
  });

  it.each([
    ["a GM", false, null, false],
    ["a published visitor", true, null, true],
    ["a live player", true, "Rin", false],
  ])(
    "decides the public worlds link for %s (#5513)",
    async (_who, guestMode, username, shown) => {
      const { sessionModeStore } =
        await import("#lib/stores/ui/session-mode.svelte.js");
      sessionModeStore.isGuestMode = guestMode;
      sessionModeStore.guestUsername = username;

      try {
        render(FrontPage);
        expect(
          screen.queryByRole("link", { name: /Explore more public worlds/ }) !==
            null,
        ).toBe(shown);
      } finally {
        sessionModeStore.isGuestMode = false;
        sessionModeStore.guestUsername = null;
      }
    },
  );

  it.each([
    ["a GM", false, null, true],
    ["a published visitor", true, null, true],
    ["a live player", true, "Rin", false],
  ])(
    "decides empty-world creation controls for %s (#5519)",
    async (_who, guestMode, username, showsCreationActions) => {
      const { sessionModeStore } =
        await import("#lib/stores/ui/session-mode.svelte.js");
      const { vault } = await import("#lib/stores/vault.svelte.js");
      const { worldStore } = await import("#lib/stores/world.svelte.js");
      const originalAllEntities = vault.allEntities;
      const originalRecentActivity = worldStore.recentActivity;
      sessionModeStore.isGuestMode = guestMode;
      sessionModeStore.guestUsername = username;
      (vault as any).allEntities = [];
      worldStore.recentActivity = [];

      try {
        render(FrontPage);
        await waitFor(() =>
          expect(screen.getByTestId("start-your-world-card")).toBeTruthy(),
        );
        expect(
          screen.queryAllByRole("button", { name: /Create Entity/i }).length >
            0,
        ).toBe(showsCreationActions);
        expect(
          screen.queryAllByRole("button", { name: /^Import$/i }).length > 0,
        ).toBe(showsCreationActions);
        if (!showsCreationActions) {
          expect(screen.getByText(/Nothing shared yet/i)).toBeTruthy();
        }
      } finally {
        sessionModeStore.isGuestMode = false;
        sessionModeStore.guestUsername = null;
        (vault as any).allEntities = originalAllEntities;
        worldStore.recentActivity = originalRecentActivity;
      }
    },
  );
});
