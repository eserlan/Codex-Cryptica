import { describe, expect, it } from "vitest";
import { CORS_ALLOW_HEADERS, CORS_ALLOW_METHODS } from "../cors";
import {
  ADMIN_REPORT_PAGE_SIZE,
  BACKFILL_BATCH_LIMIT,
  PUBLISHED_REPORT_LIMIT,
  REPORT_BACKFILL_MARKER,
} from "../admin-reports";
import { handleAdminRoutes } from "../admin-routes";
import type { CloudBackupEnv } from "../cloud-backup";
import { writeReportIndex } from "../report-index";
import { readSuspensionMarker } from "../suspension";
import { Bucket } from "./r2-memory-bucket";

const ADMIN_TOKEN = "admin-secret";
const WRITE_TOKEN = "OWNER-WRITE-TOKEN";

function makeEnv(token: string | null = ADMIN_TOKEN) {
  return {
    BUCKET: new Bucket(),
    CLOUD_BACKUP_ADMIN_TOKEN: token ?? undefined,
  } satisfies CloudBackupEnv;
}

async function call(
  env: CloudBackupEnv,
  method: string,
  path: string,
  options: { body?: unknown; auth?: string } = {},
) {
  const auth = options.auth ?? ADMIN_TOKEN;
  const url = new URL(`https://example.test${path}`);
  const headers: Record<string, string> = {};
  if (auth) headers.Authorization = `Bearer ${auth}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const response = await handleAdminRoutes(
    new Request(url, {
      method,
      headers,
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    env,
    url.pathname,
  );
  if (!response) throw new Error("route not handled");
  const text = await response.text();
  return {
    status: response.status,
    text,
    body: text ? JSON.parse(text) : null,
  };
}

async function seedPublished(bucket: Bucket, id: string, title = "Ashfall") {
  await bucket.put(
    `published/${id}/bundle.json`,
    JSON.stringify({
      publishId: id,
      vaultTitle: title,
      entities: [
        { id: "e1", title: "Mira", type: "character", content: "SECRET LORE" },
        { id: "e2", title: "Duskhold", type: "location" },
      ],
    }),
    {
      customMetadata: {
        vaultTitle: title,
        entityCount: "2",
        publishedAt: "2026-11-01T10:00:00.000Z",
        writeToken: WRITE_TOKEN,
      },
    },
  );
  await bucket.put(`published/${id}/assets/a.png`, "img");
  await bucket.put(
    `directory/listings/${id}.json`,
    JSON.stringify({
      schemaVersion: 1,
      publishId: id,
      guestUrl: `/guest/${id}`,
      title,
      description: "A burnt world.",
      labels: ["fantasy"],
      visibleEntityCount: 2,
      snapshotPublishedAt: "2026-11-01T10:00:00.000Z",
      listingCreatedAt: "2026-11-01T10:00:00.000Z",
      listingUpdatedAt: "2026-11-01T10:00:00.000Z",
    }),
  );
}

async function seedReport(
  bucket: Bucket,
  reportId: string,
  receivedAt: string,
  publishId?: string,
  { indexed = true }: { indexed?: boolean } = {},
) {
  await bucket.put(
    `moderation/reports/${reportId}.json`,
    JSON.stringify({
      schemaVersion: 1,
      reportId,
      vaultUrl: `https://codexcryptica.com/guest/${publishId ?? "x"}`,
      ...(publishId ? { publishId } : {}),
      reporterContact: "rights@example.test",
      receivedAt,
      vaultState: "listed",
    }),
    {
      customMetadata: {
        reportId,
        publishId: publishId ?? "unknown",
        receivedAt,
      },
    },
  );
  // As the public report route does; `indexed: false` stands for a report
  // stored before the index existed.
  if (indexed) {
    await writeReportIndex(
      { BUCKET: bucket },
      {
        reportId,
        publishId: publishId ?? null,
        receivedAt,
        status: "open",
      },
    );
  }
}

function auditEntries(env: { BUCKET: Bucket }) {
  return [...env.BUCKET.store.entries()]
    .filter(([key]) => key.startsWith("moderation/audit/"))
    .map(([, value]) => JSON.parse(String(value.body)));
}

