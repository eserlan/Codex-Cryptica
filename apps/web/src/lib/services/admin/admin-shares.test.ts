import { describe, expect, it, vi } from "vitest";
import { AdminConsoleError } from "./admin-console";
import { AdminSharesService } from "./admin-shares";

const BASE = "https://w.test";

function respond(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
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
    service: new AdminSharesService(fetchImpl as typeof fetch, BASE),
    fetchImpl,
  };
}

describe("AdminSharesService", () => {
  it("lists shares with encoded filters and bearer token", async () => {
    const { service, fetchImpl } = serviceWith(() =>
      respond(200, { items: [], cursor: null }),
    );

    const res = await service.list("admin-tok", {
      status: "active",
      visibility: "approved",
      generatorId: " npc ",
      theme: " fantasy ",
      q: " Mara Venn ",
      cursor: "2026-12-15T10:00:00.000Z|npc-mara-1",
      limit: 25,
    });
    expect(res).toEqual({ items: [], cursor: null });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(
      `${BASE}/api/admin/shares?status=active&visibility=approved&generatorId=npc&theme=fantasy&q=Mara+Venn&cursor=2026-12-15T10%3A00%3A00.000Z%7Cnpc-mara-1&limit=25`,
    );
    expect(new Headers(init?.headers).get("Authorization")).toBe(
      "Bearer admin-tok",
    );
  });

  it("omits empty filters and revokes by shareId", async () => {
    const { service, fetchImpl } = serviceWith((_url, init) =>
      init.method === "DELETE"
        ? respond(200, {
            revoked: true,
            alreadyRevoked: false,
            revokedAt: "2026-12-15T12:00:00.000Z",
            source: "d1",
          })
        : respond(200, { items: [], cursor: null }),
    );

    await service.list("admin-tok", { generatorId: "   ", q: "" });
    expect(fetchImpl.mock.calls[0][0]).toBe(`${BASE}/api/admin/shares`);

    const revoked = await service.revoke("admin-tok", "npc-mara-venn-abc123");
    expect(revoked).toMatchObject({ revoked: true, source: "d1" });
    const [delUrl, delInit] = fetchImpl.mock.calls[1];
    expect(delUrl).toBe(`${BASE}/api/admin/shares/npc-mara-venn-abc123`);
    expect(delInit?.method).toBe("DELETE");
  });

  it("maps 404, 503, and network errors to AdminConsoleError", async () => {
    const { service: notFoundSvc } = serviceWith(() => respond(404, {}));
    await expect(notFoundSvc.list("bad")).rejects.toThrow(/wrong token/);

    const { service: unavailableSvc } = serviceWith(() =>
      respond(503, { error: { message: "Database unavailable" } }),
    );
    const err = await unavailableSvc
      .revoke("tok", "npc-1")
      .catch((cause) => cause);
    expect(err).toBeInstanceOf(AdminConsoleError);
    expect(err.status).toBe(503);
    expect(err.message).toBe("Database unavailable");

    const offlineSvc = new AdminSharesService(
      vi.fn(async () => {
        throw new TypeError("offline");
      }) as typeof fetch,
      BASE,
    );
    const netErr = await offlineSvc.list("tok").catch((cause) => cause);
    expect(netErr).toBeInstanceOf(AdminConsoleError);
    expect(netErr.details).toEqual({ code: "NETWORK_ERROR" });
  });

  it("sends PATCH moderation payloads via moderate()", async () => {
    const { service, fetchImpl } = serviceWith(() =>
      respond(200, {
        shareId: "npc-mara-1",
        isPublic: true,
        moderationStatus: "hidden",
        featured: true,
        moderatedAt: "2026-12-16T12:00:00.000Z",
      }),
    );

    const res = await service.moderate("admin-tok", "npc-mara-1", {
      moderationStatus: "hidden",
      featured: true,
    });
    expect(res).toMatchObject({ moderationStatus: "hidden", featured: true });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`${BASE}/api/admin/shares/npc-mara-1`);
    expect(init?.method).toBe("PATCH");
    expect(init?.body).toBe(
      JSON.stringify({ moderationStatus: "hidden", featured: true }),
    );
  });
});
