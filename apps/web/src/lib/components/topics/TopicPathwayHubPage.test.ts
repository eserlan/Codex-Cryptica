/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";

const pathState = vi.hoisted(() => ({ base: "" }));
vi.mock("$app/paths", () => ({
  get base() {
    return pathState.base;
  },
  asset: (p: string) => p,
  resolve: (p: string) => `${pathState.base}${p}`,
}));
vi.mock("$app/environment", () => ({ browser: false }));

import TopicPathwayHubPage from "./TopicPathwayHubPage.svelte";
import { TOPIC_LAYOUT } from "./topic-layout.js";
import { MAGIC_SYSTEMS_TOPIC_CONFIG } from "#lib/content/topics/magic-systems.js";
import * as discoveryTracking from "#lib/services/analytics/discovery-tracking.js";

describe("TopicPathwayHubPage", () => {
  afterEach(() => {
    document.head.innerHTML = "";
    pathState.base = "";
    vi.restoreAllMocks();
  });

  it("uses the wide canvas layout and renders the hero beside lead copy", () => {
    const { container } = render(TopicPathwayHubPage, {
      props: { config: MAGIC_SYSTEMS_TOPIC_CONFIG },
    });

    const article = container.querySelector("article") as HTMLElement;
    expect(article.className).toContain("max-w-7xl");
    expect(article.className).not.toContain("max-w-2xl");

    const hero = container.querySelector(
      "header figure img",
    ) as HTMLImageElement;
    expect(hero.getAttribute("src")).toBe(
      MAGIC_SYSTEMS_TOPIC_CONFIG.heroImage?.src,
    );
    expect(hero.getAttribute("width")).toBe("1376");
    expect(hero.getAttribute("height")).toBe("768");
  });

  it("renders Hard, Soft, and Hybrid magic systems framed around author intent", () => {
    render(TopicPathwayHubPage, {
      props: { config: MAGIC_SYSTEMS_TOPIC_CONFIG },
    });

    const intentSection = document.getElementById("magic-systems-intent")
      ?.parentElement as HTMLElement;
    expect(intentSection.textContent).toContain("author intent");
    expect(screen.getByTestId("magic-kind-hard").textContent).toContain(
      "Hard magic",
    );
    expect(screen.getByTestId("magic-kind-soft").textContent).toContain(
      "Soft magic",
    );
    expect(screen.getByTestId("magic-kind-hybrid").textContent).toContain(
      "Hybrid magic",
    );
  });

  it("renders all three curated pathways with two-column card grids", () => {
    render(TopicPathwayHubPage, {
      props: { config: MAGIC_SYSTEMS_TOPIC_CONFIG },
    });

    for (const pathway of MAGIC_SYSTEMS_TOPIC_CONFIG.pathways) {
      const section = screen.getByTestId(`pathway-${pathway.id}`);
      const list = section.querySelector("ul") as HTMLElement;
      expect(list.className).toContain("md:grid-cols-2");

      const hrefs = Array.from(section.querySelectorAll("li a")).map((link) =>
        link.getAttribute("href"),
      );
      expect(hrefs).toEqual(pathway.links.map((link) => link.href));
    }

    const intro = screen.getByText(MAGIC_SYSTEMS_TOPIC_CONFIG.pathwaysIntro);
    expect(intro.className).toContain(TOPIC_LAYOUT.measure);
  });

  it("renders the inline worked example and omits the section when inlineExample is undefined", () => {
    const { unmount } = render(TopicPathwayHubPage, {
      props: { config: MAGIC_SYSTEMS_TOPIC_CONFIG },
    });

    const exampleHeading = document.getElementById("magic-systems-examples");
    expect(exampleHeading).not.toBeNull();
    expect(exampleHeading?.parentElement?.textContent).toContain(
      "Kiln-Glass Sigils",
    );
    unmount();

    render(TopicPathwayHubPage, {
      props: {
        config: {
          ...MAGIC_SYSTEMS_TOPIC_CONFIG,
          inlineExample: undefined,
          primaryAction: undefined,
        },
      },
    });
    expect(document.getElementById("magic-systems-examples")).toBeNull();
    expect(screen.queryByTestId("topic-primary-cta")).toBeNull();
  });

  it("prefixes rendered hrefs with basePath when deployed under a subpath", () => {
    pathState.base = "/codex";
    render(TopicPathwayHubPage, {
      props: { config: MAGIC_SYSTEMS_TOPIC_CONFIG },
    });

    const primaryLink = screen.getByRole("link", {
      name: /Start designing a magic system/,
    });
    expect(primaryLink.getAttribute("href")).toBe(
      "/codex/answers/how-do-you-create-a-magic-system",
    );

    const secondaryLink = screen.getByRole("link", {
      name: /Or test an idea in Idea Developer/,
    });
    expect(secondaryLink.getAttribute("href")).toBe(
      "/codex/tools/idea-developer",
    );
  });

  it("tracks clicks across primary CTA, pathways, and tools", async () => {
    const spy = vi
      .spyOn(discoveryTracking, "trackDiscoveryClick")
      .mockImplementation(() => {});
    render(TopicPathwayHubPage, {
      props: { config: MAGIC_SYSTEMS_TOPIC_CONFIG },
    });

    await fireEvent.click(
      screen.getByRole("link", { name: /Start designing a magic system/ }),
    );
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceKind: "topic",
        sourceId: "magic-systems",
        placement: "topic_primary_cta",
        targetKind: "answer",
        targetId: "how-do-you-create-a-magic-system",
      }),
    );

    const toolsSection = document.getElementById("magic-systems-tools")
      ?.parentElement as HTMLElement;
    await fireEvent.click(
      within(toolsSection).getByRole("link", { name: "Magic Item Generator" }),
    );
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceKind: "topic",
        sourceId: "magic-systems",
        placement: "topic_tool",
        targetKind: "generator",
        targetId: "magic-item",
      }),
    );

    const creationSection = screen.getByTestId("pathway-creation");
    await fireEvent.click(
      within(creationSection).getByRole("link", {
        name: /How Should Magic Have Been Discovered/,
      }),
    );
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceKind: "topic",
        sourceId: "magic-systems",
        placement: "topic_pathway_creation",
        targetKind: "answer",
        targetId: "how-should-magic-have-been-discovered-in-my-world",
      }),
    );
  });
});
