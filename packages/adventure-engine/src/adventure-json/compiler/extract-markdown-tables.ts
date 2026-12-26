import { normalizeLookupName } from "./id-allocator";
import type {
  CompilableAdventureTopology,
  CompilableAdventureTopologyClock,
  CompilableClockSpec,
  CompilableClockStepMark,
  CompilableRouteEntry,
  CompilableRouteStatus,
  CompilableRouteSummary,
} from "./types";

interface ParsedPipeTable {
  headers: string[];
  rows: string[][];
  startLine: number;
  endLine: number;
}

export interface DiscoveryTableEntry {
  title: string;
  foundAt: string[];
  opens: string;
}

const MAX_TOPOLOGY_NODES = 12;
const MAX_TOPOLOGY_EDGES = 24;
const MAX_NUMERIC_VALUE = 10_000;
const TABLE_SEP_RE = /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?$/;
const ROUTE_STATUSES = new Set<CompilableRouteStatus>([
  "open",
  "locked",
  "closed-shortcut",
  "alternate-open",
]);

const FRACTION_WORDS: ReadonlyArray<[RegExp, number]> = [
  [/^a\s+quarter\s+of\s+an?\s+(.+)$/i, 0.25],
  [/^half\s+an?\s+(.+)$/i, 0.5],
  [/^three\s+quarters\s+of\s+an?\s+(.+)$/i, 0.75],
];

export function omitUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) out[key] = val;
  }
  return out as T;
}

function splitTableRow(line: string): string[] {
  const inner = line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "");
  return inner
    .split(/(?<!\\)\|/)
    .map((cell) => cell.replace(/\\\|/g, "|").trim());
}

function collectPipeRows(
  lines: readonly string[],
  startRow: number,
  columnCount: number,
): { rows: string[][]; endLine: number } {
  const rows: string[][] = [];
  let endLine = startRow - 1;
  for (let j = startRow; j < lines.length; j += 1) {
    const rowLine = lines[j]!;
    if (!rowLine.trim() || !rowLine.includes("|")) break;
    const cells = splitTableRow(rowLine);
    while (cells.length < columnCount) cells.push("");
    rows.push(cells.slice(0, columnCount));
    endLine = j;
  }
  return { rows, endLine };
}

function readPipeTableAt(
  lines: readonly string[],
  start: number,
): { headers: string[]; rows: string[][]; endLine: number } | null {
  const headerLine = lines[start] ?? "";
  const sepLine = lines[start + 1] ?? "";
  if (!headerLine.includes("|") || !TABLE_SEP_RE.test(sepLine.trim())) {
    return null;
  }
  const headers = splitTableRow(headerLine);
  if (headers.length < 2 || splitTableRow(sepLine).length !== headers.length) {
    return null;
  }
  const { rows, endLine } = collectPipeRows(lines, start + 2, headers.length);
  return { headers, rows, endLine };
}

function extractPipeTables(markdown: string): ParsedPipeTable[] {
  if (!markdown) return [];
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const tables: ParsedPipeTable[] = [];
  for (let i = 0; i < lines.length - 1; i += 1) {
    const table = readPipeTableAt(lines, i);
    if (!table) continue;
    tables.push({ ...table, startLine: i });
    i = table.endLine;
  }
  return tables;
}

export function stripMarkdownTables(markdown: string): string {
  if (!markdown) return "";
  const tables = extractPipeTables(markdown);
  if (tables.length === 0) return markdown.trim();
  const skip = new Set(
    tables.flatMap((t) =>
      Array.from(
        { length: t.endLine - t.startLine + 1 },
        (_, k) => t.startLine + k,
      ),
    ),
  );
  return markdown
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((_, idx) => !skip.has(idx))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function splitPlaceList(raw: string): string[] {
  if (!raw || /^[-—]+$/.test(raw)) return [];
  const sep = raw.includes(";") ? ";" : ",";
  return raw
    .split(sep)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^[-—]+$/.test(s));
}

