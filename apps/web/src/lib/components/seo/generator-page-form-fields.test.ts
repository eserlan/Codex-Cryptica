import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { GENERATOR_SLUGS, type ValidSlug } from "./generator-slugs";
import { FORM_LOADERS } from "./generator-page-form-loader";

const rendererSource = readFileSync(
  resolve(
    process.cwd(),
    "src/lib/components/seo/GeneratorPageFormFields.svelte",
  ),
  "utf8",
);
const loaderSource = readFileSync(
  resolve(
    process.cwd(),
    "src/lib/components/seo/generator-page-form-loader.ts",
  ),
  "utf8",
);
const pageSource = readFileSync(
  resolve(process.cwd(), "src/lib/components/seo/GeneratorPageContent.svelte"),
  "utf8",
);
const formPanelSource = readFileSync(
  resolve(
    process.cwd(),
    "src/lib/components/seo/layout/GeneratorFormPanel.svelte",
  ),
  "utf8",
);

describe("GeneratorPageFormFields per-slug lazy dispatch", () => {
  it("owns every generator slug branch", () => {
    const expectedBranches = [
      'slug === "npc"',
      'slug === "settlement"',
      'slug === "magic-item" || slug === "item"',
      'slug === "faction-roster"',
      'slug === "pantheon-generator" || slug === "god-generator"',
      'slug === "adventure-generator" || slug === "adventure-idea-generator"',
      'slug === "comic-book-event-generator"',
      'slug === "villain-scheme-generator"',
      'slug === "alien-race"',
      'slug === "urban-fantasy-faction"',
    ];

    for (const branch of expectedBranches) {
      expect(rendererSource).toContain(branch);
    }

    expect(rendererSource).not.toContain("handlePersonalityGenreChange");
  });

  it("registers dynamic loaders for all 52 valid slugs including urban-fantasy-faction", () => {
    const validSlugs = GENERATOR_SLUGS.filter(
      (slug): slug is ValidSlug => slug !== "random",
    );
    expect(Object.keys(FORM_LOADERS).sort()).toEqual([...validSlugs].sort());
    expect(loaderSource).toContain('"urban-fantasy-faction"');
    expect(loaderSource).toContain("UrbanFantasyFactionFormFields.svelte");
  });

  it("is rendered through the original SEO layout snippet", () => {
    expect(pageSource).toContain("{#snippet formFields(trigger, isBusy)}");
    expect(pageSource).toContain("<GeneratorPageFormFields");
    expect(pageSource).toContain("{trigger}");
    expect(pageSource).toContain("{isBusy}");
    expect(pageSource).toContain("{/snippet}");
    expect(formPanelSource).toContain(
      "{@render formFields(onGenerate, isBusy)}",
    );
    expect(rendererSource).toContain("{isBusy}");
  });

  it("dispatches leaf forms asynchronously without statically importing group or leaf form components", () => {
    expect(rendererSource).toContain("./generator-page-form-loader");
    expect(rendererSource).not.toMatch(/import\s+[^;]*FormFields\.svelte["']/);
    for (const group of ["Core", "Social", "Identity", "Story", "World"]) {
      expect(rendererSource).not.toContain(`Generator${group}FormFields`);
    }
  });
});
