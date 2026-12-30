/** @vitest-environment jsdom */

import { render, fireEvent, screen } from "@testing-library/svelte";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { createRawSnippet, tick, type Snippet } from "svelte";
import SEOGeneratorLayout from "./SEOGeneratorLayout.svelte";
import { themeStore } from "#lib/stores/theme.svelte.js";
import { publicThemeStore } from "#lib/stores/public-theme.svelte.js";
import * as libraryArtwork from "#lib/services/library-artwork";
import { defaultArtworkCatalogue } from "#lib/services/adventure/artwork/default-artwork-catalogue";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { runShellCtaHandler } from "./marketing-shell";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import type { ArtworkCueDiagnostic } from "./generator-artwork-diagnostics";

const noopSnippet = (() => {}) as unknown as Snippet;

vi.mock("$app/environment", () => ({
  browser: true,
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

const gotoMock = vi.hoisted(() => vi.fn());
vi.mock("$app/navigation", () => ({ goto: gotoMock }));

const trackEventMock = vi.hoisted(() => vi.fn());
const trackPublicGeneratorActionMock = vi.hoisted(() => vi.fn());
const trackPublicGeneratorCtaImpressionMock = vi.hoisted(() => vi.fn());
const getPublicShareCountsMock = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("#lib/services/analytics/zaraz-analytics.js", () => ({
  trackEvent: trackEventMock,
  trackPublicGeneratorAction: trackPublicGeneratorActionMock,
  trackPublicGeneratorCtaImpression: trackPublicGeneratorCtaImpressionMock,
}));
vi.mock(
  "#lib/services/sharing/GeneratorShareService.js",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("#lib/services/sharing/GeneratorShareService.js")
      >();
    return {
      ...actual,
      publicShareCountsCache: {
        get: getPublicShareCountsMock,
      },
    };
  },
);

// Stub Element.prototype.animate for JSDOM / Svelte 5 transitions compatibility
if (typeof Element !== "undefined" && !Element.prototype.animate) {
  Element.prototype.animate = () => {
    return {
      cancel: () => {},
      finish: () => {},
      pause: () => {},
      play: () => {},
      reverse: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    } as any;
  };
}

describe("SEOGeneratorLayout Theming Sync", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    getPublicShareCountsMock.mockReset();
    getPublicShareCountsMock.mockResolvedValue({});
    publicThemeStore.clear();
  });

  it("updates only public session theme when a generator genre changes", async () => {
    const setThemeSpy = vi.spyOn(publicThemeStore, "setTheme");
    const vaultThemeSpy = vi.spyOn(themeStore, "setTheme");

    // Set up a mock generate function
    const mockGenerate = vi.fn().mockResolvedValue({
      title: "Test Title",
      type: "Faction",
      content: "Test Content",
      lore: "Test Lore",
      labels: [],
      status: "draft",
    });

    const { rerender } = render(SEOGeneratorLayout, {
      props: {
        theme: "Classic Fantasy",
        isThemeCustomizable: true,
        generate: mockGenerate,
        formFields: noopSnippet,
      },
    });

    // Initial check: activeThemeId for "Classic Fantasy" is "fantasy"
    // The public genre changes without persisting a new vault theme.
    expect(setThemeSpy).toHaveBeenCalledWith("fantasy");

    setThemeSpy.mockClear();

    // Rerender with a new theme: "Cyberpunk / Corporate" (maps to "cyberpunk")
    await rerender({
      theme: "Cyberpunk / Corporate",
      isThemeCustomizable: true,
      generate: mockGenerate,
      formFields: noopSnippet,
    });

    expect(setThemeSpy).toHaveBeenCalledWith("cyberpunk");
    expect(vaultThemeSpy).not.toHaveBeenCalled();
  });

  it("emits a pre-paint theme bootstrap only for customizable genres (#5149)", () => {
    const mockGenerate = vi.fn().mockResolvedValue({});
    const { unmount } = render(SEOGeneratorLayout, {
      props: {
        theme: "Classic Fantasy",
        isThemeCustomizable: true,
        generate: mockGenerate,
        formFields: noopSnippet,
      },
    });
    expect(document.head.innerHTML).toContain("window.__codexApplyTheme");
    expect(document.head.innerHTML).toContain('"fantasy"');
    unmount();
    document.head.innerHTML = "";

    render(SEOGeneratorLayout, {
      props: {
        theme: "Classic Fantasy",
        isThemeCustomizable: false,
        generate: mockGenerate,
        formFields: noopSnippet,
      },
    });
    expect(document.head.innerHTML).not.toContain("window.__codexApplyTheme");
  });

  it("emits fallback themeBootstrapConfig when provided", () => {
    const mockGenerate = vi.fn().mockResolvedValue({});
    render(SEOGeneratorLayout, {
      props: {
        theme: "Sci-Fi / Space Opera",
        isThemeCustomizable: true,
        themeBootstrapConfig: {
          mode: "fallback",
          themeId: "scifi",
          allowStored: false,
          publicMap: { cyberpunk: "cyberpunk" },
        },
        generate: mockGenerate,
        formFields: noopSnippet,
      },
    });

    expect(document.head.innerHTML).toContain("window.__codexApplyTheme");
    expect(document.head.innerHTML).toContain('"fallback":true');
    expect(document.head.innerHTML).toContain('"stored":false');
    expect(document.head.innerHTML).toContain('"cyberpunk":"cyberpunk"');
  });

  it("does not overwrite the next public page's explicit theme on navigation", async () => {
    render(SEOGeneratorLayout, {
      props: {
        theme: "Cyberpunk / Corporate",
        isThemeCustomizable: true,
        generate: vi.fn().mockResolvedValue({}),
        formFields: noopSnippet,
      },
    });
    expect(publicThemeStore.themeId).toBe("cyberpunk");

    // The outgoing generator must not react to external context changes.
    publicThemeStore.setTheme("pirate");
    await tick();
    expect(publicThemeStore.themeId).toBe("pirate");
  });

  it("renders a page's lead content above the output only when given", () => {
    const outputLead = createRawSnippet(() => ({
      render: () => "<p>Lead content</p>",
    }));
    const { unmount } = render(SEOGeneratorLayout, {
      props: { generate: vi.fn(), formFields: noopSnippet, outputLead },
    });
    expect(screen.getByText("Lead content")).toBeTruthy();
    unmount();

    render(SEOGeneratorLayout, {
      props: { generate: vi.fn(), formFields: noopSnippet },
    });
    expect(screen.queryByText("Lead content")).toBeNull();
  });

  it("folds the sample draft away and leads with the lead content on phones", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    const outputLead = createRawSnippet(() => ({
      render: () => "<p>Lead content</p>",
    }));
    const { container } = render(SEOGeneratorLayout, {
      props: {
        generate: vi.fn(),
        formFields: noopSnippet,
        outputLead,
        initialDraft: {
          type: "character",
          title: "Sample names",
          content: "- **Ael**: x",
          lore: "",
          labels: [],
          status: "draft",
        },
        aiToggleScope: "Applies to the write-up only.",
      },
    });

    const details = screen
      .getByText("See an example write-up")
      .closest("details")!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain("Sample names");
    const lead = screen.getByText("Lead content").parentElement!;
    expect(lead.className).toMatch(/(^| )order-1( |$)/);
    const form = container.querySelector("form")!;
    expect(form.closest(".order-1")).toBeTruthy();
    expect(
      lead.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText("Applies to the write-up only.")).toBeTruthy();
  });

  it("labels the folded example as 'See example names with notes' when variant is names", () => {
    const outputLead = createRawSnippet(() => ({
      render: () => "<p>Quick names</p>",
    }));
    render(SEOGeneratorLayout, {
      props: {
        generate: vi.fn(),
        formFields: noopSnippet,
        outputLead,
        variant: "names",
        initialDraft: {
          type: "character",
          title: "Sample names",
          content: "- **Ael**: x",
          lore: "",
          labels: [],
          status: "draft",
        },
      },
    });

    const details = screen
      .getByText("See example names with notes")
      .closest("details")!;
    expect(details.open).toBe(false);
    expect(screen.queryByText("See an example write-up")).toBeNull();
  });

  it("places the lead controls before the form in the mobile keyboard order", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    const outputLead = createRawSnippet(() => ({
      render: () => '<button type="button">Quick name</button>',
    }));
    const formFields = createRawSnippet(() => ({
      render: () => '<input aria-label="Name setting" />',
    }));

    render(SEOGeneratorLayout, {
      props: { generate: vi.fn(), formFields, outputLead },
    });
    await tick();

    const quickName = screen.getByRole("button", { name: "Quick name" });
    const setting = screen.getByRole("textbox", { name: "Name setting" });
    expect(
      Boolean(
        quickName.compareDocumentPosition(setting) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
    vi.unstubAllGlobals();
  });

  it("shows the sample draft openly when there is no lead content", () => {
    render(SEOGeneratorLayout, {
      props: {
        generate: vi.fn(),
        formFields: noopSnippet,
        initialDraft: {
          type: "character",
          title: "Sample names",
          content: "- **Ael**: x",
          lore: "",
          labels: [],
          status: "draft",
        },
      },
    });

    expect(screen.queryByText("See an example write-up")).toBeNull();
    expect(screen.getByText("Sample names").closest("details")).toBeNull();
  });

  it("widens the form column only for pages that opt in with wideForm", () => {
    const generate = vi.fn().mockResolvedValue({});
    const narrow = render(SEOGeneratorLayout, {
      props: { generate, formFields: noopSnippet, autoGenerateExplicit: true },
    });
    expect(narrow.container.querySelector(".lg\\:col-span-5")).toBeNull();
    expect(narrow.container.querySelectorAll(".lg\\:col-span-3")).toHaveLength(
      2,
    );
    narrow.unmount();

    const wide = render(SEOGeneratorLayout, {
      props: {
        generate,
        formFields: noopSnippet,
        autoGenerateExplicit: true,
        wideForm: true,
      },
    });
    expect(wide.container.querySelector(".lg\\:col-span-5")).not.toBeNull();
    expect(wide.container.querySelector(".lg\\:col-span-7")).not.toBeNull();
    expect(wide.container.querySelector(".lg\\:col-span-12")).not.toBeNull();
  });

  it("stacks form, output and table notes in one column with singleColumn", () => {
    const { container } = render(SEOGeneratorLayout, {
      props: {
        generate: vi.fn().mockResolvedValue({}),
        formFields: noopSnippet,
        autoGenerateExplicit: true,
        singleColumn: true,
      },
    });
    expect(container.querySelectorAll(".lg\\:col-span-12")).toHaveLength(3);
    expect(container.querySelector(".lg\\:col-span-5")).toBeNull();
    expect(container.querySelector(".lg\\:col-span-3")).toBeNull();
  });

  it("leaves submitting to the form fields when showSubmitButton is false", async () => {
    const generate = vi.fn().mockResolvedValue({});
    const { container } = render(SEOGeneratorLayout, {
      props: {
        generate,
        formFields: noopSnippet,
        autoGenerateExplicit: true,
        showSubmitButton: false,
      },
    });
    expect(container.querySelector("#generate-button")).toBeNull();
    expect(container.querySelector("#ai-toggle")).toBeNull();

    // An implicit submit (Enter in a lone input) must not start a generation.
    await fireEvent.submit(container.querySelector("form")!);
    expect(generate).not.toHaveBeenCalled();
  });

  it("does NOT change public genre when isThemeCustomizable is false", async () => {
    const setThemeSpy = vi.spyOn(publicThemeStore, "setTheme");

    const mockGenerate = vi.fn().mockResolvedValue({});

    const { rerender } = render(SEOGeneratorLayout, {
      props: {
        theme: "Classic Fantasy",
        isThemeCustomizable: false,
        generate: mockGenerate,
        formFields: noopSnippet,
      },
    });

    expect(setThemeSpy).not.toHaveBeenCalled();

    // Rerender with a new theme
    await rerender({
      theme: "Cyberpunk / Corporate",
      isThemeCustomizable: false,
      generate: mockGenerate,
      formFields: noopSnippet,
    });

    expect(setThemeSpy).not.toHaveBeenCalled();
  });

  describe("JSON-LD Schema Generation", () => {
    afterEach(() => {
      document.head.innerHTML = "";
    });

    it("generates and injects correct SoftwareApplication, BreadcrumbList, and FAQPage schemas (FAQPage emitted once, not duplicated in SoftwareApplication)", () => {
      const mockGenerate = vi.fn().mockResolvedValue({});

      render(SEOGeneratorLayout, {
        props: {
          pageTitle: "RPG NPC Generator | Codex Cryptica",
          metaDescription: "Generate awesome characters.",
          canonicalPath: "/generators/npc",
          generate: mockGenerate,
          formFields: noopSnippet,
          faqs: [{ question: "FAQ Q1?", answer: "FAQ A1." }],
        },
      });

      const scripts = document.querySelectorAll(
        'script[type="application/ld+json"]',
      );
      let softwareAppFound = false;
      let breadcrumbFound = false;
      let faqPageCount = 0;

      scripts.forEach((script) => {
        try {
          const json = JSON.parse(script.innerHTML);
          if (json["@type"] === "SoftwareApplication") {
            softwareAppFound = true;
            expect(json.name).toBe("Codex Cryptica");
            expect(json.mainEntity).toBeUndefined();
          } else if (json["@type"] === "BreadcrumbList") {
            breadcrumbFound = true;
            expect(json.itemListElement).toHaveLength(3);
            expect(json.itemListElement[1].name).toBe("Generators");
            expect(json.itemListElement[2].name).toBe("RPG NPC Generator");
          } else if (json["@type"] === "FAQPage") {
            faqPageCount += 1;
            expect(json.mainEntity[0].name).toBe("FAQ Q1?");
          }
        } catch {
          // ignore
        }
      });

      expect(softwareAppFound).toBe(true);
      expect(breadcrumbFound).toBe(true);
      expect(faqPageCount).toBe(1);
    });

    it("generates and injects correct Person/Place schemas when generatedData is set", async () => {
      const mockGenerate = vi.fn().mockResolvedValue({
        type: "character",
        title: "Initial Character Name",
        content: "Initial Character Bio description.",
        lore: "Some lore details.",
        labels: ["test-character"],
        status: "active",
      });

      render(SEOGeneratorLayout, {
        props: {
          pageTitle: "RPG NPC Generator | Codex Cryptica",
          metaDescription: "Generate awesome characters.",
          canonicalPath: "/generators/npc",
          generate: mockGenerate,
          formFields: noopSnippet,
          faqs: [],
        },
      });

      await vi.waitFor(() => {
        expect(mockGenerate).toHaveBeenCalled();
        expect(
          [...document.querySelectorAll('script[type="application/ld+json"]')]
            .map((script) => JSON.parse(script.innerHTML))
            .some((schema) => schema["@type"] === "Person"),
        ).toBe(true);
      });

      const scripts = document.querySelectorAll(
        'script[type="application/ld+json"]',
      );
      let personSchemaFound = false;

      scripts.forEach((script) => {
        try {
          const json = JSON.parse(script.innerHTML);
          if (json["@type"] === "Person") {
            personSchemaFound = true;
            expect(json.name).toBe("Initial Character Name");
            expect(json.description).toBe("Initial Character Bio description.");
            expect(json.knowsAbout).toEqual(["test-character"]);
          }
        } catch {
          // ignore
        }
      });

      expect(personSchemaFound).toBe(true);
    });
  });

  describe("Open Graph & Twitter Card Meta Tags", () => {
    afterEach(() => {
      document.head.innerHTML = "";
    });

    it("renders default OG and Twitter meta tags with fallback image and alt", () => {
      const mockGenerate = vi.fn().mockResolvedValue({});

      render(SEOGeneratorLayout, {
        props: {
          pageTitle: "RPG NPC Generator | Codex Cryptica",
          metaDescription: "Generate awesome characters.",
          canonicalPath: "/generators/npc",
          generate: mockGenerate,
          formFields: noopSnippet,
        },
      });

      const ogImage = document.querySelector('meta[property="og:image"]');
      const ogImageAlt = document.querySelector(
        'meta[property="og:image:alt"]',
      );
      const ogWidth = document.querySelector('meta[property="og:image:width"]');
      const ogHeight = document.querySelector(
        'meta[property="og:image:height"]',
      );
      const twitterCard = document.querySelector('meta[name="twitter:card"]');
      const twitterImage = document.querySelector('meta[name="twitter:image"]');
      const twitterImageAlt = document.querySelector(
        'meta[name="twitter:image:alt"]',
      );

      expect(ogImage?.getAttribute("content")).toBe(
        "https://assets.codexcryptica.com/screenshots/feature-connect.jpg",
      );
      expect(ogImageAlt?.getAttribute("content")).toBe(
        "A Codex Cryptica campaign vault showing an entity graph beside an open character record",
      );
      expect(ogWidth?.getAttribute("content")).toBe("1600");
      expect(ogHeight?.getAttribute("content")).toBe("1000");
      expect(twitterCard?.getAttribute("content")).toBe("summary_large_image");
      expect(twitterImage?.getAttribute("content")).toBe(
        "https://assets.codexcryptica.com/screenshots/feature-connect.jpg",
      );
      expect(twitterImageAlt?.getAttribute("content")).toBe(
        "A Codex Cryptica campaign vault showing an entity graph beside an open character record",
      );
    });

    it("renders custom OG and Twitter image and alt text when provided", () => {
      const mockGenerate = vi.fn().mockResolvedValue({});

      render(SEOGeneratorLayout, {
        props: {
          pageTitle: "Alien Race Generator | Codex Cryptica",
          metaDescription: "Build unique non-human species.",
          canonicalPath: "/generators/alien-race",
          ogImage:
            "https://assets.codexcryptica.com/screenshots/generator-alien-race.jpg",
          ogImageAlt: "Alien race generator preview",
          generate: mockGenerate,
          formFields: noopSnippet,
        },
      });

      const ogImage = document.querySelector('meta[property="og:image"]');
      const ogImageAlt = document.querySelector(
        'meta[property="og:image:alt"]',
      );
      const twitterImage = document.querySelector('meta[name="twitter:image"]');
      const twitterImageAlt = document.querySelector(
        'meta[name="twitter:image:alt"]',
      );

      expect(ogImage?.getAttribute("content")).toBe(
        "https://assets.codexcryptica.com/screenshots/generator-alien-race.jpg",
      );
      expect(ogImageAlt?.getAttribute("content")).toBe(
        "Alien race generator preview",
      );
      expect(twitterImage?.getAttribute("content")).toBe(
        "https://assets.codexcryptica.com/screenshots/generator-alien-race.jpg",
      );
      expect(twitterImageAlt?.getAttribute("content")).toBe(
        "Alien race generator preview",
      );
    });

    it("omits image alt tags when custom ogImage is provided without ogImageAlt to prevent mismatched descriptions", () => {
      const mockGenerate = vi.fn().mockResolvedValue({});

      render(SEOGeneratorLayout, {
        props: {
          pageTitle: "Custom Generator | Codex Cryptica",
          metaDescription: "Custom description.",
          canonicalPath: "/generators/custom",
          ogImage:
            "https://assets.codexcryptica.com/screenshots/generator-custom.jpg",
          generate: mockGenerate,
          formFields: noopSnippet,
        },
      });

      const ogImage = document.querySelector('meta[property="og:image"]');
      const ogImageAlt = document.querySelector(
        'meta[property="og:image:alt"]',
      );
      const twitterImage = document.querySelector('meta[name="twitter:image"]');
      const twitterImageAlt = document.querySelector(
        'meta[name="twitter:image:alt"]',
      );

      expect(ogImage?.getAttribute("content")).toBe(
        "https://assets.codexcryptica.com/screenshots/generator-custom.jpg",
      );
      expect(ogImageAlt).toBeNull();
      expect(twitterImage?.getAttribute("content")).toBe(
        "https://assets.codexcryptica.com/screenshots/generator-custom.jpg",
      );
      expect(twitterImageAlt).toBeNull();
    });
  });

  describe("Smart copy integration", () => {
    it("passes full and section Markdown through the injected clipboard service", async () => {
      const copyContent = vi.fn().mockResolvedValue(true);
      const seedDraft = {
        type: "character" as const,
        title: "Seed",
        summary: "A useful NPC.",
        content: "### Chronicle\nA useful NPC.",
        lore: "### Secret\nA hidden truth.",
        labels: ["ally"],
        status: "draft" as const,
      };

      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/npc",
          generate: vi.fn().mockResolvedValue(seedDraft),
          formFields: noopSnippet,
          initialDraft: seedDraft,
          clipboardService: { copyContent } as never,
        },
      });

      await tick();
      await fireEvent.click(document.querySelector("#copy-markdown-btn")!);
      await fireEvent.click(
        screen.getByRole("button", { name: "Copy Chronicle as Markdown" }),
      );

      expect(copyContent).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          markdown: expect.stringContaining("# Seed"),
        }),
      );
      expect(copyContent).toHaveBeenNthCalledWith(2, {
        markdown: "### Chronicle\nA useful NPC.",
      });
    });

    it("shows error feedback when the injected service reports total failure", async () => {
      const copyContent = vi.fn().mockResolvedValue(false);
      const seedDraft = {
        type: "character" as const,
        title: "Seed",
        content: "A useful NPC.",
        lore: "",
        labels: [],
        status: "draft" as const,
      };

      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/npc",
          generate: vi.fn().mockResolvedValue(seedDraft),
          formFields: noopSnippet,
          initialDraft: seedDraft,
          clipboardService: { copyContent } as never,
        },
      });

      await tick();
      await fireEvent.click(document.querySelector("#copy-markdown-btn")!);

      expect(screen.getByText("Could not copy")).toBeTruthy();
      expect(screen.queryByText("Copied!")).toBeNull();
    });
  });

  describe("Names variant rendering", () => {
    it("renders names as beautiful cards with copy buttons when variant is 'names'", () => {
      const mockGenerate = vi.fn().mockResolvedValue({});
      const initialDraft = {
        type: "character" as const,
        title: "Test Names",
        content: "- **Iridian Vespera**: A nomadic chronicler.",
        lore: "",
        labels: ["rpg-names"],
        status: "draft" as const,
      };

      const { container } = render(SEOGeneratorLayout, {
        props: {
          pageTitle: "Names Generator",
          metaDescription: "Generate names.",
          canonicalPath: "/tools/fantasy-name-generator",
          generate: mockGenerate,
          formFields: noopSnippet,
          initialDraft,
          variant: "names",
        },
      });

      // It should render a card div
      const card = container.querySelector(".group.relative.flex.flex-col");
      expect(card).toBeTruthy();

      // The name should be rendered with font-header
      const nameSpan = card?.querySelector(
        ".font-header.font-bold.text-theme-primary",
      );
      expect(nameSpan).toBeTruthy();
      expect(nameSpan?.textContent?.trim()).toBe("Iridian Vespera");

      // The copy button should have copy icon and the data-copy-text attribute
      const copyBtn = card?.querySelector(
        "button[data-copy-text='Iridian Vespera']",
      );
      expect(copyBtn).toBeTruthy();
      expect(copyBtn?.querySelector(".icon-\\[lucide--copy\\]")).toBeTruthy();
    });
  });

  describe("Offline Local Mode gating (#1494)", () => {
    const originalOnLine = Object.getOwnPropertyDescriptor(
      window.navigator,
      "onLine",
    );

    afterEach(() => {
      if (originalOnLine) {
        Object.defineProperty(window.navigator, "onLine", originalOnLine);
      }
    });

    function setOnline(value: boolean) {
      Object.defineProperty(window.navigator, "onLine", {
        configurable: true,
        value,
      });
    }

    // Provide an initialDraft so the on-mount auto-generate short-circuits and
    // we only observe the explicit Generate-button call.
    const seedDraft = {
      type: "character" as const,
      title: "Seed",
      content: "seed",
      lore: "",
      labels: [],
      status: "draft" as const,
    };

    it("forces useAI:false when offline even if the AI toggle is on", async () => {
      setOnline(false);
      const mockGenerate = vi.fn().mockResolvedValue(seedDraft);

      const { container } = render(SEOGeneratorLayout, {
        props: {
          generate: mockGenerate,
          formFields: noopSnippet,
          initialDraft: seedDraft,
        },
      });

      await tick();
      mockGenerate.mockClear();

      const button = container.querySelector(
        "#generate-button",
      ) as HTMLButtonElement;
      await fireEvent.click(button);

      expect(mockGenerate).toHaveBeenCalledWith({ useAI: false });
    });

    it("uses AI when online and the AI toggle is on (default)", async () => {
      setOnline(true);
      const mockGenerate = vi.fn().mockResolvedValue(seedDraft);

      const { container } = render(SEOGeneratorLayout, {
        props: {
          generate: mockGenerate,
          formFields: noopSnippet,
          initialDraft: seedDraft,
        },
      });

      await tick();
      mockGenerate.mockClear();

      const button = container.querySelector(
        "#generate-button",
      ) as HTMLButtonElement;
      await fireEvent.click(button);

      expect(mockGenerate).toHaveBeenCalledWith({ useAI: true });
    });
  });

  describe("Generated content sanitization", () => {
    it("sanitizes unsafe HTML from generated content before rendering", () => {
      const mockGenerate = vi.fn().mockResolvedValue({});
      const initialDraft = {
        type: "character" as const,
        title: "Unsafe Draft",
        content:
          '- **Tone**: <img src="x" onerror="alert(1)"><script>alert(1)</script>',
        lore: "",
        labels: ["security"],
        status: "draft" as const,
      };

      const { container } = render(SEOGeneratorLayout, {
        props: {
          pageTitle: "Security Test",
          metaDescription: "Security test.",
          canonicalPath: "/generators/npc",
          generate: mockGenerate,
          formFields: noopSnippet,
          initialDraft,
        },
      });

      expect(container.querySelector("script")).toBeNull();
      expect(container.querySelector("[onerror]")).toBeNull();
      expect(container.querySelector('img[src="x"]')).toBeNull();
      expect(container.innerHTML).not.toContain("<script>alert(1)</script>");
      expect(container.textContent).toContain("Tone");
    });
  });

  describe("Generator funnel tracking (#1796)", () => {
    beforeEach(() => {
      trackEventMock.mockClear();
      trackPublicGeneratorActionMock.mockClear();
    });

    it("does not fire generator_started/generator_completed for the silent on-mount auto-draft", async () => {
      const mockGenerate = vi.fn().mockResolvedValue({
        type: "character",
        title: "Auto Draft",
        content: "auto",
        lore: "",
        labels: [],
        status: "draft",
      });

      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/npc",
          generate: mockGenerate,
          formFields: noopSnippet,
        },
      });

      await vi.waitFor(() => expect(mockGenerate).toHaveBeenCalled());

      expect(trackEventMock).not.toHaveBeenCalledWith(
        "generator_started",
        expect.anything(),
      );
      expect(trackEventMock).not.toHaveBeenCalledWith(
        "generator_completed",
        expect.anything(),
      );
    });

    it("auto-drafts at most once per canonicalPath even if the component re-renders (regression, #2808 review)", async () => {
      // A handoff-arrival page (initialDraft resolving to null so the page
      // seeds itself from handed-over context, e.g. Faction -> Roster) drove
      // this effect and the generatedData=initialDraft sync effect into a
      // runaway loop that hung the tab, because SEOGeneratorLayout is reused
      // across client-side navigations rather than remounted. The guard is
      // keyed by canonicalPath precisely so it survives spurious re-renders
      // of the same page without re-arming for a genuinely new one.
      const mockGenerate = vi.fn().mockResolvedValue({
        type: "note" as const,
        title: "Roster",
        content: "roster",
        lore: "",
        labels: [],
        status: "draft" as const,
      });

      const { rerender } = render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/faction-roster",
          generate: mockGenerate,
          formFields: noopSnippet,
          initialDraft: null,
        },
      });

      await vi.waitFor(() => expect(mockGenerate).toHaveBeenCalledTimes(1));

      await rerender({
        canonicalPath: "/generators/faction-roster",
        generate: mockGenerate,
        formFields: noopSnippet,
        initialDraft: null,
      });
      await tick();
      await tick();

      expect(mockGenerate).toHaveBeenCalledTimes(1);
    });

    it("autoGenerateExplicit=true suppresses the passive on-mount example — nothing fires until the parent calls triggerExplicitAutoGenerate()", async () => {
      // The parent (GeneratorPageContent) owns the handoff-arrival timing —
      // see triggerExplicitAutoGenerate()'s doc comment for why this can't
      // safely be decided reactively inside this component alone.
      const mockGenerate = vi.fn().mockResolvedValue({
        type: "note" as const,
        title: "Roster",
        content: "roster",
        lore: "",
        labels: [],
        status: "draft" as const,
      });

      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/faction-roster",
          generate: mockGenerate,
          formFields: noopSnippet,
          initialDraft: null,
          autoGenerateExplicit: true,
        },
      });

      // Give any (incorrect) passive auto-draft a chance to fire before
      // asserting it didn't.
      await new Promise((r) => setTimeout(r, 50));
      expect(mockGenerate).not.toHaveBeenCalled();
    });

    it("does not request a local seed when the generator requires AI", async () => {
      const mockGenerate = vi.fn().mockResolvedValue({
        type: "note" as const,
        title: "Idea development",
        content: "content",
        lore: "",
        labels: [],
        status: "draft" as const,
      });

      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/tools/idea-developer",
          generate: mockGenerate,
          formFields: noopSnippet,
          aiModeRequired: true,
        },
      });

      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(mockGenerate).not.toHaveBeenCalled();
    });

    it("triggerExplicitAutoGenerate() fires a real (AI-on-by-default) generation, not a throwaway example", async () => {
      const mockGenerate = vi.fn().mockResolvedValue({
        type: "note" as const,
        title: "Roster",
        content: "roster",
        lore: "",
        labels: [],
        status: "draft" as const,
      });

      const { component } = render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/faction-roster",
          generate: mockGenerate,
          formFields: noopSnippet,
          initialDraft: null,
          autoGenerateExplicit: true,
        },
      });

      (
        component as unknown as { triggerExplicitAutoGenerate: () => void }
      ).triggerExplicitAutoGenerate();

      await vi.waitFor(() => expect(mockGenerate).toHaveBeenCalledTimes(1));
      // useAI defaults to true — this goes through the same handleGenerate()
      // path an explicit click uses, unlike the passive example-seed path,
      // which is hardcoded to useAI:false.
      expect(mockGenerate).toHaveBeenCalledWith(
        expect.objectContaining({ useAI: true }),
      );
      // Real generation, not a throwaway example: fires the normal funnel
      // tracking and unlocks onward handoffs the same way an explicit click does.
      await vi.waitFor(() => {
        expect(trackEventMock).toHaveBeenCalledWith(
          "generator_started",
          expect.anything(),
        );
        expect(trackEventMock).toHaveBeenCalledWith(
          "generator_completed",
          expect.anything(),
        );
      });

      // Calling it again for the same page must not double-fire.
      (
        component as unknown as { triggerExplicitAutoGenerate: () => void }
      ).triggerExplicitAutoGenerate();
      await new Promise((r) => setTimeout(r, 50));
      expect(mockGenerate).toHaveBeenCalledTimes(1);
    });

    it("fires generator_started then generator_completed on an explicit Generate click", async () => {
      const seedDraft = {
        type: "character" as const,
        title: "Seed",
        content: "seed",
        lore: "",
        labels: [],
        status: "draft" as const,
      };
      const mockGenerate = vi.fn().mockResolvedValue(seedDraft);

      const { container } = render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/npc",
          generate: mockGenerate,
          formFields: noopSnippet,
          initialDraft: seedDraft,
        },
      });

      await tick();
      trackEventMock.mockClear();
      mockGenerate.mockClear();

      const button = container.querySelector(
        "#generate-button",
      ) as HTMLButtonElement;
      await fireEvent.click(button);
      await vi.waitFor(() => expect(mockGenerate).toHaveBeenCalled());

      expect(trackEventMock).toHaveBeenCalledWith("generator_started", {
        generator_type: "npc",
      });
      expect(trackEventMock).toHaveBeenCalledWith("generator_completed", {
        generator_type: "npc",
      });
    });

    it("offers a Plot Twist only after the user generates a Quest Hook", async () => {
      const seedDraft = {
        type: "event" as const,
        title: "Example Quest",
        content: "An example quest hook.",
        lore: "",
        labels: ["rpg-quest"],
        status: "draft" as const,
      };
      const generatedQuest = {
        ...seedDraft,
        title: "The Bell Beneath Blackwater",
        content: "The newly generated quest hook.",
      };
      const onGeneratePlotTwist = vi.fn();
      const mockGenerate = vi.fn().mockResolvedValue(generatedQuest);

      const { container } = render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/quest",
          eyebrow: "Quest Hook Generator",
          generate: mockGenerate,
          formFields: noopSnippet,
          initialDraft: seedDraft,
          onGeneratePlotTwist,
        },
      });

      expect(
        screen.queryByRole("button", { name: "Generate Plot Twist" }),
      ).toBeNull();

      await fireEvent.click(
        container.querySelector("#generate-button") as HTMLButtonElement,
      );

      const plotTwistButton = await screen.findByRole("button", {
        name: "Generate Plot Twist",
      });
      await fireEvent.click(plotTwistButton);

      expect(onGeneratePlotTwist).toHaveBeenCalledWith(generatedQuest);
    });

    it("keeps the Quest Hook example and hides Plot Twist after generation fails", async () => {
      const seedDraft = {
        type: "event" as const,
        title: "Example Quest",
        content: "An example quest hook.",
        lore: "",
        labels: ["rpg-quest"],
        status: "draft" as const,
      };

      const { container } = render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/quest",
          eyebrow: "Quest Hook Generator",
          generate: vi.fn().mockRejectedValue(new Error("Generation failed")),
          formFields: noopSnippet,
          initialDraft: seedDraft,
          onGeneratePlotTwist: vi.fn(),
        },
      });

      await fireEvent.click(
        container.querySelector("#generate-button") as HTMLButtonElement,
      );
      await screen.findByText("Failed to generate: Generation failed");

      expect(screen.getByText("Example")).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: "Generate Plot Twist" }),
      ).toBeNull();
    });

    it("tracks public Save, Copy, and Open Codex actions", async () => {
      const seedDraft = {
        type: "character" as const,
        title: "Seed",
        summary: "A useful NPC.",
        content: "### Who they are\nA useful NPC.",
        lore: "### Secret\nA secret.",
        labels: [],
        status: "draft" as const,
      };

      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/npc",
          generate: vi.fn().mockResolvedValue(seedDraft),
          formFields: noopSnippet,
          initialDraft: seedDraft,
        },
      });

      await tick();
      await fireEvent.click(document.querySelector("#copy-markdown-btn")!);
      await fireEvent.click(document.querySelector("#save-to-codex-btn")!);

      expect(trackPublicGeneratorActionMock).toHaveBeenCalledWith(
        "copy",
        expect.objectContaining({
          generator_type: "npc",
          copy_target: "markdown",
        }),
      );
      expect(trackPublicGeneratorActionMock).toHaveBeenCalledWith(
        "save_to_codex",
        expect.objectContaining({ generator_type: "npc" }),
      );

      // The header CTA is the shell's button now, so this layout registers its
      // tracking instead of binding it. Running the registered handler is what
      // the shell's onclick does.
      runShellCtaHandler();
      expect(trackPublicGeneratorActionMock).toHaveBeenCalledWith(
        "open_codex",
        expect.objectContaining({
          generator_type: "npc",
          source: "header",
        }),
      );
    });

    it("navigates in the same tab to Codex for the saved draft", async () => {
      const seedDraft = {
        type: "character" as const,
        title: "Seed",
        summary: "A useful NPC.",
        content: "### Who they are\nA useful NPC.",
        lore: "",
        labels: [],
        status: "draft" as const,
      };

      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/npc",
          generate: vi.fn().mockResolvedValue(seedDraft),
          formFields: noopSnippet,
          initialDraft: seedDraft,
        },
      });

      await tick();
      await fireEvent.click(document.querySelector("#save-to-codex-btn")!);

      expect(gotoMock).toHaveBeenCalledTimes(1);
      expect(gotoMock.mock.calls[0][0]).toContain("utm_medium=save-to-vault");
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(document.body.textContent).not.toContain("Saved to your local");
      expect(trackPublicGeneratorActionMock).toHaveBeenCalledWith(
        "open_codex",
        expect.objectContaining({
          generator_type: "npc",
          source: "save_confirmation",
        }),
      );
    });
  });

  describe("Wave 1 value-led continuation CTA", () => {
    it("is absent on initial load and failed generation, and appears only after explicit generation succeeds", async () => {
      const seedDraft = {
        type: "location" as const,
        title: "Kepler Reach",
        summary: "A frontier system.",
        content: "### Stars\nKepler A",
        lore: "### Secret\nHidden gate.",
        labels: ["star-system"],
        status: "draft" as const,
      };
      const generate = vi
        .fn()
        .mockRejectedValueOnce(new Error("AI timeout"))
        .mockResolvedValueOnce({
          ...seedDraft,
          title: "Vega Drift",
          status: "active" as const,
        });

      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/star-system",
          eyebrow: "Star System Generator",
          generate,
          formFields: noopSnippet,
          initialDraft: seedDraft,
        },
      });

      await tick();
      expect(screen.queryByTestId("generator-continuation-callout")).toBeNull();
      expect(screen.queryByText("Add to my Codex")).toBeNull();
      expect(
        screen.getByRole("button", { name: "Save to Codex" }),
      ).toBeTruthy();

      // Failed explicit generation must keep the callout hidden
      await vi.waitFor(() => {
        expect(
          document.querySelector("#generate-button")?.hasAttribute("disabled"),
        ).toBe(false);
      });
      await fireEvent.click(document.querySelector("#generate-button")!);
      await vi.waitFor(() => {
        expect(document.body.textContent).toContain("Failed to generate");
      });
      expect(screen.queryByTestId("generator-continuation-callout")).toBeNull();
      expect(screen.queryByText("Add to my Codex")).toBeNull();

      // Successful explicit generation reveals the continuation callout
      await vi.waitFor(() => {
        expect(
          document.querySelector("#generate-button")?.hasAttribute("disabled"),
        ).toBe(false);
      });
      await fireEvent.click(document.querySelector("#generate-button")!);
      await vi.waitFor(() => {
        expect(
          screen.getByTestId("generator-continuation-callout"),
        ).toBeTruthy();
      });
      expect(
        screen.getByText("Keep the system ready for the next jump"),
      ).toBeTruthy();
      expect(screen.getByText("Add to my Codex")).toBeTruthy();
      expect(
        screen.getByText("No account needed; stored locally in this browser."),
      ).toBeTruthy();
      expect(document.querySelectorAll("#save-to-codex-btn")).toHaveLength(1);
      expect(
        screen.queryByRole("button", { name: "Save to Codex" }),
      ).toBeNull();
    });

    it("never shows the continuation callout for variant='names' even after explicit generation", async () => {
      const namesDraft = {
        type: "note" as const,
        title: "Fantasy Names",
        summary: "A list of names.",
        content: "Alden\nBryn",
        lore: "",
        labels: [],
        status: "active" as const,
      };
      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/names",
          eyebrow: "Name Generator",
          variant: "names",
          generate: vi.fn().mockResolvedValue(namesDraft),
          formFields: noopSnippet,
        },
      });

      await vi.waitFor(() => {
        expect(
          document.querySelector("#generate-button")?.hasAttribute("disabled"),
        ).toBe(false);
      });
      await fireEvent.click(document.querySelector("#generate-button")!);
      await vi.waitFor(() => {
        expect(document.body.textContent).toContain("Alden");
      });
      expect(screen.queryByTestId("generator-continuation-callout")).toBeNull();
      expect(document.querySelector("#save-to-codex-btn")).toBeNull();
    });

    it("handles blocked localStorage gracefully, surfaces role='alert', keeps modal closed, and leaves Copy working", async () => {
      const npcDraft = {
        type: "character" as const,
        title: "Secret NPC Title",
        summary: "Secret summary",
        content: "### Who they are\nSecret NPC content",
        lore: "### Secret\nSecret lore",
        labels: ["npc"],
        status: "active" as const,
      };
      const setItemSpy = vi
        .spyOn(Storage.prototype, "setItem")
        .mockImplementation(() => {
          throw new DOMException("Blocked", "SecurityError");
        });

      try {
        render(SEOGeneratorLayout, {
          props: {
            canonicalPath: "/tools/rpg-npc-generator",
            eyebrow: "RPG NPC Generator",
            generate: vi.fn().mockResolvedValue(npcDraft),
            formFields: noopSnippet,
          },
        });

        await vi.waitFor(() => {
          expect(
            document
              .querySelector("#generate-button")
              ?.hasAttribute("disabled"),
          ).toBe(false);
        });
        await fireEvent.click(document.querySelector("#generate-button")!);
        await vi.waitFor(() => {
          expect(
            screen.getByRole("button", { name: "Add to my Codex" }),
          ).toBeTruthy();
        });

        await fireEvent.click(document.querySelector("#save-to-codex-btn")!);
        await vi.waitFor(() => {
          expect(
            screen
              .getByTestId("generator-continuation-callout")
              .querySelector('[role="alert"]'),
          ).toBeTruthy();
        });

        expect(document.querySelector('[role="dialog"]')).toBeNull();
        expect(
          document
            .querySelector("#copy-markdown-btn")
            ?.hasAttribute("disabled"),
        ).toBe(false);
        await fireEvent.click(document.querySelector("#copy-markdown-btn")!);
        expect(trackPublicGeneratorActionMock).toHaveBeenCalledWith(
          "copy",
          expect.objectContaining({ generator_type: "rpg-npc-generator" }),
        );
      } finally {
        setItemSpy.mockRestore();
      }
    });

    it("shows the continuation CTA after offline local generation and keeps telemetry free of generated text", async () => {
      gotoMock.mockClear();
      const originalOnLine = navigator.onLine;
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        value: false,
      });

      try {
        const originDraft = {
          type: "character" as const,
          title: "Solaris Vane",
          summary: "A cosmic accident origin.",
          content: "### The Origin\nStruck by a fallen core.",
          lore: "### The Full Truth\nThe core was a beacon.",
          labels: ["origin-generator", "superhero"],
          status: "active" as const,
        };
        const generate = vi.fn().mockResolvedValue(originDraft);

        render(SEOGeneratorLayout, {
          props: {
            canonicalPath: "/generators/origin-generator",
            eyebrow: "Superhero Origin Story Generator",
            generate,
            formFields: noopSnippet,
          },
        });

        await vi.waitFor(() => {
          expect(
            document
              .querySelector("#generate-button")
              ?.hasAttribute("disabled"),
          ).toBe(false);
        });
        await fireEvent.click(document.querySelector("#generate-button")!);
        await vi.waitFor(() => {
          expect(
            screen.getByText("Keep the hero's origin in play"),
          ).toBeTruthy();
        });
        expect(generate).toHaveBeenCalledWith(
          expect.objectContaining({ useAI: false }),
        );

        await fireEvent.click(document.querySelector("#save-to-codex-btn")!);
        await vi.waitFor(() => {
          expect(gotoMock).toHaveBeenCalledTimes(1);
        });
        expect(document.querySelector('[role="dialog"]')).toBeNull();
        expect(
          document
            .querySelector("#save-to-codex-btn")
            ?.hasAttribute("disabled"),
        ).toBe(true);

        const pageshowEvent = new Event("pageshow");
        Object.defineProperty(pageshowEvent, "persisted", { value: true });
        await fireEvent(window, pageshowEvent);
        expect(
          document
            .querySelector("#save-to-codex-btn")
            ?.hasAttribute("disabled"),
        ).toBe(false);

        const stored = JSON.parse(
          localStorage.getItem("__codex_pending_import") ?? "null",
        );
        expect(stored).toMatchObject({
          type: "character",
          title: "Solaris Vane",
          status: "active",
        });

        expect(trackPublicGeneratorActionMock).toHaveBeenCalledWith(
          "save_to_codex",
          expect.objectContaining({
            generator_type: "origin-generator",
            is_hub_batch: false,
            item_count: 1,
          }),
        );

        const allTrackedPayloads = [
          ...trackPublicGeneratorActionMock.mock.calls,
          ...trackEventMock.mock.calls,
        ]
          .map((call) => JSON.stringify(call))
          .join("\n");
        expect(allTrackedPayloads).not.toContain("Solaris Vane");
        expect(allTrackedPayloads).not.toContain("Struck by a fallen core");
        expect(allTrackedPayloads).not.toContain("The core was a beacon");
      } finally {
        Object.defineProperty(navigator, "onLine", {
          configurable: true,
          value: originalOnLine,
        });
      }
    });
  });

  describe("Wave 1 value-led continuation CTA", () => {
    it("is absent on initial load and failed generation, and appears only after explicit generation succeeds", async () => {
      const seedDraft = {
        type: "location" as const,
        title: "Kepler Reach",
        summary: "A frontier system.",
        content: "### Stars\nKepler A",
        lore: "### Secret\nHidden gate.",
        labels: ["star-system"],
        status: "draft" as const,
      };
      const generate = vi
        .fn()
        .mockRejectedValueOnce(new Error("AI timeout"))
        .mockResolvedValueOnce({
          ...seedDraft,
          title: "Vega Drift",
          status: "active" as const,
        });

      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/star-system",
          eyebrow: "Star System Generator",
          generate,
          formFields: noopSnippet,
          initialDraft: seedDraft,
        },
      });

      await tick();
      expect(screen.queryByTestId("generator-continuation-callout")).toBeNull();
      expect(screen.queryByText("Add to my Codex")).toBeNull();
      expect(
        screen.getByRole("button", { name: "Save to Codex" }),
      ).toBeTruthy();

      // Failed explicit generation must keep the callout hidden
      await vi.waitFor(() => {
        expect(
          document.querySelector("#generate-button")?.hasAttribute("disabled"),
        ).toBe(false);
      });
      await fireEvent.click(document.querySelector("#generate-button")!);
      await vi.waitFor(() => {
        expect(document.body.textContent).toContain("Failed to generate");
      });
      expect(screen.queryByTestId("generator-continuation-callout")).toBeNull();
      expect(screen.queryByText("Add to my Codex")).toBeNull();

      // Successful explicit generation reveals the continuation callout
      await vi.waitFor(() => {
        expect(
          document.querySelector("#generate-button")?.hasAttribute("disabled"),
        ).toBe(false);
      });
      await fireEvent.click(document.querySelector("#generate-button")!);
      await vi.waitFor(() => {
        expect(
          screen.getByTestId("generator-continuation-callout"),
        ).toBeTruthy();
      });
      expect(
        screen.getByText("Keep the system ready for the next jump"),
      ).toBeTruthy();
      expect(screen.getByText("Add to my Codex")).toBeTruthy();
      expect(
        screen.getByText("No account needed; stored locally in this browser."),
      ).toBeTruthy();
      expect(document.querySelectorAll("#save-to-codex-btn")).toHaveLength(1);
      expect(
        screen.queryByRole("button", { name: "Save to Codex" }),
      ).toBeNull();
    });

    it("never shows the continuation callout for variant='names' even after explicit generation", async () => {
      const namesDraft = {
        type: "note" as const,
        title: "Fantasy Names",
        summary: "A list of names.",
        content: "Alden\nBryn",
        lore: "",
        labels: [],
        status: "active" as const,
      };
      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/names",
          eyebrow: "Name Generator",
          variant: "names",
          generate: vi.fn().mockResolvedValue(namesDraft),
          formFields: noopSnippet,
        },
      });

      await vi.waitFor(() => {
        expect(
          document.querySelector("#generate-button")?.hasAttribute("disabled"),
        ).toBe(false);
      });
      await fireEvent.click(document.querySelector("#generate-button")!);
      await vi.waitFor(() => {
        expect(document.body.textContent).toContain("Alden");
      });
      expect(screen.queryByTestId("generator-continuation-callout")).toBeNull();
      expect(document.querySelector("#save-to-codex-btn")).toBeNull();
    });

    it("handles blocked localStorage gracefully, surfaces role='alert', keeps modal closed, and leaves Copy working", async () => {
      const npcDraft = {
        type: "character" as const,
        title: "Secret NPC Title",
        summary: "Secret summary",
        content: "### Who they are\nSecret NPC content",
        lore: "### Secret\nSecret lore",
        labels: ["npc"],
        status: "active" as const,
      };
      const setItemSpy = vi
        .spyOn(Storage.prototype, "setItem")
        .mockImplementation(() => {
          throw new DOMException("Blocked", "SecurityError");
        });

      try {
        render(SEOGeneratorLayout, {
          props: {
            canonicalPath: "/tools/rpg-npc-generator",
            eyebrow: "RPG NPC Generator",
            generate: vi.fn().mockResolvedValue(npcDraft),
            formFields: noopSnippet,
          },
        });

        await vi.waitFor(() => {
          expect(
            document
              .querySelector("#generate-button")
              ?.hasAttribute("disabled"),
          ).toBe(false);
        });
        await fireEvent.click(document.querySelector("#generate-button")!);
        await vi.waitFor(() => {
          expect(
            screen.getByRole("button", { name: "Add to my Codex" }),
          ).toBeTruthy();
        });

        await fireEvent.click(document.querySelector("#save-to-codex-btn")!);
        await vi.waitFor(() => {
          expect(
            screen
              .getByTestId("generator-continuation-callout")
              .querySelector('[role="alert"]'),
          ).toBeTruthy();
        });

        expect(document.querySelector('[role="dialog"]')).toBeNull();
        expect(
          document
            .querySelector("#copy-markdown-btn")
            ?.hasAttribute("disabled"),
        ).toBe(false);
        await fireEvent.click(document.querySelector("#copy-markdown-btn")!);
        expect(trackPublicGeneratorActionMock).toHaveBeenCalledWith(
          "copy",
          expect.objectContaining({ generator_type: "rpg-npc-generator" }),
        );
      } finally {
        setItemSpy.mockRestore();
      }
    });

    it("shows the continuation CTA after offline local generation and keeps telemetry free of generated text", async () => {
      const originalOnLine = navigator.onLine;
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        value: false,
      });

      try {
        const originDraft = {
          type: "character" as const,
          title: "Solaris Vane",
          summary: "A cosmic accident origin.",
          content: "### The Origin\nStruck by a fallen core.",
          lore: "### The Full Truth\nThe core was a beacon.",
          labels: ["origin-generator", "superhero"],
          status: "active" as const,
        };
        const generate = vi.fn().mockResolvedValue(originDraft);

        render(SEOGeneratorLayout, {
          props: {
            canonicalPath: "/generators/origin-generator",
            eyebrow: "Superhero Origin Story Generator",
            generate,
            formFields: noopSnippet,
          },
        });

        await vi.waitFor(() => {
          expect(
            document
              .querySelector("#generate-button")
              ?.hasAttribute("disabled"),
          ).toBe(false);
        });
        await fireEvent.click(document.querySelector("#generate-button")!);
        await vi.waitFor(() => {
          expect(
            screen.getByText("Keep the hero's origin in play"),
          ).toBeTruthy();
        });
        expect(generate).toHaveBeenCalledWith(
          expect.objectContaining({ useAI: false }),
        );

        await fireEvent.click(document.querySelector("#save-to-codex-btn")!);
        await vi.waitFor(() => {
          expect(gotoMock).toHaveBeenCalledWith(
            expect.stringContaining("utm_medium=save-to-vault"),
          );
        });

        const stored = JSON.parse(
          localStorage.getItem("__codex_pending_import") ?? "null",
        );
        expect(stored).toMatchObject({
          type: "character",
          title: "Solaris Vane",
          status: "active",
        });

        expect(trackPublicGeneratorActionMock).toHaveBeenCalledWith(
          "save_to_codex",
          expect.objectContaining({
            generator_type: "origin-generator",
            is_hub_batch: false,
            item_count: 1,
          }),
        );

        const allTrackedPayloads = [
          ...trackPublicGeneratorActionMock.mock.calls,
          ...trackEventMock.mock.calls,
        ]
          .map((call) => JSON.stringify(call))
          .join("\n");
        expect(allTrackedPayloads).not.toContain("Solaris Vane");
        expect(allTrackedPayloads).not.toContain("Struck by a fallen core");
        expect(allTrackedPayloads).not.toContain("The core was a beacon");
      } finally {
        Object.defineProperty(navigator, "onLine", {
          configurable: true,
          value: originalOnLine,
        });
      }
    });

    it("renders one direction-free default hint in both layouts and keeps explicit hints (#5862)", () => {
      const generate = vi.fn().mockResolvedValue({});
      const { unmount } = render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/star-system",
          eyebrow: "Star System Generator",
          generate,
          formFields: noopSnippet,
        },
      });

      expect(
        screen.getByTestId("generator-input-hint").textContent?.trim(),
      ).toBe("Choose your options, then generate a draft.");
      unmount();

      const second = render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/star-system",
          eyebrow: "Star System Generator",
          singleColumn: true,
          generate,
          formFields: noopSnippet,
        },
      });
      expect(screen.getAllByTestId("generator-input-hint")).toHaveLength(1);
      expect(screen.queryByText(/updates below/i)).toBeNull();
      second.unmount();

      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/random",
          eyebrow: "Random Idea",
          inputHint: "",
          generate,
          formFields: noopSnippet,
        },
      });
      expect(screen.queryByTestId("generator-input-hint")).toBeNull();
    });

    it("shows the generator-specific empty state, with a neutral fallback (#5862)", () => {
      const generate = vi.fn().mockResolvedValue({});
      const { unmount } = render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/star-system",
          eyebrow: "Star System Generator",
          generate,
          formFields: noopSnippet,
        },
      });
      expect(
        screen.getByText("Your next star system starts here"),
      ).toBeTruthy();
      expect(screen.queryByText("No Draft Generated")).toBeNull();
      unmount();

      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/tools/other",
          eyebrow: "Other",
          generate,
          formFields: noopSnippet,
        },
      });
      expect(screen.getByText("Your next idea starts here")).toBeTruthy();
    });

    it("surfaces a mobile top Surprise Me quick-roll button that delegates and respects busy/disabled states (#5626)", async () => {
      let resolveGenerate!: (value: any) => void;
      const generate = vi.fn(
        () =>
          new Promise((resolve) => {
            resolveGenerate = resolve;
          }),
      );
      const onSurpriseClick = vi.fn();

      const fieldsWithSurprise = createRawSnippet(() => ({
        render: () =>
          '<div><button type="button" data-testid="inner-surprise">Surprise Me</button></div>',
        setup: (node) => {
          const btn = node.querySelector(
            '[data-testid="inner-surprise"]',
          ) as HTMLButtonElement | null;
          const handler = () => {
            onSurpriseClick();
            const form = node.closest("form");
            form?.requestSubmit();
          };
          btn?.addEventListener("click", handler);
          return () => btn?.removeEventListener("click", handler);
        },
      }));

      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/star-system",
          eyebrow: "Star System Generator",
          autoGenerateExplicit: true,
          generate,
          formFields: fieldsWithSurprise,
        },
      });

      const quickRollBtn = await vi.waitFor(() =>
        screen.getByTestId("mobile-quick-roll-button"),
      );
      expect(quickRollBtn.className).toContain("min-h-11");
      expect(quickRollBtn.className).toContain("focus-visible:ring-theme-text");
      expect(quickRollBtn.closest(".lg\\:hidden")).toBeTruthy();
      expect(quickRollBtn.hasAttribute("disabled")).toBe(false);

      await fireEvent.click(quickRollBtn);
      expect(onSurpriseClick).toHaveBeenCalledTimes(1);
      expect(generate).toHaveBeenCalledTimes(1);

      // While generation is in-flight, the quick-roll button is disabled & busy
      await vi.waitFor(() => {
        expect(quickRollBtn.hasAttribute("disabled")).toBe(true);
        expect(quickRollBtn.getAttribute("aria-busy")).toBe("true");
      });

      await fireEvent.click(quickRollBtn);
      expect(onSurpriseClick).toHaveBeenCalledTimes(1);

      resolveGenerate({
        type: "location",
        title: "Kepler Reach",
        content: "A binary system.",
        labels: [],
        status: "draft",
      });

      await vi.waitFor(() => {
        expect(quickRollBtn.hasAttribute("disabled")).toBe(false);
        expect(quickRollBtn.getAttribute("aria-busy")).toBe("false");
      });
    });

    it("hides the mobile quick-roll button when formFields has no Surprise Me action or generationReady is false (#5626)", async () => {
      const generate = vi.fn().mockResolvedValue({});
      const { unmount } = render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/magic-item",
          eyebrow: "Magic Item Generator",
          autoGenerateExplicit: true,
          generate,
          formFields: noopSnippet,
        },
      });

      await tick();
      expect(screen.queryByTestId("mobile-quick-roll-button")).toBeNull();
      unmount();

      const fieldsWithSurprise = createRawSnippet(() => ({
        render: () => '<div><button type="button">Surprise Me</button></div>',
      }));

      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/star-system",
          eyebrow: "Star System Generator",
          autoGenerateExplicit: true,
          generationReady: false,
          generate,
          formFields: fieldsWithSurprise,
        },
      });

      const quickRollBtn = await vi.waitFor(() =>
        screen.getByTestId("mobile-quick-roll-button"),
      );
      expect(quickRollBtn.hasAttribute("disabled")).toBe(true);
      await fireEvent.click(quickRollBtn);
      expect(generate).not.toHaveBeenCalled();
    });

    it("surfaces and hides the mobile quick-roll button when a Surprise Me button mounts and unmounts asynchronously (#6498)", async () => {
      const generate = vi.fn().mockResolvedValue({
        type: "location",
        title: "Vega Drift",
        content: "A quiet binary.",
        labels: [],
        status: "draft",
      });
      const onSurpriseClick = vi.fn();
      let containerNode: HTMLElement | null = null;

      const asyncFields = createRawSnippet(() => ({
        render: () => '<div data-testid="async-fields-slot"></div>',
        setup: (node) => {
          containerNode = node as HTMLElement;
        },
      }));

      const disconnectSpy = vi.spyOn(MutationObserver.prototype, "disconnect");

      try {
        const { unmount } = render(SEOGeneratorLayout, {
          props: {
            canonicalPath: "/generators/star-system",
            eyebrow: "Star System Generator",
            autoGenerateExplicit: true,
            generate,
            formFields: asyncFields,
          },
        });

        await tick();
        expect(screen.queryByTestId("mobile-quick-roll-button")).toBeNull();
        expect(containerNode).not.toBeNull();

        // Simulate lazy GeneratorPageFormFields mounting its Surprise Me button after initial render
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.testid = "lazy-inner-surprise";
        btn.textContent = "Surprise Me";
        btn.addEventListener("click", () => {
          onSurpriseClick();
          containerNode?.closest("form")?.requestSubmit();
        });
        containerNode!.appendChild(btn);

        const quickRollBtn = await vi.waitFor(() =>
          screen.getByTestId("mobile-quick-roll-button"),
        );
        await fireEvent.click(quickRollBtn);
        expect(onSurpriseClick).toHaveBeenCalledTimes(1);
        expect(generate).toHaveBeenCalledTimes(1);

        // Removing the lazy button hides the mobile quick-roll button cleanly
        btn.remove();
        await vi.waitFor(() => {
          expect(screen.queryByTestId("mobile-quick-roll-button")).toBeNull();
        });

        // Re-append then unmount to verify observer disconnects cleanly without errors
        const secondBtn = document.createElement("button");
        secondBtn.type = "button";
        secondBtn.textContent = "Surprise Me";
        containerNode!.appendChild(secondBtn);
        await vi.waitFor(() =>
          expect(screen.getByTestId("mobile-quick-roll-button")).toBeTruthy(),
        );

        const disconnectsBeforeUnmount = disconnectSpy.mock.calls.length;
        unmount();
        expect(disconnectSpy.mock.calls.length).toBeGreaterThan(
          disconnectsBeforeUnmount,
        );

        // Mutating the detached node after unmount must not throw or warn
        expect(() => secondBtn.remove()).not.toThrow();
      } finally {
        disconnectSpy.mockRestore();
      }
    });
  });

  describe("Star System CTA impression and placement tracking (#5046)", () => {
    function installObservers() {
      const observers: Array<{
        disconnect: ReturnType<typeof vi.fn>;
        trigger: (isIntersecting: boolean, ratio: number) => void;
      }> = [];
      vi.stubGlobal(
        "IntersectionObserver",
        class {
          disconnect = vi.fn();
          observe = vi.fn();
          unobserve = vi.fn();
          takeRecords = vi.fn(() => []);
          root = null;
          rootMargin = "";
          thresholds = [];
          constructor(cb: IntersectionObserverCallback) {
            observers.push({
              disconnect: this.disconnect,
              trigger: (isIntersecting, intersectionRatio) =>
                cb(
                  [
                    {
                      isIntersecting,
                      intersectionRatio,
                    } as IntersectionObserverEntry,
                  ],
                  this as unknown as IntersectionObserver,
                ),
            });
          }
        },
      );
      return observers;
    }

    beforeEach(() => {
      trackEventMock.mockClear();
      trackPublicGeneratorActionMock.mockClear();
      trackPublicGeneratorCtaImpressionMock.mockClear();
      gotoMock.mockClear();
      localStorage.clear();
    });

    it("tracks impression -> copy/save_to_codex -> entity_saved -> open_codex with placement/variant and resets across runs without leaking content", async () => {
      const observers = installObservers();
      const seedDraft = {
        type: "location" as const,
        title: "Seed System Alpha",
        summary: "Seed summary",
        content: "### Stars\nSeed Alpha",
        lore: "### Secret\nSeed hidden gate.",
        labels: ["star-system"],
        status: "draft" as const,
      };
      const firstResult = {
        ...seedDraft,
        title: "Kepler Reach Secret",
        summary: "Private frontier system",
        content: "### Stars\nKepler Primary",
        lore: "### Secret\nAncient Dyson vault",
        status: "active" as const,
      };
      const secondResult = {
        ...seedDraft,
        title: "Vega Rift Secret",
        summary: "Second star system",
        content: "### Stars\nVega Prime",
        lore: "### Secret\nHidden orbital ring",
        status: "active" as const,
      };
      const generate = vi
        .fn()
        .mockRejectedValueOnce(new Error("Upstream failure"))
        .mockResolvedValueOnce(firstResult)
        .mockResolvedValueOnce(secondResult);

      const { unmount } = render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/star-system",
          eyebrow: "Star System Generator",
          generate,
          formFields: noopSnippet,
          initialDraft: seedDraft,
        },
      });

      await tick();
      // Seed draft must never trigger a CTA impression
      expect(observers).toHaveLength(0);
      expect(trackPublicGeneratorCtaImpressionMock).not.toHaveBeenCalled();

      // Failed generation must not trigger a CTA impression
      await vi.waitFor(() => {
        expect(
          document.querySelector("#generate-button")?.hasAttribute("disabled"),
        ).toBe(false);
      });
      await fireEvent.click(document.querySelector("#generate-button")!);
      await vi.waitFor(() => {
        expect(document.body.textContent).toContain("Failed to generate");
      });
      expect(observers).toHaveLength(0);
      expect(trackPublicGeneratorCtaImpressionMock).not.toHaveBeenCalled();

      // Explicit generation success reveals near-result Add to my Codex and observes viewport entry
      await fireEvent.click(document.querySelector("#generate-button")!);
      await vi.waitFor(() => {
        expect(
          screen.getByRole("button", { name: "Add to my Codex" }),
        ).toBeTruthy();
      });
      expect(observers).toHaveLength(1);
      observers[0].trigger(true, 0.25);
      expect(trackPublicGeneratorCtaImpressionMock).not.toHaveBeenCalled();

      observers[0].trigger(true, 0.5);
      expect(trackPublicGeneratorCtaImpressionMock).toHaveBeenCalledTimes(1);
      expect(trackPublicGeneratorCtaImpressionMock).toHaveBeenCalledWith({
        generatorType: "star-system",
        placement: "result_actions",
        variant: "near_result_compact",
      });

      // Scroll-out/scroll-in and Copy utility action must not duplicate impressions or inflate save_to_codex
      observers[0].trigger(false, 0);
      observers[0].trigger(true, 1);
      await fireEvent.click(document.querySelector("#copy-markdown-btn")!);
      expect(trackPublicGeneratorCtaImpressionMock).toHaveBeenCalledTimes(1);
      expect(trackPublicGeneratorActionMock).toHaveBeenCalledWith(
        "copy",
        expect.objectContaining({
          generator_type: "star-system",
          copy_target: "markdown",
        }),
      );
      expect(
        trackPublicGeneratorActionMock.mock.calls.filter(
          ([action]) => action === "save_to_codex",
        ),
      ).toHaveLength(0);

      // Second explicit generation resets impression guard for the new result
      await fireEvent.click(document.querySelector("#generate-button")!);
      await vi.waitFor(() => {
        expect(document.body.textContent).toContain("Vega Rift Secret");
      });
      expect(observers).toHaveLength(2);
      observers[1].trigger(true, 0.8);
      expect(trackPublicGeneratorCtaImpressionMock).toHaveBeenCalledTimes(2);

      // Clicking Add to my Codex records placement & variant once, prepares staging, then triggers open_codex
      await fireEvent.click(
        screen.getByRole("button", { name: "Add to my Codex" }),
      );
      await vi.waitFor(() => {
        expect(gotoMock).toHaveBeenCalledTimes(1);
      });
      expect(
        trackPublicGeneratorActionMock.mock.calls.filter(
          ([action]) => action === "save_to_codex",
        ),
      ).toEqual([
        [
          "save_to_codex",
          {
            generator_type: "star-system",
            placement: "result_actions",
            variant: "near_result_compact",
            is_hub_batch: false,
            item_count: 1,
          },
        ],
      ]);
      expect(trackEventMock).toHaveBeenCalledWith(
        "entity_saved",
        expect.objectContaining({
          generator_type: "star-system",
          is_hub_batch: false,
          item_count: 1,
        }),
        undefined,
      );
      expect(trackPublicGeneratorActionMock).toHaveBeenCalledWith(
        "open_codex",
        {
          generator_type: "star-system",
          source: "save_confirmation",
        },
      );

      // Strict privacy boundary: no result IDs, titles, summaries, or generated content in any event
      const serialized = JSON.stringify([
        ...trackEventMock.mock.calls,
        ...trackPublicGeneratorActionMock.mock.calls,
        ...trackPublicGeneratorCtaImpressionMock.mock.calls,
      ]);
      for (const forbidden of [
        "Seed System Alpha",
        "Kepler Reach Secret",
        "Ancient Dyson vault",
        "Vega Rift Secret",
        "Hidden orbital ring",
        "entity-1",
      ]) {
        expect(serialized).not.toContain(forbidden);
      }

      unmount();
      expect(observers[1].disconnect).toHaveBeenCalled();
    });

    it("distinguishes save_to_codex click from generator_handoff_failed without firing open_codex on storage error", async () => {
      const observers = installObservers();
      const setItemSpy = vi
        .spyOn(Storage.prototype, "setItem")
        .mockImplementation(() => {
          throw new DOMException("Blocked", "SecurityError");
        });

      try {
        render(SEOGeneratorLayout, {
          props: {
            canonicalPath: "/generators/star-system",
            eyebrow: "Star System Generator",
            generate: vi.fn().mockResolvedValue({
              type: "location" as const,
              title: "Blocked System",
              summary: "Summary",
              content: "### Stars\nBlocked Star",
              lore: "",
              labels: ["star-system"],
              status: "active" as const,
            }),
            formFields: noopSnippet,
          },
        });

        await vi.waitFor(() => {
          expect(
            document
              .querySelector("#generate-button")
              ?.hasAttribute("disabled"),
          ).toBe(false);
        });
        await fireEvent.click(document.querySelector("#generate-button")!);
        await vi.waitFor(() => {
          expect(
            screen.getByRole("button", { name: "Add to my Codex" }),
          ).toBeTruthy();
        });

        observers[0].trigger(true, 0.75);
        await fireEvent.click(
          screen.getByRole("button", { name: "Add to my Codex" }),
        );

        await vi.waitFor(() => {
          expect(
            screen
              .getByTestId("generator-continuation-callout")
              .querySelector('[role="alert"]'),
          ).toBeTruthy();
        });

        expect(trackPublicGeneratorActionMock).toHaveBeenCalledWith(
          "save_to_codex",
          expect.objectContaining({
            generator_type: "star-system",
            placement: "result_actions",
            variant: "near_result_compact",
          }),
        );
        expect(trackEventMock).toHaveBeenCalledWith(
          "generator_handoff_failed",
          {
            generator_type: "star-system",
            is_hub_batch: false,
            item_count_bucket: "1",
          },
          undefined,
        );
        expect(trackEventMock).not.toHaveBeenCalledWith(
          "entity_saved",
          expect.anything(),
          expect.anything(),
        );
        expect(trackPublicGeneratorActionMock).not.toHaveBeenCalledWith(
          "open_codex",
          expect.objectContaining({ source: "save_confirmation" }),
        );
        expect(gotoMock).not.toHaveBeenCalled();
      } finally {
        setItemSpy.mockRestore();
      }
    });

    it("resolves character portraits using type='character' for non-npc character generators (#5966)", async () => {
      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/bbeg-generator",
          theme: "Classic Fantasy",
          generate: vi.fn().mockResolvedValue({
            type: "character" as const,
            title: "Lady Vespera",
            summary: "A relentless hunter.",
            content: "Tracks her foes.",
            lore: "",
            labels: ["bbeg"],
            visualCues: ["female", "ranger", "young"],
            status: "draft" as const,
          }),
          formFields: noopSnippet,
        },
      });

      await vi.waitFor(() => {
        expect(
          document.querySelector("#generate-button")?.hasAttribute("disabled"),
        ).toBe(false);
      });
      await fireEvent.click(document.querySelector("#generate-button")!);

      await vi.waitFor(() => {
        const img = document.querySelector("img");
        expect(img?.getAttribute("src")).toContain(
          "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-02-display-ebc65926c657.webp",
        );
      });
    });

    it("does not flash or re-resolve LibraryPicture when curatedCues update before the next Generate (#5997)", async () => {
      const catalogueSpy = vi
        .spyOn(defaultArtworkCatalogue, "get")
        .mockResolvedValue(seedArtwork);
      const aliasesSpy = vi
        .spyOn(defaultArtworkCatalogue, "getAliases")
        .mockResolvedValue({});
      const resolveSpy = vi.spyOn(libraryArtwork, "resolveLibraryArt");
      const baseResult = {
        type: "character" as const,
        summary: "A sharp-eyed merchant.",
        content: "Keeps a meticulous ledger.",
        lore: "",
        labels: ["npc"],
        visualCues: ["female", "adult"],
        status: "draft" as const,
      };
      const generate = vi
        .fn()
        // Initial on-mount seed draft (example draft, LibraryPicture hidden)
        .mockResolvedValueOnce({ ...baseResult, title: "Seed Merchant" })
        // Explicit generation #1
        .mockResolvedValueOnce({ ...baseResult, title: "Kaelen Vance" })
        // Explicit generation #2
        .mockResolvedValueOnce({
          ...baseResult,
          title: "Lyra Thorne",
          summary: "An arcane scholar.",
          content: "Carries a glowing astrolabe.",
          visualCues: ["male", "adult"],
        })
        // Explicit generation #3
        .mockResolvedValue({ ...baseResult, title: "Bramwell Ash" });

      const baseProps = {
        canonicalPath: "/generators/npc",
        theme: "Classic Fantasy",
        curatedCues: ["merchant"],
        generate,
        formFields: noopSnippet,
      };

      try {
        const { rerender } = render(SEOGeneratorLayout, { props: baseProps });

        await vi.waitFor(() => {
          expect(
            document
              .querySelector("#generate-button")
              ?.hasAttribute("disabled"),
          ).toBe(false);
        });
        await fireEvent.click(document.querySelector("#generate-button")!);

        await vi.waitFor(
          () => {
            expect(document.querySelector("img")).not.toBeNull();
          },
          { timeout: 5000 },
        );
        const firstImg = document.querySelector("img");
        expect(resolveSpy).toHaveBeenCalledTimes(1);
        expect(resolveSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({ cues: ["merchant"] }),
          "Classic Fantasy",
          "illustrations-first",
        );

        // Simulate keystrokes in campaignContext producing a fresh curatedCues array,
        // and changing form cues before clicking Generate again.
        await rerender({ ...baseProps, curatedCues: ["merchant"] });
        await rerender({ ...baseProps, curatedCues: ["wizard"] });
        await tick();

        expect(resolveSpy).toHaveBeenCalledTimes(1);
        expect(document.querySelector("img")).toBe(firstImg);

        // Clicking Generate again picks up the new curatedCues.
        await fireEvent.click(document.querySelector("#generate-button")!);

        await vi.waitFor(() => {
          expect(resolveSpy).toHaveBeenCalledTimes(2);
        });
        expect(resolveSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({ cues: ["wizard"] }),
          "Classic Fantasy",
          "illustrations-first",
        );

        // Empty curatedCues omit cues from subject and still do not re-resolve on re-render.
        await rerender({ ...baseProps, curatedCues: [] });
        await tick();
        expect(resolveSpy).toHaveBeenCalledTimes(2);

        await fireEvent.click(document.querySelector("#generate-button")!);
        await vi.waitFor(() => {
          expect(resolveSpy).toHaveBeenCalledTimes(3);
        });
        expect(resolveSpy.mock.calls[2][0]).not.toHaveProperty("cues");
      } finally {
        resolveSpy.mockRestore();
        catalogueSpy.mockRestore();
        aliasesSpy.mockRestore();
      }
    });

    it("forwards categorized visualCueGroups to LibraryPicture without polluting labels with features/setting", async () => {
      const resolveSpy = vi.spyOn(libraryArtwork, "resolveLibraryArt");
      try {
        render(SEOGeneratorLayout, {
          props: {
            canonicalPath: "/generators/npc",
            theme: "Cyberpunk / Corporate",
            curatedCues: ["nomad"],
            generate: vi.fn().mockResolvedValue({
              type: "character" as const,
              title: "Toma Zoric",
              summary: "A culvert-running Nomad.",
              content: "Toma Zoric works the culverts.",
              lore: "",
              labels: ["nomad"],
              visualCues: [
                "nomad",
                "male",
                "adult",
                "oil-stained",
                "culvert",
                "tense",
                "night",
              ],
              visualCueGroups: {
                primary: ["nomad"],
                demographics: ["male", "adult"],
                features: ["oil-stained"],
                setting: ["culvert"],
                mood: ["tense"],
                time: ["night"],
              },
              status: "draft" as const,
            }),
            formFields: noopSnippet,
          },
        });

        await vi.waitFor(() => {
          expect(
            document
              .querySelector("#generate-button")
              ?.hasAttribute("disabled"),
          ).toBe(false);
        });
        await fireEvent.click(document.querySelector("#generate-button")!);

        await vi.waitFor(() => {
          expect(resolveSpy).toHaveBeenCalledTimes(1);
        });
        expect(resolveSpy).toHaveBeenLastCalledWith(
          {
            type: "character",
            title: "Toma Zoric",
            labels: ["nomad", "male", "adult"],
            cues: ["nomad"],
            demographicCues: ["male", "adult"],
            featureCues: ["oil-stained"],
            settingCues: ["culvert"],
            moodCues: ["tense"],
            timeCues: ["night"],
          },
          "Cyberpunk / Corporate",
          "illustrations-first",
        );
      } finally {
        resolveSpy.mockRestore();
      }
    });
  });

  describe("Public share gallery link (#6235)", () => {
    it("shows See what others made when the generator has public shares", async () => {
      getPublicShareCountsMock.mockResolvedValueOnce({ npc: 4 });

      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/npc",
          generate: vi.fn().mockResolvedValue({}),
          formFields: noopSnippet,
        },
      });

      const link = await screen.findByRole("link", {
        name: "See what others made",
      });
      expect(link.getAttribute("href")).toBe("/shares?generator=npc");
    });

    it("hides See what others made when the generator count is 0 or the counts lookup rejects", async () => {
      getPublicShareCountsMock.mockResolvedValueOnce({ npc: 0, tavern: 3 });

      const view = render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/npc",
          generate: vi.fn().mockResolvedValue({}),
          formFields: noopSnippet,
        },
      });
      await tick();
      await Promise.resolve();
      expect(
        screen.queryByRole("link", { name: "See what others made" }),
      ).toBeNull();

      getPublicShareCountsMock.mockRejectedValueOnce(new Error("Offline"));
      await view.rerender({
        canonicalPath: "/generators/tavern",
        generate: vi.fn().mockResolvedValue({}),
        formFields: noopSnippet,
      });
      await tick();
      await Promise.resolve();
      expect(
        screen.queryByRole("link", { name: "See what others made" }),
      ).toBeNull();
    });
  });

  describe("Artwork Cue & Signal Inspector", () => {
    const sampleSnapshot: ArtworkCueDiagnostic = {
      slug: "npc",
      theme: "Classic Fantasy",
      genre: "fantasy",
      raw: { visualCues: ["farmer", "human"] },
      subjects: [
        {
          type: "npc",
          survivingCues: ["farmer", "human"],
          survivingDemographicCues: [],
          survivingFeatureCues: [],
          survivingSettingCues: [],
          survivingMoodCues: [],
          survivingTimeCues: [],
          outcome: "missing",
          matchedAssetId: null,
          requestedCues: ["farmer", "human"],
          demographicCues: [],
          featureCues: [],
          settingCues: [],
          moodCues: [],
          timeCues: [],
          postStatus: "skipped",
          postReason: "artworkDemandTelemetry disabled",
        },
      ],
      postStatus: "skipped",
      postReason: "artworkDemandTelemetry disabled",
    };

    afterEach(() => {
      featureFlags.clearOverride("artworkCueInspector");
    });

    it("remains hidden when artworkCueInspector is false", async () => {
      render(SEOGeneratorLayout, {
        props: {
          canonicalPath: "/generators/npc",
          generate: vi.fn().mockResolvedValue({}),
          formFields: noopSnippet,
          cueInspector: sampleSnapshot,
        },
      });
      await tick();
      expect(screen.queryByTestId("artwork-cue-inspector")).toBeNull();
    });

    it("applies URL overrides on mount and lazy-renders ArtworkCueInspector when enabled", async () => {
      const originalSearch = window.location.search;
      window.history.replaceState({}, "", "?flag=artworkCueInspector:1");
      try {
        render(SEOGeneratorLayout, {
          props: {
            canonicalPath: "/generators/npc",
            generate: vi.fn().mockResolvedValue({}),
            formFields: noopSnippet,
            cueInspector: sampleSnapshot,
          },
        });
        const inspector = await screen.findByTestId("artwork-cue-inspector");
        expect(inspector).toBeTruthy();
        expect(
          screen.getByTestId("inspector-summary-reason").textContent,
        ).toContain("artworkDemandTelemetry disabled");
      } finally {
        window.history.replaceState({}, "", originalSearch || "/");
      }
    });
  });
});
