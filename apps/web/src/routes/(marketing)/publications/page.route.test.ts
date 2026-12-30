/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/svelte";
import {
  ARTICLES,
  SUPPLEMENTS,
} from "#lib/content/publications/publications.js";
import { buildPublicationsJsonLd } from "#lib/content/publications/json-ld.js";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

import Page from "./+page.svelte";

describe("/publications route", () => {
  afterEach(() => {
    document.head.innerHTML = "";
  });

  it("sets the title and canonical URL", () => {
    render(Page);

    expect(document.title).toBe("Publications | Codex Cryptica");
    expect(
      document.querySelector('link[rel="canonical"]')?.getAttribute("href"),
    ).toBe("https://codexcryptica.com/publications");
  });

  it("links out safely to every supplement and article", () => {
    const { getByRole } = render(Page);

    for (const { title, url } of [...SUPPLEMENTS, ...ARTICLES]) {
      const heading = getByRole("heading", { name: title, level: 3 });
      const link = heading.closest("li")!.querySelector("a")!;
      expect(link.getAttribute("href")).toBe(url);
      expect(link.getAttribute("rel")).toContain("noopener");
      expect(link.textContent).toContain(title);
    }
  });

  it("shows article dates and AI disclosures", () => {
    const { container } = render(Page);

    expect(container.textContent).toContain("15 October 2026");
    for (const { aiDisclosure } of SUPPLEMENTS) {
      if (aiDisclosure) expect(container.textContent).toContain(aiDisclosure);
    }
  });

  it("lists every item in the structured data, and copes with none", () => {
    const full = JSON.parse(buildPublicationsJsonLd(SUPPLEMENTS, ARTICLES));
    expect(
      full.mainEntity.itemListElement.map(
        (entry: { item: { url: string } }) => entry.item.url,
      ),
    ).toEqual([...SUPPLEMENTS, ...ARTICLES].map(({ url }) => url));

    const empty = JSON.parse(buildPublicationsJsonLd([], []));
    expect(empty.mainEntity.itemListElement).toEqual([]);
  });
});
