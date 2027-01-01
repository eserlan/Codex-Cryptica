/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import { IncompleteMaterialisationRollbackError } from "#lib/services/adventure/adventure-graph-materialiser-types.js";
import {
  formatOneShotSaveError,
  resolveOneShotReviewData,
} from "./campaign-generator-helpers";

describe("formatOneShotSaveError", () => {
  const secret = "Baron Hollow";

  it.each([
    [`Active vault changed while saving ${secret}`, /^World changed/],
    [`World changed: ${secret}`, /^World changed/],
    [`AbortError: ${secret}`, /cancelled before completion/],
    [`Could not write ${secret}`, /Your draft is preserved/],
  ])("masks names behind the spoiler shield: %s", (message, expected) => {
    const shielded = formatOneShotSaveError(new Error(message), true);
    expect(shielded).toMatch(expected);
    expect(shielded).not.toContain(secret);
    expect(formatOneShotSaveError(new Error(message), false)).toBe(message);
  });

  it("formats values that are not errors", () => {
    expect(formatOneShotSaveError("disk full")).toBe("disk full");
  });

  it.each([true, false])(
    "reports rollback counts without names (shielded: %s)",
    (shielded) => {
      const message = formatOneShotSaveError(
        new IncompleteMaterialisationRollbackError({
          message: secret,
          expectedVaultId: "vault-1",
          remainingCreatedIds: ["a"],
          unrevertedLabelEntityIds: ["b", "c"],
        }),
        shielded,
      );
      expect(message).toContain("1 created entry and 2 reused-entry label");
      expect(message).not.toContain(secret);
    },
  );
});

describe("resolveOneShotReviewData", () => {
  const entities = {
    a: { id: "a", title: "Keep", type: "note" },
    b: { id: "b", title: "Leftover", type: "note" },
  } as never;

  it("leaves out entries a failed save could not remove", () => {
    const data = resolveOneShotReviewData(true, true, entities, ["b"]);
    expect(data.existingSummaries.map((e) => e.id)).toEqual(["a"]);
    expect(data.parentCandidates.map((e) => e.id)).toEqual(["a"]);
  });

  it("returns nothing for another vault", () => {
    expect(
      resolveOneShotReviewData(true, false, entities).existingSummaries,
    ).toEqual([]);
  });
});
