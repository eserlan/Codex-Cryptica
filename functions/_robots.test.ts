import { describe, expect, it } from "vitest";
import {
  PRODUCTION_INDEXABLE_HOSTS,
  applyHostRobotsPolicy,
  isProductionIndexableHost,
  mergeNonProdRobotsHeader,
} from "./_robots";

describe("isProductionIndexableHost", () => {
  it("keeps only the canonical apex domain in the production allowlist", () => {
    expect([...PRODUCTION_INDEXABLE_HOSTS]).toEqual(["codexcryptica.com"]);
  });

  it.each([
    ["https://codexcryptica.com/", true],
    ["https://codexcryptica.com/generators/star-system", true],
    ["https://CODEXCRYPTICA.COM/answers/example", true],
    ["https://codexcryptica.com:443/shares", true],
    ["https://codexcryptica.com./shares", true],
    ["https://codexcryptica.com../shares", false],
    ["https://www.codexcryptica.com/", false],
    ["https://staging.codexcryptica.com/", false],
    ["https://codex-cryptica.pages.dev/", false],
    ["https://pr-123.codex-cryptica.pages.dev/shares", false],
    ["https://evil-codexcryptica.com/", false],
    ["https://codexcryptica.com.evil.example/", false],
    ["http://localhost:5173/", false],
    ["not-a-valid-url", false],
    ["", false],
  ])("classifies %s as production-indexable=%s", (url, expected) => {
    expect(isProductionIndexableHost(url)).toBe(expected);
  });
});

describe("mergeNonProdRobotsHeader", () => {
  it.each([
    [null, "noindex, nofollow"],
    ["", "noindex, nofollow"],
    ["   ", "noindex, nofollow"],
    ["index, follow", "noindex, nofollow"],
    ["INDEX, FOLLOW", "noindex, nofollow"],
    ["noindex, follow", "noindex, nofollow"],
    ["all", "noindex, nofollow"],
    ["none", "noindex, nofollow"],
    ["noindex, nofollow", "noindex, nofollow"],
    ["noindex, follow, noarchive", "noindex, nofollow, noarchive"],
    ["noarchive, nosnippet", "noindex, nofollow, noarchive, nosnippet"],
    [
      "max-snippet:0, noimageindex",
      "noindex, nofollow, max-snippet:0, noimageindex",
    ],
    [
      "noarchive, NOARCHIVE, nosnippet, noindex, nofollow",
      "noindex, nofollow, noarchive, nosnippet",
    ],
  ])("merges %j -> %j", (existing, expected) => {
    expect(mergeNonProdRobotsHeader(existing)).toBe(expected);
  });
});

describe("applyHostRobotsPolicy", () => {
  it("returns the origin Response reference untouched on production apex", async () => {
    const origin = new Response("<html>ok</html>", {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cf-cache-status": "HIT",
      },
    });

    const result = applyHostRobotsPolicy(
      "https://codexcryptica.com/generators/star-system",
      origin,
    );

    expect(result).toBe(origin);
    expect(result.headers.get("x-robots-tag")).toBeNull();
    expect(await result.text()).toBe("<html>ok</html>");
  });

  it("preserves existing origin X-Robots-Tag on production apex (including case/FQDN dot)", () => {
    const origin = new Response("vault", {
      status: 200,
      headers: { "x-robots-tag": "noindex, nofollow" },
    });

    const result = applyHostRobotsPolicy(
      "https://CODEXCRYPTICA.COM./vault",
      origin,
    );

    expect(result).toBe(origin);
    expect(result.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it("enforces X-Robots-Tag: noindex, nofollow on staging, preview, and www while preserving headers and body", async () => {
    for (const url of [
      "https://staging.codexcryptica.com/generators/star-system",
      "https://pr-123.codex-cryptica.pages.dev/shares",
      "https://codex-cryptica.pages.dev/",
      "https://www.codexcryptica.com/answers/example",
    ]) {
      const origin = new Response("hello edge", {
        status: 200,
        statusText: "OK",
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cf-cache-status": "DYNAMIC",
          "cache-control": "no-store",
        },
      });

      const result = applyHostRobotsPolicy(url, origin);

      expect(result).not.toBe(origin);
      expect(result.status).toBe(200);
      expect(result.headers.get("x-robots-tag")).toBe("noindex, nofollow");
      expect(result.headers.get("cf-cache-status")).toBe("DYNAMIC");
      expect(result.headers.get("cache-control")).toBe("no-store");
      expect(await result.text()).toBe("hello edge");
    }
  });

  it("upgrades weaker directives and normalizes multiple X-Robots-Tag headers", () => {
    const headers = new Headers();
    headers.append("X-Robots-Tag", "noindex, follow");
    headers.append("X-Robots-Tag", "noarchive");
    const origin = new Response("share", { status: 200, headers });

    const result = applyHostRobotsPolicy(
      "https://staging.codexcryptica.com/share/abc",
      origin,
    );

    expect(result.headers.get("x-robots-tag")).toBe(
      "noindex, nofollow, noarchive",
    );
  });

  it("handles immutable redirect responses without throwing", () => {
    const redirect = Response.redirect(
      "https://staging.codexcryptica.com/target",
      302,
    );

    const result = applyHostRobotsPolicy(
      "https://staging.codexcryptica.com/old",
      redirect,
    );

    expect(result.status).toBe(302);
    expect(result.headers.get("location")).toBe(
      "https://staging.codexcryptica.com/target",
    );
    expect(result.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it("handles synthetic responses with immutable headers without throwing", () => {
    const immutableHeaders = new Headers({ "content-type": "text/plain" });
    immutableHeaders.set = () => {
      throw new TypeError("Headers are immutable");
    };
    const synthetic = {
      status: 200,
      statusText: "OK",
      headers: immutableHeaders,
      body: null,
    } as unknown as Response;

    const result = applyHostRobotsPolicy(
      "https://staging.codexcryptica.com/immutable",
      synthetic,
    );

    expect(result.status).toBe(200);
    expect(result.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it.each([204, 205, 304])(
    "clones null-body status %i without throwing",
    (status) => {
      const origin = new Response(null, {
        status,
        headers: { etag: '"v1"' },
      });

      const result = applyHostRobotsPolicy(
        "https://staging.codexcryptica.com/asset",
        origin,
      );

      expect(result.status).toBe(status);
      expect(result.body).toBeNull();
      expect(result.headers.get("etag")).toBe('"v1"');
      expect(result.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    },
  );

  it("returns status 101 Switching Protocols untouched", () => {
    const upgrade = {
      status: 101,
      statusText: "Switching Protocols",
      headers: new Headers({ upgrade: "websocket" }),
      body: null,
    } as unknown as Response;

    const result = applyHostRobotsPolicy(
      "https://staging.codexcryptica.com/ws",
      upgrade,
    );

    expect(result).toBe(upgrade);
  });

  it("fails safe to original response if Response construction throws (e.g. synthetic 103)", () => {
    const earlyHints = {
      status: 103,
      statusText: "Early Hints",
      headers: new Headers({ link: "</app.css>; rel=preload; as=style" }),
      body: null,
    } as unknown as Response;

    const result = applyHostRobotsPolicy(
      "https://staging.codexcryptica.com/",
      earlyHints,
    );

    expect(result).toBe(earlyHints);
  });
});
