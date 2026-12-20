import { describe, expect, it } from "vitest";
import {
  CommunityTemplateListingSchema,
  PublicTemplatePackageSchema,
  TemplateDirectoryPageSchema,
  TemplateDirectoryQuerySchema,
  TemplateDirectoryResultSchema,
} from "./publishing-templates";

describe("community template contracts", () => {
  const field = {
    id: "hp",
    key: "health",
    label: "HP",
    type: "counter",
    min: 0,
    max: 10,
  };
  const metadata = { description: " Description ", system: " Game " };
  const template = { name: "Sheet", ...metadata, fields: [field] };
  const timestamp = "2026-12-20T00:00:00.000Z";
  const listing = {
    schemaVersion: 1,
    listingId: "l",
    title: "Sheet",
    ...metadata,
    packageVersion: 1,
    listingCreatedAt: timestamp,
    listingUpdatedAt: timestamp,
  };

  it("shares metadata defaults and classification validation", () => {
    expect(
      PublicTemplatePackageSchema.parse({ schemaVersion: 1, template })
        .template,
    ).toMatchObject({ description: "Description", system: "Game", labels: [] });
    expect(CommunityTemplateListingSchema.parse(listing)).toMatchObject({
      description: "Description",
      system: "Game",
      labels: [],
    });
    for (const result of [
      PublicTemplatePackageSchema.safeParse({
        schemaVersion: 1,
        template: { ...template, system: undefined },
      }),
      CommunityTemplateListingSchema.safeParse({
        ...listing,
        system: undefined,
      }),
    ]) {
      expect(result.success).toBe(false);
      if (!result.success)
        expect(result.error.issues[0].message).toBe(
          "A system or entity category is required",
        );
    }
  });

  it("keeps field error paths, duplicate-key ordering and self-ID semantics", () => {
    expect(
      PublicTemplatePackageSchema.safeParse({
        schemaVersion: 1,
        template: { ...template, fields: [{ ...field, key: "hp" }] },
      }).success,
    ).toBe(true);
    const result = PublicTemplatePackageSchema.safeParse({
      schemaVersion: 1,
      template: {
        ...template,
        fields: [field, { ...field, id: "other", min: 11 }],
      },
    });
    expect(result.success).toBe(false);
    if (!result.success)
      expect(result.error.issues.map((issue) => issue.path)).toEqual([
        ["template", "fields", 1],
        ["template", "fields", 1, "key"],
      ]);
    const shadow = PublicTemplatePackageSchema.safeParse({
      schemaVersion: 1,
      template: {
        ...template,
        fields: [field, { ...field, id: "other", key: "hp" }],
      },
    });
    expect(shadow.success).toBe(false);
    if (!shadow.success)
      expect(shadow.error.issues[0].message).toBe(
        "Field key must not reuse another field's stable ID",
      );
  });

  it("validates previews independently of full packages and bounds directory queries", () => {
    const result = { ...listing, fieldPreview: [field] };
    expect(TemplateDirectoryResultSchema.parse(result).fieldPreview).toEqual([
      field,
    ]);
    expect(
      TemplateDirectoryPageSchema.parse({ results: [result] }).results,
    ).toHaveLength(1);
    expect(TemplateDirectoryQuerySchema.parse({})).toEqual({ limit: 24 });
    expect(TemplateDirectoryQuerySchema.safeParse({ limit: 0 }).success).toBe(
      false,
    );
    expect(
      TemplateDirectoryResultSchema.safeParse({
        ...result,
        fieldPreview: [{ ...field, type: "invalid" }],
      }).success,
    ).toBe(false);
  });
});
