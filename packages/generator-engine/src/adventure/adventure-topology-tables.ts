/**
 * Pure Typed Clock, Route & Discovery Markdown Table Helpers (#6420).
 *
 * Kept free of AI, genre-table, skeleton, and Node modules so shared
 * browser/Canvas bundles stay within budget.
 */

import type {
  AdventureClockSpec,
  AdventureRouteEntry,
  AdventureRouteStatus,
  AdventureRouteSummary,
} from "./adventure-scenario-types";

export interface DiscoveryTableRow {
  title: string;
  foundAt: string[];
  opens?: string;
}

export interface ParsedMarkdownTable {
  headers: string[];
  rows: string[][];
  startLine: number;
  endLine: number;
}

export interface GmBriefingFields {
  gmNote?: string;
  hiddenTruth?: string;
  villainMotive?: string;
  midpointTurn?: string;
}

/** One of a plural unit: "watches" is a "watch", "pulses" a "pulse", "days" a "day". */
export function singularUnit(unit: string): string {
  return unit.replace(/(?<=(?:ch|sh|x|ss))es$|(?<!s)s$/, "");
}

/** "1 day", "1 watch", "3 hours", "a quarter of a bell": travel cost wording. */
export function travelCostLabel(cost: number, unit: string): string {
  const singular = singularUnit(unit);
  const article = /^(?:[aeiou]|hour)/i.test(singular) ? "an" : "a";
  if (cost === 0.25) return `a quarter of ${article} ${singular}`;
  if (cost === 0.5) return `half ${article} ${singular}`;
  if (cost === 0.75) return `three quarters of ${article} ${singular}`;
  return `${cost} ${cost === 1 ? singular : unit}`;
}

/** Escape pipe and newline characters so table cells never shift columns. */
export function escapeMarkdownTableCell(value: string): string {
  return value.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
}

/** Unescape a Markdown table cell back to plain text. */
export function unescapeMarkdownTableCell(value: string): string {
  return value.replace(/\\\|/g, "|").trim();
}

function splitMarkdownTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) {
    trimmed = trimmed.slice(0, -1);
  }
  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!;
    if (ch === "\\" && trimmed[i + 1] === "|") {
      current += "\\|";
      i += 1;
    } else if (ch === "|") {
      cells.push(unescapeMarkdownTableCell(current));
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(unescapeMarkdownTableCell(current));
  return cells;
}

function isSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|") || !trimmed.includes("-")) return false;
  return /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?$/.test(trimmed);
}

function collectTableRows(
  lines: readonly string[],
  startRow: number,
  columnCount: number,
): { rows: string[][]; endLine: number } {
  const rows: string[][] = [];
  let endLine = startRow - 1;
  for (let j = startRow; j < lines.length; j += 1) {
    const rowLine = lines[j]!;
    if (!rowLine.trim() || !rowLine.includes("|")) break;
    const cells = splitMarkdownTableRow(rowLine);
    while (cells.length < columnCount) cells.push("");
    rows.push(cells.slice(0, columnCount));
    endLine = j;
  }
  return { rows, endLine };
}

/** Extract all GFM pipe tables from a Markdown string with line spans. */
export function extractMarkdownTables(markdown: string): ParsedMarkdownTable[] {
  if (!markdown) return [];
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const tables: ParsedMarkdownTable[] = [];

  for (let i = 0; i < lines.length - 1; i += 1) {
    const headerLine = lines[i]!;
    const sepLine = lines[i + 1]!;
    if (!headerLine.includes("|") || !isSeparatorLine(sepLine)) continue;

    const headers = splitMarkdownTableRow(headerLine);
    const sepCells = splitMarkdownTableRow(sepLine);
    if (headers.length < 2 || sepCells.length !== headers.length) continue;

    const { rows, endLine } = collectTableRows(lines, i + 2, headers.length);
    tables.push({ headers, rows, startLine: i, endLine });
    i = endLine;
  }

  return tables;
}

