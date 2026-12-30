/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

import Page from "./+page.svelte";
import { EXPLORE_SECTIONS } from "#lib/components/explore/explore-sections.js";
import { listLiveTopics } from "#lib/content/topics/directory.js";

const emptyData = { label: "", results: [] };

describe("/explore route", () => {
  afterEach(() => {
    document.head.innerHTML = "";
  });

  it("uses the widescreen canvas instead of the article width", () => {
    const { container } = render(Page, { props: { data: emptyData } });

    expect(container.querySelector(".max-w-7xl")).not.toBeNull();
    expect(container.querySelector(".max-w-5xl")).toBeNull();
  });

  it("publishes dedicated Open Graph and Twitter metadata", () => {
    render(Page, { props: { data: emptyData } });

    const expectedImage =
      "https://assets.codexcryptica.com/screenshots/feature-connect.jpg";

    expect(document.title).toBe("Explore Codex Cryptica | Codex Cryptica");
    expect(
      document
        .querySelector('meta[name="description"]')
        ?.getAttribute("content"),
    ).toBe(
      "Every section of Codex Cryptica in one place: features, worlds, examples, generators, tools, topics, guides, and the campaign directory.",
    );
    expect(
      document
        .querySelector('meta[property="og:image"]')
        ?.getAttribute("content"),
    ).toBe(expectedImage);
    expect(
      document
        .querySelector('meta[property="og:image:alt"]')
        ?.getAttribute("content"),
    ).toBe("Explore Codex Cryptica's connected campaign-building tools");
    expect(
      document
        .querySelector('meta[name="twitter:image"]')
        ?.getAttribute("content"),
    ).toBe(expectedImage);
    expect(
      document
        .querySelector('meta[property="og:image"]')
        ?.getAttribute("content"),
    ).not.toBe("https://codexcryptica.com/og-image.png");
  });

  it("renders the task-oriented WS5 sections in order", () => {
    render(Page, { props: { data: emptyData } });

    const headingNames = screen
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent?.trim());
    expect(headingNames).toEqual([
      "Create",
      "Get inspired",
      "Find your campaign",
      "Learn",
      "My Stuff",
      "Community & Legal",
    ]);

    const descriptions = screen
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.parentElement?.querySelector("p"))
      .filter(
        (el): el is HTMLParagraphElement => el !== null && el !== undefined,
      );
    expect(descriptions.length).toBeGreaterThan(0);
    for (const description of descriptions) {
      expect(description.className).toContain("text-theme-text");
      expect(description.className).not.toContain("text-theme-muted");
    }
  });

  it("groups creation tools under Create with accurate Generators and RPG Tools descriptions", () => {
    render(Page, { props: { data: emptyData } });

    const createSection = screen
      .getByRole("heading", { name: "Create", level: 2 })
      .closest("section");
    const createHrefs = Array.from(
      createSection?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? [],
    ).map((link) => link.getAttribute("href"));
    expect(createHrefs).toEqual([
      "/generators",
      "/tools",
      "/templates",
      "/biomes",
      "/silhouettes",
      "/portraits",
    ]);

    const generatorsLink = createSection?.querySelector(
      'a[href="/generators"]',
    );
    const toolsLink = createSection?.querySelector('a[href="/tools"]');
    expect(generatorsLink?.textContent).toContain("Generators");
    expect(toolsLink?.textContent).toContain("RPG Tools");
    expect(toolsLink?.textContent).toContain("Idea Developer");
    expect(toolsLink?.textContent).toContain("Session Prep Builder");

    const templatesLink = createSection?.querySelector('a[href="/templates"]');
    expect(templatesLink?.textContent).toContain("Templates");
    const biomesLink = createSection?.querySelector('a[href="/biomes"]');
    expect(biomesLink?.textContent).toContain("Biome Explorer");
    const silhouettesLink = createSection?.querySelector(
      'a[href="/silhouettes"]',
    );
    expect(silhouettesLink?.textContent).toContain("Vector Silhouettes");
    const portraitsLink = createSection?.querySelector('a[href="/portraits"]');
    expect(portraitsLink?.textContent).toContain("Character Portraits");
  });

  it("groups inspiration destinations under Get inspired", () => {
    render(Page, { props: { data: emptyData } });

    const inspiredSection = screen
      .getByRole("heading", { name: "Get inspired", level: 2 })
      .closest("section");
    const inspiredHrefs = Array.from(
      inspiredSection?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? [],
    ).map((link) => link.getAttribute("href"));
    expect(inspiredHrefs).toEqual([
      "/worlds",
      "/shares",
      "/examples",
      "/resources/castle-floorplans",
      "/publications",
    ]);
  });

  it("groups campaign setup and topic links under Find your campaign in directory order", () => {
    render(Page, { props: { data: emptyData } });

    const campaignSection = screen
      .getByRole("heading", { name: "Find your campaign", level: 2 })
      .closest("section");
    expect(campaignSection?.querySelector('a[href="/for"]')).toBeTruthy();

    const topicLinks = Array.from(
      campaignSection?.querySelectorAll<HTMLAnchorElement>(
        'a[href^="/topics/"]',
      ) ?? [],
    );
    expect(topicLinks.map((link) => link.getAttribute("href"))).toEqual([
      "/topics/heists",
      "/topics/puzzles",
      "/topics/pirates",
      "/topics/solo-rpg",
      "/topics/dnd",
      "/topics/new-gm",
      "/topics/dnd-beginners",
      "/topics/star-systems",
      "/topics/magic-systems",
      "/topics/crime-campaigns",
    ]);
    const allTopics = campaignSection?.querySelector('a[href="/topics"]');
    expect(allTopics?.textContent).toContain("Browse by Topic");
    for (const href of [
      "/topics/heists",
      "/topics/puzzles",
      "/topics/pirates",
      "/topics/solo-rpg",
      "/topics/dnd",
      "/topics/new-gm",
      "/topics/dnd-beginners",
      "/topics/star-systems",
      "/topics/magic-systems",
      "/topics/crime-campaigns",
    ]) {
      expect(document.querySelectorAll(`a[href="${href}"]`)).toHaveLength(1);
    }
    expect(
      topicLinks.map((link) =>
        link.querySelector("span.flex.flex-col > span")?.textContent?.trim(),
      ),
    ).toEqual([
      "Heists",
      "Puzzles",
      "Pirates & High Seas",
      "Solo RPGs",
      "Running D&D",
      "New Game Master",
      "D&D for Beginners",
      "Star Systems & Sci-Fi",
      "Magic Systems",
      "Crime & Urban Sandbox Campaigns",
    ]);
  });

  it("keeps Learn focused on guides and separates My Stuff into its own top-level section", () => {
    render(Page, { props: { data: emptyData } });

    const learnSection = screen
      .getByRole("heading", { name: "Learn", level: 2 })
      .closest("section");
    const learnHrefs = Array.from(
      learnSection?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? [],
    ).map((link) => link.getAttribute("href"));
    expect(learnHrefs).toEqual([
      "/features",
      "/answers",
      "/blog",
      "/responsible-ai-worldbuilding",
      "/migrations",
      "/cif-import",
    ]);
    expect(learnSection?.querySelector('a[href="/my-stuff"]')).toBeNull();
    expect(learnSection?.querySelectorAll('a[href^="/topics/"]')).toHaveLength(
      0,
    );

    const myStuffSection = screen
      .getByRole("heading", { name: "My Stuff", level: 2 })
      .closest("section");
    const myStuffLinks = Array.from(
      myStuffSection?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? [],
    ).map((link) => link.getAttribute("href"));
    expect(myStuffLinks).toEqual(["/my-stuff"]);
  });

  it("hides the directory while searching and restores it when search clears", async () => {
    render(Page, { props: { data: emptyData } });
    const search = screen.getByRole("searchbox", {
      name: "Search Codex Cryptica",
    });

    await fireEvent.input(search, { target: { value: "pirate" } });
    expect(
      screen.queryByRole("heading", { name: "Find your campaign", level: 2 }),
    ).toBeNull();

    await fireEvent.input(search, { target: { value: "" } });
    expect(
      screen.getByRole("heading", { name: "Find your campaign", level: 2 }),
    ).toBeTruthy();
  });

  it("does not show the directory sections on a label view", () => {
    render(Page, {
      props: { data: { ...emptyData, label: "cyberpunk" } },
    });

    expect(document.querySelector('a[href="/templates"]')).toBeNull();
    expect(
      screen.queryByRole("heading", { name: "Find your campaign", level: 2 }),
    ).toBeNull();
  });
});

describe("Find your campaign topic registry parity", () => {
  it("builds every topic link from the listing helper", () => {
    const section = EXPLORE_SECTIONS.find(
      (s) => s.title === "Find your campaign",
    );
    const topicLinks = (section?.links ?? []).filter((l) =>
      l.href.startsWith("/topics/"),
    );
    expect(topicLinks.map((l) => [l.href, l.label])).toEqual(
      listLiveTopics().map((t) => [t.href, t.title]),
    );
  });
});
