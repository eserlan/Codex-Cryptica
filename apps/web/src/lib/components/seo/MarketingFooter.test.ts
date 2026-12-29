/** @vitest-environment jsdom */

import { render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import MarketingFooter from "./MarketingFooter.svelte";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("#lib/config/index.js", () => ({
  PATREON_URL: "https://patreon.com/EspenE",
}));

describe("MarketingFooter", () => {
  it("renders only the legal, Support, Explore, Generators, and Patreon symbol links", () => {
    render(MarketingFooter);

    const generatorsLink = screen.getByRole("link", { name: "Generators" });
    expect(generatorsLink).toBeTruthy();
    expect(generatorsLink.getAttribute("href")).toBe("/generators");
    expect(screen.getByRole("link", { name: "Terms" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Privacy" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Support" }).getAttribute("href"),
    ).toBe("/support");
    const exploreLink = screen.getByRole("link", { name: "Explore" });
    expect(exploreLink.getAttribute("href")).toBe("/explore");

    const patreonLink = screen.getByRole("link", {
      name: "Support Codex Cryptica on Patreon",
    });
    expect(patreonLink.getAttribute("href")).toBe("https://patreon.com/EspenE");
    expect(patreonLink.getAttribute("target")).toBe("_blank");

    // Everything else moved to /explore instead of living here too.
    expect(screen.queryByRole("link", { name: "Discord" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Reddit" })).toBeNull();
    expect(screen.queryByRole("link", { name: "GitHub" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Tools" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Answers" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Sitemap" })).toBeNull();
    expect(screen.queryByRole("link", { name: "LLM Docs" })).toBeNull();
  });

  it("renders extra links when provided", () => {
    render(MarketingFooter, {
      extraLinks: [{ href: "/custom-path", label: "Custom Link" }],
    });

    expect(screen.getByRole("link", { name: "Custom Link" })).toBeTruthy();
  });
});
