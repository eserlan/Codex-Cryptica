import { describe, expect, it } from "vitest";
import {
  extractValidatedAnswerMetadata,
  extractValidatedAnswerPages,
  isDiscoverableAnswerFile,
  isDiscoverableMetadataFile,
} from "./discover-shared";
import type { AnswerConfigInput, AnswerSummary } from "./schema";

function makeInput(slug: string): AnswerConfigInput {
  return {
    slug,
    question: `Question for ${slug}?`,
    kind: "definition",
    shortAnswer: "Direct answer.",
    sections: [{ kind: "prose", paragraphs: ["Body text."] }],
    category: "worldbuilding",
    publishedAt: "2026-10-01",
    seo: { title: `Title ${slug}`, description: `Desc ${slug}` },
  };
}

function makeSummary(slug: string): AnswerSummary {
  return {
    slug,
    question: `Question for ${slug}?`,
    kind: "definition",
    shortAnswer: "Direct answer.",
    category: "worldbuilding",
    publishedAt: "2026-10-01",
    labels: [],
    seo: { description: `Desc ${slug}` },
  };
}

describe("discover-shared", () => {
  it("filters discoverable page and metadata filenames consistently", () => {
    expect(isDiscoverableAnswerFile("alpha.ts")).toBe(true);
    expect(isDiscoverableAnswerFile("index.ts")).toBe(false);
    expect(isDiscoverableAnswerFile("metadata.ts")).toBe(false);
    expect(isDiscoverableAnswerFile("related.ts")).toBe(false);
    expect(isDiscoverableAnswerFile("alpha.test.ts")).toBe(false);
    expect(isDiscoverableAnswerFile("alpha.spec.ts")).toBe(false);

    expect(isDiscoverableMetadataFile("alpha.ts")).toBe(true);
    expect(isDiscoverableMetadataFile("alpha.test.ts")).toBe(false);
    expect(isDiscoverableMetadataFile("alpha.spec.ts")).toBe(false);
  });

  it("validates and sorts pages in ASCII slug order", () => {
    const pages = extractValidatedAnswerPages([
      { fileName: "zeta.ts", module: { zeta: makeInput("zeta") } },
      { fileName: "alpha.ts", module: { alpha: makeInput("alpha") } },
    ]);

    expect(pages.map((p) => p.slug)).toEqual(["alpha", "zeta"]);
  });

  it("rejects mismatched page filenames, missing exports, and duplicate slugs", () => {
    expect(() =>
      extractValidatedAnswerPages([
        { fileName: "wrong.ts", module: { a: makeInput("right") } },
      ]),
    ).toThrow(/must match file name "wrong\.ts"/);

    expect(() =>
      extractValidatedAnswerPages([{ fileName: "empty.ts", module: {} }]),
    ).toThrow(/Expected exactly 1 exported AnswerConfigInput/);

    expect(() =>
      extractValidatedAnswerPages([
        { fileName: "alpha.ts", module: { a: makeInput("alpha") } },
        { fileName: "alpha.ts", module: { b: makeInput("alpha") } },
      ]),
    ).toThrow(/Duplicate slug "alpha"/);
  });

  it("validates metadata modules and builds summaries plus authoredRelated", () => {
    const result = extractValidatedAnswerMetadata([
      {
        fileName: "zeta.ts",
        module: {
          default: { summary: makeSummary("zeta"), relatedAnswers: ["alpha"] },
        },
      },
      {
        fileName: "alpha.ts",
        module: { default: { summary: makeSummary("alpha") } },
      },
    ]);

    expect(result.summaries.map((s) => s.slug)).toEqual(["alpha", "zeta"]);
    expect(result.authoredRelated).toEqual({
      alpha: [],
      zeta: ["alpha"],
    });
  });

  it("rejects invalid metadata modules and mismatched filenames", () => {
    expect(() =>
      extractValidatedAnswerMetadata([
        {
          fileName: "wrong.ts",
          module: { default: { summary: makeSummary("right") } },
        },
      ]),
    ).toThrow(/must match file name "wrong\.ts"/);

    expect(() =>
      extractValidatedAnswerMetadata([
        { fileName: "broken.ts", module: {} },
      ]),
    ).toThrow(/Expected default export with summary\.slug/);
  });
});
