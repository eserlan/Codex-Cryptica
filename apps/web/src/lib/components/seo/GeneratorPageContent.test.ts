/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import * as sessionBootstrap from "#lib/services/ai/session-bootstrap.js";
import * as turnstileService from "#lib/services/publishing/turnstile.js";
import { UIPersistence } from "#lib/stores/ui/persistence.js";
import { hubContext } from "#lib/stores/hub-context.svelte.js";
import { publicThemeStore } from "#lib/stores/public-theme.svelte.js";
import GeneratorPageContent from "./GeneratorPageContent.svelte";
import { saveGeneratorOutputForReload } from "./generator-output-reload.js";

const generateBusiness = vi.hoisted(() => vi.fn());
const preloadLocalGenerator = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("./SEOGeneratorLayout.svelte", async () => ({
  default: (await import("./test-fixtures/GeneratorPageLayoutHarness.svelte"))
    .default,
}));
vi.mock("#lib/services/seo/generator-engine.js", () => ({
  generatorEngine: { generateBusiness },
}));
vi.mock("./generator-page-local-generation.js", () => ({
  preloadLocalGenerator,
  generateLocally: (
    slug: string,
    context: {
      business: Record<string, unknown>;
      getActiveTheme: () => string;
    },
  ) => {
    if (slug !== "business") throw new Error(`Unexpected test slug: ${slug}`);
    return generateBusiness({
      ...context.business,
      genre: context.getActiveTheme(),
      useAI: false,
    });
  },
}));
vi.mock("#lib/stores/session-hub.svelte.js", () => ({
  sessionHubStore: { entities: [] },
}));
vi.mock("$app/state", () => ({
  page: { url: new URL("https://example.com/generators/business") },
}));
vi.mock("$app/navigation", () => ({ afterNavigate: vi.fn(), goto: vi.fn() }));

const draft = {
  type: "note",
  title: "Custom initial draft",
  content: "Draft",
} as GeneratorOutput;
const businessMeta = {
  pageTitle: "Business Generator | Codex Cryptica",
  metaDescription: "Generate campaign-ready businesses for your RPG.",
  introTitle: "Business Generator",
  eyebrow: "Business Generator",
  introText: "Create an establishment with staff and secrets.",
  canonicalPath: "/generators/business",
  keywords: ["rpg business generator"],
  labels: ["location"],
  faqs: [],
  relatedLinks: [{ href: "/generators/npc", label: "NPC Generator" }],
};
const businessGuide = {
  summary: "Draft a business with owners, customers, and pressure.",
  tips: [
    { title: "Start with clientele", detail: "Pick who pays the bills." },
    { title: "Add a pressure", detail: "Give the owner a debt or rival." },
  ],
};
const persistence = new UIPersistence({
  storage: { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() },
});

const LAZY_IMPORT_TIMEOUT = { timeout: 5000 };

function renderBusiness() {
  return render(GeneratorPageContent, {
    props: {
      slug: "business",
      persistence,
      meta: businessMeta,
      guide: businessGuide,
      initialDraftOverride: draft,
      metaOverrides: { pageTitle: "Alternative business page" },
    },
  });
}