/** Parse the first GFM pipe table found in `markdown`, or return null. */
export function parseMarkdownTable(
  markdown: string,
): { headers: string[]; rows: string[][] } | null {
  const first = extractMarkdownTables(markdown)[0];
  return first ? { headers: first.headers, rows: first.rows } : null;
}

/** Strip GFM pipe tables from prose (used before clamping objective text). */
export function stripMarkdownTables(markdown: string): string {
  if (!markdown) return "";
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const tables = extractMarkdownTables(markdown);
  if (tables.length === 0) return markdown.trim();

  const skip = new Set<number>();
  for (const table of tables) {
    for (let k = table.startLine; k <= table.endLine; k += 1) {
      skip.add(k);
    }
  }
  return lines
    .filter((_, idx) => !skip.has(idx))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function buildEventClockRows(
  spec: AdventureClockSpec,
): Array<[string, string]> {
  const rows: Array<[string, string]> = [["Mode", "Events"]];
  if (spec.steps) rows.push(["Steps", String(spec.steps)]);
  rows.push([
    "Trigger",
    spec.movedBy?.trim() || "Named story events (or important failures)",
  ]);
  rows.push(["Travel & rest", "Does not advance on travel or rest"]);
  return rows;
}

function formatClockStepsValue(spec: AdventureClockSpec): string | undefined {
  if (!spec.steps) return undefined;
  if (spec.stepMarks?.length && spec.unit) {
    const marks = spec.stepMarks.map((m) => m.at).join(", ");
    return `${spec.steps} (at ${marks} ${spec.unit})`;
  }
  return String(spec.steps);
}

function buildTimeClockRows(spec: AdventureClockSpec): Array<[string, string]> {
  const rows: Array<[string, string]> = [["Mode", "Time"]];
  const push = (label: string, val: string | undefined) => {
    if (val) rows.push([label, val]);
  };
  const costRow = (amount: number | undefined, prefix = "") =>
    amount !== undefined && spec.unit
      ? `${prefix}${travelCostLabel(amount, spec.unit)}`
      : undefined;

  push("Starts at", spec.startsAt);
  if (spec.length !== undefined && spec.unit) {
    const lasts = spec.unitLasts ? ` (${spec.unitLasts} each)` : "";
    rows.push(["Length", `${travelCostLabel(spec.length, spec.unit)}${lasts}`]);
  }
  push("Steps", formatClockStepsValue(spec));
  if (spec.local) {
    rows.push(["Travel", "Local sites (travel uses negligible time)"]);
  } else if (spec.hasTravelTimes) {
    push("Fastest route", costRow(spec.fastestRouteCost));
  }
  push("Spare budget", costRow(spec.spareBudget));
  push("Long delay", costRow(spec.delayCost));
  push("Midpoint turn", costRow(spec.midpointCost, "-"));
  return rows;
}

/** Render a compact Markdown table for `AdventureClockSpec` (empty when omitted). */
export function renderClockTable(spec: AdventureClockSpec | undefined): string {
  if (!spec) return "";
  const rows =
    spec.mode === "events"
      ? buildEventClockRows(spec)
      : buildTimeClockRows(spec);

  return [
    "| Clock | Value |",
    "|---|---|",
    ...rows.map(
      ([k, v]) =>
        `| ${escapeMarkdownTableCell(k)} | ${escapeMarkdownTableCell(v)} |`,
    ),
  ].join("\n");
}

function formatRouteStatus(entry: AdventureRouteEntry): string {
  switch (entry.status) {
    case "locked":
      return "Locked";
    case "closed-shortcut":
      return entry.opensAt
        ? `Closed until ${entry.opensAt}`
        : "Closed shortcut";
    case "alternate-open":
      return "Alternate (open)";
    case "open":
    default:
      return "Open";
  }
}

/** Render a compact Routes Markdown table, omitting Cost when `hasTravelTimes === false`. */
export function renderRoutesTable(
  summary: AdventureRouteSummary | undefined,
): string {
  if (!summary || summary.entries.length === 0) return "";

  const timed = summary.hasTravelTimes;
  const header = timed
    ? "| From | To | Dir | Cost | Status |"
    : "| From | To | Dir | Status |";
  const sep = timed ? "|---|---|---|---|---|" : "|---|---|---|---|";

  const rows = summary.entries.map((entry) => {
    const dir = entry.twoWay ? "↔" : "→";
    const status = formatRouteStatus(entry);
    if (!timed) {
      return `| ${escapeMarkdownTableCell(entry.from)} | ${escapeMarkdownTableCell(entry.to)} | ${dir} | ${escapeMarkdownTableCell(status)} |`;
    }
    const unit = entry.unit ?? summary.unit;
    const costText =
      entry.cost !== undefined && unit ? travelCostLabel(entry.cost, unit) : "";
    return `| ${escapeMarkdownTableCell(entry.from)} | ${escapeMarkdownTableCell(entry.to)} | ${dir} | ${escapeMarkdownTableCell(costText)} | ${escapeMarkdownTableCell(status)} |`;
  });

  const openNote = summary.assumesLocksOpen
    ? " (assuming locked links are open)"
    : "";
  let footer = "";
  if (timed && summary.fastestRouteCost !== undefined && summary.unit) {
    const from = summary.entryPlace ? ` from ${summary.entryPlace}` : "";
    const to = summary.climaxPlace ? ` to ${summary.climaxPlace}` : "";
    footer = `\n\n*Fastest route${from}${to}${openNote}: ${travelCostLabel(summary.fastestRouteCost, summary.unit)}.*`;
  } else if (!timed && summary.quickestApproachFrom && summary.climaxPlace) {
    footer = `\n\n*Quickest way into ${summary.climaxPlace}${openNote}: from ${summary.quickestApproachFrom}.*`;
  }

  return `${[header, sep, ...rows].join("\n")}${footer}`;
}

/** Render a compact Discovery wiring table, or empty string when no row has places/opens. */
export function renderDiscoveryTable(
  rows: readonly DiscoveryTableRow[],
): string {
  const populated = rows.filter(
    (r) =>
      r.title.trim() &&
      (r.foundAt.some((f) => f.trim().length > 0) || Boolean(r.opens?.trim())),
  );
  if (populated.length === 0) return "";

  const lines = [
    "| Discovery | Found at | Opens |",
    "|---|---|---|",
    ...populated.map((r) => {
      const places = r.foundAt
        .map((f) => f.trim())
        .filter(Boolean)
        .join(", ");
      const opens = r.opens?.trim() ?? "";
      return `| ${escapeMarkdownTableCell(r.title)} | ${escapeMarkdownTableCell(places)} | ${escapeMarkdownTableCell(opens)} |`;
    }),
  ];
  return lines.join("\n");
}

const FRACTION_WORDS: ReadonlyArray<[RegExp, number]> = [
  [/^a\s+quarter\s+of\s+an?\s+(.+)$/i, 0.25],
  [/^half\s+an?\s+(.+)$/i, 0.5],
  [/^three\s+quarters\s+of\s+an?\s+(.+)$/i, 0.75],
];

function parseCostCell(raw: string): { cost?: number; unit?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  for (const [pattern, cost] of FRACTION_WORDS) {
    const match = pattern.exec(trimmed);
    if (match?.[1]) {
      return { cost, unit: match[1].trim() };
    }
  }
  const numMatch = /^(\d+(?:\.\d+)?)\s+(.+)$/.exec(trimmed);
  if (numMatch) {
    const cost = Number(numMatch[1]);
    if (Number.isFinite(cost) && cost > 0) {
      return { cost, unit: numMatch[2]!.trim() };
    }
  }
  return {};
}

function parseRouteStatusCell(raw: string): {
  status: AdventureRouteStatus;
  opensAt?: string;
} {
  const trimmed = raw.trim();
  if (/^locked$/i.test(trimmed)) return { status: "locked" };
  const closedMatch = /^closed\s+until\s+(.+)$/i.exec(trimmed);
  if (closedMatch?.[1]) {
    return { status: "closed-shortcut", opensAt: closedMatch[1].trim() };
  }
  if (/^closed\s+shortcut$/i.test(trimmed)) {
    return { status: "closed-shortcut" };
  }
  if (/^alternate\b/i.test(trimmed)) return { status: "alternate-open" };
  return { status: "open" };
}

function headerIndexMap(headers: readonly string[]): Map<string, number> {
  return new Map(headers.map((h, i) => [h.toLowerCase(), i]));
}

function cellAt(
  row: readonly string[],
  cols: ReadonlyMap<string, number>,
  name: string,
): string {
  const i = cols.get(name);
  return i !== undefined ? (row[i]?.trim() ?? "") : "";
}

/** Parse a `| From | To | Dir | [Cost |] Status |` Routes table back into entries. */
export function parseRoutesTable(sectionBody: string): AdventureRouteEntry[] {
  const table = extractMarkdownTables(sectionBody).find((t) => {
    const lower = t.headers.map((h) => h.toLowerCase());
    return lower.includes("from") && lower.includes("to");
  });
  if (!table) return [];

  const cols = headerIndexMap(table.headers);
  return table.rows.flatMap((row): AdventureRouteEntry[] => {
    const from = cellAt(row, cols, "from");
    const to = cellAt(row, cols, "to");
    if (!from || !to) return [];
    const dirCell = cellAt(row, cols, "dir") || "↔";
    const { cost, unit } = parseCostCell(cellAt(row, cols, "cost"));
    const { status, opensAt } = parseRouteStatusCell(
      cellAt(row, cols, "status") || "Open",
    );
    return [
      {
        from,
        to,
        twoWay: dirCell === "↔" || dirCell === "<->",
        ...(cost !== undefined ? { cost } : {}),
        ...(unit ? { unit } : {}),
        status,
        ...(opensAt ? { opensAt } : {}),
      },
    ];
  });
}

function splitPlaceList(raw: string): string[] {
  if (!raw || /^[-—]+$/.test(raw)) return [];
  const sep = raw.includes(";") ? ";" : ",";
  return raw
    .split(sep)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^[-—]+$/.test(s));
}