export function parseDiscoveryTableEntries(
  body: string,
): DiscoveryTableEntry[] {
  const table = extractPipeTables(body).find((t) =>
    t.headers.some((h) => h.toLowerCase() === "discovery"),
  );
  if (!table) return [];
  const cols = new Map(table.headers.map((h, i) => [h.toLowerCase(), i]));
  const cell = (row: readonly string[], key: string) => {
    const idx = cols.get(key);
    return idx !== undefined ? (row[idx]?.trim() ?? "") : "";
  };
  return table.rows.flatMap((row): DiscoveryTableEntry[] => {
    const title = cell(row, "discovery");
    if (!title) return [];
    const foundAt = splitPlaceList(cell(row, "found at"));
    const opensRaw = cell(row, "opens");
    const opens = opensRaw && !/^[-—]+$/.test(opensRaw) ? opensRaw : "";
    return [{ title, foundAt, opens }];
  });
}

function singularUnit(unit: string): string {
  return unit.replace(/(?<=(?:ch|sh|x|ss))es$|(?<!s)s$/, "");
}

function parseFractionCostCell(
  trimmed: string,
): { cost: number; unit: string } | null {
  for (const [pattern, cost] of FRACTION_WORDS) {
    const unit = pattern.exec(trimmed)?.[1]?.trim();
    if (unit) return { cost, unit };
  }
  return null;
}

function parseCostCell(
  raw: string,
  allowZero = false,
): { cost?: number; unit?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  const fraction = parseFractionCostCell(trimmed);
  if (fraction) return fraction;

  const numMatch = /^(\d+(?:\.\d+)?)\s+(.+)$/.exec(trimmed);
  if (!numMatch) return {};
  const cost = finiteNumber(Number(numMatch[1]), allowZero);
  const unit = numMatch[2]?.trim();
  return cost !== undefined && unit ? { cost, unit } : {};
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
  const parsed = parseCostCell(lengthCore, false);
  const unitLasts = lastsMatch?.[1]?.trim();
  return {
    ...parsed,
    ...(unitLasts ? { unitLasts } : {}),
  };
}

function parseStepMarksBody(marksBody: string | undefined): {
  stepMarks?: CompilableClockStepMark[];
  stepMarksUnit?: string;
} {
  if (!marksBody) return {};
  const marksMatch =
    /^([0-9]+(?:\.[0-9]+)?(?:\s*,\s*[0-9]+(?:\.[0-9]+)?)*)(?:\s+(.+))?$/.exec(
      marksBody,
    );
  if (!marksMatch) return {};
  const numbers = marksMatch[1]!.split(",").map((part) => Number(part.trim()));
  if (numbers.some((n) => finiteNumber(n, true) === undefined)) return {};
  return {
    stepMarks: numbers.map((at, index) => ({ step: index + 1, at })),
    stepMarksUnit: cleanString(marksMatch[2]),
  };
}

function parseStepsValue(raw: string): {
  steps?: number;
  stepMarks?: CompilableClockStepMark[];
  stepMarksUnit?: string;
} {
  const trimmed = raw.trim();
  const match = /^(\d+)(?:\s*\(\s*at\s+([^)]+?)\s*\))?\s*$/i.exec(trimmed);
  if (!match) return {};
  const steps = sanitizeSteps(Number(match[1]));
  if (steps === undefined) return {};
  return { steps, ...parseStepMarksBody(cleanString(match[2])) };
}

function isPluralForm(unit: string): boolean {
  const lower = unit.toLowerCase();
  return singularUnit(lower) !== lower;
}

function pickPreferredUnit(
  primary: string | undefined,
  candidates: ReadonlyArray<string | undefined>,
): string | undefined {
  const cleanCandidates = candidates
    .map((u) => u?.trim())
    .filter((u): u is string => Boolean(u));
  if (!primary?.trim()) {
    return cleanCandidates.find(isPluralForm) ?? cleanCandidates[0];
  }
  const base = primary.trim();
  if (isPluralForm(base)) return base;
  const baseSingular = singularUnit(base.toLowerCase());
  const plural = cleanCandidates.find(
    (c) => isPluralForm(c) && singularUnit(c.toLowerCase()) === baseSingular,
  );
  return plural ?? base;
}