describe("admin routes: access", () => {
  it("leaves the inventory and other paths to their own handlers", async () => {
    const env = makeEnv();
    for (const path of ["/api/admin/vaults/backups", "/api/published/p1"]) {
      const response = await handleAdminRoutes(
        new Request(`https://example.test${path}`),
        env,
        path,
      );
      expect(response).toBeNull();
    }
  });

  it("answers 404 for a missing or wrong token and changes nothing", async () => {
    const env = makeEnv();
    await seedPublished(env.BUCKET, "p1");
    for (const auth of ["", "wrong", WRITE_TOKEN]) {
      const detail = await call(env, "GET", "/api/admin/published/p1", {
        auth: auth || "none",
      });
      expect(detail.status).toBe(404);
      expect(detail.text).not.toContain("Ashfall");
      const deleted = await call(env, "DELETE", "/api/admin/published/p1", {
        auth: auth || "none",
      });
      expect(deleted.status).toBe(404);
    }
    expect(env.BUCKET.store.has("published/p1/bundle.json")).toBe(true);
    expect(auditEntries(env)).toEqual([]);
  });

  it("is closed when no admin token is configured", async () => {
    const env = makeEnv(null);
    await seedPublished(env.BUCKET, "p1");
    for (const path of [
      "/api/admin/published/p1",
      "/api/admin/reports",
      "/api/admin/audit",
    ]) {
      expect((await call(env, "GET", path, { auth: "anything" })).status).toBe(
        404,
      );
    }
  });

  it("gives an unknown path or a malformed id the same 404", async () => {
    const env = makeEnv();
    expect((await call(env, "GET", "/api/admin/nothing")).status).toBe(404);
    expect((await call(env, "GET", "/api/admin/toString")).status).toBe(404);
    expect((await call(env, "GET", "/api/admin/constructor")).status).toBe(404);
    expect((await call(env, "GET", "/api/admin/published/..")).status).toBe(
      404,
    );
  });

  it("refuses a wrong method", async () => {
    const env = makeEnv();
    expect((await call(env, "POST", "/api/admin/audit")).status).toBe(405);
  });

  it("enforces cors.ts allowlist, rejects disallowed origins with 403, and wraps unhandled errors with CORS-safe 500 JSON", async () => {
    const env = {
      ...makeEnv(),
      ALLOWED_ORIGINS: "https://staging.codexcryptica.com",
    };

    const allowed = await handleAdminRoutes(
      new Request("https://example.test/api/admin/audit", {
        headers: {
          Authorization: `Bearer ${ADMIN_TOKEN}`,
          Origin: "https://staging.codexcryptica.com",
        },
      }),
      env,
      "/api/admin/audit",
    );
    expect(allowed?.status).toBe(200);
    expect(allowed?.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://staging.codexcryptica.com",
    );
    expect(allowed?.headers.get("Access-Control-Allow-Headers")).toBe(
      CORS_ALLOW_HEADERS,
    );
    expect(allowed?.headers.get("Access-Control-Allow-Methods")).toBe(
      CORS_ALLOW_METHODS,
    );
    expect(allowed?.headers.get("Vary")).toBe("Origin");

    const disallowed = await handleAdminRoutes(
      new Request("https://example.test/api/admin/audit", {
        headers: {
          Authorization: `Bearer ${ADMIN_TOKEN}`,
          Origin: "https://evil.example",
        },
      }),
      env,
      "/api/admin/audit",
    );
    expect(disallowed?.status).toBe(403);
    expect(disallowed?.headers.has("Access-Control-Allow-Origin")).toBe(false);
    expect(disallowed?.headers.get("Vary")).toBe("Origin");

    const originless = await handleAdminRoutes(
      new Request("https://example.test/api/admin/audit", {
        headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      }),
      env,
      "/api/admin/audit",
    );
    expect(originless?.status).toBe(200);
    expect(originless?.headers.has("Access-Control-Allow-Origin")).toBe(false);

    const explodingEnv = {
      ...env,
      BUCKET: {
        list: async () => {
          throw new Error(`secret leak ${ADMIN_TOKEN}`);
        },
      },
    };
    const crashed = await handleAdminRoutes(
      new Request("https://example.test/api/admin/audit", {
        headers: {
          Authorization: `Bearer ${ADMIN_TOKEN}`,
          Origin: "https://staging.codexcryptica.com",
        },
      }),
      explodingEnv,
      "/api/admin/audit",
    );
    expect(crashed?.status).toBe(500);
    expect(crashed?.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://staging.codexcryptica.com",
    );
    expect(crashed?.headers.get("Vary")).toBe("Origin");
    const crashBody = await crashed?.text();
    expect(crashBody).not.toContain(ADMIN_TOKEN);
    expect(JSON.parse(crashBody!)).toEqual({
      error: { message: "Internal error", code: "ADMIN_INTERNAL_ERROR" },
    });
  });
});