describe("generator page composition", () => {
  it("inherits the public browsing genre in a generic generator form", async () => {
    publicThemeStore.setTheme("cyberpunk");
    renderBusiness();
    expect(screen.getByTestId("page-theme").textContent).toBe(
      "Cyberpunk / Corporate",
    );
    const select = (await screen.findByRole(
      "combobox",
      {
        name: "Genre / Setting",
      },
      LAZY_IMPORT_TIMEOUT,
    )) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe("Cyberpunk / Corporate"));
  });

  beforeEach(() => {
    hubContext.set(null);
    publicThemeStore.clear();
    generateBusiness
      .mockReset()
      .mockResolvedValue({ ...draft, title: "Generated business" });
    preloadLocalGenerator.mockReset().mockResolvedValue(undefined);
  });

  it("preloads the selected local generator and target form controls after a client-side slug change", async () => {
    const view = renderBusiness();
    await waitFor(
      () => expect(preloadLocalGenerator).toHaveBeenCalledWith("business"),
      LAZY_IMPORT_TIMEOUT,
    );
    expect(
      await screen.findByRole(
        "combobox",
        { name: /Business type/i },
        LAZY_IMPORT_TIMEOUT,
      ),
    ).toBeTruthy();

    await view.rerender({
      slug: "social-hub",
      persistence,
      initialDraftOverride: draft,
    } as never);

    await waitFor(
      () =>
        expect(preloadLocalGenerator).toHaveBeenLastCalledWith("social-hub"),
      LAZY_IMPORT_TIMEOUT,
    );
    expect(
      await screen.findByRole(
        "combobox",
        { name: /Venue type/i },
        LAZY_IMPORT_TIMEOUT,
      ),
    ).toBeTruthy();
  });

  it("shows an inline retry state when lazy defaults fail to load and recovers on retry", async () => {
    const loadDefaultsOverride = vi
      .fn<typeof import("./generator-page-defaults-loader").loadSlugDefaults>()
      .mockRejectedValueOnce(new Error("defaults offline"))
      .mockImplementation(async (targetSlug, ctx) => {
        const mod = await import("./generator-page-defaults-loader");
        return mod.loadSlugDefaults(targetSlug, ctx);
      });

    render(GeneratorPageContent, {
      props: {
        slug: "business",
        persistence,
        meta: businessMeta,
        guide: businessGuide,
        initialDraftOverride: draft,
        loadDefaultsOverride,
      },
    });

    const alert = await screen.findByRole(
      "alert",
      undefined,
      LAZY_IMPORT_TIMEOUT,
    );
    expect(alert.textContent).toContain("Generator options could not load.");
    await fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(
      await screen.findByRole(
        "combobox",
        { name: /Business type/i },
        LAZY_IMPORT_TIMEOUT,
      ),
    ).toBeTruthy();
    expect(loadDefaultsOverride).toHaveBeenCalledTimes(2);
  });

  it("discards stale defaults resolutions when switching slugs rapidly", async () => {
    const defaultsMod = await import("./generator-page-defaults-loader");
    let resolveBusiness!: (
      value: Awaited<ReturnType<typeof defaultsMod.loadSlugDefaults>>,
    ) => void;
    let resolveQuest!: (
      value: Awaited<ReturnType<typeof defaultsMod.loadSlugDefaults>>,
    ) => void;

    const loadDefaultsOverride = vi.fn<typeof defaultsMod.loadSlugDefaults>(
      (targetSlug) => {
        if (targetSlug === "business") {
          return new Promise((resolve) => {
            resolveBusiness = resolve;
          });
        }
        if (targetSlug === "quest") {
          return new Promise((resolve) => {
            resolveQuest = resolve;
          });
        }
        throw new Error(`Unexpected slug: ${targetSlug}`);
      },
    );

    const view = render(GeneratorPageContent, {
      props: {
        slug: "business",
        persistence,
        meta: businessMeta,
        guide: businessGuide,
        loadDefaultsOverride,
      },
    });

    await view.rerender({
      slug: "quest",
      persistence,
      loadDefaultsOverride,
    } as never);

    const questDefaults = await defaultsMod.loadSlugDefaults("quest", {
      initialHubGenre: null,
      handoff: { npcContext: "", factionContext: "", questPremise: "" },
    });
    const businessDefaults = await defaultsMod.loadSlugDefaults("business", {
      initialHubGenre: null,
      handoff: { npcContext: "", factionContext: "", questPremise: "" },
    });

    resolveQuest(questDefaults);
    expect(
      await screen.findByRole(
        "combobox",
        { name: "Scope" },
        LAZY_IMPORT_TIMEOUT,
      ),
    ).toBeTruthy();

    resolveBusiness(businessDefaults);
    await vi.dynamicImportSettled();
    expect(
      screen.queryByRole("combobox", { name: /Business type/i }),
    ).toBeNull();
    expect(screen.getByRole("combobox", { name: "Scope" })).toBeTruthy();
  });

  it("clears a recovered output when switching to another generator slug", async () => {
    const recovered = {
      ...draft,
      title: "Recovered business result",
    } as GeneratorOutput;
    saveGeneratorOutputForReload("/generators/business", recovered);
    const view = renderBusiness();
    await waitFor(() =>
      expect(screen.getByTestId("initial-draft").textContent).toBe(
        "Recovered business result",
      ),
    );

    await view.rerender({ slug: "social-hub", persistence } as never);

    await waitFor(() =>
      expect(screen.getByTestId("initial-draft").textContent).not.toBe(
        "Recovered business result",
      ),
    );
  });

  it("preserves overrides and forwards edited reactive form state to generation", async () => {
    renderBusiness();
    expect(
      screen.getByRole("heading", { name: "Alternative business page" }),
    ).toBeTruthy();
    expect(screen.getByTestId("initial-draft").textContent).toBe(draft.title);
    await fireEvent.input(
      await screen.findByLabelText(
        /Location \(optional\)/,
        undefined,
        LAZY_IMPORT_TIMEOUT,
      ),
      {
        target: { value: "The old harbour" },
      },
    );
    await fireEvent.click(
      screen.getByRole("checkbox", { name: /Players own this business/ }),
    );
    await fireEvent.change(
      screen.getByRole("combobox", { name: "Genre / Setting" }),
      { target: { value: "Sci-Fi / Space Opera" } },
    );
    expect(screen.getByTestId("page-theme").textContent).toBe(
      "Sci-Fi / Space Opera",
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Generate from harness" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Generated business"),
    );
    expect(generateBusiness).toHaveBeenCalledWith(
      expect.objectContaining({
        location: "The old harbour",
        playersOwn: true,
        genre: "Sci-Fi / Space Opera",
        useAI: false,
      }),
    );
  });

  it("adds same-category generators to the page's related links", () => {
    renderBusiness();
    const hrefs = Array.from(
      screen.getByTestId("related-links").querySelectorAll("a"),
    ).map((a) => a.getAttribute("href"));

    expect(hrefs).toContain("/generators/faction");
    expect(hrefs).not.toContain("/generators/business");
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("keeps edited fields available after a failed generation and retries them", async () => {
    generateBusiness.mockRejectedValueOnce(new Error("offline"));
    renderBusiness();
    const location = (await screen.findByLabelText(
      /Location \(optional\)/,
      undefined,
      LAZY_IMPORT_TIMEOUT,
    )) as HTMLInputElement;
    await fireEvent.input(location, { target: { value: "The market" } });
    await fireEvent.click(
      screen.getByRole("button", { name: "Generate from harness" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Generation failed"),
    );
    expect(location.value).toBe("The market");
    await fireEvent.click(
      screen.getByRole("button", { name: "Generate from harness" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Generated business"),
    );
    expect(generateBusiness).toHaveBeenLastCalledWith(
      expect.objectContaining({ location: "The market" }),
    );
  });

  it("leads the fantasy name page with Quick Names that follow the culture setting", async () => {
    render(GeneratorPageContent, {
      props: { slug: "fantasy-names", persistence },
    });
    const heading = await screen.findByRole(
      "heading",
      { name: "Quick names" },
      LAZY_IMPORT_TIMEOUT,
    );
    const panel = heading.closest("section")!;
    const namesBefore = () =>
      Array.from(panel.querySelectorAll('li button[aria-label^="Copy "]')).map(
        (button) => button.textContent,
      );

    await waitFor(() => expect(namesBefore()).toHaveLength(10));
    const first = namesBefore();
    await fireEvent.change(
      await screen.findByRole(
        "combobox",
        { name: "Culture / Style" },
        LAZY_IMPORT_TIMEOUT,
      ),
      { target: { value: "Dwarven" } },
    );
    await waitFor(() => expect(namesBefore()).not.toEqual(first));
    expect(screen.getByText(/More options: presentation/)).toBeTruthy();
    const cultures = Array.from(
      (
        screen.getByRole("combobox", {
          name: "Culture / Style",
        }) as HTMLSelectElement
      ).options,
    ).map((option) => option.value);
    expect(cultures).toContain("High Elf");
    expect(cultures).not.toContain("Sailor's Nickname");
  });

  it("gives the any-genre names page Quick Names too", async () => {
    render(GeneratorPageContent, { props: { slug: "names", persistence } });

    expect(
      await screen.findByRole(
        "heading",
        { name: "Quick names" },
        LAZY_IMPORT_TIMEOUT,
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ask AI" })).toBeTruthy();
  });

  it("shows an inline retry state when Quick Names fails to load and recovers on retry", async () => {
    const loadQuickNamesOverride = vi
      .fn<() => Promise<typeof import("./QuickNamesPanel.svelte")>>()
      .mockRejectedValueOnce(new Error("chunk unavailable"))
      .mockImplementation(() => import("./QuickNamesPanel.svelte"));

    render(GeneratorPageContent, {
      props: { slug: "names", persistence, loadQuickNamesOverride },
    });

    const alert = await screen.findByRole(
      "alert",
      undefined,
      LAZY_IMPORT_TIMEOUT,
    );
    expect(alert.textContent).toContain("Quick names could not load.");
    await fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(
      await screen.findByRole(
        "heading",
        { name: "Quick names" },
        LAZY_IMPORT_TIMEOUT,
      ),
    ).toBeTruthy();
    expect(loadQuickNamesOverride).toHaveBeenCalledTimes(2);
  });

  it("relabels the full generator and scopes its AI toggle on names pages", () => {
    render(GeneratorPageContent, {
      props: { slug: "fantasy-names", persistence },
    });

    expect(screen.getByTestId("generate-label").textContent).toBe(
      "Generate names with notes",
    );
    expect(screen.getByTestId("ai-toggle-scope").textContent).toMatch(
      /Quick names has its own Ask AI/,
    );
  });

  it("keeps Quick Names off other generator pages", async () => {
    renderBusiness();
    await vi.dynamicImportSettled();
    expect(screen.getByTestId("generate-label").textContent).toBe("");

    expect(screen.queryByRole("heading", { name: "Quick names" })).toBeNull();
  });

  it("does not trigger Turnstile or AI session bootstrap on mount", async () => {
    const turnstileSpy = vi.spyOn(turnstileService, "getSessionTurnstileToken");
    const sessionTokenSpy = vi.spyOn(sessionBootstrap, "getAiSessionToken");

    try {
      renderBusiness();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(turnstileSpy).not.toHaveBeenCalled();
      expect(sessionTokenSpy).not.toHaveBeenCalled();
      expect(
        document.head.querySelectorAll("#codex-turnstile-script"),
      ).toHaveLength(0);
    } finally {
      turnstileSpy.mockRestore();
      sessionTokenSpy.mockRestore();
    }
  });
});
