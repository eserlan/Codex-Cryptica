import { expect } from "vitest";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import { extendedSlugDrafts } from "../generator-page-drafts-extended";
import type { ValidSlug } from "../generator-slugs";

export function expectDraftCatalogue(
  drafts: Partial<Record<ValidSlug, GeneratorOutput>>,
  slugs: ValidSlug[],
) {
  expect(Object.keys(drafts)).toEqual(slugs);
  for (const slug of slugs) {
    expect(drafts[slug]).toBeDefined();
    expect(extendedSlugDrafts[slug]).toBe(drafts[slug]);
  }
}
