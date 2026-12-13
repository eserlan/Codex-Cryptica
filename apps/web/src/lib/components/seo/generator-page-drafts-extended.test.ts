// @vitest-environment node
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { extendedSlugDrafts } from "./generator-page-drafts-extended";
import originalDraftHashes from "./test-fixtures/generator-draft-hashes.json";

describe("extended generator draft compatibility", () => {
  it("preserves the catalogue's complete slug list and iteration order", () => {
    expect(Object.keys(extendedSlugDrafts)).toEqual(
      Object.keys(originalDraftHashes),
    );
  });

  it.each(Object.entries(originalDraftHashes))(
    "preserves every field and the rendered text for %s",
    (slug, expectedHash) => {
      const draft = extendedSlugDrafts[slug as keyof typeof extendedSlugDrafts];
      expect(draft).toBeDefined();
      expect(
        createHash("sha256").update(JSON.stringify(draft)).digest("hex"),
      ).toBe(expectedHash);
    },
  );

  it("does not supply a draft for slugs owned by the main catalogue", () => {
    expect(extendedSlugDrafts.npc).toBeUndefined();
    expect(extendedSlugDrafts.world).toBeUndefined();
  });
});