/** Parse a `| Discovery | Found at | Opens |` table into structured rows. */
export function parseDiscoveryTable(sectionBody: string): DiscoveryTableRow[] {
  const table = extractMarkdownTables(sectionBody).find((t) =>
    t.headers.some((h) => h.toLowerCase() === "discovery"),
  );
  if (!table) return [];

  const cols = headerIndexMap(table.headers);
  return table.rows.flatMap((row): DiscoveryTableRow[] => {
    const title = cellAt(row, cols, "discovery");
    if (!title) return [];
    const foundAt = splitPlaceList(cellAt(row, cols, "found at"));
    const opensRaw = cellAt(row, cols, "opens");
    const opens = opensRaw && !/^[-—]+$/.test(opensRaw) ? opensRaw : "";
    return [{ title, foundAt, ...(opens ? { opens } : {}) }];
  });
}

function parseEventClockKv(
  kv: ReadonlyMap<string, string>,
): Partial<AdventureClockSpec> {
  const stepsNum = Number(kv.get("steps"));
  const trigger = kv.get("trigger");
  return {
    mode: "events",
    hasTravelTimes: false,
    ...(Number.isInteger(stepsNum) && stepsNum > 0 ? { steps: stepsNum } : {}),
    ...(trigger ? { movedBy: trigger } : {}),
  };
}

