import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoWebRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const redirectsPath = path.join(repoWebRoot, "static/_redirects");
const toolsRoutesRoot = path.join(repoWebRoot, "src/routes/(marketing)/tools");

const EXPECTED_TOOL_REDIRECTS: ReadonlyArray<readonly [string, string]> = [
  ["/tools/fantasy-name-generator", "/generators/fantasy-names"],
  ["/tools/rpg-npc-generator", "/generators/npc"],
  ["/tools/vampire-clan-generator", "/generators/vampire-clan"],
  ["/tools/cyberpunk-nomad-clan-generator", "/generators/nomad-clan"],
  ["/tools/quest-hook-generator", "/generators/quest"],
  ["/tools/dnd-npc-generator", "/generators/npc"],
  ["/tools/faction-generator", "/generators/faction"],
];

interface RedirectRule {
  lineNumber: number;
  source: string;
  target: string;
  status: string;
}

function parseRedirectsFile(content: string): RedirectRule[] {
  const rules: RedirectRule[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const parts = trimmed.split(/\s+/);
    if (parts.length !== 3) {
      throw new Error(
        `Malformed _redirects rule on line ${i + 1}: "${trimmed}"`,
      );
    }

    rules.push({
      lineNumber: i + 1,
      source: parts[0],
      target: parts[1],
      status: parts[2],
    });
  }

  return rules;
}

describe("Cloudflare Pages _redirects contract (#6397)", () => {
  const raw = fs.readFileSync(redirectsPath, "utf8");
  const rules = parseRedirectsFile(raw);

  it("includes exact 301 rules for all 7 legacy /tools/* wrappers", () => {
    for (const [source, target] of EXPECTED_TOOL_REDIRECTS) {
      const matches = rules.filter((rule) => rule.source === source);
      expect(matches, `Expected exactly one rule for ${source}`).toHaveLength(
        1,
      );
      expect(matches[0]?.target).toBe(target);
      expect(matches[0]?.status).toBe("301");
    }
  });

  it("places every 301 rule strictly before the /* /index.html 200 SPA fallback", () => {
    const spaFallback = rules.find(
      (rule) =>
        rule.source === "/*" &&
        rule.target === "/index.html" &&
        rule.status === "200",
    );
    expect(spaFallback).toBeDefined();

    for (const rule of rules) {
      if (rule.status === "301") {
        expect(
          rule.lineNumber,
          `${rule.source} appears after SPA fallback on line ${spaFallback?.lineNumber}`,
        ).toBeLessThan(spaFallback!.lineNumber);
      }
    }
  });

  it("has no duplicate source paths or redirect chains", () => {
    const sources = rules.map((rule) => rule.source);
    expect(new Set(sources).size).toBe(sources.length);

    const sourceSet = new Set(sources);
    for (const rule of rules) {
      if (rule.status === "301") {
        expect(
          sourceSet.has(rule.target),
          `Redirect chain detected: ${rule.source} -> ${rule.target}`,
        ).toBe(false);
      }
    }
  });

  it("has no leftover SvelteKit route files shadowing the 7 /tools/* redirects", () => {
    const routeFiles = ["+page.svelte", "+page.ts", "+page.server.ts"];

    for (const [source] of EXPECTED_TOOL_REDIRECTS) {
      const slug = source.replace(/^\/tools\//, "");
      const dir = path.join(toolsRoutesRoot, slug);
      for (const file of routeFiles) {
        const candidate = path.join(dir, file);
        expect(
          fs.existsSync(candidate),
          `Leftover route file would shadow _redirects on Cloudflare Pages: ${candidate}`,
        ).toBe(false);
      }
    }
  });
});
