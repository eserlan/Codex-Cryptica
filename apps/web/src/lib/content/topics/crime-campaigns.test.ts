import { describe, expect, it } from "vitest";
import { getAllAnswerSlugs, getAnswer } from "../answers/registry";
import { getAllLandingPageSlugs } from "../for/registry";
import { match as isGeneratorSlug } from "../../../params/generator_slug";
import { isHubThemeSlug } from "../hub-themes";
import { listGovernedPaths } from "../discovery/governed-routes";
import { CRIME_CAMPAIGNS_TOPIC_CONFIG as config } from "./crime-campaigns";
import { listJobHubLinks, buildJobHubJsonLd } from "./job-hub-json-ld";

const resolves = (href: string): boolean => {
  if (href.startsWith("/answers/"))
    return getAllAnswerSlugs().includes(href.slice(9));
  if (href.startsWith("/for/"))
    return getAllLandingPageSlugs().includes(href.slice(5));
  if (href.startsWith("/generators/")) {
    const slug = href.slice(12);
    return isGeneratorSlug(slug) || isHubThemeSlug(slug);
  }
  return href.startsWith("/topics/") && listGovernedPaths().includes(href);
};

describe("crime campaign topic hub (#5716)", () => {
  it("has four pathways and points to live public pages only", () => {
    expect(config.jobs.map((job) => job.id)).toEqual([
      "city",
      "factions",
      "jobs",
      "solo",
    ]);
    expect(
      [
        config.primaryCta.action,
        ...listJobHubLinks(config),
        ...config.relatedTopics,
      ].filter((link) => !resolves(link.href)),
    ).toEqual([]);
  });

  it("rejects unshipped or nonexistent pages", () => {
    expect(resolves("/answers/not-a-real-crime-answer")).toBe(false);
    expect(resolves("/topics/not-a-real-crime-topic")).toBe(false);
  });

  it("links every Answer on the hub back to it", () => {
    const answers = listJobHubLinks(config).filter((link) =>
      link.href.startsWith("/answers/"),
    );
    expect(answers).toHaveLength(8);
    for (const answer of answers) {
      expect(
        getAnswer(answer.href.slice(9))?.relatedTopics.map(
          (topic) => topic.href,
        ),
      ).toContain(config.canonicalPath);
    }
  });

  it("uses the modern genre and emits CollectionPage structured data", () => {
    expect(config.label).toBe("modern");
    const collection = JSON.parse(buildJobHubJsonLd(config));
    expect(collection.url).toBe(
      "https://codexcryptica.com/topics/crime-campaigns",
    );
    expect(collection.mainEntity["@type"]).toBe("ItemList");
  });

  it("illustrates the hero and the North Quay worked example from R2", () => {
    for (const image of [config.heroImage, config.funnel.image]) {
      expect(image.src).toMatch(
        /^https:\/\/assets\.codexcryptica\.com\/topics\/crime-campaigns-.+\.jpg$/,
      );
      expect(image.alt.length).toBeGreaterThan(20);
      expect(image.width).toBe(1600);
      expect(image.height).toBe(900);
    }
    expect(config.heroImage.src).not.toBe(config.funnel.image.src);
  });

  it("opens every crime Answer it links to in the modern theme", () => {
    // Genre-neutral Answers the hub borrows keep the reader's own theme.
    const shared = new Set(["how-do-you-run-a-chase-in-a-tabletop-rpg"]);
    const slugs = [
      ...config.primaryCta.supportingLinks,
      ...config.jobs.flatMap((job) => job.links),
    ]
      .map((link) => link.href)
      .filter((href) => href.startsWith("/answers/"))
      .map((href) => href.replace("/answers/", ""))
      .filter((slug) => !shared.has(slug));

    expect(slugs).toHaveLength(7);
    for (const slug of slugs) {
      expect(getAnswer(slug)?.theme, slug).toBe("modern");
    }
  });
});
