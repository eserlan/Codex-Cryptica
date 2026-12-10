import { describe, expect, it } from "bun:test";
import path from "node:path";
import { discoverAnswerMetadata as discoverFromNode } from "../apps/web/src/lib/content/answers/discover-metadata.node";
import { discoverAnswerMetadata as discoverFromWorker } from "../apps/web/src/lib/content/answers/discover-metadata.worker";

const MIDDLEWARE = path.resolve(import.meta.dir, "../functions/_middleware.ts");
// The resolve conditions wrangler uses when it bundles Pages Functions.
const WORKERD_CONDITIONS = ["workerd", "worker", "browser"];
const NODE_IMPORT = /(?:from\s*|require\(\s*|import\(\s*)["']node:[^"']+["']/;
const nodeImportsIn = (code: string): string[] =>
  code.match(new RegExp(NODE_IMPORT.source, "g")) ?? [];

describe("Cloudflare Pages Functions bundle", () => {
  it("bundles the middleware without Node built-ins, answers included", async () => {
    const result = await Bun.build({
      entrypoints: [MIDDLEWARE],
      target: "browser",
      conditions: WORKERD_CONDITIONS,
      // Keep node: imports visible in the output so the check can see them.
      external: ["node:*"],
    });
    expect(result.success).toBe(true);
    const code = await result.outputs[0].text();

    // workerd rejects the deploy with `No such module "node:fs"` otherwise.
    expect(nodeImportsIn(code)).toEqual([]);
    expect(code).toContain(
      "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
    );
  });

  it("detects a Node built-in import (guard self-check)", () => {
    expect('import { readdirSync } from "node:fs";').toMatch(NODE_IMPORT);
    expect('const m = require("node:path");').toMatch(NODE_IMPORT);
    expect('import x from "nodejs-helper";').not.toMatch(NODE_IMPORT);
  });

  it("gives the worker the same answer metadata as Node discovery", () => {
    const fromWorker = discoverFromWorker();
    const fromNode = discoverFromNode();

    expect(fromWorker.summaries.length).toBeGreaterThan(0);
    expect(fromWorker).toEqual(fromNode);
  });
});
