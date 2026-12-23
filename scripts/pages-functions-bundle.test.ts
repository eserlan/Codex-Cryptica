import { describe, expect, it } from "bun:test";
import path from "node:path";

const MIDDLEWARE = path.resolve(import.meta.dir, "../functions/_middleware.ts");
const SHARE_FUNCTION = path.resolve(
  import.meta.dir,
  "../functions/share/[shareId].ts",
);
const SHARES_FUNCTION = path.resolve(import.meta.dir, "../functions/shares.ts");
// The resolve conditions wrangler uses when it bundles Pages Functions.
const WORKERD_CONDITIONS = ["workerd", "worker", "browser"];
const NODE_IMPORT = /(?:from\s*|require\(\s*|import\(\s*)["']node:[^"']+["']/;
const nodeImportsIn = (code: string): string[] =>
  code.match(new RegExp(NODE_IMPORT.source, "g")) ?? [];

const BUNDLE_BUDGET_BYTES = 64 * 1024;

describe("Cloudflare Pages Functions bundle", () => {
  it("keeps the registry, answers and Node built-ins out of the middleware bundle", async () => {
    const result = await Bun.build({
      entrypoints: [MIDDLEWARE],
      target: "browser",
      conditions: WORKERD_CONDITIONS,
      minify: true,
      // Keep node: imports visible in the output so the check can see them.
      external: ["node:*"],
    });
    expect(result.success).toBe(true);
    const code = await result.outputs[0].text();

    // workerd rejects the deploy with `No such module "node:fs"` otherwise.
    expect(nodeImportsIn(code)).toEqual([]);
    // No answer slug and no discovery-registry code: the route-cluster map is
    // a build asset, not bundled data.
    expect(code).not.toContain(
      "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
    );
    expect(code).not.toContain("acknowledgedOverlap");
    expect(code.length).toBeLessThan(BUNDLE_BUDGET_BYTES);
  });

  it("bundles the /share/[shareId] OG injector without Node built-ins or zod", async () => {
    const result = await Bun.build({
      entrypoints: [SHARE_FUNCTION],
      target: "browser",
      conditions: WORKERD_CONDITIONS,
      minify: true,
      external: ["node:*"],
    });
    expect(result.success).toBe(true);
    const code = await result.outputs[0].text();

    expect(nodeImportsIn(code)).toEqual([]);
    expect(code).not.toContain("ZodError");
    expect(code).toContain("og:image");
    expect(code.length).toBeLessThan(BUNDLE_BUDGET_BYTES);
  });

  it("bundles the /shares gallery injector without Node built-ins or zod", async () => {
    const result = await Bun.build({
      entrypoints: [SHARES_FUNCTION],
      target: "browser",
      conditions: WORKERD_CONDITIONS,
      minify: true,
      external: ["node:*"],
    });
    expect(result.success).toBe(true);
    const code = await result.outputs[0].text();

    expect(nodeImportsIn(code)).toEqual([]);
    expect(code).not.toContain("ZodError");
    expect(code).toContain("data-shares-ssr");
    expect(code.length).toBeLessThan(BUNDLE_BUDGET_BYTES);
  });

  it("detects a Node built-in import (guard self-check)", () => {
    expect('import { readdirSync } from "node:fs";').toMatch(NODE_IMPORT);
    expect('const m = require("node:path");').toMatch(NODE_IMPORT);
    expect('import x from "nodejs-helper";').not.toMatch(NODE_IMPORT);
  });
});
