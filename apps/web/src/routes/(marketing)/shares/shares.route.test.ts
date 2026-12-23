/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";

const gotoMock = vi.hoisted(() => vi.fn());
const invalidateAllMock = vi.hoisted(() => vi.fn());
const listPublicMock = vi.hoisted(() => vi.fn());

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("$app/navigation", () => ({
  goto: gotoMock,
  invalidateAll: invalidateAllMock,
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
      generatorShareService: {
        listPublic: listPublicMock,
      },
    };
  },
);

import Page from "./+page.svelte";
import { load } from "./+page";

const PORTRAIT_URL =
  "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-02-display-ebc65926c657.webp";

describe("/shares public gallery route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.head.innerHTML = "";
  });

  afterEach(() => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
  });

  it("loads public gallery results with URL filters and handles backend failure gracefully", async () => {
    const fetchOk = vi.fn(async (requestUrl: string) => {
      expect(requestUrl).toContain("/api/generator-shares/public");
      expect(requestUrl).toContain("generatorId=npc");
      expect(requestUrl).toContain("theme=fantasy");
      expect(requestUrl).toContain("q=Mara");
      return new Response(
        JSON.stringify({
          items: [
            {
              shareId: "npc-mara-venn-abc123",
              generatorId: "npc",
              title: "Mara Venn",
              createdAt: "2026-12-16T12:00:00.000Z",
              viewCount: 7,
              featured: true,
              metadata: {
                description: "A watchful ranger.",
                theme: "fantasy",
                labels: ["npc", "ranger"],
                generatorPath: "/generators/npc",
              },
            },
          ],
          cursor: "next-1",
        }),
        { status: 200 },
      );
    });

    const loaded = (await load({
      url: new URL(
        "https://codexcryptica.com/shares?generator=npc&theme=fantasy&q=Mara",
      ),
      fetch: fetchOk as any,
    } as any)) as any;

    expect(loaded.error).toBe("");
    expect(loaded.isFiltered).toBe(true);
    expect(loaded.items).toHaveLength(1);
    expect(loaded.cursor).toBe("next-1");
    expect(loaded.query).toEqual({
      generator: "npc",
      theme: "fantasy",
      q: "Mara",
    });

    const failed = (await load({
      url: new URL("https://codexcryptica.com/shares"),
      fetch: vi.fn(async () => new Response("Down", { status: 500 })) as any,
    } as any)) as any;
    expect(failed.isFiltered).toBe(false);
    expect(failed.items).toEqual([]);
    expect(failed.error).toContain("unavailable");

    for (const paramUrl of [
      "https://codexcryptica.com/shares?cursor=next-1",
      "https://codexcryptica.com/shares?sort=views",
    ]) {
      const paramLoaded = (await load({
        url: new URL(paramUrl),
        fetch: vi.fn(
          async () =>
            new Response(JSON.stringify({ items: [], cursor: null }), {
              status: 200,
            }),
        ) as any,
      } as any)) as any;
      expect(paramLoaded.isFiltered).toBe(true);
    }
  });

  it("consumes #codex-shares-initial-data once on matching query, skips on mismatch/invalid JSON, and refetches on invalidateAll", async () => {
    const initialScript = document.createElement("script");
    initialScript.type = "application/json";
    initialScript.id = "codex-shares-initial-data";
    initialScript.textContent = JSON.stringify({
      items: [
        {
          shareId: "npc-mara-venn-abc123",
          generatorId: "npc",
          title: "Mara Venn",
          createdAt: "2026-12-16T12:00:00.000Z",
          viewCount: 9,
          featured: true,
          metadata: {
            description: "Watchful trail guide.",
            theme: "fantasy",
            labels: ["npc"],
            generatorPath: "/generators/npc",
          },
        },
      ],
      cursor: "next-cursor",
      query: { generator: "", theme: "", q: "" },
    });
    document.body.appendChild(initialScript);

    const fetchSpy = vi.fn(
      async () =>
        new Response(JSON.stringify({ items: [], cursor: null }), {
          status: 200,
        }),
    );

    // First load consumes the inline script and skips fetch
    const first = (await load({
      url: new URL("https://codexcryptica.com/shares"),
      fetch: fetchSpy as any,
    } as any)) as any;
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(first.isFiltered).toBe(false);
    expect(first.items).toHaveLength(1);
    expect(first.cursor).toBe("next-cursor");
    expect(document.getElementById("codex-shares-initial-data")).toBeNull();

    // Subsequent load (e.g., invalidateAll / Retry) fetches live API
    const second = (await load({
      url: new URL("https://codexcryptica.com/shares"),
      fetch: fetchSpy as any,
    } as any)) as any;
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(second.items).toEqual([]);

    // Mismatched query ignores initial script, removes it, and fetches
    const mismatchScript = document.createElement("script");
    mismatchScript.type = "application/json";
    mismatchScript.id = "codex-shares-initial-data";
    mismatchScript.textContent = JSON.stringify({
      items: [],
      cursor: null,
      query: { generator: "", theme: "", q: "" },
    });
    document.body.appendChild(mismatchScript);
    await load({
      url: new URL("https://codexcryptica.com/shares?generator=npc"),
      fetch: fetchSpy as any,
    } as any);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(document.getElementById("codex-shares-initial-data")).toBeNull();

    // Malformed JSON ignores initial script, removes it, and fetches
    const badScript = document.createElement("script");
    badScript.type = "application/json";
    badScript.id = "codex-shares-initial-data";
    badScript.textContent = "{not-valid-json";
    document.body.appendChild(badScript);
    await load({
      url: new URL("https://codexcryptica.com/shares"),
      fetch: fetchSpy as any,
    } as any);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(document.getElementById("codex-shares-initial-data")).toBeNull();
  });

  it("sets index, follow on bare /shares, removes [data-shares-ssr] on mount, renders cards with artwork fallbacks, up to 3 labels, and Load more pagination", async () => {
    const ssrFallback = document.createElement("main");
    ssrFallback.setAttribute("data-shares-ssr", "true");
    ssrFallback.textContent = "SSR fallback";
    document.body.appendChild(ssrFallback);

    listPublicMock.mockResolvedValueOnce({
      items: [
        {
          shareId: "tavern-gilded-anchor-333333",
          generatorId: "tavern",
          title: "The Gilded Anchor",
          createdAt: "2026-12-15T10:00:00.000Z",
          viewCount: 2,
          featured: false,
          metadata: {
            description: "Harbourside tavern.",
            theme: "pirate",
            labels: ["tavern"],
            generatorPath: "/generators/tavern",
            imageUrl:
              "https://assets.codexcryptica.com/screenshots/generator-tavern.jpg",
          },
        },
      ],
      cursor: null,
    });

    render(Page, {
      props: {
        data: {
          query: { generator: "", theme: "", q: "" },
          isFiltered: false,
          cursor: "0|2026-12-16T12:00:00.000Z|npc-mara-venn-abc123",
          error: "",
          items: [
            {
              shareId: "npc-mara-venn-abc123",
              generatorId: "npc",
              title: "Mara Venn",
              createdAt: "2026-12-16T12:00:00.000Z",
              viewCount: 9,
              featured: true,
              metadata: {
                description: "Watchful trail guide.",
                theme: "fantasy",
                labels: ["npc", "ranger", "ally", "extra-hidden-chip"],
                generatorPath: "/generators/npc",
                portraitUrl: PORTRAIT_URL,
                portraitAlt: "Ranger portrait",
                imageWidth: 768,
                imageHeight: 1024,
              },
            },
            {
              shareId: "heist-unmatched-222222",
              generatorId: "heist",
              title: "Vault of Glass",
              createdAt: "2026-12-16T11:00:00.000Z",
              viewCount: 4,
              featured: false,
              metadata: {
                description: "Silent score.",
                theme: "cyberpunk",
                labels: [],
                generatorPath: "/generators/heist",
                silhouette: "location",
              },
            },
          ],
        },
      },
    });

    await waitFor(() =>
      expect(document.querySelector("[data-shares-ssr]")).toBeNull(),
    );

    expect(
      document.querySelector('meta[name="robots"]')?.getAttribute("content"),
    ).toBe("index, follow");

    expect(screen.getByText("Featured")).toBeTruthy();
    expect(screen.getByText("Classic Fantasy")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Open Mara Venn" }).getAttribute("href"),
    ).toBe("/share/npc-mara-venn-abc123");
    expect(screen.getByRole("img", { name: "Ranger portrait" })).toBeTruthy();
    expect(screen.getByTestId("silhouette-glyph")).toBeTruthy();
    expect(screen.queryByText("#extra-hidden-chip")).toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: /Load more/i }));
    await waitFor(() =>
      expect(screen.getByText("The Gilded Anchor")).toBeTruthy(),
    );
    expect(listPublicMock).toHaveBeenCalledWith({
      generatorId: undefined,
      theme: undefined,
      q: undefined,
      cursor: "0|2026-12-16T12:00:00.000Z|npc-mara-venn-abc123",
    });
  });

  it("navigates with URL query params when filtering and shows accessible alert on error", async () => {
    render(Page, {
      props: {
        data: {
          query: { generator: "", theme: "", q: "" },
          isFiltered: false,
          cursor: null,
          error: "The public share gallery is unavailable right now.",
          items: [],
        },
      },
    });

    expect(screen.getByRole("alert").textContent).toContain("unavailable");
    await fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(invalidateAllMock).toHaveBeenCalledTimes(1);

    await fireEvent.change(screen.getByLabelText("Generator"), {
      target: { value: "npc" },
    });
    await fireEvent.change(screen.getByLabelText("Theme"), {
      target: { value: "fantasy" },
    });
    await fireEvent.input(screen.getByLabelText("Search"), {
      target: { value: "Mara" },
    });
    await fireEvent.submit(screen.getByRole("search"));

    expect(gotoMock).toHaveBeenCalledWith(
      "/shares?generator=npc&theme=fantasy&q=Mara",
    );
  });

  it("discards stale in-flight Load more responses when route filters change", async () => {
    let resolveStale!: (value: {
      items: unknown[];
      cursor: string | null;
    }) => void;
    listPublicMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStale = resolve;
        }),
    );

    const view = render(Page, {
      props: {
        data: {
          query: { generator: "npc", theme: "", q: "" },
          isFiltered: true,
          cursor: "0|2026-12-16T12:00:00.000Z|npc-mara-venn-abc123",
          error: "",
          items: [
            {
              shareId: "npc-mara-venn-abc123",
              generatorId: "npc",
              title: "Mara Venn",
              createdAt: "2026-12-16T12:00:00.000Z",
              viewCount: 9,
              featured: false,
              metadata: {
                description: "Watchful trail guide.",
                theme: "fantasy",
                labels: ["npc"],
                generatorPath: "/generators/npc",
              },
            },
          ],
        },
      },
    });

    await fireEvent.click(screen.getByRole("button", { name: /Load more/i }));

    await view.rerender({
      data: {
        query: { generator: "tavern", theme: "", q: "" },
        isFiltered: true,
        cursor: null,
        error: "",
        items: [
          {
            shareId: "tavern-copper-kettle-111111",
            generatorId: "tavern",
            title: "The Copper Kettle",
            createdAt: "2026-12-16T13:00:00.000Z",
            viewCount: 3,
            featured: false,
            metadata: {
              description: "Warm hearth by the docks.",
              theme: "fantasy",
              labels: ["tavern"],
              generatorPath: "/generators/tavern",
            },
          },
        ],
      },
    });

    resolveStale({
      items: [
        {
          shareId: "npc-stale-page-2-999999",
          generatorId: "npc",
          title: "Stale NPC Result",
          createdAt: "2026-12-14T10:00:00.000Z",
          viewCount: 1,
          featured: false,
          metadata: {
            description: "Should never appear under tavern filter.",
            theme: "fantasy",
            labels: ["npc"],
            generatorPath: "/generators/npc",
          },
        },
      ],
      cursor: "stale-cursor-2",
    });

    await Promise.resolve();
    await Promise.resolve();

    expect(screen.getByText("The Copper Kettle")).toBeTruthy();
    expect(screen.queryByText("Stale NPC Result")).toBeNull();
    expect(screen.queryByRole("button", { name: /Load more/i })).toBeNull();
  });

  it("keeps Load more available when a page returns empty items with a continuation cursor", async () => {
    listPublicMock.mockResolvedValueOnce({
      items: [
        {
          shareId: "npc-recovered-444444",
          generatorId: "npc",
          title: "Recovered Wanderer",
          createdAt: "2026-12-15T09:00:00.000Z",
          viewCount: 1,
          featured: false,
          metadata: {
            description: "Found on continuation page.",
            theme: "fantasy",
            labels: ["npc"],
            generatorPath: "/generators/npc",
          },
        },
      ],
      cursor: null,
    });

    render(Page, {
      props: {
        data: {
          query: { generator: "", theme: "", q: "" },
          isFiltered: false,
          cursor: "0|2026-12-16T12:00:00.000Z|npc-corrupt-5",
          error: "",
          items: [],
        },
      },
    });

    const loadMoreBtn = screen.getByRole("button", { name: /Load more/i });
    expect(loadMoreBtn).toBeTruthy();
    await fireEvent.click(loadMoreBtn);

    expect(await screen.findByText("Recovered Wanderer")).toBeTruthy();
  });

  it.each(["adventure-idea-generator", "rpg-npc-generator"])(
    "preserves non-catalogue generator filter %s in the select and on resubmission",
    async (slug) => {
      render(Page, {
        props: {
          data: {
            query: { generator: slug, theme: "", q: "" },
            isFiltered: true,
            cursor: null,
            error: "",
            items: [],
          },
        },
      });

      expect(
        document.querySelector('meta[name="robots"]')?.getAttribute("content"),
      ).toBe("noindex, follow");

      const select = screen.getByLabelText("Generator") as HTMLSelectElement;
      expect(select.value).toBe(slug);
      expect(
        screen.getByRole("option", { name: slug.replaceAll("-", " ") }),
      ).toBeTruthy();

      await fireEvent.change(screen.getByLabelText("Theme"), {
        target: { value: "fantasy" },
      });
      await fireEvent.submit(screen.getByRole("search"));

      expect(gotoMock).toHaveBeenCalledWith(
        `/shares?generator=${slug}&theme=fantasy`,
      );
    },
  );
});
