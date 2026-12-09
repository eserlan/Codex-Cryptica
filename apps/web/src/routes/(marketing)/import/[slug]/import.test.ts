import { describe, it, expect, vi, afterEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import { load, entries } from "./+page";
import Page from "./+page.svelte";
import { importsConfig } from "#lib/config/seo-imports.js";
import * as importParser from "#lib/services/seo/import-parser.js";
import type { ParsedEntity } from "#lib/services/seo/wa-parser.js";

vi.mock("$app/environment", () => ({
  browser: true,
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

// Stub Element.prototype.animate for Svelte transitions compatibility in Vitest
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

describe("Imports SvelteKit Route", () => {
  afterEach(() => vi.restoreAllMocks());

  describe("load", () => {
    it("should successfully load valid importer pages", () => {
      const res = load({ params: { slug: "obsidian-vault" } } as any) as any;
      expect(res).toBeDefined();
      expect(res.importPage.slug).toBe("obsidian-vault");
    });

    it("should throw error for invalid importer slugs", () => {
      expect(() =>
        load({ params: { slug: "invalid-importer" } } as any),
      ).toThrow();
    });
  });

  describe("entries", () => {
    it("should return the list of valid importer slugs", () => {
      const res = (entries as any)();
      expect(res).toBeDefined();
      expect(res).toEqual([
        { slug: "obsidian-vault" },
        { slug: "world-anvil-export" },
        { slug: "kanka-json" },
        { slug: "legendkeeper-json" },
        { slug: "thread-weaver" },
        { slug: "scabard" },
        { slug: "chronica" },
      ]);
    });
  });

  describe("Chronica dropzone", () => {
    it("accepts several JSON files at once for a Chronica export", () => {
      const { container } = render(Page, {
        props: { data: { importPage: importsConfig.chronica } },
      });

      const input = container.querySelector<HTMLInputElement>("#file-upload");
      expect(input?.multiple).toBe(true);
      expect(input?.accept).toBe(".json");
      expect(screen.getByText("Select Files")).toBeTruthy();
      expect(
        screen.getByText(/all your Chronica export JSON files/i),
      ).toBeTruthy();
    });

    const chronicaFile = (name: string, campaign: Record<string, unknown>) =>
      new File(
        [
          JSON.stringify({
            export_created_at: "2026-06-27T20:00:00Z",
            campaign: { id: "grecia-1", name: "Grecia", ...campaign },
          }),
        ],
        name,
        { type: "application/json" },
      );

    const selectFiles = async (container: HTMLElement, files: File[]) => {
      const input = container.querySelector<HTMLInputElement>("#file-upload")!;
      Object.defineProperty(input, "files", {
        value: files,
        configurable: true,
      });
      await fireEvent.change(input);
    };

    it("previews entries merged from every selected Chronica file", async () => {
      const { container } = render(Page, {
        props: { data: { importPage: importsConfig.chronica } },
      });

      await selectFiles(container, [
        chronicaFile("characters.json", {
          characters: [{ id: "c1", name: "Ariadne" }],
        }),
        chronicaFile("places.json", {
          places: [{ id: "p1", name: "Knossos" }],
        }),
      ]);

      expect(
        await screen.findByText(/Import 2 Entries into Codex/i),
      ).toBeTruthy();
    });

    it("shows the parser error for a file that is not a Chronica export", async () => {
      const { container } = render(Page, {
        props: { data: { importPage: importsConfig.chronica } },
      });

      await selectFiles(container, [
        new File([JSON.stringify({ pages: [] })], "notes.json", {
          type: "application/json",
        }),
      ]);

      expect(
        await screen.findByText(/not a supported Chronica export/i),
      ).toBeTruthy();
    });

    it("keeps the newest selection when parses finish out of order", async () => {
      let resolveFirst!: (entities: ParsedEntity[]) => void;
      let resolveSecond!: (entities: ParsedEntity[]) => void;
      const firstParse = new Promise<ParsedEntity[]>((resolve) => {
        resolveFirst = resolve;
      });
      const secondParse = new Promise<ParsedEntity[]>((resolve) => {
        resolveSecond = resolve;
      });
      vi.spyOn(importParser, "parseChronicaFiles")
        .mockReturnValueOnce(firstParse)
        .mockReturnValueOnce(secondParse);
      const { container } = render(Page, {
        props: { data: { importPage: importsConfig.chronica } },
      });

      await selectFiles(container, [
        chronicaFile("first.json", { characters: [] }),
      ]);
      await selectFiles(container, [
        chronicaFile("second.json", { characters: [] }),
      ]);

      resolveSecond([
        { type: "character", title: "New Selection", content: "", labels: [] },
      ]);
      expect(await screen.findByDisplayValue("New Selection")).toBeTruthy();

      resolveFirst([
        { type: "character", title: "Old Selection", content: "", labels: [] },
      ]);
      await Promise.resolve();

      expect(screen.getByDisplayValue("New Selection")).toBeTruthy();
      expect(screen.queryByDisplayValue("Old Selection")).toBeNull();
    });

    it("keeps the newest selection when a directory drop finishes late", async () => {
      let resolveTraversal!: (files: File[]) => void;
      vi.spyOn(importParser, "traverseEntry").mockReturnValue(
        new Promise((resolve) => {
          resolveTraversal = resolve;
        }),
      );
      const { container } = render(Page, {
        props: { data: { importPage: importsConfig.chronica } },
      });
      const dropzone = screen.getByRole("region", {
        name: "File Upload Dropzone",
      });

      fireEvent.drop(dropzone, {
        dataTransfer: {
          items: [{ webkitGetAsEntry: () => ({ isDirectory: true }) }],
          files: [],
        },
      });
      await selectFiles(container, [
        chronicaFile("newer.json", {
          characters: [{ id: "c2", name: "Newer Selection" }],
        }),
      ]);
      expect(await screen.findByDisplayValue("Newer Selection")).toBeTruthy();

      resolveTraversal([]);
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(screen.getByDisplayValue("Newer Selection")).toBeTruthy();
    });

    it("keeps single-file importers to one file", () => {
      const { container } = render(Page, {
        props: { data: { importPage: importsConfig.scabard } },
      });

      const input = container.querySelector<HTMLInputElement>("#file-upload");
      expect(input?.multiple).toBe(false);
      expect(screen.getByText("Select File")).toBeTruthy();
    });
  });

  describe("Component Schema Injection", () => {
    afterEach(() => {
      document.head.innerHTML = "";
    });

    it("should inject JSON-LD schemas into the rendered document", () => {
      const mockPageData = {
        slug: "obsidian-vault",
        competitorName: "Obsidian",
        title: "Test Import Title",
        description: "Test Import Description",
        h1: "Test Import H1",
        subheading: "Test Subheading",
        introText: "Test Intro",
        ctaText: "Test CTA",
        keywords: ["test"],
        features: [
          { title: "F1", description: "D1", icon: "icon-[lucide--zap]" },
        ],
        faq: [{ question: "Q1", answer: "A1" }],
      };

      render(Page, {
        props: {
          data: {
            importPage: mockPageData,
          },
        },
      });

      const scripts = document.querySelectorAll(
        'script[type="application/ld+json"]',
      );
      let softwareAppFound = false;
      let breadcrumbFound = false;

      scripts.forEach((script) => {
        try {
          const json = JSON.parse(script.innerHTML);
          if (json["@type"] === "SoftwareApplication") {
            softwareAppFound = true;
            expect(json.name).toBe("Codex Cryptica");
            expect(json.description).toBe("Test Import Description");
            expect(json.mainEntity["@type"]).toBe("FAQPage");
          } else if (json["@type"] === "BreadcrumbList") {
            breadcrumbFound = true;
            expect(json.itemListElement).toHaveLength(3);
            expect(json.itemListElement[1].name).toBe("Import");
            expect(json.itemListElement[2].name).toBe("Test Import H1");
          }
        } catch {
          // ignore
        }
      });

      expect(softwareAppFound).toBe(true);
      expect(breadcrumbFound).toBe(true);
    });
  });

  describe("Responsible AI trust banner", () => {
    afterEach(() => {
      document.head.innerHTML = "";
    });

    it("renders the trust banner when aiTrustSection is true", () => {
      const mockPageData = {
        slug: "world-anvil-export",
        competitorName: "World Anvil",
        title: "T",
        description: "D",
        h1: "H",
        subheading: "S",
        introText: "I",
        ctaText: "C",
        keywords: [],
        features: [],
        faq: [],
        aiTrustSection: true,
      };

      render(Page, { props: { data: { importPage: mockPageData } } });

      expect(
        screen.getByText(/Responsible AI, not replacement authorship/i),
      ).toBeTruthy();
      const link = screen.getByRole("link", {
        name: /responsible ai principles/i,
      });
      expect(link.getAttribute("href")).toBe("/responsible-ai-worldbuilding");
    });

    it("does not render the trust banner when aiTrustSection is absent", () => {
      const mockPageData = {
        slug: "obsidian-vault",
        competitorName: "Obsidian",
        title: "T",
        description: "D",
        h1: "H",
        subheading: "S",
        introText: "I",
        ctaText: "C",
        keywords: [],
        features: [],
        faq: [],
      };

      render(Page, { props: { data: { importPage: mockPageData } } });

      expect(
        screen.queryByText(/Responsible AI, not replacement authorship/i),
      ).toBeNull();
    });

    it("world-anvil-export config has aiTrustSection enabled", async () => {
      const { importsConfig } = (await vi.importActual(
        "#lib/config/seo-pages.js",
      )) as typeof import("#lib/config/seo-pages.js");
      expect(importsConfig["world-anvil-export"].aiTrustSection).toBe(true);
    });
  });

  describe("Related Pages section", () => {
    afterEach(() => {
      document.head.innerHTML = "";
    });

    it("renders related links when relatedLinks is provided", () => {
      const mockPageData = {
        slug: "obsidian-vault",
        competitorName: "Obsidian",
        title: "T",
        description: "D",
        h1: "H",
        subheading: "S",
        introText: "I",
        ctaText: "C",
        keywords: [],
        features: [],
        faq: [],
        relatedLinks: [
          { href: "/vs/obsidian", label: "Codex vs Obsidian" },
          {
            href: "/solutions/local-first-worldbuilding-tool",
            label: "Local-first worldbuilding",
          },
        ],
      };

      render(Page, { props: { data: { importPage: mockPageData } } });

      expect(screen.getByText("Related Pages")).toBeTruthy();
      const link = screen.getByRole("link", { name: /codex vs obsidian/i });
      expect(link.getAttribute("href")).toBe("/vs/obsidian");
    });

    it("does not render the related pages section when relatedLinks is absent", () => {
      const mockPageData = {
        slug: "obsidian-vault",
        competitorName: "Obsidian",
        title: "T",
        description: "D",
        h1: "H",
        subheading: "S",
        introText: "I",
        ctaText: "C",
        keywords: [],
        features: [],
        faq: [],
      };

      render(Page, { props: { data: { importPage: mockPageData } } });

      expect(screen.queryByText("Related Pages")).toBeNull();
    });

    it("import configs have relatedLinks pointing to their vs counterpart", async () => {
      const { importsConfig } = (await vi.importActual(
        "#lib/config/seo-pages.js",
      )) as typeof import("#lib/config/seo-pages.js");
      expect(
        importsConfig["obsidian-vault"].relatedLinks?.some(
          (l) => l.href === "/vs/obsidian",
        ),
      ).toBe(true);
      expect(
        importsConfig["world-anvil-export"].relatedLinks?.some(
          (l) => l.href === "/vs/world-anvil",
        ),
      ).toBe(true);
      expect(
        importsConfig["kanka-json"].relatedLinks?.some(
          (l) => l.href === "/vs/kanka-alternative",
        ),
      ).toBe(true);
      expect(
        importsConfig["legendkeeper-json"].relatedLinks?.some(
          (l) => l.href === "/vs/legendkeeper",
        ),
      ).toBe(true);
    });
  });

  describe("Migration Hub pill", () => {
    afterEach(() => {
      document.head.innerHTML = "";
    });

    it("links to the Migration Hub", () => {
      const mockPageData = {
        slug: "obsidian-vault",
        competitorName: "Obsidian",
        title: "T",
        description: "D",
        h1: "H",
        subheading: "S",
        introText: "I",
        ctaText: "C",
        keywords: [],
        features: [],
        faq: [],
      };

      render(Page, { props: { data: { importPage: mockPageData } } });

      const link = screen.getByRole("link", { name: /migration hub/i });
      expect(link.getAttribute("href")).toBe("/migrations");
    });
  });

  describe("Tool credit link", () => {
    afterEach(() => {
      document.head.innerHTML = "";
    });

    it("renders a credit link when toolUrl is provided", () => {
      const mockPageData = {
        slug: "thread-weaver",
        competitorName: "Thread Weaver Engine",
        title: "T",
        description: "D",
        h1: "H",
        subheading: "S",
        introText: "I",
        ctaText: "C",
        keywords: [],
        features: [],
        faq: [],
        toolUrl: "https://ambiancearchitect.itch.io/thread-weaver-engine",
        toolLabel: "Thread Weaver Engine",
      };

      render(Page, { props: { data: { importPage: mockPageData } } });

      const link = screen.getByRole("link", {
        name: /get thread weaver engine/i,
      });
      expect(link.getAttribute("href")).toBe(
        "https://ambiancearchitect.itch.io/thread-weaver-engine",
      );
    });

    it("does not render a credit link when toolUrl is absent", () => {
      const mockPageData = {
        slug: "obsidian-vault",
        competitorName: "Obsidian",
        title: "T",
        description: "D",
        h1: "H",
        subheading: "S",
        introText: "I",
        ctaText: "C",
        keywords: [],
        features: [],
        faq: [],
      };

      render(Page, { props: { data: { importPage: mockPageData } } });

      expect(screen.queryByText(/^Get /)).toBeNull();
    });

    it("thread-weaver and scabard configs load correctly", async () => {
      const { importsConfig } = (await vi.importActual(
        "#lib/config/seo-pages.js",
      )) as typeof import("#lib/config/seo-pages.js");
      expect(importsConfig["thread-weaver"].toolUrl).toBe(
        "https://ambiancearchitect.itch.io/thread-weaver-engine",
      );
      expect(importsConfig["scabard"].slug).toBe("scabard");
    });

    it("renders without an internal navigation header", () => {
      const mockPageData = {
        slug: "obsidian-vault",
        competitorName: "Obsidian",
        title: "T",
        description: "D",
        h1: "H",
        subheading: "S",
        introText: "I",
        ctaText: "C",
        keywords: [],
        features: [],
        faq: [],
      };

      const { container } = render(Page, {
        props: { data: { importPage: mockPageData } },
      });
      expect(container.querySelector("header")).toBeNull();
      expect(container.querySelector("#logo-link")).toBeNull();
      expect(container.querySelector("#nav-cta-btn")).toBeNull();
    });

    it("surfaces distinct storage-full and storage-blocked messages when staging import fails", async () => {
      vi.spyOn(importParser, "parseJsonExport").mockResolvedValue([
        { type: "character", title: "Aeloria", content: "Lore", labels: [] },
      ]);
      const setItemSpy = vi
        .spyOn(Storage.prototype, "setItem")
        .mockImplementationOnce(() => {
          throw new DOMException("Quota exceeded", "QuotaExceededError");
        })
        .mockImplementationOnce(() => {
          throw new DOMException("Blocked", "SecurityError");
        });

      const { container } = render(Page, {
        props: { data: { importPage: importsConfig["legendkeeper-json"] } },
      });
      const input = container.querySelector<HTMLInputElement>("#file-upload")!;
      Object.defineProperty(input, "files", {
        value: [new File(["{}"], "lk.json", { type: "application/json" })],
        configurable: true,
      });
      await fireEvent.change(input);

      const importBtn = await screen.findByRole("button", {
        name: /Import 1 Entries into Codex/i,
      });

      await fireEvent.click(importBtn);
      expect(await screen.findByText(/Browser storage is full/i)).toBeTruthy();

      await fireEvent.click(importBtn);
      expect(
        await screen.findByText(/Storage access is blocked/i),
      ).toBeTruthy();
      expect(setItemSpy).toHaveBeenCalledTimes(2);
    });
  });
});
