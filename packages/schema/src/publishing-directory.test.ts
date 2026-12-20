import { describe, expect, it } from "vitest";
import {
  DirectoryPageSchema,
  DirectoryQuerySchema,
  DirectoryResultSchema,
  ListingDraftSchema,
  PublicListingSchema,
} from "./publishing-directory";

describe("listing metadata shared by directory contracts", () => {
  const text = {
    publishId: " p ",
    title: " Vault ",
    description: " Description ",
    labels: [" fantasy "],
    coverImageAlt: " Cover ",
    ownerDisplayName: " Owner ",
  };
  const timestamp = "2026-12-20T00:00:00.000Z";
  const listing = {
    ...text,
    schemaVersion: 1,
    guestUrl: "/guest/p",
    visibleEntityCount: 0,
    snapshotPublishedAt: timestamp,
    listingCreatedAt: timestamp,
    listingUpdatedAt: timestamp,
  };
  const result = {
    ...text,
    guestUrl: "/guest/p",
    visibleEntityCount: 0,
    listingUpdatedAt: timestamp,
  };

  it("normalises the same fields in drafts, listings and search results", () => {
    for (const value of [
      ListingDraftSchema.parse({ ...text, rightsAcknowledged: true }),
      PublicListingSchema.parse(listing),
      DirectoryResultSchema.parse(result),
    ]) {
      expect(value).toMatchObject({
        publishId: "p",
        title: "Vault",
        description: "Description",
        labels: ["fantasy"],
        coverImageAlt: "Cover",
        ownerDisplayName: "Owner",
      });
    }
    expect(DirectoryQuerySchema.parse({})).toEqual({ limit: 24 });
    expect(
      DirectoryPageSchema.parse({ results: [result] }).results,
    ).toHaveLength(1);
  });

  it("preserves distinct label rules and rejects editor routes and private fields", () => {
    expect(
      ListingDraftSchema.safeParse({
        ...text,
        labels: ["tags"],
        rightsAcknowledged: true,
      }).success,
    ).toBe(true);
    expect(
      PublicListingSchema.safeParse({ ...listing, labels: ["tags"] }).success,
    ).toBe(false);
    expect(
      DirectoryResultSchema.safeParse({ ...result, guestUrl: "/editor/p" })
        .success,
    ).toBe(false);
    expect(
      DirectoryResultSchema.safeParse({ ...result, writeToken: "secret" })
        .success,
    ).toBe(false);
    expect(DirectoryQuerySchema.safeParse({ limit: 49 }).success).toBe(false);
    expect(
      DirectoryPageSchema.safeParse({ results: [], nextCursor: " " }).success,
    ).toBe(false);
  });
});
