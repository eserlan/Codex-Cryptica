import { describe, expect, it } from "vitest";
import { answers } from "./index";
import { answerSummaries } from "./metadata";
import type { AnswerConfigInput, AnswerSummary } from "../schema";

const metadataModules = import.meta.glob<{
  default: {
    summary: AnswerSummary;
    discovery?: AnswerConfigInput["discovery"];
  };
}>("./metadata/*.ts", { eager: true });
const categoryModules = import.meta.glob<{ default: AnswerSummary[] }>(
  "./metadata/categories/*.ts",
  { eager: true },
);
const articleModules = import.meta.glob<Record<string, AnswerConfigInput>>(
  ["./*.ts", "!./index.ts", "!./metadata.ts", "!./*.test.ts"],
  { eager: true },
);

describe("shared answer metadata", () => {
  it("registers every summary exactly once in the existing slug order", () => {
    const summaries = Object.values(metadataModules).map(
      (mod) => mod.default.summary,
    );
    const slugs = summaries.map((summary) => summary.slug).sort();
    expect(slugs.length).toBeGreaterThan(0);
    expect(Object.keys(answerSummaries)).toEqual(slugs);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  describe.each(Object.entries(metadataModules))(
    "%s",
    (file, { default: { summary, discovery } }) => {
      it("provides the full answer's listing and discovery fields", () => {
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

  it("has one catalogue for every published category", () => {
    const categories = Object.keys(categoryModules)
      .map((file) => file.split("/").pop()!.replace(/\.ts$/, ""))
      .sort();
    expect(categories).toEqual(
      [
        ...new Set(Object.values(answerSummaries).map((s) => s.category)),
      ].sort(),
    );
  });

  describe.each(Object.entries(categoryModules))(
    "%s",
    (file, { default: summaries }) => {
      const category = file.split("/").pop()!.replace(/\.ts$/, "");

      it("contains every summary in its category in slug order", () => {
        expect(summaries.length).toBeGreaterThan(0);
        expect(summaries).toEqual(
          Object.values(answerSummaries).filter(
            (summary) => summary.category === category,
          ),
        );
      });

      it("does not duplicate entries or include another category", () => {
        expect(new Set(summaries.map((summary) => summary.slug)).size).toBe(
          summaries.length,
        );
        for (const summary of summaries) {
          expect(summary.category).toBe(category);
          expect(summary).toBe(answerSummaries[summary.slug]);
        }
      });
    },
  );
});
