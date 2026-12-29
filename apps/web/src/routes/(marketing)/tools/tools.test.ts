import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const readRoute = (relativePath: string) =>
  readFileSync(join(process.cwd(), relativePath), "utf8");

describe("Tools directory (/tools)", () => {
  it("focuses on prep tools, reference utilities, and migration/import utilities", () => {
    const source = readRoute("src/routes/(marketing)/tools/+page.svelte");

    expect(source).toContain('title: "Prep Tools"');
    expect(source).toContain('href: "/tools/idea-developer"');
    expect(source).toContain('href: "/tools/session-prep-builder"');
    expect(source).toContain('href: "/tools/magic-system-evaluator"');

    expect(source).toContain('title: "Reference & Asset Utilities"');
    expect(source).toContain('href: "/biomes"');
    expect(source).toContain('href: "/silhouettes"');
    expect(source).toContain('href: "/portraits"');
    expect(source).toContain('href: "/templates"');

    expect(source).toContain('title: "Migration & Import Utilities"');
    expect(source).toContain('href: "/migrations"');
    expect(source).toContain('href: "/adventure-import"');
    expect(source).toContain('href: "/cif-import"');
    expect(source).toContain(
      '<link rel="canonical" href="https://codexcryptica.com/tools" />',
    );
  });

  it("links once to /generators and does not duplicate generator or marketing directories", () => {
    const source = readRoute("src/routes/(marketing)/tools/+page.svelte");

    const generatorLinks = source.match(/\/generators(?=["'`/])/g) ?? [];
    expect(generatorLinks).toHaveLength(1);
    expect(source).toContain('href="{basePath()}/generators"');

    expect(source).not.toContain('href: "/generators/');
    expect(source).not.toContain('href: "/answers');
    expect(source).not.toContain('href: "/solutions/');
    expect(source).not.toContain('href: "/vs/');
  });
});

describe("Generator catalogue (/generators) cross-links", () => {
  it("points subtly to /tools for prep tools and /my-stuff for local drafts", () => {
    const source = readRoute("src/routes/(marketing)/generators/+page.svelte");

    expect(source).toContain('href="{cleanBase}/tools"');
    expect(source).toContain('href="{cleanBase}/my-stuff"');
  });
});
