/** @vitest-environment jsdom */

import {
  render,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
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

describe(
  "Public Character Portrait Gallery (/portraits)",
  { timeout: 15000 },
  () => {
    beforeEach(() => {
      vi.restoreAllMocks();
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
  },
);
