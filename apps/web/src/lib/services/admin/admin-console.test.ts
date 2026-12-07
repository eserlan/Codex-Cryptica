import { describe, expect, it, vi } from "vitest";
import {
  AdminConsoleError,
  AdminConsoleService,
  backupFileName,
} from "./admin-console";

const BASE = "https://w.test";

function respond(status: number, body: unknown, text?: string) {
  return new Response(text ?? JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function serviceWith(handler: (url: string, init: RequestInit) => Response) {
  const fetchImpl = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) =>
      handler(String(input), init ?? {}),
  );
  return {
    service: new AdminConsoleService(fetchImpl as typeof fetch, BASE),
    fetchImpl,
  };
}

const bearer = (init: RequestInit) =>
  new Headers(init.headers).get("Authorization");

describe("AdminConsoleService: admin routes", () => {
  it("sends the admin token, method, path and JSON body", async () => {
    const { service, fetchImpl } = serviceWith(() =>
      respond(200, { suspension: "delist" }),
    );
    const result = await service.suspendPublished(
      "admin",
      "p/1",
      "delist",
      "Report r1",
    );
    expect(result).toEqual({ suspension: "delist" });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`${BASE}/api/admin/published/p%2F1/suspension`);
    expect(init?.method).toBe("PUT");
    expect(bearer(init!)).toBe("Bearer admin");
    expect(JSON.parse(String(init?.body))).toEqual({
      mode: "delist",
      reason: "Report r1",
    });
  });

  it("routes every operation to its endpoint", async () => {
    const calls: string[] = [];
    const { service } = serviceWith((url, init) => {
      calls.push(`${init.method ?? "GET"} ${url.slice(BASE.length)}`);
      return respond(200, {});
    });
    await service.publishedDetail("t", "p1");
    await service.restorePublished("t", "p1");
    await service.deletePublished("t", "p1");
    await service.deleteBackup("t", "b1");
    await service.reissueBackupCode("t", "b1");
    await service.listReports("t", "50");
    await service.setReportStatus("t", "r1", "resolved");
    await service.listAudit("t", null);
    expect(calls).toEqual([
      "GET /api/admin/published/p1",
      "DELETE /api/admin/published/p1/suspension",
      "DELETE /api/admin/published/p1",
      "DELETE /api/cloud-backup/admin/b1",
      "POST /api/cloud-backup/admin/b1/reissue-code",
      "GET /api/admin/reports?cursor=50",
      "PUT /api/admin/reports/r1/status",
      "GET /api/admin/audit",
    ]);
  });

  it("explains a 404 as a wrong token or missing route", async () => {
    const { service } = serviceWith(() => respond(404, {}));
    await expect(service.listAudit("bad", null)).rejects.toThrow(/wrong token/);
  });

  it("passes on the worker's message for a busy backup", async () => {
    const { service } = serviceWith(() =>
      respond(503, { error: { message: "Try again shortly." } }),
    );
    const error = await service
      .reissueBackupCode("t", "b1")
      .catch((cause) => cause);
    expect(error).toBeInstanceOf(AdminConsoleError);
    expect(error.message).toBe("Try again shortly.");
    expect(error.status).toBe(503);
  });

  it("reports an unreachable worker", async () => {
    const service = new AdminConsoleService(
      vi.fn(async () => {
        throw new TypeError("offline");
      }) as typeof fetch,
      BASE,
    );
    await expect(service.listReports("t", null)).rejects.toThrow(
      "Could not reach the worker.",
    );
  });
});

describe("AdminConsoleService: opening a backup with its vault key", () => {
  const bundle = {
    manifest: { vaultTitle: "Ashfall", backupId: "b1" },
    bundle: {
      entities: [
        { id: "e1", title: "Mira", type: "character", content: "lore" },
        { id: "e2", type: "location" },
      ],
    },
  };

  it("uses the vault key, never the admin token, and summarises the bundle", async () => {
    const { service, fetchImpl } = serviceWith((url) => {
      if (url.endsWith("/bundle")) return respond(200, bundle);
      if (url.endsWith("/restore-points"))
        return respond(200, {
          restorePoints: [{ date: "2026-12-01", revision: 4, entityCount: 2 }],
        });
      return respond(200, {
        revision: 4,
        items: [
          {
            id: "e9",
            title: "Old Map",
            kind: "map",
            deletedAt: "2026-11-30T10:00:00.000Z",
            restorable: true,
          },
        ],
      });
    });
    const detail = await service.openBackup("vault-key", "b1");
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(String(url)).toMatch(
        /\/api\/cloud-backup\/b1\/(bundle|restore-points|trash)$/,
      );
      expect(bearer(init!)).toBe("Bearer vault-key");
    }
    expect(detail.entities).toEqual([
      { id: "e1", title: "Mira", type: "character" },
      { id: "e2", title: "Untitled", type: "location" },
    ]);
    expect(detail.restorePoints).toHaveLength(1);
    expect(detail.deleted[0]).toMatchObject({ title: "Old Map", kind: "map" });
    expect(await detail.download.text()).toBe(JSON.stringify(bundle));
  });

  it("says the key does not open the backup on a 404", async () => {
    const { service } = serviceWith(() => respond(404, {}));
    await expect(service.openBackup("wrong", "b1")).rejects.toThrow(
      "That key does not open this backup.",
    );
  });

  it("lets an aborted open reject as an abort", async () => {
    const controller = new AbortController();
    const service = new AdminConsoleService(
      vi.fn(
        async (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("Aborted", "AbortError")),
            );
          }),
      ) as typeof fetch,
      BASE,
    );
    const opening = service.openBackup("key", "b1", controller.signal);
    controller.abort();
    await expect(opening).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("backupFileName", () => {
  it("keeps a safe title and the id", () => {
    expect(backupFileName("Ash/fall: Book 1", "b1")).toBe(
      "Ash-fall-Book-1-b1.json",
    );
    expect(backupFileName("", "b1")).toBe("backup-b1.json");
  });

  it("extracts the owner code from a backupId:ownerCode recovery key and rejects a wrong backupId", async () => {
    const authHeaders: string[] = [];
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        authHeaders.push(
          String(
            (init?.headers as Record<string, string>)?.Authorization ?? "",
          ),
        );
        if (url.endsWith("/bundle")) {
          return new Response(JSON.stringify({ bundle: { entities: [] } }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ restorePoints: [], items: [] }), {
          status: 200,
        });
      },
    );
    const service = new AdminConsoleService(
      fetchMock as any,
      "https://worker.test",
    );

    await service.openBackup("b1:OWNER-CODE-99", "b1");
    expect(authHeaders).toEqual([
      "Bearer OWNER-CODE-99",
      "Bearer OWNER-CODE-99",
      "Bearer OWNER-CODE-99",
    ]);

    await expect(
      service.openBackup("other:OWNER-CODE-99", "b1"),
    ).rejects.toThrow(/different backup/);
  });
});
