/**
 * Reachability table for the #5424 baseline (#5431).
 *
 * The rule: on every standard view, Graph, Search and Create are reachable in
 * one tap or click, with no drawer or More menu in the way. The browser probe
 * reports which shell controls are visible; this module turns that into the
 * table the baseline records. It is pure (no Playwright, no DOM).
 */

export const CONTROLS = ["graph", "search", "create"] as const;
export type Control = (typeof CONTROLS)[number];

/** Standard views (as classified in docs/ia/navigation-baseline.md). */
export const STANDARD_VIEWS: readonly { id: string; path: string }[] = [
  { id: "graph", path: "/" },
  { id: "table", path: "/table" },
  { id: "map", path: "/map" },
  { id: "timeline", path: "/timeline" },
  { id: "canvas", path: "/canvas" },
  { id: "play", path: "/play" },
  { id: "tables", path: "/tables" },
  { id: "decks", path: "/decks" },
  { id: "adventure", path: "/adventure" },
];

export interface ReachabilityRow {
  view: string;
  width: number;
  /** For each control, the test ids of the shell controls that were visible. */
  visible: Record<Control, readonly string[]>;
}

/** Which test ids count as a one-tap control, per control. */
export const CONTROL_TEST_IDS: Record<Control, readonly string[]> = {
  // The rail on desktop; on a phone the World slot or the switcher (#5458).
  graph: ["activity-bar-graph", "phone-bar-world", "world-switcher-graph"],
  search: ["mobile-search-button", "search-input"],
  create: ["header-create-button", "canvas-fab-create"],
};

export function isReachable(row: ReachabilityRow, control: Control): boolean {
  return row.visible[control].length > 0;
}

/** Views and widths where a control is missing. Empty means the rule holds. */
export function failures(
  rows: readonly ReachabilityRow[],
): { view: string; width: number; control: Control }[] {
  return rows.flatMap((row) =>
    CONTROLS.filter((control) => !isReachable(row, control)).map((control) => ({
      view: row.view,
      width: row.width,
      control,
    })),
  );
}

export function renderReachabilityTable(
  rows: readonly ReachabilityRow[],
): string {
  const cell = (row: ReachabilityRow, control: Control) =>
    isReachable(row, control) ? "yes" : "**no**";
  const lines = rows.map(
    (row) =>
      `| ${row.view} | ${row.width} | ${CONTROLS.map((c) => cell(row, c)).join(" | ")} |`,
  );
  const missing = failures(rows);
  return [
    "| View | Width | Graph | Search | Create |",
    "| --- | --- | --- | --- | --- |",
    ...lines,
    "",
    missing.length === 0
      ? "Every probed view meets the one-tap rule."
      : `${missing.length} missing: ${missing
          .map((m) => `${m.view}@${m.width} ${m.control}`)
          .join(", ")}.`,
    "",
  ].join("\n");
}
