import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { GET as sitemap } from "../../routes/sitemap.xml/+server";

/**
 * Cloudflare Pages applies this file before the client-only workspace mounts.
 * Keep the list deliberately path-specific: /import/* is public discovery
 * content, while /import is the in-app importer.
 */
const headersText = readFileSync(
  resolve(process.cwd(), "static/_headers"),
  "utf8",
);

// Anchored to the start of a line, so "/*" doesn't match inside "/_internal/*".
const noindexRule = (path: string) =>
  new RegExp(
    "^" +
      path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
      "\\n\\s+X-Robots-Tag: noindex, nofollow",
    "m",
  );

/** Paths of every rule whose X-Robots-Tag carries noindex. */
const noindexPaths = headersText
  .split(/^(?=\/)/m)
  .filter((block) => /X-Robots-Tag:.*noindex/.test(block))
  .map((block) => block.split("\n")[0]!.trim());

/** Cloudflare Pages matching: "*" stands for any characters, "/" included. */
const matches = (rule: string, path: string) =>
  new RegExp(
    `^${rule
      .split("*")
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*")}$`,
  ).test(path);

describe("workspace robots policy", () => {
  it("protects every stateful workspace route family at the static host boundary", () => {
    for (const path of [
      "/adventure",
      "/adventure/*",
      "/canvas*",
      "/decks*",
      "/dice*",
      "/graph-lab*",
      "/guest*",
      "/help*",
      "/import",
      "/map*",
      "/oracle*",
      "/play*",
      "/table*",
      "/tables*",
      "/templates*",
      "/timeline*",
      "/vault*",
    ]) {
      expect(headersText).toMatch(noindexRule(path));
    }
  });

  it("never marks a page in the sitemap as noindex (#6258)", async () => {
    const xml = await (await sitemap()).text();
    const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
      ([, loc]) => new URL(loc!).pathname,
    );
    expect(paths).toContain("/adventure-import");
    expect(noindexPaths).toContain("/vault*");
    const hidden = paths.flatMap((path) =>
      noindexPaths
        .filter((rule) => matches(rule, path))
        .map((rule) => `${path} is hidden by ${rule}`),
    );
    expect(hidden).toEqual([]);
  });

  it.each(["/adventure", "/adventure/", "/adventure/some-session"])(
    "keeps the workspace route %s out of search",
    (path) => {
      expect(noindexPaths.some((rule) => matches(rule, path))).toBe(true);
    },
  );

  it("does not apply a broad guard that would exclude public discovery pages", () => {
    expect(headersText).not.toMatch(noindexRule("/*"));
    expect(headersText).not.toMatch(noindexRule("/import*"));
    expect(headersText).not.toMatch(noindexRule("/generators*"));
  });
});
