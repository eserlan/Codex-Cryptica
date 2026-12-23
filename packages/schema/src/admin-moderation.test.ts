import { describe, expect, it } from "vitest";
import {
  ADMIN_AUDIT_ACTIONS,
  AdminAuditEntrySchema,
  AdminAuditWriteEntrySchema,
  AdminShareDeleteResponseSchema,
  AdminShareListItemSchema,
  AdminShareModerateResponseSchema,
  AdminShareModerationPatchSchema,
  AdminSharesQuerySchema,
  AdminSharesResponseSchema,
  AdminShareStatusSchema,
  AdminShareVisibilityFilterSchema,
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

  it("accepts runtime config change values up to 2,000 chars and rejects longer ones", () => {
    const maxListChange = Array.from({ length: 40 }, (_, i) => {
      const tag = `${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`;
      return `${"A".repeat(38)}${tag}`;
    }).join(", ");
    expect(maxListChange).toHaveLength(1678);

    expect(
      AdminAuditEntrySchema.safeParse({
        ...entry,
        action: "config.variable",
        target: { kind: "config", id: "staging/extraAvoidedNames" },
        change: { from: "none", to: maxListChange },
      }).success,
    ).toBe(true);

    expect(
      AdminAuditEntrySchema.safeParse({
        ...entry,
        action: "config.variable",
        target: { kind: "config", id: "staging/extraAvoidedNames" },
        change: { from: "a".repeat(2000), to: "b".repeat(2000) },
      }).success,
    ).toBe(true);

    expect(
      AdminAuditEntrySchema.safeParse({
        ...entry,
        action: "config.variable",
        target: { kind: "config", id: "staging/extraAvoidedNames" },
        change: { from: "none", to: "a".repeat(2001) },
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

describe("Admin share moderation schemas", () => {
  it("accepts share.revoke audit entries with up to 256-char share target ids", () => {
    expect(ADMIN_AUDIT_ACTIONS).toContain("share.revoke");
    const longShareId = `npc-${"a".repeat(245)}-123456`;
    expect(
      AdminAuditWriteEntrySchema.safeParse({
        schemaVersion: 1,
        id: "audit-share-1",
        at: "2026-12-15T10:00:00.000Z",
        action: "share.revoke",
        target: { kind: "share", id: longShareId },
      }).success,
    ).toBe(true);
    expect(
      AdminAuditWriteEntrySchema.safeParse({
        schemaVersion: 1,
        id: "audit-share-2",
        at: "2026-12-15T10:00:00.000Z",
        action: "share.revoke",
        target: { kind: "share", id: "a".repeat(257) },
      }).success,
    ).toBe(false);
  });

  it("applies defaults and validates AdminSharesQuerySchema strictly", () => {
    expect(AdminSharesQuerySchema.parse({})).toEqual({
      status: "all",
      visibility: "all",
      limit: 50,
    });
    expect(
      AdminSharesQuerySchema.parse({
        status: "active",
        visibility: "approved",
        generatorId: "npc",
        theme: "Classic Fantasy",
        q: "Mara",
        cursor: "2026-12-15T10:00:00.000Z|npc-mara-123456",
        limit: "25",
      }),
    ).toEqual({
      status: "active",
      visibility: "approved",
      generatorId: "npc",
      theme: "Classic Fantasy",
      q: "Mara",
      cursor: "2026-12-15T10:00:00.000Z|npc-mara-123456",
      limit: 25,
    });
    expect(AdminShareStatusSchema.safeParse("deleted").success).toBe(false);
    expect(AdminShareVisibilityFilterSchema.safeParse("private").success).toBe(
      false,
    );
    expect(AdminSharesQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(AdminSharesQuerySchema.safeParse({ limit: 101 }).success).toBe(
      false,
    );
    expect(AdminSharesQuerySchema.safeParse({ limit: "abc" }).success).toBe(
      false,
    );
    expect(AdminSharesQuerySchema.safeParse({ extra: true }).success).toBe(
      false,
    );
  });

  it("rejects content or managementTokenHash on AdminShareListItemSchema and validates response schemas", () => {
    const validItem = {
      shareId: "npc-mara-venn-abc123",
      generatorId: "npc",
      title: "Mara Venn",
      theme: "fantasy",
      createdAt: "2026-12-15T10:00:00.000Z",
      revokedAt: null,
      viewCount: 3,
      lastViewedAt: "2026-12-15T11:00:00.000Z",
      status: "active" as const,
      isPublic: true,
      moderationStatus: "approved" as const,
      featured: false,
      moderatedAt: null,
    };
    expect(AdminShareListItemSchema.safeParse(validItem).success).toBe(true);
    expect(
      AdminShareListItemSchema.safeParse({
        ...validItem,
        content: "# Secret",
      }).success,
    ).toBe(false);
    expect(
      AdminShareListItemSchema.safeParse({
        ...validItem,
        managementTokenHash: "hash",
      }).success,
    ).toBe(false);
    expect(
      AdminSharesResponseSchema.safeParse({
        items: [validItem],
        cursor: null,
      }).success,
    ).toBe(true);
    expect(
      AdminShareDeleteResponseSchema.safeParse({
        revoked: true,
        alreadyRevoked: false,
        revokedAt: "2026-12-15T12:00:00.000Z",
        source: "d1",
      }).success,
    ).toBe(true);
    expect(
      AdminShareDeleteResponseSchema.safeParse({
        revoked: true,
        source: "r2",
        auditFailed: true,
      }).success,
    ).toBe(true);
    expect(
      AdminShareDeleteResponseSchema.safeParse({
        revoked: false,
        source: "d1",
      }).success,
    ).toBe(false);
  });

  it("validates share moderation audit actions, patch body, and response", () => {
    for (const action of [
      "share.approve",
      "share.hide",
      "share.feature",
      "share.unfeature",
    ] as const) {
      expect(ADMIN_AUDIT_ACTIONS).toContain(action);
      expect(
        AdminAuditWriteEntrySchema.safeParse({
          schemaVersion: 1,
          id: `audit-${action}`,
          at: "2026-12-16T10:00:00.000Z",
          action,
          target: { kind: "share", id: "npc-mara-venn-abc123" },
        }).success,
      ).toBe(true);
    }

    expect(
      AdminShareModerationPatchSchema.parse({ moderationStatus: "hidden" }),
    ).toEqual({ moderationStatus: "hidden" });
    expect(
      AdminShareModerationPatchSchema.parse({
        moderationStatus: "approved",
        featured: true,
      }),
    ).toEqual({ moderationStatus: "approved", featured: true });
    expect(AdminShareModerationPatchSchema.safeParse({}).success).toBe(false);
    expect(
      AdminShareModerationPatchSchema.safeParse({ moderationStatus: "pending" })
        .success,
    ).toBe(false);
    expect(
      AdminShareModerationPatchSchema.safeParse({
        moderationStatus: "approved",
        isPublic: true,
      }).success,
    ).toBe(false);

    expect(
      AdminShareModerateResponseSchema.parse({
        shareId: "npc-mara-venn-abc123",
        isPublic: true,
        moderationStatus: "approved",
        featured: true,
        moderatedAt: "2026-12-16T10:00:00.000Z",
      }),
    ).toMatchObject({ featured: true, moderationStatus: "approved" });
  });
});
