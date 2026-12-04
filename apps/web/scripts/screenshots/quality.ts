/**
 * Measured quality gate for #5424 WS3 (#5522).
 *
 * Each surface is measured as a set of counts where lower is better, and
 * compared with the committed baseline. No images are stored. This module is
 * pure (no Playwright, no DOM); `tests/screenshots/quality.spec.ts` measures.
 */
import { THEMES, type ThemeId } from "./matrix";

export const METRICS = [
  "smallTargets",
  "smallText",
  "capsControls",
  "contrast",
  "otherViolations",
  "cutText",
  "coveredControls",
  "coveredNodes",
  "sideScroll",
] as const;
export type Metric = (typeof METRICS)[number];
export type Measures = Record<Metric, number>;

export const QUALITY_WIDTHS = [360, 1440] as const;
export type QualityWidth = (typeof QUALITY_WIDTHS)[number];

/** Smallest allowed target, per width (owner decision on #5521). */
export const MIN_TARGET: Record<QualityWidth, number> = { 360: 44, 1440: 24 };

/** Smallest size for text a user has to read (docs/STYLE_GUIDE.md). */
export const MIN_TEXT_PX = 12;

export interface QualitySurface {
  id: string;
  path: string;
  /** Selector that proves the surface actually opened. */
  proof: string;
  /** Restrict the measurement to this element, for dialogs and panels. */
  scope?: string;
  /** How to get there, for surfaces no URL opens. */
  open?: "entity-panel" | "entity-full" | "settings";
}

export const QUALITY_SURFACES: readonly QualitySurface[] = [
  { id: "graph", path: "/", proof: '[data-testid="graph-view-root"]' },
  { id: "table", path: "/table", proof: '[data-testid="entity-table"]' },
  { id: "timeline", path: "/timeline", proof: 'h2:has-text("Chronology")' },
  { id: "canvas", path: "/canvas", proof: '[aria-label="Canvas Workspace"]' },
  { id: "map", path: "/map", proof: 'h2:has-text("No active map")' },
  { id: "play", path: "/play", proof: '[data-testid="play-workspace"]' },
  {
    id: "tables",
    path: "/tables",
    proof:
      '[data-testid="toggle-source-list"]:visible, [data-testid="new-table"]:visible',
  },
  {
    id: "entity-panel",
    path: "/",
    proof: '[data-testid="entity-detail-panel"]',
    scope: '[data-testid="entity-detail-panel"]',
    open: "entity-panel",
  },
  {
    id: "entity-full",
    path: "/table",
    proof: '[data-testid="zen-mode-modal"]',
    scope: '[data-testid="zen-mode-modal"]',
    open: "entity-full",
  },
  {
    id: "settings",
    path: "/table",
    proof: '[data-testid="settings-modal"]',
    scope: '[data-testid="settings-modal"]',
    open: "settings",
  },
];

export function qualityKey(
  surface: string,
  width: QualityWidth,
  theme: ThemeId,
): string {
  return `${surface}@${width}/${theme}`;
}

export function qualityKeys(): string[] {
  return QUALITY_SURFACES.flatMap((s) =>
    QUALITY_WIDTHS.flatMap((w) =>
      (Object.keys(THEMES) as ThemeId[]).map((t) => qualityKey(s.id, w, t)),
    ),
  );
}

export interface Baseline {
  /** Commit the numbers were measured on. */
  commit: string;
  measures: Record<string, Measures>;
}

export function compareMeasures(
  baseline: Record<string, Measures>,
  current: Record<string, Measures>,
): { worse: string[]; better: string[] } {
  const worse: string[] = [];
  const better: string[] = [];
  for (const [key, now] of Object.entries(current)) {
    const was = baseline[key];
    if (!was) {
      worse.push(`${key}: not in the baseline`);
      continue;
    }
    for (const metric of METRICS) {
      if (now[metric] === was[metric]) continue;
      const line = `${key} ${metric}: ${was[metric]} -> ${now[metric]}`;
      (now[metric] > was[metric] ? worse : better).push(line);
    }
  }
  return { worse, better };
}

export function mergeBaseline(
  baseline: Baseline,
  current: Record<string, Measures>,
  commit: string,
): Baseline {
  const merged = { ...baseline.measures, ...current };
  return {
    commit,
    measures: Object.fromEntries(
      Object.keys(merged)
        .sort()
        .map((key) => [key, merged[key]]),
    ),
  };
}

export function renderQualityTable(measures: Record<string, Measures>): string {
  const rows = Object.keys(measures)
    .sort()
    .map(
      (key) =>
        `| ${key} | ${METRICS.map((m) => measures[key][m]).join(" | ")} |`,
    );
  return [
    `| Surface | ${METRICS.join(" | ")} |`,
    `| --- |${" --- |".repeat(METRICS.length)}`,
    ...rows,
    "",
  ].join("\n");
}
