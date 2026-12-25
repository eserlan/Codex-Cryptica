/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Page from "./+page.svelte";
import type { ThemeSlug } from "./+page";
import { HUB_THEME_SLUGS } from "#lib/content/hub-themes.js";
import { getLandingPagesForHub } from "#lib/content/for/registry.js";
import { publicThemeStore } from "#lib/stores/public-theme.svelte.js";
import { hubContext } from "#lib/stores/hub-context.svelte.js";

vi.mock("$app/environment", () => ({
  browser: true,
}));

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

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
    } as unknown as Animation;
  };
}

describe("Generator Theme Hub Page", () => {
  beforeEach(() => publicThemeStore.clear());
  it("applies the theme on mount without setting a generator's hub context", () => {
    hubContext.set(null);
    render(Page, { props: { data: { theme: "sci-fi" } } });

    expect(publicThemeStore.themeId).toBe("scifi");
    expect(hubContext.theme).toBeNull();
  });

  it("uses the latest hub when selecting a generator after navigation", async () => {
    const { rerender } = render(Page, {
      props: { data: { theme: "fantasy" } },
    });
    await rerender({ data: { theme: "sci-fi" } });
    // Changing hub route data updates the public theme immediately.
    expect(publicThemeStore.themeId).toBe("scifi");

    const link = screen.getByRole("link", { name: /surprise me/i });
    link.addEventListener("click", (event) => event.preventDefault());
    await fireEvent.click(link);

    expect(link.getAttribute("href")).toBe("/generators/random");
    expect(publicThemeStore.themeId).toBe("scifi");
    expect(hubContext.theme).toBe("sci-fi");
  });

  it("shows the nomad clan generator on the cyberpunk hub", () => {
    render(Page, {
      props: {
        data: {
          theme: "cyberpunk",
        },
      },
    });

    const link = screen.getByRole("link", {
      name: /nomad clan generator/i,
    });
    expect(link.querySelector("span.font-header")).toBeTruthy();
  });

  it("shows the Pirate ship generator on the Pirate hub", () => {
    render(Page, {
      props: {
        data: {
          theme: "pirate",
        },
      },
    });

    const link = screen.getByRole("link", {
      name: /pirate ship generator/i,
    });
    expect(link).toBeTruthy();
    expect(link.getAttribute("href")).toBe("/generators/ship-generator");
  });

  it("shows the plot twist generator on the shared hub catalogue", () => {
    render(Page, { props: { data: { theme: "cyberpunk" } } });

    const link = screen.getByRole("link", {
      name: /plot twist & complication generator/i,
    });
    expect(link.getAttribute("href")).toBe("/generators/plot-twist-generator");
  });

  it.each([
    ["sci-fi", "Sci-Fi"],
    ["cyberpunk", "Cyberpunk"],
    ["lancer", "Lancer"],
    ["space-opera-resistance", "Space Opera Resistance"],
    ["optimistic-exploration-sci-fi", "Optimistic Sci-Fi"],
  ] satisfies readonly [ThemeSlug, string][])(
    "shows the World Generator on the %s hub",
    (theme, _label) => {
      render(Page, { props: { data: { theme } } });

      const link = screen.getByRole("link", { name: /world generator/i });
      expect(link.getAttribute("href")).toBe("/generators/world");
    },
  );

  it("renders a cosmic-horror hub without vampire generator content", () => {
    render(Page, {
      props: {
        data: {
          theme: "cosmic-horror",
        },
      },
    });

    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(
      "Cosmic Horror RPG Generators",
    );
    expect(screen.getByText(/impossible environments/i)).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: /vampire clan generator/i }),
    ).toBeNull();
  });

  it.each([
    "cyberpunk",
    "sci-fi",
    "post-apocalyptic",
    "modern",
    "lancer",
    "cosmic-horror",
    "space-opera-resistance",
    "optimistic-exploration-sci-fi",
    "space-western",
  ])("offers the alien race generator on the %s hub", (theme) => {
    render(Page, { props: { data: { theme: theme as ThemeSlug } } });

    expect(
      screen.getByRole("link", { name: /alien race generator/i }),
    ).toBeTruthy();
  });

  it("renders a space-western hub with ship and frontier outpost generators", () => {
    render(Page, {
      props: {
        data: {
          theme: "space-western",
        },
      },
    });

    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(
      "Space Western RPG Generators",
    );
    expect(
      screen.getByRole("link", { name: /frontier outpost generator/i }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: /ship generator/i })).toBeTruthy();
  });

  it.each([
    "fantasy",
    "pirate",
    "western",
    "gothic-horror",
    "vampire",
    "steampunk",
  ])("leaves the alien race generator off the %s hub", (theme) => {
    render(Page, { props: { data: { theme: theme as ThemeSlug } } });

    expect(
      screen.queryByRole("link", { name: /alien race generator/i }),
    ).toBeNull();
  });

  it("links to the landing pages belonging to the hub", () => {
    render(Page, { props: { data: { theme: "vampire" } } });

    const vtm = screen.getByRole("link", {
      name: /Vampire: The Masquerade/i,
    });
    expect(vtm.getAttribute("href")).toBe("/for/vampire-the-masquerade");

    render(Page, { props: { data: { theme: "gothic-horror" } } });
    expect(
      screen
        .getByRole("link", { name: /for Gothic Horror/i })
        .getAttribute("href"),
    ).toBe("/for/gothic-horror");
  });

  // Picked from the real registry rather than named, so the test does not break
  // each time the hub it happened to name gets a landing page (it broke when
  // steampunk got one). If every hub ever has a guide, there is nothing left to
  // check here and the test skips.
  const hubWithoutLandingPages = HUB_THEME_SLUGS.find(
    (hub) => getLandingPagesForHub(hub).length === 0,
  );

  it.skipIf(!hubWithoutLandingPages)(
    "omits the guides section on a hub with no landing pages",
    () => {
      render(Page, { props: { data: { theme: hubWithoutLandingPages! } } });

      expect(
        screen.queryByText(/Campaign guides for these worlds/i),
      ).toBeNull();
    },
  );

  it("shows the guides section on a hub that has landing pages", () => {
    render(Page, { props: { data: { theme: "steampunk" } } });

    expect(screen.getByText(/Campaign guides for these worlds/i)).toBeTruthy();
  });

  it("renders a superhero hub with origin, villain scheme, and comic book event generators", () => {
    render(Page, {
      props: {
        data: {
          theme: "superhero",
        },
      },
    });

    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(
      "Superhero RPG Generators",
    );
    expect(
      screen.getByRole("link", { name: /superhero origin generator/i }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /villain scheme generator/i }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /comic book event generator/i }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /daily gazette generator/i }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: /vampire clan generator/i }),
    ).toBeNull();
  });

  it.each([
    [
      "space-opera-resistance",
      "space-opera-resistance",
      /star system generator/i,
      "/generators/star-system",
    ],
    [
      "superhero",
      "superhero",
      /superhero origin generator/i,
      "/generators/origin-generator",
    ],
    [
      "fantasy",
      "fantasy",
      /language generator/i,
      "/generators/language-generator",
    ],
  ] satisfies readonly [ThemeSlug, string, RegExp, string][])(
    "links %s cards canonically while preserving hub theme handoff on click",
    async (theme, expectedThemeId, linkPattern, expectedHref) => {
      hubContext.set(null);
      render(Page, { props: { data: { theme } } });

      const link = screen.getByRole("link", { name: linkPattern });
      expect(link.getAttribute("href")).toBe(expectedHref);

      link.addEventListener("click", (event) => event.preventDefault());
      await fireEvent.click(link);

      expect(publicThemeStore.themeId).toBe(expectedThemeId);
      expect(hubContext.theme).toBe(theme);
    },
  );

  it("uses the canonical card URLs in the hub ItemList JSON-LD", () => {
    render(Page, { props: { data: { theme: "superhero" } } });

    const itemList = Array.from(
      document.head.querySelectorAll('script[type="application/ld+json"]'),
    )
      .map((script) => JSON.parse(script.textContent ?? "{}"))
      .find((json) => json["@type"] === "ItemList");

    expect(itemList?.itemListElement).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "Superhero Origin Generator",
          url: "https://codexcryptica.com/generators/origin-generator",
        }),
        expect.objectContaining({
          name: "Surprise Me",
          url: "https://codexcryptica.com/generators/random",
        }),
      ]),
    );
  });
});
