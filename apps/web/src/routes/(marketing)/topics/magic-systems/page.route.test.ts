/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/svelte";
import * as schema from "schema";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

import Page from "./+page.svelte";

const themes = new Map(
  [
    ...Object.values(schema.THEMES),
    ...Object.values(schema).filter(
      (value): value is schema.StylingTemplate =>
        typeof value === "object" &&
        value !== null &&
        "tokens" in value &&
        /_(dark|light)$/.test(String((value as { id?: unknown }).id ?? "")),
    ),
  ].map((theme) => [theme.id, theme]),
);

describe("/topics/magic-systems route", () => {
  afterEach(() => {
    document.head.innerHTML = "";
  });

  it("renders exactly one h1, indexable canonical metadata, and CollectionPage + BreadcrumbList JSON-LD", () => {
    const { container } = render(Page);

    const h1s = container.querySelectorAll("h1");
    expect(h1s).toHaveLength(1);
    expect(h1s[0].textContent?.trim()).toBe(
      "Magic Systems: Create, Evaluate and Develop Magic",
    );

    expect(document.title).toBe(
      "Magic Systems: Create, Evaluate & Develop Magic | Codex Cryptica",
    );
    expect(
      document.querySelector('link[rel="canonical"]')?.getAttribute("href"),
    ).toBe("https://codexcryptica.com/topics/magic-systems");
    expect(
      document.querySelector('meta[name="robots"]')?.getAttribute("content") ??
        "",
    ).not.toContain("noindex");

    const scripts = [
      ...document.querySelectorAll('script[type="application/ld+json"]'),
    ].map((script) => JSON.parse(script.textContent ?? "{}"));
    const collection = scripts.find((doc) => doc["@type"] === "CollectionPage");
    const breadcrumbs = scripts.find(
      (doc) => doc["@type"] === "BreadcrumbList",
    );
    expect(collection?.url).toBe(
      "https://codexcryptica.com/topics/magic-systems",
    );
    expect(collection?.mainEntity["@type"]).toBe("ItemList");
    expect(breadcrumbs?.itemListElement.at(-1)?.item).toBe(
      "https://codexcryptica.com/topics/magic-systems",
    );
  });

  it("renders accessible jump navigation for the three pathways using full-contrast control tokens", () => {
    const { container } = render(Page);
    const nav = container.querySelector(
      'nav[aria-label="Magic system pathways"]',
    );
    expect(nav).not.toBeNull();

    const links = [...(nav?.querySelectorAll("a") ?? [])];
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "#magic-systems-creation",
      "#magic-systems-evaluation-mechanics",
      "#magic-systems-world-consequences",
    ]);

    for (const link of links) {
      expect(link.className).toContain("border-theme-text");
      expect(link.className).toContain("focus-visible:outline-theme-text");
    }
  });

  it("keeps control boundary and text tokens at >= 3:1 contrast in every theme", () => {
    for (const [id, { tokens }] of themes) {
      for (const background of [tokens.background, tokens.surface]) {
        const text = schema.parseColor(tokens.text);
        const surface = schema.parseColor(background);
        expect(text, `${id} text token`).not.toBeNull();
        expect(surface, `${id} background token`).not.toBeNull();
        expect(
          schema.contrastRatio(text!, surface!),
          `${id} control contrast`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