function parseLengthCell(lengthText: string): {
  cost?: number;
  unit?: string;
  unitLasts?: string;
} {
  const lastsMatch = /\(([^)]+?)\s+each\)$/i.exec(lengthText);
  const lengthCore = lastsMatch
    ? lengthText.slice(0, lastsMatch.index).trim()
    : lengthText;
  const parsed = parseCostCell(lengthCore);
  return {
    ...parsed,
    ...(lastsMatch?.[1] ? { unitLasts: lastsMatch[1].trim() } : {}),
  };
}

function parseTimeClockKv(
  kv: ReadonlyMap<string, string>,
): Partial<AdventureClockSpec> {
  const {
    cost: length,
    unit,
    unitLasts,
  } = parseLengthCell(kv.get("length") ?? "");
  const local = kv.has("travel");
  const stepsCount = /^(\d+)/.exec(kv.get("steps") ?? "")?.[1];
  const out: Partial<AdventureClockSpec> = {
    mode: "time",
    hasTravelTimes: !local,
  };
  if (local) out.local = true;
  const startsAt = kv.get("starts at");
  if (startsAt) out.startsAt = startsAt;
  if (length !== undefined) out.length = length;
  if (unit) out.unit = unit;
  if (unitLasts) out.unitLasts = unitLasts;
  if (stepsCount) out.steps = Number(stepsCount);
  const metricKeys = [
    ["fastest route", "fastestRouteCost"],
    ["spare budget", "spareBudget"],
    ["long delay", "delayCost"],
  ] as const;
  for (const [kvKey, field] of metricKeys) {
    const val = parseCostCell(kv.get(kvKey) ?? "").cost;
    if (val !== undefined) out[field] = val;
  }
  return out;
}