function parseEventClockKv(
  kv: ReadonlyMap<string, string>,
): CompilableClockSpec {
  const rawSteps = Number(kv.get("steps"));
  const steps =
    Number.isInteger(rawSteps) && rawSteps >= 1 && rawSteps <= 100
      ? rawSteps
      : undefined;
  const trigger = kv.get("trigger")?.trim() || undefined;
  return omitUndefined({
    mode: "events" as const,
    hasTravelTimes: false,
    steps,
    movedBy: trigger,
  });
}

function parseTimeClockKv(
  kv: ReadonlyMap<string, string>,
): CompilableClockSpec {
  const local = kv.has("travel");
  const lengthInfo = parseLengthCell(kv.get("length") ?? "");
  const stepInfo = parseStepsValue(kv.get("steps") ?? "");
  const fastest = local
    ? {}
    : parseCostCell(kv.get("fastest route") ?? "", true);
  const spare = parseCostCell(kv.get("spare budget") ?? "", true);
  const delay = parseCostCell(kv.get("long delay") ?? "", false);
  const midpointRaw = (kv.get("midpoint turn") ?? "").replace(/^[-−]\s*/, "");
  const midpoint = parseCostCell(midpointRaw, true);

  const unit = pickPreferredUnit(lengthInfo.unit, [
    fastest.unit,
    spare.unit,
    delay.unit,
    stepInfo.stepMarksUnit,
    midpoint.unit,
  ]);

  return omitUndefined({
    mode: "time" as const,
    unit,
    length: lengthInfo.cost,
    unitLasts: lengthInfo.unitLasts,
    steps: stepInfo.steps,
    stepMarks: stepInfo.stepMarks,
    local: local || undefined,
    startsAt: cleanString(kv.get("starts at")),
    climaxAt: cleanString(kv.get("climax at")),
    fastestRouteCost: fastest.cost,
    spareBudget: spare.cost,
    delayCost: delay.cost,
    midpointCost: midpoint.cost,
    hasTravelTimes: !local,
  });
}

