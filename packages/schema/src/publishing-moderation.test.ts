import { describe, expect, it } from "vitest";
import {
  CopyrightReportSchema,
  PublishedNoticeSchema,
  SuspensionMarkerSchema,
} from "./publishing-moderation";

describe("publishing moderation contracts", () => {
  const timestamp = "2026-12-20T00:00:00.000Z";

  it("defaults fan content and rejects unknown notice fields", () => {
    const notice = { schemaVersion: 1, publishId: " p ", updatedAt: timestamp };
    expect(PublishedNoticeSchema.parse(notice)).toEqual({
      ...notice,
      publishId: "p",
      fanContent: false,
    });
    expect(
      PublishedNoticeSchema.safeParse({ ...notice, writeToken: "secret" })
        .success,
    ).toBe(false);
  });

  it("accepts reports and rejects invalid vault states", () => {
    const report = {
      schemaVersion: 1,
      reportId: "r",
      vaultUrl: "/guest/p",
      reporterContact: "a@b",
      receivedAt: timestamp,
      vaultState: "published-unlisted",
    };
    expect(CopyrightReportSchema.parse(report)).toEqual(report);
    expect(
      CopyrightReportSchema.safeParse({ ...report, vaultState: "private" })
        .success,
    ).toBe(false);
  });

  it("accepts delisting and rejects unsupported suspension modes", () => {
    const marker = {
      schemaVersion: 1,
      publishId: "p",
      mode: "delist",
      createdAt: timestamp,
    };
    expect(SuspensionMarkerSchema.parse(marker)).toEqual(marker);
    expect(
      SuspensionMarkerSchema.safeParse({ ...marker, mode: "delete" }).success,
    ).toBe(false);
  });
});
