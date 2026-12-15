import { describe, expect, it } from "vitest";
import {
  ADMIN_AUDIT_ACTIONS,
  AdminAuditEntrySchema,
  AdminAuditWriteEntrySchema,
  ReportStatusSchema,
} from "./admin-moderation";

const entry = {
  schemaVersion: 1,
  id: "a1",
  at: "2026-12-07T10:00:00.000Z",
  action: "published.delist",
  target: { kind: "published", id: "pub-1", title: "Ashfall" },
  reason: "Copyright concern",
};

describe("AdminAuditEntrySchema", () => {
  it("accepts every known action including artwork.identity, artwork.prompt, and artwork.alias", () => {
    expect(ADMIN_AUDIT_ACTIONS).toContain("artwork.identity");
    expect(ADMIN_AUDIT_ACTIONS).toContain("artwork.prompt");
    expect(ADMIN_AUDIT_ACTIONS).toContain("artwork.alias");
    for (const action of ADMIN_AUDIT_ACTIONS) {
      expect(
        AdminAuditEntrySchema.safeParse({ ...entry, action }).success,
      ).toBe(true);
    }
  });

  it("accepts an entry without a title or reason", () => {
    const { reason: _reason, ...rest } = entry;
    const parsed = AdminAuditEntrySchema.safeParse({
      ...rest,
      target: { kind: "backup", id: "b-1" },
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects an unknown action", () => {
    expect(
      AdminAuditEntrySchema.safeParse({ ...entry, action: "published.edit" })
        .success,
    ).toBe(false);
  });

  it("rejects extra fields, so a secret cannot ride along", () => {
    expect(
      AdminAuditEntrySchema.safeParse({ ...entry, ownerCode: "SECRET" })
        .success,
    ).toBe(false);
    expect(
      AdminAuditEntrySchema.safeParse({
        ...entry,
        target: { ...entry.target, writeToken: "SECRET" },
      }).success,
    ).toBe(false);
  });

  it("accepts optional key and sha256 on artwork upload entries and rejects malformed ones", () => {
    const validUpload = {
      ...entry,
      action: "artwork.upload",
      target: { kind: "artwork", id: "npc-fantasy-smith-01-display" },
      key: "adventure-artwork/npc-fantasy-smith-01-display-abcdef123456.webp",
      sha256: "a".repeat(64),
    };
    expect(AdminAuditEntrySchema.safeParse(validUpload).success).toBe(true);
    expect(
      AdminAuditEntrySchema.safeParse({
        ...validUpload,
        sha256: "not-hex",
      }).success,
    ).toBe(false);
    expect(
      AdminAuditEntrySchema.safeParse({
        ...validUpload,
        key: "x".repeat(257),
      }).success,
    ).toBe(false);
  });

  it("reads legacy free-text reasons while write validation rejects them", () => {
    expect(
      AdminAuditEntrySchema.safeParse({ ...entry, reason: "Report r-1" })
        .success,
    ).toBe(true);
    expect(
      AdminAuditWriteEntrySchema.safeParse({
        ...entry,
        reason: "OWNER-KEY-SECRET",
      }).success,
    ).toBe(false);
  });
});

describe("ReportStatusSchema", () => {
  const status = {
    schemaVersion: 1,
    reportId: "r-1",
    status: "resolved",
    updatedAt: "2026-12-07T10:00:00.000Z",
  };

  it("accepts open and resolved", () => {
    expect(ReportStatusSchema.safeParse(status).success).toBe(true);
    expect(
      ReportStatusSchema.safeParse({ ...status, status: "open" }).success,
    ).toBe(true);
  });

  it("rejects any other status", () => {
    expect(
      ReportStatusSchema.safeParse({ ...status, status: "deleted" }).success,
    ).toBe(false);
  });
});
