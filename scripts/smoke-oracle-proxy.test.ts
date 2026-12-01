import { describe, expect, it } from "vitest";
import { runOracleProxySmokeCheck } from "./smoke-oracle-proxy";

describe("runOracleProxySmokeCheck", () => {
  it("passes when flags and artwork-demand v3 endpoints return expected 200 JSON", async () => {
    const fetchFn = async (input: string) => {
      if (input.includes("/api/flags")) {
        return new Response(
          JSON.stringify({ flags: { adventureArtwork: true } }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        );
      }
      if (input.includes("/api/artwork-demand/v3")) {
        return new Response(JSON.stringify({ items: [], protocolVersion: 3 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("not found", { status: 404 });
    };

    const results = await runOracleProxySmokeCheck({
      baseUrl: "https://oracle-proxy.test",
      fetchFn,
    });
    expect(results).toHaveLength(2);
    expect(results.every((r) => r.ok)).toBe(true);
  });

  it("throws with endpoint details when D1-backed artwork-demand v3 returns 500 (negative)", async () => {
    const fetchFn = async (input: string) => {
      if (input.includes("/api/flags")) {
        return new Response(JSON.stringify({ flags: {} }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ error: "Artwork demand unavailable" }),
        { status: 500 },
      );
    };

    await expect(
      runOracleProxySmokeCheck({
        baseUrl: "https://oracle-proxy.test",
        fetchFn,
      }),
    ).rejects.toThrow(/\/api\/artwork-demand\/v3.*500/);
  });

  it("rejects a successful non-200 response (negative)", async () => {
    const fetchFn = async (input: string) => {
      if (input.includes("/api/flags")) {
        return new Response(JSON.stringify({ flags: {} }), { status: 201 });
      }
      return new Response(JSON.stringify({ items: [], protocolVersion: 3 }), {
        status: 200,
      });
    };

    await expect(
      runOracleProxySmokeCheck({
        baseUrl: "https://oracle-proxy.test",
        fetchFn,
      }),
    ).rejects.toThrow(/HTTP 201/);
  });

  it("rejects array-valued flags (negative)", async () => {
    const fetchFn = async (input: string) => {
      if (input.includes("/api/flags")) {
        return new Response(JSON.stringify({ flags: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ items: [], protocolVersion: 3 }), {
        status: 200,
      });
    };

    await expect(
      runOracleProxySmokeCheck({
        baseUrl: "https://oracle-proxy.test",
        fetchFn,
      }),
    ).rejects.toThrow(/Missing flags object/);
  });

  it("throws when artwork-demand v3 returns an unexpected protocolVersion (negative)", async () => {
    const fetchFn = async (input: string) => {
      if (input.includes("/api/flags")) {
        return new Response(JSON.stringify({ flags: {} }), { status: 200 });
      }
      return new Response(JSON.stringify({ items: [], protocolVersion: 2 }), {
        status: 200,
      });
    };

    await expect(
      runOracleProxySmokeCheck({
        baseUrl: "https://oracle-proxy.test",
        fetchFn,
      }),
    ).rejects.toThrow(/protocolVersion/i);
  });
});
