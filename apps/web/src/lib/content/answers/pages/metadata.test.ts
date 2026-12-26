import { describe, expect, it } from "vitest";
import { answers } from "./index";
import { answerSummaries } from "./metadata";
import { answerRelatedSlugs } from "./related";
import type { AnswerConfigInput, AnswerSummary } from "../schema";

const metadataModules = import.meta.glob<{
  default: {
    summary: AnswerSummary;
    discovery?: AnswerConfigInput["discovery"];
    relatedAnswers?: string[];
  };
}>(["./metadata/*.ts", "!./metadata/*.test.ts", "!./metadata/*.spec.ts"], {
  eager: true,
});
const articleModules = import.meta.glob<Record<string, AnswerConfigInput>>(
  [
    "./*.ts",
    "!./index.ts",
    "!./metadata.ts",
    "!./related.ts",
    "!./*.test.ts",
    "!./*.spec.ts",
  ],
  { eager: true },
);

describe("shared answer metadata", () => {
  it("registers every summary exactly once in ASCII slug order", () => {
    const summaries = Object.values(metadataModules).map(
      (mod) => mod.default.summary,
    );
    const slugs = summaries
      .map((summary) => summary.slug)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    expect(slugs.length).toBeGreaterThan(0);
    expect(Object.keys(answerSummaries)).toEqual(slugs);
    expect(Object.keys(answerRelatedSlugs)).toEqual(slugs);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  describe.each(Object.entries(metadataModules))(
    "%s",
    (file, { default: { summary, discovery, relatedAnswers } }) => {
      it("provides the full answer's listing, discovery, and authored relatedAnswers fields", () => {
        const answer = answers[summary.slug];
        expect(file).toBe(`./metadata/${summary.slug}.ts`);
        expect(answerSummaries[summary.slug]).toBe(summary);
        expect(summary).toEqual({
          slug: answer.slug,
          question: answer.question,
          kind: answer.kind,
          shortAnswer: answer.shortAnswer,
          category: answer.category,
          publishedAt: answer.publishedAt,
          labels: answer.labels,
          ...(answer.noindex ? { noindex: true } : {}),
          ...(answer.discovery ? { discovery: answer.discovery } : {}),
          seo: {
            description: answer.seo.description,
            ...(answer.seo.canonical
              ? { canonical: answer.seo.canonical }
              : {}),
          },
        });
        const [article] = Object.values(articleModules[`./${summary.slug}.ts`]);
        expect(article.discovery).toBe(discovery);
        expect(relatedAnswers ?? []).toEqual(article.relatedAnswers ?? []);
        expect(answerRelatedSlugs[summary.slug]).toEqual(answer.relatedAnswers);
        if (article.labels) expect(article.labels).toBe(summary.labels);
      });

      it("excludes article bodies and full-page SEO fields", () => {
        expect(summary).not.toHaveProperty("sections");
        expect(summary).not.toHaveProperty("codexConnection");
        expect(summary).not.toHaveProperty("relatedAnswers");
        expect(summary.seo).not.toHaveProperty("title");
        expect(summary.seo).not.toHaveProperty("image");
        expect(summary.seo).not.toHaveProperty("imageAlt");
      });
    },
  );
});