describe("admin routes: published worlds", () => {
  it("shows a world's details without its content or write token", async () => {
    const env = makeEnv();
    await seedPublished(env.BUCKET, "p1");
    await seedReport(env.BUCKET, "r1", "2026-12-01T10:00:00.000Z", "p1");
    await seedReport(env.BUCKET, "r2", "2026-12-02T10:00:00.000Z", "other");

    const { status, body, text } = await call(
      env,
      "GET",
      "/api/admin/published/p1",
    );
    expect(status).toBe(200);
    expect(body).toMatchObject({
      id: "p1",
      title: "Ashfall",
      entityCount: 2,
      suspension: null,
      listing: { title: "Ashfall", description: "A burnt world." },
      entities: [
        { id: "e1", title: "Mira", type: "character" },
        { id: "e2", title: "Duskhold", type: "location" },
      ],
      reports: [{ reportId: "r1", status: "open" }],
      reportsMore: false,
    });
    expect(text).not.toContain(WRITE_TOKEN);
    expect(text).not.toContain("SECRET LORE");
    expect(text).not.toContain("rights@example.test");
  });

  it("caps a world's reports at the newest and says more exist", async () => {
    const env = makeEnv();
    await seedPublished(env.BUCKET, "p1");
    for (let i = 0; i <= PUBLISHED_REPORT_LIMIT; i++) {
      await seedReport(
        env.BUCKET,
        `r${String(i).padStart(3, "0")}`,
        new Date(
          Date.parse("2026-11-01T00:00:00.000Z") + i * 60_000,
        ).toISOString(),
        "p1",
      );
    }
    const { body } = await call(env, "GET", "/api/admin/published/p1");
    expect(body.reports).toHaveLength(PUBLISHED_REPORT_LIMIT);
    expect(body.reports[0].reportId).toBe(
      `r${String(PUBLISHED_REPORT_LIMIT).padStart(3, "0")}`,
    );
    expect(body.reportsMore).toBe(true);
  });

  it("answers 404 for a world that does not exist", async () => {
    const env = makeEnv();
    expect((await call(env, "GET", "/api/admin/published/gone")).status).toBe(
      404,
    );
    expect(
      (
        await call(env, "PUT", "/api/admin/published/gone/suspension", {
          body: { mode: "delist" },
        })
      ).status,
    ).toBe(404);
  });

  it("delists, disables and restores, recording each with its reason", async () => {
    const env = makeEnv();
    await seedPublished(env.BUCKET, "p1");

    const delisted = await call(
      env,
      "PUT",
      "/api/admin/published/p1/suspension",
      {
        body: { mode: "delist", reason: "Copyright concern" },
      },
    );
    expect(delisted.body).toEqual({ suspension: "delist" });
    expect(await readSuspensionMarker(env, "p1")).toMatchObject({
      mode: "delist",
      reason: "Copyright concern",
    });

    await call(env, "PUT", "/api/admin/published/p1/suspension", {
      body: { mode: "disable" },
    });
    expect((await readSuspensionMarker(env, "p1"))?.mode).toBe("disable");

    const restored = await call(
      env,
      "DELETE",
      "/api/admin/published/p1/suspension",
    );
    expect(restored.body).toEqual({ suspension: null });
    expect(await readSuspensionMarker(env, "p1")).toBeNull();

    const actions = auditEntries(env)
      .map((entry) => entry.action)
      .sort();
    expect(actions).toEqual([
      "published.delist",
      "published.disable",
      "published.restore",
    ]);
    const delist = auditEntries(env).find(
      (entry) => entry.action === "published.delist",
    );
    expect(delist).toMatchObject({
      target: { kind: "published", id: "p1" },
      reason: "Copyright concern",
    });
  });

  it("rejects an unknown mode or an over-long reason", async () => {
    const env = makeEnv();
    await seedPublished(env.BUCKET, "p1");
    for (const body of [
      { mode: "hide" },
      { mode: "delist", reason: "x".repeat(501) },
      { mode: "delist", reason: 42 },
      { mode: "delist", reason: WRITE_TOKEN },
    ]) {
      const result = await call(
        env,
        "PUT",
        "/api/admin/published/p1/suspension",
        { body },
      );
      expect(result.status).toBe(400);
    }
    expect(await readSuspensionMarker(env, "p1")).toBeNull();
  });

  it("deletes a world without its write token", async () => {
    const env = makeEnv();
    await seedPublished(env.BUCKET, "p1");
    await call(env, "PUT", "/api/admin/published/p1/suspension", {
      body: { mode: "disable" },
    });

    const result = await call(env, "DELETE", "/api/admin/published/p1");
    expect(result.body).toEqual({ deleted: true, existed: true });
    const left = [...env.BUCKET.store.keys()].filter(
      (key) =>
        key.startsWith("published/p1/") ||
        key === "directory/listings/p1.json" ||
        key === "moderation/suspensions/p1.json",
    );
    expect(left).toEqual([]);
    expect(auditEntries(env).map((entry) => entry.action)).toContain(
      "published.delete",
    );
  });

  it("reports existed:false for a world already gone, without a log entry", async () => {
    const env = makeEnv();
    const result = await call(env, "DELETE", "/api/admin/published/gone");
    expect(result.body).toEqual({ deleted: true, existed: false });
    expect(auditEntries(env)).toEqual([]);
  });

  it("finishes cleanup and audits a retry after the bundle was already removed", async () => {
    const env = makeEnv();
    await seedPublished(env.BUCKET, "p1");
    await env.BUCKET.delete("published/p1/bundle.json");

    const result = await call(env, "DELETE", "/api/admin/published/p1");

    expect(result.body).toEqual({ deleted: true, existed: true });
    expect(
      [...env.BUCKET.store.keys()].filter(
        (key) =>
          key.startsWith("published/p1/") ||
          key === "directory/listings/p1.json",
      ),
    ).toEqual([]);
    expect(auditEntries(env)).toContainEqual(
      expect.objectContaining({
        action: "published.delete",
        target: { kind: "published", id: "p1" },
      }),
    );
  });

  it("completes the action and flags a failed log write", async () => {
    const env = makeEnv();
    await seedPublished(env.BUCKET, "p1");
    const put = env.BUCKET.put.bind(env.BUCKET);
    env.BUCKET.put = (async (key: string, ...rest: any[]) => {
      if (key.startsWith("moderation/audit/")) throw new Error("R2 down");
      return (put as any)(key, ...rest);
    }) as typeof env.BUCKET.put;

    const result = await call(
      env,
      "PUT",
      "/api/admin/published/p1/suspension",
      {
        body: { mode: "delist" },
      },
    );
    expect(result.body).toEqual({ suspension: "delist", auditFailed: true });
    expect((await readSuspensionMarker(env, "p1"))?.mode).toBe("delist");
  });
});

