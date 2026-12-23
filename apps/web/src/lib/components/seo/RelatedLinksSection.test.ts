/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import RelatedLinksSection from "./RelatedLinksSection.svelte";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

describe("RelatedLinksSection", () => {
  it("renders related links without gallery link when galleryHref is undefined", () => {
    render(RelatedLinksSection, {
      props: {
        relatedLinks: [
          { href: "/generators/tavern", label: "Tavern Generator" },
        ],
      },
    });

    expect(
      screen.getByRole("heading", { name: "More RPG Worldbuilding Tools" }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Tavern Generator" })
        .getAttribute("href"),
    ).toBe("/generators/tavern");
    expect(
      screen.queryByRole("link", { name: "See what others made" }),
    ).toBeNull();
  });

  it("renders See what others made alongside related links when galleryHref is set", () => {
    render(RelatedLinksSection, {
      props: {
        relatedLinks: [
          { href: "/generators/tavern", label: "Tavern Generator" },
        ],
        galleryHref: "/shares?generator=npc",
      },
    });

    expect(
      screen.getByRole("heading", { name: "More RPG Worldbuilding Tools" }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "See what others made" })
        .getAttribute("href"),
    ).toBe("/shares?generator=npc");
  });

  it("renders See what others made without an empty heading when relatedLinks is empty", () => {
    render(RelatedLinksSection, {
      props: {
        relatedLinks: [],
        galleryHref: "/shares?generator=npc",
      },
    });

    expect(
      screen.queryByRole("heading", { name: "More RPG Worldbuilding Tools" }),
    ).toBeNull();
    expect(
      screen
        .getByRole("link", { name: "See what others made" })
        .getAttribute("href"),
    ).toBe("/shares?generator=npc");
  });

  it("renders nothing when both relatedLinks and galleryHref are empty", () => {
    const { container } = render(RelatedLinksSection, {
      props: {
        relatedLinks: [],
      },
    });

    expect(container.querySelector("section")).toBeNull();
  });
});
