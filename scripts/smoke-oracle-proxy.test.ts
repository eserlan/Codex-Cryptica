import { describe, expect, it } from "vitest";
import { runOracleProxySmokeCheck } from "./smoke-oracle-proxy";

describe("runOracleProxySmokeCheck", () => {
  it("passes when /api/flags and /api/artwork-catalogue return expected 200 JSON", async () => {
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
      if (input.includes("/api/artwork-catalogue")) {
        return new Response(
          JSON.stringify({ ok: true, count: 0, assets: [] }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        );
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

  it("throws with endpoint details when /api/artwork-catalogue returns 500 (negative)", async () => {
    const fetchFn = async (input: string) => {
      if (input.includes("/api/flags")) {
        return new Response(JSON.stringify({ flags: {} }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "Catalogue unavailable" }), {
        status: 500,
      });
    };

    await expect(
      runOracleProxySmokeCheck({
        baseUrl: "https://oracle-proxy.test",
        fetchFn,
      }),
    ).rejects.toThrow(/\/api\/artwork-catalogue.*500/);
  });

  it("rejects a successful non-200 response (negative)", async () => {
    const fetchFn = async (input: string) => {
      if (input.includes("/api/flags")) {
        return new Response(JSON.stringify({ flags: {} }), { status: 201 });
      }
      return new Response(JSON.stringify({ assets: [] }), {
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
      return new Response(JSON.stringify({ assets: [] }), {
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

  it("throws when /api/artwork-catalogue returns a non-array assets field (negative)", async () => {
    const fetchFn = async (input: string) => {
      if (input.includes("/api/flags")) {
        return new Response(JSON.stringify({ flags: {} }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, assets: null }), {
        status: 200,
      });
    };

    await expect(
      runOracleProxySmokeCheck({
        baseUrl: "https://oracle-proxy.test",
        fetchFn,
      }),
    ).rejects.toThrow(/Missing assets array/);
  });
});
