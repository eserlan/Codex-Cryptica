// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { isHttpError } from "@sveltejs/kit";
import { ZodError } from "zod";
import { entries, load, prerender } from "./+page.server";
import * as loaderModule from "#lib/content/answers/loader.js";
import {
  getAllAnswerSlugs,
  getRelatedAnswerSummaries,
} from "#lib/content/answers/metadata-registry.js";
import { answers } from "#lib/content/answers/pages/index.js";

describe("answers/[slug] +page.server", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("enables prerender and lists every registered answer slug in entries()", async () => {
    expect(prerender).toBe(true);
    const expectedSlugs = getAllAnswerSlugs();
    const generated = await entries();
    expect(generated).toEqual(expectedSlugs.map((slug) => ({ slug })));
    expect(generated.length).toBeGreaterThan(0);
  });

  it("loads a validated, JSON-serialisable answer and lightweight related summaries", async () => {
    const slug = getAllAnswerSlugs()[0];
    const result = await load({ params: { slug } } as never);

    expect(result).toBeDefined();
    expect(result.answer).toEqual(answers[slug]);
    expect(result.related).toEqual(getRelatedAnswerSummaries(answers[slug]));
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);

    for (const item of result.related) {
      expect("sections" in item).toBe(false);
    }
  });

  it("loads noindex answers cleanly without dropping them", async () => {
    const noindexSlug = getAllAnswerSlugs().find(
      (slug) => answers[slug]?.noindex === true,
    );
    expect(noindexSlug).toBeDefined();

    const result = await load({ params: { slug: noindexSlug! } } as never);
    expect(result.answer.slug).toBe(noindexSlug);
    expect(result.answer.noindex).toBe(true);
  });

  it("throws SvelteKit 404 when the slug does not exist", async () => {
    let caught: unknown;
    try {
      await load({
        params: { slug: "this-answer-slug-does-not-exist" },
      } as never);
    } catch (err) {
      caught = err;
    }

    expect(isHttpError(caught, 404)).toBe(true);
    expect(caught).toMatchObject({
      status: 404,
      body: { message: "Answer not found" },
    });
  });

  it("returns undefined from loadAnswer and throws 404 when module export mismatches slug", async () => {
    const slug = "mismatched-slug";
    const result = await loaderModule.loadAnswer(slug, {
      [`./pages/${slug}.ts`]: async () => ({
        otherAnswer: {
          ...answers[getAllAnswerSlugs()[0]],
          slug: "different-slug",
        },
      }),
    });
    expect(result).toBeUndefined();

    vi.spyOn(loaderModule, "loadAnswer").mockResolvedValueOnce(undefined);
    let caught: unknown;
    try {
      await load({ params: { slug } } as never);
    } catch (err) {
      caught = err;
    }

    expect(isHttpError(caught, 404)).toBe(true);
    expect(caught).toMatchObject({
      status: 404,
      body: { message: "Answer not found" },
    });
  });

  it("propagates ZodError loudly when an answer module violates AnswerConfigSchema", async () => {
    const slug = "invalid-answer-schema";
    await expect(
      loaderModule.loadAnswer(slug, {
        [`./pages/${slug}.ts`]: async () => ({
          broken: {
            slug,
            question: "Broken?",
            kind: "definition",
            // Missing shortAnswer and invalid publishedAt
            publishedAt: "not-a-date",
          } as never,
        }),
      }),
    ).rejects.toThrow(ZodError);

    vi.spyOn(loaderModule, "loadAnswer").mockRejectedValueOnce(
      new ZodError([]),
    );
    await expect(load({ params: { slug } } as never)).rejects.toThrow(ZodError);
  });
});