/** Parse a `| Clock | Value |` table into partial `AdventureClockSpec` metadata. */
export function parseClockTable(
  sectionBody: string,
): Partial<AdventureClockSpec> | null {
  const table = extractMarkdownTables(sectionBody).find((t) => {
    const lower = t.headers.map((h) => h.toLowerCase());
    return lower.includes("clock") && lower.includes("value");
  });
  if (!table) return null;

  const kv = new Map<string, string>();
  for (const row of table.rows) {
    const key = row[0]?.trim().toLowerCase();
    const val = row[1]?.trim();
    if (key && val) kv.set(key, val);
  }
  const modeRaw = kv.get("mode")?.toLowerCase();
  if (modeRaw === "events") return parseEventClockKv(kv);
  if (modeRaw === "time") return parseTimeClockKv(kv);
  return null;
}

const BRIEFING_LABEL_RE =
  /(?:^|\n)\s*(?:[-*]\s+)?\*\*(GM Note|Hidden Truth|Villain Motive|Midpoint Turn)(?::\*\*|\*\*:)[ \t]*/gi;

/**
 * Split a `## GM Briefing` (or legacy `### Hidden Truth & Midpoint Turn`) body
 * into its structured GM-only fields.
 */
export function splitGmBriefingSection(body: string): GmBriefingFields {
  if (!body || !body.trim()) return {};
  const normalized = body.replace(/\r\n/g, "\n").trim();
  const matches = [...normalized.matchAll(BRIEFING_LABEL_RE)];
  if (matches.length === 0) {
    return { hiddenTruth: normalized };
  }

  const result: GmBriefingFields = {};
  const lead = normalized.slice(0, matches[0]!.index!).trim();
  if (lead) result.hiddenTruth = lead;

  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i]!;
    const label = m[1]!.toLowerCase();
    const start = m.index! + m[0].length;
    const end = matches[i + 1]?.index ?? normalized.length;
    const value = normalized.slice(start, end).trim();
    if (!value) continue;

    if (label === "gm note") result.gmNote = value;
    else if (label === "hidden truth") result.hiddenTruth = value;
    else if (label === "villain motive") result.villainMotive = value;
    else if (label === "midpoint turn") result.midpointTurn = value;
  }

  return result;
}
