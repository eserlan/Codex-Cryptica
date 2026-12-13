import { describe, expect, it } from "vitest";
import {
  ADMIN_AUDIT_PAGE_SIZE,
  appendAuditEntry,
  auditKey,
  listAuditEntries,
} from "../admin-audit";
import { Bucket } from "./r2-memory-bucket";

function makeEnv() {
  return { BUCKET: new Bucket(), CLOUD_BACKUP_ADMIN_TOKEN: "admin-secret" };
}

function clockFrom(start: number) {
  let tick = 0;
  return () => new Date(start + tick++ * 1000);
}

describe("admin audit log", () => {
  it("appends entries and lists them newest first", async () => {
    const env = makeEnv();
    const now = clockFrom(Date.parse("2026-12-07T10:00:00.000Z"));
    let n = 0;
    const deps = { now, uuid: () => `id-${n++}` };
    await appendAuditEntry(
      env,
      { action: "backup.delete", target: { kind: "backup", id: "b1" } },
      deps,
    );
    await appendAuditEntry(
      env,
      {
        action: "published.delist",
        target: { kind: "published", id: "p1", title: "Ashfall" },
        reason: "Copyright concern",
      },
      deps,
    );

    const page = await listAuditEntries(env, undefined);
    expect(page.entries.map((entry) => entry.action)).toEqual([
      "published.delist",
      "backup.delete",
    ]);
    expect(page.entries[0]).toMatchObject({
      schemaVersion: 1,
      id: "id-1",
      at: "2026-12-07T10:00:01.000Z",
      target: { kind: "published", id: "p1" },
      reason: "Copyright concern",
    });
    expect(page.cursor).toBeNull();
  });

  it("records an optional actor and still reads entries written without one", async () => {
    const env = makeEnv();
    let n = 0;
    const deps = {
      now: clockFrom(Date.parse("2026-12-07T10:00:00.000Z")),
      uuid: () => `id-${n++}`,
    };
    await appendAuditEntry(
      env,
      { action: "backup.delete", target: { kind: "backup", id: "b1" } },
      deps,
    );
    await appendAuditEntry(
      env,
      {
        action: "artwork.release-publish",
        target: { kind: "artwork", id: "release:1@staging" },
        actor: "Mira Voss",
      },
      deps,
    );
    const { entries } = await listAuditEntries(env, undefined);
    expect(entries[0]).toMatchObject({ actor: "Mira Voss" });
    expect(entries[1]).not.toHaveProperty("actor");
  });

  it("records optional R2 key and sha256 on artwork.upload audit entries", async () => {
    const env = makeEnv();
    const sha256 = "f".repeat(64);
    const key =
      "adventure-artwork/npc-fantasy-smith-01-display-ffffffffffff.webp";
    await appendAuditEntry(env, {
      action: "artwork.upload",
      target: { kind: "artwork", id: "npc-fantasy-smith-01-display" },
      actor: "Mira Voss",
      key,
      sha256,
    });
    const { entries } = await listAuditEntries(env, undefined);
    expect(entries[0]).toMatchObject({
      action: "artwork.upload",
      actor: "Mira Voss",
      key,
      sha256,
    });
  });

  it("refuses an actor that is too long and records nothing", async () => {
    const env = makeEnv();
    const ok = await appendAuditEntry(env, {
      action: "artwork.tags-edit",
      target: { kind: "artwork", id: "asset:x" },
      actor: "x".repeat(65),
    });
    expect(ok).toBe(false);
    expect(env.BUCKET.store.size).toBe(0);
  });

  it("pages with a cursor", async () => {
    const env = makeEnv();
    const now = clockFrom(Date.parse("2026-12-07T10:00:00.000Z"));
    for (let i = 0; i < ADMIN_AUDIT_PAGE_SIZE + 3; i++) {
      await appendAuditEntry(
        env,
        { action: "report.resolve", target: { kind: "report", id: `r${i}` } },
        { now },
      );
    }
    const first = await listAuditEntries(env, undefined);
    expect(first.entries).toHaveLength(ADMIN_AUDIT_PAGE_SIZE);
    expect(first.cursor).not.toBeNull();
    const second = await listAuditEntries(env, first.cursor!);
    expect(second.entries).toHaveLength(3);
    expect(second.entries.at(-1)?.target.id).toBe("r0");
  });

  it("skips malformed objects instead of failing the list", async () => {
    const env = makeEnv();
    await appendAuditEntry(env, {
      action: "backup.delete",
      target: { kind: "backup", id: "b1" },
    });
    await env.BUCKET.put(auditKey(new Date(0), "broken"), "{not json");
    await env.BUCKET.put(
      auditKey(new Date(1), "wrong-shape"),
      JSON.stringify({ action: "nope" }),
    );
    const page = await listAuditEntries(env, undefined);
    expect(page.entries).toHaveLength(1);
  });

  it("keeps legacy free-text audit entries and redacts their reasons", async () => {
    const env = makeEnv();
    await env.BUCKET.put(
      auditKey(new Date("2026-12-07T10:00:00.000Z"), "legacy"),
      JSON.stringify({
        schemaVersion: 1,
        id: "legacy",
        at: "2026-12-07T10:00:00.000Z",
        action: "report.resolve",
        target: { kind: "report", id: "r-1" },
        reason: "Report r-1",
      }),
    );

    const page = await listAuditEntries(env, undefined);
    expect(page.entries).toHaveLength(1);
    expect(page.entries[0]).toMatchObject({
      id: "legacy",
      action: "report.resolve",
      target: { kind: "report", id: "r-1" },
    });
    expect(page.entries[0]).not.toHaveProperty("reason");
  });

  it("omits arbitrary vault titles from audit records", async () => {
    const env = makeEnv();
    expect(
      await appendAuditEntry(env, {
        action: "backup.delete",
        target: { kind: "backup", id: "b1", title: "x".repeat(1000) },
      }),
    ).toBe(true);
    const [entry] = (await listAuditEntries(env, undefined)).entries;
    expect(entry.target).toEqual({ kind: "backup", id: "b1" });
    expect(entry.target.title).toBeUndefined();
  });

  it("reports failure instead of throwing when the entry is invalid or storage fails", async () => {
    const env = makeEnv();
    expect(
      await appendAuditEntry(env, {
        action: "backup.delete",
        target: { kind: "backup", id: "" },
      }),
    ).toBe(false);
    const broken = {
      BUCKET: {
        put: async () => {
          throw new Error("R2 down");
        },
      },
    };
    expect(
      await appendAuditEntry(broken, {
        action: "backup.delete",
        target: { kind: "backup", id: "b1" },
      }),
    ).toBe(false);
  });
});
