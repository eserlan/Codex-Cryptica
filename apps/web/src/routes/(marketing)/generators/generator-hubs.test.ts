/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import Page from "./+page.svelte";
import { HUB_THEME_SLUGS } from "#lib/content/hub-themes.js";
import { GENERATOR_CATALOGUE } from "#lib/content/generator-catalogue.js";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => (p === "" ? "/" : p),
}));

describe("Generator hubs", () => {
  it("links to the Cosmic Horror generator hub", () => {
    render(Page);

    const link = screen.getByRole("link", { name: /cosmic horror hub/i });

    expect(link.getAttribute("href")).toBe("/generators/cosmic-horror");
    expect(link.querySelector("span.font-header")).toBeTruthy();
  });

  it("keeps the cosmic-horror, gothic-horror, and vampire hubs distinct", () => {
    render(Page);

    expect(
      screen.getByRole("link", { name: /vampire hub/i }).getAttribute("href"),
    ).toBe("/generators/vampire");
    expect(
      screen
        .getByRole("link", { name: /gothic horror hub/i })
        .getAttribute("href"),
    ).toBe("/generators/gothic-horror");
  });
});

describe("Generator index structure", () => {
  it("links every theme hub", () => {
    const { container } = render(Page);

    for (const slug of HUB_THEME_SLUGS) {
      expect(
        container.querySelector(`a[href="/generators/${slug}"]`),
        slug,
      ).toBeTruthy();
    }
  });

  it("links every catalogued generator, including previously unlisted ones", () => {
    const { container } = render(Page);

    for (const entry of GENERATOR_CATALOGUE) {
      expect(
        container.querySelector(`a[href="/generators/${entry.slug}"]`),
        entry.slug,
      ).toBeTruthy();
    }
    expect(
      screen.getByRole("link", { name: /sci-fi world generator/i }),
    ).toBeTruthy();
  });

  it("offers jump links to each category section", () => {
    const { container } = render(Page);
    const nav = screen.getByRole("navigation", {
      name: /generator categories/i,
    });
    const link = nav.querySelector('a[href="#places"]');

    expect(link).toBeTruthy();
    expect(container.querySelector("section#places")).toBeTruthy();
    expect(nav.querySelector('a[href="#not-a-category"]')).toBeNull();
  });

  it("never produces protocol-relative links (e.g. //generators/...)", () => {
    const { container } = render(Page);
    const links = container.querySelectorAll<HTMLAnchorElement>("a[href]");

    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      const href = link.getAttribute("href") ?? "";
      expect(href.startsWith("//")).toBe(false);
      if (href.startsWith("/generators")) {
        expect(href).toMatch(/^\/generators\/[a-z0-9-]+$/);
      }
    }
  });
});

describe("Generator search", () => {
  const search = async (query: string) => {
    const view = render(Page);
    const input = screen.getByRole("searchbox", { name: "Search generators" });
    await fireEvent.input(input, { target: { value: query } });
    return view;
  };

  it("shows matching generators and hides the browse sections", async () => {
    const { container } = await search("tavern");

    expect(
      screen.getByRole("heading", { level: 2, name: /results?$/i }),
    ).toBeTruthy();
    const results = container.querySelector(
      'section[aria-labelledby="search-results-heading"]',
    );
    expect(results?.querySelector('a[href="/generators/tavern"]')).toBeTruthy();
    expect(
      container
        .querySelector('nav[aria-label="Generator categories"]')
        ?.hasAttribute("hidden"),
    ).toBe(true);
    expect(container.querySelector("#theme-hubs")?.hasAttribute("hidden")).toBe(
      true,
    );
  });

  it("finds theme hubs and ranks label matches first across both", async () => {
    const { container } = await search("pirate");
    const results = container.querySelector(
      'section[aria-labelledby="search-results-heading"]',
    );
    const hrefs = [...(results?.querySelectorAll("a") ?? [])].map((a) =>
      a.getAttribute("href"),
    );
    // "Pirate Hub" matches on its label; Ship Generator only on its summary.
    expect(hrefs.indexOf("/generators/pirate")).toBeLessThan(
      hrefs.indexOf("/generators/ship-generator"),
    );

    expect(results?.querySelector('a[href="/generators/pirate"]')).toBeTruthy();
    expect(
      results?.querySelector('a[href="/generators/ship-generator"]'),
    ).toBeTruthy();
  });

  it("finds a theme hub by its hyphenated URL slug", async () => {
    const { container } = await search("space-opera-resistance");
    const results = container.querySelector(
      'section[aria-labelledby="search-results-heading"]',
    );

    expect(
      results?.querySelector('a[href="/generators/space-opera-resistance"]'),
    ).toBeTruthy();
  });

  it.each([
    ["Clear search", "tavern"],
    ["Show all generators", "zzzz-no-such-generator"],
  ])("returns focus to the search box after %s", async (button, query) => {
    await search(query);
    const control = screen.getByRole("button", { name: button });
    control.focus();
    await fireEvent.click(control);

    expect(document.activeElement).toBe(
      screen.getByRole("searchbox", { name: "Search generators" }),
    );
  });

  it("shows an empty state and restores everything when cleared", async () => {
    const { container } = await search("zzzz-no-such-generator");

    expect(
      screen.getByRole("heading", { level: 2, name: "0 results" }),
    ).toBeTruthy();
    await fireEvent.click(
      screen.getByRole("button", { name: "Show all generators" }),
    );

    expect(
      container.querySelector(
        'section[aria-labelledby="search-results-heading"]',
      ),
    ).toBeNull();
    expect(container.querySelector("#theme-hubs")?.hasAttribute("hidden")).toBe(
      false,
    );
  });

  it("keeps the full catalogue in the page before any search", () => {
    const { container } = render(Page);

    for (const entry of GENERATOR_CATALOGUE) {
      expect(
        container.querySelector(`a[href="/generators/${entry.slug}"]`),
        entry.slug,
      ).toBeTruthy();
    }
    expect(
      container.querySelector(
        'section[aria-labelledby="search-results-heading"]',
      ),
    ).toBeNull();
  });
});
