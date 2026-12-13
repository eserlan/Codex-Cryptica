import { describe, expect, it } from "vitest";
import { symmetrizeAnswers, symmetrizeRelatedMap } from "./relations";
import { AnswerConfigSchema } from "./schema";

describe("answer relations symmetry", () => {
  it("appends sorted inbound slugs while preserving authored order", () => {
    const map = symmetrizeRelatedMap({
      zeta: ["alpha"],
      beta: ["alpha", "gamma"],
      alpha: ["zeta"],
      gamma: [],
    });

    expect(map.alpha).toEqual(["zeta", "beta"]);
    expect(map.beta).toEqual(["alpha", "gamma"]);
    expect(map.zeta).toEqual(["alpha"]);
    expect(map.gamma).toEqual(["beta"]);
  });

  it("preserves invalid and self-referential slugs on the source without propagating them", () => {
    const map = symmetrizeRelatedMap({
      alpha: ["alpha", "does-not-exist", "beta"],
      beta: [],
    });

    expect(map.alpha).toEqual(["alpha", "does-not-exist", "beta"]);
    expect(map.beta).toEqual(["alpha"]);
    expect(map).not.toHaveProperty("does-not-exist");
  });

  it("symmetrizes AnswerConfig records without mutating input objects", () => {
    const alpha = AnswerConfigSchema.parse({
      slug: "alpha",
      question: "What is alpha?",
      kind: "definition",
      shortAnswer: "Alpha direct answer.",
      sections: [{ kind: "prose", paragraphs: ["Body"] }],
      relatedAnswers: ["beta"],
      category: "worldbuilding",
      publishedAt: "2026-10-01",
      seo: { title: "Alpha", description: "Alpha desc" },
    });
    const beta = AnswerConfigSchema.parse({
      slug: "beta",
      question: "What is beta?",
      kind: "definition",
      shortAnswer: "Beta direct answer.",
      sections: [{ kind: "prose", paragraphs: ["Body"] }],
      relatedAnswers: [],
      category: "worldbuilding",
      publishedAt: "2026-10-01",
      seo: { title: "Beta", description: "Beta desc" },
    });

    const symmetrized = symmetrizeAnswers({ alpha, beta });

    expect(symmetrized.beta.relatedAnswers).toEqual(["alpha"]);
    expect(beta.relatedAnswers).toEqual([]);
  });
});
