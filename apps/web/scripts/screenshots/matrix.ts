/**
 * Screenshot matrix for the #5424 navigation baseline (#5429).
 *
 * Everything the capture run varies lives here as data, so a new screen,
 * theme or width is one entry. This module is pure (no Playwright, no DOM):
 * it validates a request, expands it into capture jobs and names the files.
 */

export const WIDTHS = [360, 390, 768, 1440] as const;
export type Width = (typeof WIDTHS)[number];

/** Ids as stored under `codex-cryptica-active-theme`. */
export const THEMES = {
  fantasy: "Ancient Parchment",
  workspace: "Workspace",
  scifi: "Sci-Fi Terminal",
} as const;
export type ThemeId = keyof typeof THEMES;

export const VAULTS = ["empty", "small", "large"] as const;
export type VaultSize = (typeof VAULTS)[number];

// "guest" is a known gap: it needs a published guest vault to open (see README).
const VARIANTS = ["gm", "gm-ai-off"] as const;
export type Variant = (typeof VARIANTS)[number];

export interface ScreenDef {
  /** Lower-case kebab-case; used in file names. */
  id: string;
  /** App path to open. */
  path: string;
  /** Variants this screen differs in. Defaults to `["gm"]`. */
  variants?: readonly Variant[];
  /** Vault sizes worth capturing. Defaults to all. */
  vaults?: readonly VaultSize[];
  /** Standard workspace view, or a focused/restricted one (see #5430). */
  kind?: "standard" | "focused";
  /** Test id or selector that signals the screen has rendered. */
  readySelector?: string;
  /** State built after the path opens, for screens no URL reaches. */
  setup?: ScreenSetup;
}

/** `vtt-session` is a blank map with the table running (#5462). */
export type ScreenSetup = "vtt-session" | "vtt-session-hidden";

/**
 * Starting set. #5430 may add to or reclassify these. Screens that need a
 * click path rather than a URL (drawers, panels, resume states) are added
 * with a `setup` step in the spec once the route for each is agreed.
 */
const SCREENS: readonly ScreenDef[] = [
  {
    id: "graph",
    path: "/",
    variants: ["gm", "gm-ai-off"],
    readySelector: '[data-testid="graph-canvas"]',
  },
  { id: "table", path: "/table" },
  { id: "map", path: "/map" },
  {
    id: "map-vtt",
    path: "/map",
    kind: "focused",
    vaults: ["small"],
    setup: "vtt-session",
  },
  {
    id: "map-vtt-hidden",
    path: "/map",
    kind: "focused",
    vaults: ["small"],
    setup: "vtt-session-hidden",
  },
  { id: "timeline", path: "/timeline" },
  {
    id: "canvas",
    path: "/canvas",
    readySelector: '[aria-label="Canvas Workspace"]',
  },
  {
    id: "adventure",
    path: "/adventure",
    variants: ["gm", "gm-ai-off"],
    readySelector:
      '[data-testid="adventure-entry-choices"], [data-testid="adventure-play-surface"]',
  },
];

export interface CaptureRequest {
  screens?: readonly string[];
  themes?: readonly string[];
  widths?: readonly number[];
  vaults?: readonly string[];
  variants?: readonly string[];
}

export interface CaptureJob {
  screen: ScreenDef;
  variant: Variant;
  theme: ThemeId;
  vault: VaultSize;
  width: Width;
  file: string;
}

function pick<T extends string | number>(
  label: string,
  requested: readonly (string | number)[] | undefined,
  allowed: readonly T[],
): T[] {
  if (!requested || requested.length === 0) return [...allowed];
  const bad = requested.filter(
    (v) => !(allowed as readonly unknown[]).includes(v),
  );
  if (bad.length > 0) {
    throw new Error(
      `Unknown ${label}: ${bad.join(", ")}. Allowed: ${allowed.join(", ")}`,
    );
  }
  return requested as T[];
}

/** `<screen>__<variant>__<theme>__<vault>__<width>.png` */
export function captureFileName(
  job: Pick<CaptureJob, "variant" | "theme" | "vault" | "width"> & {
    screen: Pick<ScreenDef, "id">;
  },
): string {
  return `${job.screen.id}__${job.variant}__${job.theme}__${job.vault}__${job.width}.png`;
}

/** Reads `SHOT_SCREENS=graph,table SHOT_WIDTHS=360,1440 ...` style filters. */
export function requestFromEnv(
  env: Record<string, string | undefined>,
): CaptureRequest {
  const list = (v?: string) =>
    v
      ? v
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;
  return {
    screens: list(env.SHOT_SCREENS),
    themes: list(env.SHOT_THEMES),
    widths: list(env.SHOT_WIDTHS)?.map((w) => Number(w)),
    vaults: list(env.SHOT_VAULTS),
    variants: list(env.SHOT_VARIANTS),
  };
}

function jobsForScreen(
  screen: ScreenDef,
  filters: {
    variants: readonly Variant[];
    vaults: readonly VaultSize[];
    themes: readonly ThemeId[];
    widths: readonly Width[];
  },
): CaptureJob[] {
  const screenVariants = screen.variants ?? ["gm"];
  const screenVaults = screen.vaults ?? VAULTS;
  const jobs: CaptureJob[] = [];
  for (const variant of filters.variants.filter((v) =>
    screenVariants.includes(v),
  )) {
    for (const vault of filters.vaults.filter((v) =>
      screenVaults.includes(v),
    )) {
      for (const theme of filters.themes) {
        for (const width of filters.widths) {
          const job = { screen, variant, theme, vault, width };
          jobs.push({ ...job, file: captureFileName(job) });
        }
      }
    }
  }
  return jobs;
}

function assertUniqueFiles(jobs: readonly CaptureJob[]): void {
  const seen = new Set<string>();
  for (const job of jobs) {
    if (seen.has(job.file)) {
      throw new Error(`Duplicate capture name: ${job.file}`);
    }
    seen.add(job.file);
  }
}

export function expandMatrix(
  request: CaptureRequest = {},
  screens: readonly ScreenDef[] = SCREENS,
): CaptureJob[] {
  const screenIds = pick(
    "screen",
    request.screens,
    screens.map((s) => s.id),
  );
  const filters = {
    themes: pick("theme", request.themes, Object.keys(THEMES) as ThemeId[]),
    widths: pick("width", request.widths, WIDTHS),
    vaults: pick("vault", request.vaults, VAULTS),
    variants: pick("variant", request.variants, VARIANTS),
  };
  const jobs = screenIds.flatMap((id) =>
    jobsForScreen(
      screens.find((s) => s.id === id)!,
      filters,
    ),
  );
  assertUniqueFiles(jobs);
  return jobs;
}

/** Plain index so a reviewer can browse the set without opening 70+ files. */
export function renderIndex(jobs: readonly CaptureJob[]): string {
  const rows = jobs.map(
    (j) =>
      `| ${j.screen.id} | ${j.screen.kind ?? "standard"} | ${j.variant} | ${THEMES[j.theme]} | ${j.vault} | ${j.width} | ![](${j.file}) |`,
  );
  return [
    "# Screenshot index",
    "",
    "| Screen | Kind | Variant | Theme | Vault | Width | Image |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
}