describe("admin routes: reports", () => {
  it("lists reports newest first with their status", async () => {
    const env = makeEnv();
    await seedReport(env.BUCKET, "old", "2026-10-01T10:00:00.000Z", "p1");
    await seedReport(env.BUCKET, "new", "2026-12-01T10:00:00.000Z");
    await call(env, "PUT", "/api/admin/reports/old/status", {
      body: { status: "resolved" },
    });

    const { body } = await call(env, "GET", "/api/admin/reports");
    expect(body.reports.map((report: any) => report.reportId)).toEqual([
      "new",
      "old",
    ]);
    expect(body.reports[1]).toMatchObject({
      status: "resolved",
      publishId: "p1",
      reporterContact: "rights@example.test",
    });
    expect(body.reports[0].status).toBe("open");
    expect(body.cursor).toBeNull();
  });

  it("pages past the first page", async () => {
    const env = makeEnv();
    for (let i = 0; i < ADMIN_REPORT_PAGE_SIZE + 2; i++) {
      const day = String(1 + (i % 28)).padStart(2, "0");
      await seedReport(
        env.BUCKET,
        `r${String(i).padStart(3, "0")}`,
        `2026-11-${day}T10:${String(i % 60).padStart(2, "0")}:00.000Z`,
      );
    }
    const first = await call(env, "GET", "/api/admin/reports");
    expect(first.body.reports).toHaveLength(ADMIN_REPORT_PAGE_SIZE);
    const second = await call(
      env,
      "GET",
      `/api/admin/reports?cursor=${first.body.cursor}`,
    );
    expect(second.body.reports).toHaveLength(2);
    expect(second.body.cursor).toBeNull();
  });

  it("paginates report metadata past the R2 cap before sorting newest first", async () => {
    const env = makeEnv();
    for (let i = 0; i < 1001; i++) {
      await seedReport(
        env.BUCKET,
        `r${String(i).padStart(4, "0")}`,
        i === 1000 ? "2026-12-02T10:00:00.000Z" : "2026-12-01T10:00:00.000Z",
      );
    }
    const { body } = await call(env, "GET", "/api/admin/reports");
    let reports = body.reports;
    let cursor = body.cursor;
    while (cursor) {
      const next = await call(
        env,
        "GET",
        `/api/admin/reports?cursor=${cursor}`,
      );
      reports = [...reports, ...next.body.reports];
      cursor = next.body.cursor;
    }
    expect(reports[0].reportId).toBe("r1000");
    expect(reports).toHaveLength(1001);
  });

  it("neither repeats nor skips a report when one arrives between pages", async () => {
    const env = makeEnv();
    const total = ADMIN_REPORT_PAGE_SIZE + 5;
    for (let i = 0; i < total; i++) {
      await seedReport(
        env.BUCKET,
        `r${String(i).padStart(3, "0")}`,
        new Date(
          Date.parse("2026-11-01T00:00:00.000Z") + i * 60_000,
        ).toISOString(),
      );
    }
    const first = await call(env, "GET", "/api/admin/reports");
    await seedReport(env.BUCKET, "late", "2026-12-07T10:00:00.000Z");
    const second = await call(
      env,
      "GET",
      `/api/admin/reports?cursor=${first.body.cursor}`,
    );
    const ids = [...first.body.reports, ...second.body.reports].map(
      (report: any) => report.reportId,
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(total);
    expect(ids).not.toContain("late");
    expect(second.body.cursor).toBeNull();
  });

  it("reads one bounded listing per page, whatever the history", async () => {
    const env = makeEnv();
    for (let i = 0; i < 300; i++) {
      await seedReport(
        env.BUCKET,
        `r${String(i).padStart(3, "0")}`,
        "2026-12-01T10:00:00.000Z",
      );
    }
    await env.BUCKET.put(
      REPORT_BACKFILL_MARKER,
      JSON.stringify({ complete: true, indexedAt: "2026-12-01T10:00:00.000Z" }),
    );
    env.BUCKET.ops.list = 0;
    await call(env, "GET", "/api/admin/reports");
    expect(env.BUCKET.ops.list).toBe(1);
  });

  it("advances legacy report backfill in bounded resumable batches", async () => {
    const env = makeEnv();
    const total = BACKFILL_BATCH_LIMIT + 10;
    for (let i = 0; i < total; i++) {
      await seedReport(
        env.BUCKET,
        `legacy-${String(i).padStart(3, "0")}`,
        "2026-10-01T10:00:00.000Z",
        undefined,
        { indexed: false },
      );
    }

    env.BUCKET.resetOps();
    await call(env, "GET", "/api/admin/reports");
    // Bounded to one backfill list + one index list, and at most BACKFILL_BATCH_LIMIT index writes + 1 marker write.
    expect(env.BUCKET.ops.list).toBe(2);
    expect(env.BUCKET.ops.put).toBeLessThanOrEqual(BACKFILL_BATCH_LIMIT + 1);
    const midMarker = JSON.parse(
      String(env.BUCKET.store.get(REPORT_BACKFILL_MARKER)?.body),
    );
    expect(midMarker.complete).toBe(false);

    await call(env, "GET", "/api/admin/reports");
    const finalMarker = JSON.parse(
      String(env.BUCKET.store.get(REPORT_BACKFILL_MARKER)?.body),
    );
    expect(finalMarker.complete).toBe(true);
  });

  it("indexes reports stored before the index, once, keeping their status", async () => {
    const env = makeEnv();
    await seedReport(env.BUCKET, "old", "2026-10-01T10:00:00.000Z", "p1", {
      indexed: false,
    });
    await env.BUCKET.put(
      "moderation/report-status/old.json",
      JSON.stringify({ status: "resolved" }),
      { customMetadata: { status: "resolved" } },
    );
    const { body } = await call(env, "GET", "/api/admin/reports");
    expect(body.reports).toEqual([
      expect.objectContaining({ reportId: "old", status: "resolved" }),
    ]);
    expect(env.BUCKET.store.has(REPORT_BACKFILL_MARKER)).toBe(true);
  });

  it("keeps inbox, world detail, and audit consistent when index writes fail on status change", async () => {
    const env = makeEnv();
    await seedPublished(env.BUCKET, "p1");
    await seedReport(env.BUCKET, "r1", "2026-12-01T10:00:00.000Z", "p1");
    await env.BUCKET.put(
      REPORT_BACKFILL_MARKER,
      JSON.stringify({ complete: true, indexedAt: "2026-12-01T10:00:00.000Z" }),
    );

    const origPut = env.BUCKET.put.bind(env.BUCKET);
    env.BUCKET.put = async (key, body, options) => {
      if (key.startsWith("moderation/report-by-publish/")) {
        throw new Error("simulated index write failure");
      }
      return origPut(key, body, options);
    };

    const res = await call(env, "PUT", "/api/admin/reports/r1/status", {
      body: { status: "resolved" },
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("resolved");
    expect(auditEntries(env).map((e) => e.action)).toContain("report.resolve");

    const inbox = await call(env, "GET", "/api/admin/reports");
    expect(inbox.body.reports[0].status).toBe("resolved");

    const world = await call(env, "GET", "/api/admin/published/p1");
    expect(world.body.reports[0].status).toBe("resolved");
  });

  it("omits phantom per-world index entries whose report body does not exist", async () => {
    const env = makeEnv();
    await seedPublished(env.BUCKET, "p1");
    await env.BUCKET.put(
      REPORT_BACKFILL_MARKER,
      JSON.stringify({ complete: true, indexedAt: "2026-12-01T10:00:00.000Z" }),
    );
    await writeReportIndex(env, {
      reportId: "phantom",
      publishId: "p1",
      receivedAt: "2026-12-01T10:00:00.000Z",
      status: "open",
    });
    const world = await call(env, "GET", "/api/admin/published/p1");
    expect(world.body.reports).toEqual([]);
  });

  it("refuses a cursor that is not an index position", async () => {
    const env = makeEnv();
    const { status } = await call(
      env,
      "GET",
      "/api/admin/reports?cursor=../reports/x",
    );
    expect(status).toBe(400);
  });

  it("resolves and reopens without changing the report itself", async () => {
    const env = makeEnv();
    await seedReport(env.BUCKET, "r1", "2026-12-01T10:00:00.000Z");
    const original = env.BUCKET.store.get("moderation/reports/r1.json")!.body;

    await call(env, "PUT", "/api/admin/reports/r1/status", {
      body: { status: "resolved" },
    });
    await call(env, "PUT", "/api/admin/reports/r1/status", {
      body: { status: "open" },
    });

    expect(env.BUCKET.store.get("moderation/reports/r1.json")!.body).toBe(
      original,
    );
    const { body } = await call(env, "GET", "/api/admin/reports");
    expect(body.reports[0].status).toBe("open");
    expect(
      auditEntries(env)
        .map((entry) => entry.action)
        .sort(),
    ).toEqual(["report.reopen", "report.resolve"]);
  });

  it("rejects an unknown status and a missing report", async () => {
    const env = makeEnv();
    await seedReport(env.BUCKET, "r1", "2026-12-01T10:00:00.000Z");
    expect(
      (
        await call(env, "PUT", "/api/admin/reports/r1/status", {
          body: { status: "deleted" },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(env, "PUT", "/api/admin/reports/nope/status", {
          body: { status: "resolved" },
        })
      ).status,
    ).toBe(404);
    expect(auditEntries(env)).toEqual([]);
  });

  it("serves the audit log to the operator", async () => {
    const env = makeEnv();
    await seedReport(env.BUCKET, "r1", "2026-12-01T10:00:00.000Z");
    await call(env, "PUT", "/api/admin/reports/r1/status", {
      body: { status: "resolved" },
    });
    const { body } = await call(env, "GET", "/api/admin/audit");
    expect(body.entries).toHaveLength(1);
    expect(body.entries[0]).toMatchObject({
      action: "report.resolve",
      target: { kind: "report", id: "r1" },
    });
  });
});
