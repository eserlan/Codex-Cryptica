import { describe, expect, it } from "vitest";
import { answers } from "./pages";
import { answerSummaries } from "./pages/metadata";
import {
  answerPath,
  getAllAnswerSlugs,
  getAllAnswerSummaries,
  getAnswerSummary,
  getIndexableAnswerSummaries,
  getRelatedAnswerSummaries,
} from "./metadata-registry";
import type { AnswerSummary } from "./schema";
import { loadAnswer } from "./loader";

describe("answer metadata-registry", () => {
  it("stays in exact slug parity with the full answers registry", () => {
    const summarySlugs = getAllAnswerSlugs().sort();
    const fullSlugs = Object.keys(answers).sort();
    expect(summarySlugs).toEqual(fullSlugs);
    expect(summarySlugs.length).toBeGreaterThan(0);
  });

  it("returns lightweight summaries without full article body sections", () => {
    const summaries = getAllAnswerSummaries();
    expect(summaries.length).toBe(Object.keys(answerSummaries).length);

    for (const summary of summaries) {
      expect(summary.slug).toBeTruthy();
      expect(summary.question).toBeTruthy();
      expect(summary.shortAnswer).toBeTruthy();
      expect(summary.category).toBeTruthy();
      expect(summary.seo.description).toBeTruthy();
      expect("sections" in summary).toBe(false);
    }
  });

  it("looks up a known summary by slug and returns undefined for an unknown slug", () => {
    const knownSlug = getAllAnswerSlugs()[0];
    const found = getAnswerSummary(knownSlug);
    expect(found).toBeDefined();
    expect(found?.slug).toBe(knownSlug);
    expect(found?.question).toBe(answers[knownSlug].question);

    expect(getAnswerSummary("this-answer-slug-does-not-exist")).toBeUndefined();
  });

  it("resolves related answer summaries and drops unknown slugs", () => {
    const [firstSlug, secondSlug] = getAllAnswerSlugs();
    const related = getRelatedAnswerSummaries({
      relatedAnswers: [firstSlug, "missing-related-slug", secondSlug],
    });

    expect(related.map((item) => item.slug)).toEqual([firstSlug, secondSlug]);
  });

  it("applies symmetric related slugs when answer carries a slug", () => {
    const [firstSlug, secondSlug] = getAllAnswerSlugs();
    const related = getRelatedAnswerSummaries(
      { slug: firstSlug, relatedAnswers: [] },
      answerSummaries,
      { [firstSlug]: [secondSlug], [secondSlug]: [firstSlug] },
    );

    expect(related.map((item) => item.slug)).toEqual([secondSlug]);
  });

  it("computes canonical answerPath with fallback to /answers/<slug>", () => {
    expect(
      answerPath({
        slug: "example-slug",
        seo: { description: "desc" },
      }),
    ).toBe("/answers/example-slug");

    expect(
      answerPath({
        slug: "example-slug",
        seo: { description: "desc", canonical: "/custom/path" },
      }),
    ).toBe("/custom/path");
  });

  it("lazily loads and validates a full AnswerConfig for a known slug", async () => {
    const knownSlug = getAllAnswerSlugs()[0];
    const loaded = await loadAnswer(knownSlug);

    expect(loaded).toBeDefined();
    expect(loaded?.slug).toBe(knownSlug);
    expect(loaded?.sections.length).toBeGreaterThan(0);
    expect(loaded).toEqual(answers[knownSlug]);
  });

  it("returns undefined when lazily loading an unknown slug", async () => {
    const loaded = await loadAnswer("non-existent-answer-slug");
    expect(loaded).toBeUndefined();
  });

  it("filters noindex: true from getIndexableAnswerSummaries while keeping all slugs registered", () => {
    const makeSummary = (slug: string, noindex?: boolean): AnswerSummary => ({
      slug,
      question: `${slug}?`,
      kind: "definition",
      shortAnswer: "Short answer.",
      category: "getting-started",
      publishedAt: "2026-10-01",
      labels: [],
      ...(noindex !== undefined ? { noindex } : {}),
      seo: { description: "Description." },
    });

    const unflaggedRegistry = {
      first: makeSummary("first"),
      second: makeSummary("second", false),
    };
    expect(getIndexableAnswerSummaries(unflaggedRegistry)).toEqual(
      getAllAnswerSummaries(unflaggedRegistry),
    );

    const mixedRegistry = {
      ...unflaggedRegistry,
      hidden: makeSummary("hidden", true),
    };
    expect(
      getIndexableAnswerSummaries(mixedRegistry).map((item) => item.slug),
    ).toEqual(["first", "second"]);
    expect(getAllAnswerSlugs(mixedRegistry)).toContain("hidden");

    const batch1Slugs = [
      "how-do-i-find-a-tabletop-rpg-group-to-play-with",
      "which-dice-do-i-roll-in-dnd-and-when",
      "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
    ];
    const indexableSlugs = new Set(
      getIndexableAnswerSummaries().map((item) => item.slug),
    );
    const allSlugs = new Set(getAllAnswerSlugs());
    for (const slug of batch1Slugs) {
      expect(allSlugs.has(slug)).toBe(true);
      expect(indexableSlugs.has(slug)).toBe(false);
    }
  });
});
