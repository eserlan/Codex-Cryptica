import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contrastRatio, parseColor } from "schema";

/**
 * Guards the fix for #6662: Help is built with `theme-*` tokens but sits on the
 * neutral chrome background, where some world themes were unreadable.
 *
 * `.theme-on-chrome` maps those tokens to the neutral palette. Two things keep
 * Help readable in every theme: no world colour gets through the rule, and the
 * neutral colours themselves reach 4.5:1 on a tinted card.
 */

const SRC = join(import.meta.dirname, "../..");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const APP_CSS = read("app.css").replace(/\/\*[\s\S]*?\*\//g, "");

type Rgb = { r: number; g: number; b: number };
type Vars = Map<string, string>;

function declarations(block: string): Vars {
  return new Map(
    [...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [
      m[1]!,
      m[2]!.replace(/\s+/g, " ").trim(),
    ]),
  );
}

const RULE = declarations(
  /\.theme-on-chrome\s*\{([^}]*)\}/.exec(APP_CSS)?.[1] ?? "",
);

/** The neutral palettes, read from the stylesheet: light first, dark last. */
const PALETTES = [...APP_CSS.matchAll(/\{([^{}]*--chrome-bg:[^{}]*)\}/g)].map(
  (m) => declarations(m[1]!),
);
const LIGHT = PALETTES.find((p) => p.get("--chrome-bg") === "#fafaf9")!;
const DARK = PALETTES.find((p) => p.get("--chrome-bg") === "#1c1917")!;

const mix = (a: Rgb, b: Rgb, share: number): Rgb => ({
  r: a.r * share + b.r * (1 - share),
  g: a.g * share + b.g * (1 - share),
  b: a.b * share + b.b * (1 - share),
});

function resolve(value: string, palette: Vars): Rgb {
  const mixed =
    /^color-mix\( ?in srgb, (var\([^)]+\)) (\d+)%, (var\([^)]+\)) ?\)$/.exec(
      value,
    );
  if (mixed) {
    return mix(
      resolve(mixed[1]!, palette),
      resolve(mixed[3]!, palette),
      Number(mixed[2]) / 100,
    );
  }
  const name = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  if (name) {
    const next = RULE.get(name) ?? palette.get(name);
    // A name neither map knows is a world theme colour leaking through.
    if (!next) throw new Error(`${name} is not a neutral colour`);
    return resolve(next, palette);
  }
  const color = parseColor(value);
  if (!color) throw new Error(`cannot read ${value}`);
  return color;
}

const HELP_SURFACES = [
  "lib/components/help/HelpTab.svelte",
  "lib/components/help/HelpHeader.svelte",
  "lib/components/help/GettingStartedChecklist.svelte",
  "lib/components/help/GuidedSetupGroup.svelte",
  "lib/components/feedback/ReportProblemButton.svelte",
  "routes/(app)/help/+page.svelte",
  "routes/(app)/help/[slug]/+page.svelte",
];

describe("theme-on-chrome", () => {
  it.each([
    ["light", LIGHT],
    ["dark", DARK],
  ])("keeps text at 4.5:1 or better in %s mode", (_mode, palette) => {
    const color = (name: string) => resolve(`var(${name})`, palette);
    const accent = color("--color-theme-primary");
    const page = color("--chrome-bg");
    const card = mix(accent, page, 0.05);

    for (const background of [page, card, color("--color-theme-surface")]) {
      for (const text of [
        "--color-theme-text",
        "--color-theme-primary",
        "--color-theme-muted",
        "--color-theme-link",
        "--color-text-primary",
        "--color-text-muted",
        "--color-text-dim",
        "--link",
      ]) {
        expect(
          contrastRatio(color(text), background),
          text,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(
      contrastRatio(color("--color-theme-on-primary"), accent),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("lets no world theme colour through", () => {
    expect(RULE.size).toBeGreaterThan(0);
    for (const name of RULE.keys()) {
      expect(() => resolve(`var(${name})`, LIGHT), name).not.toThrow();
    }
  });

  it.each(HELP_SURFACES)("maps every theme colour used in %s", (path) => {
    const used = new Set(
      [
        ...read(path).matchAll(
          /(?:text|bg|border|ring|outline)-(theme-[a-z]+(?:-[a-z]+)*)/g,
        ),
      ].map((m) => `--color-${m[1]}`),
    );
    expect(used.size).toBeGreaterThan(0);
    for (const name of used) expect([...RULE.keys()]).toContain(name);
  });

  it.each([
    "lib/components/help/HelpTab.svelte",
    "routes/(app)/help/+page.svelte",
    "routes/(app)/help/[slug]/+page.svelte",
  ])("is applied in %s", (path) => {
    expect(read(path)).toMatch(/class=[^>]*\btheme-on-chrome\b/);
  });
});