/** Parse a `#6420` `| Clock | Value |` table from `## Primary Objective & Pressure`. */
export function parseClockTableFromSection(
  sectionBody: string,
): CompilableClockSpec | null {
  const table = extractPipeTables(sectionBody).find((t) => {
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

function parseRouteStatusCell(raw: string): {
  status: CompilableRouteStatus;
  opensAt?: string;
  gatedBy?: string;
} {
  const trimmed = raw.trim();
  if (/^locked$/i.test(trimmed)) return { status: "locked" };
  const lockedNeeds =
    /^locked\s*(?:\(\s*needs\s+([^)]+?)\s*\)|;\s*needs\s+(.+))$/i.exec(trimmed);
  if (lockedNeeds) {
    const gatedBy = (lockedNeeds[1] ?? lockedNeeds[2])?.trim();
    return { status: "locked", ...(gatedBy ? { gatedBy } : {}) };
  }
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

function parseFastestRouteFooter(sectionBody: string): {
  entryPlace?: string;
  climaxPlace?: string;
  assumesLocksOpen?: boolean;
  fastestRouteCost?: number;
  unit?: string;
} {
  const match =
    /^\*Fastest route(?:\s+from\s+(.+?))?(?:\s+to\s+(.+?))?(\s+\(assuming locked links are open\))?:\s*([^*\n]+?)\.?\*$/im.exec(
      sectionBody,
    );
  if (!match) return {};
  const { cost: fastestRouteCost, unit } = parseCostCell(match[4] ?? "", true);
  return omitUndefined({
    entryPlace: match[1]?.trim() || undefined,
    climaxPlace: match[2]?.trim() || undefined,
    assumesLocksOpen: match[3] ? true : undefined,
    fastestRouteCost,
    unit,
  });
}

/** Parse `#6420` `| From | To | Dir | [Cost |] Status |` and `*Fastest route...*` footer. */
export function parseRoutesTableFromSection(
  sectionBody: string,
): CompilableRouteSummary | null {
  const table = extractPipeTables(sectionBody).find((t) => {
    const lower = t.headers.map((h) => h.toLowerCase());
    return lower.includes("from") && lower.includes("to");
  });
  if (!table) return null;

  const cols = new Map(table.headers.map((h, i) => [h.toLowerCase(), i]));
  const cell = (row: readonly string[], key: string) => {
    const idx = cols.get(key);
    return idx !== undefined ? (row[idx]?.trim() ?? "") : "";
  };
  const hasCostColumn = cols.has("cost");

  const entries: CompilableRouteEntry[] = table.rows.flatMap(
    (row): CompilableRouteEntry[] => {
      const from = cell(row, "from");
      const to = cell(row, "to");
      if (!from || !to) return [];
      const dir = cell(row, "dir") || "↔";
      const { cost, unit } = hasCostColumn
        ? parseCostCell(cell(row, "cost"), false)
        : {};
      const { status, opensAt, gatedBy } = parseRouteStatusCell(
        cell(row, "status") || "Open",
      );
      return [
        omitUndefined({
          from,
          to,
          twoWay: dir === "↔" || dir === "<->",
          cost,
          unit,
          status,
          opensAt,
          gatedBy,
        }),
      ];
    },
  );
  if (entries.length === 0) return null;

  const footer = parseFastestRouteFooter(sectionBody);
  const hasTravelTimes =
    hasCostColumn ||
    entries.some((e) => e.cost !== undefined) ||
    footer.fastestRouteCost !== undefined;
  const unit = hasTravelTimes
    ? pickPreferredUnit(
        footer.unit,
        entries.map((e) => e.unit),
      )
    : undefined;

  return omitUndefined({
    hasTravelTimes,
    unit,
    entryPlace: footer.entryPlace,
    climaxPlace: footer.climaxPlace,
    fastestRouteCost: hasTravelTimes ? footer.fastestRouteCost : undefined,
    assumesLocksOpen: footer.assumesLocksOpen,
    entries,
  });
}

function finiteNumber(value: unknown, allowZero: boolean): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (value > MAX_NUMERIC_VALUE) return undefined;
  if (allowZero ? value < 0 : value <= 0) return undefined;
  return value;
}

function sanitizeSteps(value: unknown): number | undefined {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 100
    ? value
    : undefined;
}

function cleanString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function sanitizeTopologyClock(
  clock: CompilableAdventureTopologyClock | undefined,
): CompilableClockSpec | undefined {
  if (!clock || (clock.mode !== "time" && clock.mode !== "events")) {
    return undefined;
  }
  if (clock.mode === "events") {
    return omitUndefined({
      mode: "events" as const,
      hasTravelTimes: false,
      steps: sanitizeSteps(clock.steps),
      movedBy: cleanString(clock.movedBy),
    });
  }
  const local = typeof clock.local === "boolean" ? clock.local : undefined;
  return omitUndefined({
    mode: "time" as const,
    unit: cleanString(clock.unit),
    length: finiteNumber(clock.length, false),
    unitLasts: cleanString(clock.unitLasts),
    steps: sanitizeSteps(clock.steps),
    local: local ? true : undefined,
    fastestRouteCost: finiteNumber(clock.fastestRouteCost, true),
    spareBudget: finiteNumber(clock.spareBudget, true),
    delayCost: finiteNumber(clock.delayCost, false),
    hasTravelTimes: Boolean(clock.hasTravelTimes) && !local,
  });
}

function mergeClockSpecs(
  parsed: CompilableClockSpec | null,
  topoClock: CompilableClockSpec | undefined,
): CompilableClockSpec | undefined {
  if (!parsed) return topoClock;
  if (!topoClock || parsed.mode !== topoClock.mode) return parsed;
  // Never overwrite Markdown-parsed fields (`startsAt`, `climaxAt`, `midpointCost`, `stepMarks`, etc.).
  return omitUndefined({
    ...topoClock,
    ...parsed,
    hasTravelTimes: parsed.hasTravelTimes,
  });
}

function routePairKey(from: string, to: string): string {
  return `${normalizeLookupName(from)}\0${normalizeLookupName(to)}`;
}

function resolveTopologyEdgeNames(
  edge: CompilableAdventureTopology["edges"][number],
  nodeTitleById: ReadonlyMap<string, string>,
): { from: string; to: string } | null {
  if (
    !edge ||
    typeof edge.from !== "string" ||
    typeof edge.to !== "string" ||
    edge.from === edge.to ||
    !ROUTE_STATUSES.has(edge.status)
  ) {
    return null;
  }
  const from = nodeTitleById.get(edge.from);
  const to = nodeTitleById.get(edge.to);
  return from && to ? { from, to } : null;
}

function sanitizeTopologyEdge(
  edge: CompilableAdventureTopology["edges"][number],
  nodeTitleById: ReadonlyMap<string, string>,
  hasTravelTimes: boolean,
  fallbackUnit: string | undefined,
): CompilableRouteEntry | null {
  const endpoints = resolveTopologyEdgeNames(edge, nodeTitleById);
  if (!endpoints) return null;

  const cost = hasTravelTimes ? finiteNumber(edge.cost, false) : undefined;
  const pastLockCost = hasTravelTimes
    ? finiteNumber(edge.pastLockCost, false)
    : undefined;
  const hasAnyCost = cost !== undefined || pastLockCost !== undefined;

  return omitUndefined({
    ...endpoints,
    twoWay: Boolean(edge.twoWay),
    cost,
    unit: hasAnyCost ? (cleanString(edge.unit) ?? fallbackUnit) : undefined,
    status: edge.status,
    opensAt: cleanString(edge.opensAt),
    gatedBy: cleanString(edge.gatedBy),
    pastLockCost,
  });
}

function buildTopologyEntries(
  topology: CompilableAdventureTopology,
  nodeTitleById: ReadonlyMap<string, string>,
): CompilableRouteEntry[] {
  const hasTravelTimes = Boolean(topology.hasTravelTimes);
  const fallbackUnit = cleanString(topology.unit);
  return topology.edges
    .map((edge) =>
      sanitizeTopologyEdge(edge, nodeTitleById, hasTravelTimes, fallbackUnit),
    )
    .filter((entry): entry is CompilableRouteEntry => entry !== null);
}

function indexTopologyEntries(
  topoEntries: readonly CompilableRouteEntry[],
): Map<string, CompilableRouteEntry> {
  const byPair = new Map<string, CompilableRouteEntry>();
  for (const entry of topoEntries) {
    const forward = routePairKey(entry.from, entry.to);
    if (!byPair.has(forward)) byPair.set(forward, entry);
    if (entry.twoWay) {
      const reverse = routePairKey(entry.to, entry.from);
      if (!byPair.has(reverse)) byPair.set(reverse, entry);
    }
  }
  return byPair;
}

function mergeSingleRouteEntry(
  entry: CompilableRouteEntry,
  topoByPair: ReadonlyMap<string, CompilableRouteEntry>,
): CompilableRouteEntry {
  const fallback = topoByPair.get(routePairKey(entry.from, entry.to));
  if (!fallback) return entry;
  return omitUndefined({
    ...fallback,
    ...entry,
    from: entry.from,
    to: entry.to,
    twoWay: entry.twoWay,
    status: entry.status,
    gatedBy: entry.gatedBy ?? fallback.gatedBy,
    pastLockCost: entry.pastLockCost ?? fallback.pastLockCost,
    opensAt: entry.opensAt ?? fallback.opensAt,
    cost: entry.cost ?? fallback.cost,
    unit: entry.unit ?? fallback.unit,
  });
}

function buildFallbackRouteSummary(
  topology: CompilableAdventureTopology,
  topoEntries: readonly CompilableRouteEntry[],
  topoClock: CompilableClockSpec | undefined,
): CompilableRouteSummary | undefined {
  if (topoEntries.length === 0) return undefined;
  const hasTravelTimes = Boolean(topology.hasTravelTimes);
  const hasLocked = topoEntries.some((e) => e.status === "locked");
  return omitUndefined({
    hasTravelTimes,
    unit: hasTravelTimes ? cleanString(topology.unit) : undefined,
    entryPlace:
      topology.nodes.find((n) => n.isEntry)?.title.trim() || undefined,
    climaxPlace:
      topology.nodes.find((n) => n.isCrucible)?.title.trim() || undefined,
    fastestRouteCost: hasTravelTimes ? topoClock?.fastestRouteCost : undefined,
    assumesLocksOpen: hasLocked ? true : undefined,
    entries: topoEntries,
  });
}

function mergeParsedEntries(
  parsedEntries: readonly CompilableRouteEntry[],
  topoEntries: readonly CompilableRouteEntry[],
): CompilableRouteEntry[] {
  const topoByPair = indexTopologyEntries(topoEntries);
  const seenPairs = new Set<string>();
  const merged = parsedEntries.map((entry) => {
    seenPairs.add(routePairKey(entry.from, entry.to));
    if (entry.twoWay) seenPairs.add(routePairKey(entry.to, entry.from));
    return mergeSingleRouteEntry(entry, topoByPair);
  });
  for (const fallback of topoEntries) {
    const key = routePairKey(fallback.from, fallback.to);
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);
    if (fallback.twoWay)
      seenPairs.add(routePairKey(fallback.to, fallback.from));
    merged.push(fallback);
  }
  return merged;
}

function pickSummaryMeta(
  parsed: CompilableRouteSummary,
  fallback: CompilableRouteSummary | undefined,
) {
  if (!fallback) return {};
  return {
    unit: parsed.unit ?? fallback.unit,
    entryPlace: parsed.entryPlace ?? fallback.entryPlace,
    climaxPlace: parsed.climaxPlace ?? fallback.climaxPlace,
    fastestRouteCost: parsed.fastestRouteCost ?? fallback.fastestRouteCost,
  };
}

function mergeRouteSummaries(
  parsed: CompilableRouteSummary | null,
  topology: CompilableAdventureTopology,
  topoEntries: readonly CompilableRouteEntry[],
  topoClock: CompilableClockSpec | undefined,
): CompilableRouteSummary | undefined {
  const fallback = buildFallbackRouteSummary(topology, topoEntries, topoClock);
  if (!parsed) return fallback;
  return omitUndefined({
    ...parsed,
    ...pickSummaryMeta(parsed, fallback),
    entries: mergeParsedEntries(parsed.entries, topoEntries),
  });
}

/**
 * Merge Markdown-parsed `clockSpec` and `routeSummary` with optional structural
 * `adventureTopology` fallback (used for `/share/[shareId]`), never overwriting
 * Markdown-parsed `startsAt`, `climaxAt`, `midpointCost`, or `stepMarks`.
 */
export function mergeTopologyFallback(
  parsedClock: CompilableClockSpec | null,
  parsedRoutes: CompilableRouteSummary | null,
  topology: CompilableAdventureTopology | undefined,
): {
  clockSpec?: CompilableClockSpec;
  routeSummary?: CompilableRouteSummary;
} {
  if (
    !topology ||
    !Array.isArray(topology.nodes) ||
    !Array.isArray(topology.edges) ||
    topology.nodes.length === 0 ||
    topology.nodes.length > MAX_TOPOLOGY_NODES ||
    topology.edges.length > MAX_TOPOLOGY_EDGES
  ) {
    return omitUndefined({
      clockSpec: parsedClock ?? undefined,
      routeSummary: parsedRoutes ?? undefined,
    });
  }

  const nodeTitleById = new Map<string, string>();
  for (const node of topology.nodes) {
    const id = cleanString(node?.id);
    const title = cleanString(node?.title);
    if (id && title) nodeTitleById.set(id, title);
  }

  const topoClock = sanitizeTopologyClock(topology.clock);
  const topoEntries = buildTopologyEntries(topology, nodeTitleById);

  return omitUndefined({
    clockSpec: mergeClockSpecs(parsedClock, topoClock),
    routeSummary: mergeRouteSummaries(
      parsedRoutes,
      topology,
      topoEntries,
      topoClock,
    ),
  });
}
