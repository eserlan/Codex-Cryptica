import { updateMarkdownFence } from "./generator-markdown-sections.js";

/**
 * Generator slugs eligible for the #6422 GM spoiler shield & structured
 * collapsible module view. Excludes `one-shot-adventure-generator`.
 */
export const ADVENTURE_SPOILER_SLUGS = new Set([
  "adventure-generator",
  "adventure-idea-generator",
]);

export function isAdventureSpoilerSlug(slug?: string | null): boolean {
  return Boolean(slug && ADVENTURE_SPOILER_SLUGS.has(slug));
}

export const ADVENTURE_SPOILER_COPY = {
  toggleHide: "Hide GM Spoilers",
  toggleShow: "Show GM Spoilers",
  toggleHelp:
    "Visual only — hides GM Briefing and NPC secrets. Clues, climax, and outcomes stay visible.",
  shareReveal: "Reveal GM material (Spoilers)",
  shareHide: "Hide GM material again",
  shareNote:
    "Visual only — the full module text is sent to this browser. This gate prevents accidental spoilers, not deliberate inspection.",
} as const;

export type AdventureSectionKey =
  | "initial-situation"
  | "primary-objective"
  | "adventure-hooks"
  | "gm-briefing"
  | "key-locations"
  | "important-npcs"
  | "threats"
  | "clues-discoveries"
  | "escalation-beats"
  | "climax-crucible"
  | "play-updates"
  | "complications"
  | "rewards"
  | "outcomes";

export interface ParsedAdventureSection {
  id: string;
  key: AdventureSectionKey | "other";
  level: 2 | 3;
  heading: string;
  body: string;
  markdown: string;
  collapsible: boolean;
  itemCount: number | null;
}

export interface ParsedAdventureModule {
  preamble: string;
  sections: ParsedAdventureSection[];
  setupSections: ParsedAdventureSection[];
  gmBriefing: ParsedAdventureSection | null;
  bodySections: ParsedAdventureSection[];
}

export interface GmBriefingDisplayFields {
  gmNote?: string;
  hiddenTruth?: string;
  villainMotive?: string;
  midpointTurn?: string;
  extraNotes?: string;
}

const HEADING_MAP: Record<
  string,
  { key: AdventureSectionKey; collapsible: boolean }
> = {
  "initial situation": { key: "initial-situation", collapsible: false },
  "primary objective & pressure": {
    key: "primary-objective",
    collapsible: false,
  },
  "adventure hooks": { key: "adventure-hooks", collapsible: false },
  "gm briefing": { key: "gm-briefing", collapsible: false },
  "key locations": { key: "key-locations", collapsible: false },
  "important npcs & factions": { key: "important-npcs", collapsible: false },
  "threats & antagonists": { key: "threats", collapsible: true },
  "clues, secrets & discoveries": {
    key: "clues-discoveries",
    collapsible: true,
  },
  "escalation & act beats": { key: "escalation-beats", collapsible: true },
  "climax crucible": { key: "climax-crucible", collapsible: true },
  "play updates & table choices": { key: "play-updates", collapsible: true },
  "complications & escalating pressures": {
    key: "complications",
    collapsible: true,
  },
  "rewards & stakes": { key: "rewards", collapsible: true },
  "possible outcomes": { key: "outcomes", collapsible: true },
};

const SETUP_ORDER: readonly AdventureSectionKey[] = [
  "initial-situation",
  "primary-objective",
  "adventure-hooks",
];

const SETUP_KEYS = new Set<AdventureSectionKey>(SETUP_ORDER);

const RAIL_COLLAPSIBLE_KEYS = new Set<AdventureSectionKey>([
  "play-updates",
  "complications",
  "rewards",
  "outcomes",
  "threats",
  "clues-discoveries",
  "escalation-beats",
  "climax-crucible",
]);

interface ScannedHeading {
  level: 2 | 3;
  heading: string;
  start: number;
  bodyStart: number;
}

function normalizeNewlines(value: string): string {
  return value.replace(/\r\n/g, "\n");
}

function slugifyHeading(heading: string, fallback: string): string {
  const slug = heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || fallback;
}

function scanMarkdownHeadings(markdown: string): ScannedHeading[] {
  const normalized = normalizeNewlines(markdown);
  const lines = normalized.split("\n");
  const results: ScannedHeading[] = [];
  let fence: string | null = null;
  let offset = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const lineBreak = i < lines.length - 1 ? 1 : 0;
    const nextFence = updateMarkdownFence(line, fence);
    if (nextFence !== fence) {
      fence = nextFence;
    } else if (fence === null) {
      const match = /^(#{2,3})[ \t]+(.+?)\s*$/.exec(line);
      if (match) {
        results.push({
          level: match[1]!.length as 2 | 3,
          heading: match[2]!.trim(),
          start: offset,
          bodyStart: offset + line.length + lineBreak,
        });
      }
    }
    offset += line.length + lineBreak;
  }

  return results;
}

/**
 * True iff the Markdown matches a #6420 structured adventure:
 * contains `## Initial Situation` AND `## Primary Objective & Pressure` AND
 * (`## GM Briefing` OR `## Adventure Hooks`) outside fenced code blocks.
 * Excludes legacy ADVENTURE_DRAFT (`###`) and one-shot-adventure-generator.
 */
export function isStructuredAdventureMarkdown(markdown: string): boolean {
  if (!markdown.trim()) return false;
  const h2 = new Set(
    scanMarkdownHeadings(markdown)
      .filter((entry) => entry.level === 2)
      .map((entry) => entry.heading.toLowerCase()),
  );
  return (
    h2.has("initial situation") &&
    h2.has("primary objective & pressure") &&
    (h2.has("gm briefing") || h2.has("adventure hooks"))
  );
}

function isSectionCollapsible(
  mapped: { key: AdventureSectionKey; collapsible: boolean } | undefined,
  railMode: boolean,
): boolean {
  if (!mapped) return false;
  return railMode ? RAIL_COLLAPSIBLE_KEYS.has(mapped.key) : mapped.collapsible;
}

function buildParsedSection(params: {
  cur: ScannedHeading;
  index: number;
  end: number;
  normalized: string;
  railMode: boolean;
  usedIds: Map<string, number>;
}): ParsedAdventureSection {
  const { cur, index, end, normalized, railMode, usedIds } = params;
  const body = normalized.slice(cur.bodyStart, end).trim();
  const mapped = HEADING_MAP[cur.heading.toLowerCase()];
  const key: AdventureSectionKey | "other" = mapped?.key ?? "other";
  const collapsible = isSectionCollapsible(mapped, railMode);
  const baseId = mapped
    ? mapped.key
    : slugifyHeading(cur.heading, `section-${index + 1}`);
  const seenCount = usedIds.get(baseId) ?? 0;
  usedIds.set(baseId, seenCount + 1);
  const id = seenCount === 0 ? baseId : `${baseId}-${seenCount + 1}`;

  return {
    id,
    key,
    level: cur.level,
    heading: cur.heading,
    body,
    markdown: normalized.slice(cur.start, end).trim(),
    collapsible,
    itemCount: collapsible ? countSectionItems({ key, body }) : null,
  };
}

function extractSections(
  markdown: string,
  railMode: boolean,
): { preamble: string; sections: ParsedAdventureSection[] } {
  const normalized = normalizeNewlines(markdown).trim();
  if (!normalized) return { preamble: "", sections: [] };

  const headings = scanMarkdownHeadings(normalized);
  if (headings.length === 0) {
    return { preamble: normalized, sections: [] };
  }

  const preamble = normalized.slice(0, headings[0]!.start).trim();
  const usedIds = new Map<string, number>();
  const sections = headings.map((cur, index) =>
    buildParsedSection({
      cur,
      index,
      end: headings[index + 1]?.start ?? normalized.length,
      normalized,
      railMode,
      usedIds,
    }),
  );

  return { preamble, sections };
}

export function parseAdventureModuleSections(
  markdown: string,
): ParsedAdventureModule {
  const { preamble, sections } = extractSections(markdown, false);
  const setupByKey = new Map<AdventureSectionKey, ParsedAdventureSection>();
  let gmBriefing: ParsedAdventureSection | null = null;
  const bodySections: ParsedAdventureSection[] = [];

  for (const section of sections) {
    if (
      section.key !== "other" &&
      SETUP_KEYS.has(section.key) &&
      !setupByKey.has(section.key)
    ) {
      setupByKey.set(section.key, section);
    } else if (section.key === "gm-briefing" && gmBriefing === null) {
      if (section.body.trim()) gmBriefing = section;
    } else {
      bodySections.push(section);
    }
  }

  const setupSections = SETUP_ORDER.map((key) => setupByKey.get(key)).filter(
    (s): s is ParsedAdventureSection => Boolean(s),
  );

  return {
    preamble,
    sections,
    setupSections,
    gmBriefing,
    bodySections,
  };
}

export function parseAdventureRailSections(
  lore: string,
): ParsedAdventureSection[] {
  const { preamble, sections } = extractSections(lore, true);
  if (!preamble) return sections;
  return [
    {
      id: "rail-preamble",
      key: "other",
      level: 3,
      heading: "",
      body: preamble,
      markdown: preamble,
      collapsible: false,
      itemCount: null,
    },
    ...sections,
  ];
}

const BRIEFING_LABEL_RE =
  /(?:^|\n)\s*(?:[-*]\s+)?\*\*(GM Note|Hidden Truth|Villain Motive|Midpoint Turn)(?::\*\*|\*\*:)[ \t]*/gi;

const BRIEFING_FIELD_MAP: Record<
  string,
  Exclude<keyof GmBriefingDisplayFields, "extraNotes">
> = {
  "gm note": "gmNote",
  "hidden truth": "hiddenTruth",
  "villain motive": "villainMotive",
  "midpoint turn": "midpointTurn",
};

export function splitGmBriefingForDisplay(
  body: string,
): GmBriefingDisplayFields {
  const normalized = normalizeNewlines(body).trim();
  if (!normalized) return {};
  const matches = [...normalized.matchAll(BRIEFING_LABEL_RE)];
  if (matches.length === 0) return { hiddenTruth: normalized };

  const result: GmBriefingDisplayFields = {};
  for (let i = 0; i < matches.length; i += 1) {
    const cur = matches[i]!;
    const key = BRIEFING_FIELD_MAP[cur[1]!.toLowerCase()];
    const text = normalized
      .slice(
        cur.index! + cur[0].length,
        matches[i + 1]?.index ?? normalized.length,
      )
      .trim();
    if (key && text) result[key] = text;
  }

  const lead = normalized.slice(0, matches[0]!.index!).trim();
  if (lead) {
    if (!result.hiddenTruth) result.hiddenTruth = lead;
    else result.extraNotes = lead;
  }
  return result;
}

const NPC_SECRET_LINE_RE = /^([ \t]*[-*]\s+)\*\*Secret(?::\*\*|\*\*:).*$/i;
const NPC_SECRET_LEVERAGE_RE =
  /^([ \t]*[-*]\s+)\*\*Secret & Leverage(?::\*\*|\*\*:)\s*(.+)$/i;
const LEVERAGE_SPLIT_RE = /\|\s*Leverage:\s*(.+)$/i;

function leadingIndentWidth(line: string): number {
  let width = 0;
  for (const ch of line) {
    if (ch === " ") width += 1;
    else if (ch === "\t") width += 2;
    else break;
  }
  return width;
}

type NpcLineAction =
  | { kind: "keep" }
  | { kind: "drop"; indent: number }
  | { kind: "replace"; line: string };

function classifyNpcLine(line: string): NpcLineAction {
  if (NPC_SECRET_LINE_RE.test(line)) {
    return { kind: "drop", indent: leadingIndentWidth(line) };
  }
  const legacy = NPC_SECRET_LEVERAGE_RE.exec(line);
  if (!legacy) return { kind: "keep" };
  const leverage = LEVERAGE_SPLIT_RE.exec(legacy[2]!)?.[1]?.trim();
  return leverage
    ? { kind: "replace", line: `${legacy[1]!}**Leverage:** ${leverage}` }
    : { kind: "drop", indent: leadingIndentWidth(line) };
}

interface NpcFilterState {
  fence: string | null;
  skippingIndent: number | null;
}

function stepNpcLine(line: string, state: NpcFilterState, out: string[]): void {
  const nextFence = updateMarkdownFence(line, state.fence);
  if (nextFence !== state.fence) {
    state.fence = nextFence;
    state.skippingIndent = null;
    out.push(line);
    return;
  }
  if (state.fence !== null) {
    out.push(line);
    return;
  }
  if (
    state.skippingIndent !== null &&
    line.trim() !== "" &&
    leadingIndentWidth(line) > state.skippingIndent
  ) {
    return;
  }
  state.skippingIndent = null;

  const action = classifyNpcLine(line);
  if (action.kind === "drop") state.skippingIndent = action.indent;
  else if (action.kind === "replace") out.push(action.line);
  else out.push(line);
}

/**
 * Display-only filter applied to `## Important NPCs & Factions` when GM
 * Spoilers are hidden. Strips `- **Secret:**` bullets (plus deeper-indented
 * continuation lines) and splits legacy `- **Secret & Leverage:**` bullets so
 * only `- **Leverage:**` remains visible.
 */
export function hideNpcSecretsFromMarkdown(body: string): string {
  if (!body) return "";
  const out: string[] = [];
  const state: NpcFilterState = { fence: null, skippingIndent: null };
  for (const line of normalizeNewlines(body).split("\n")) {
    stepNpcLine(line, state, out);
  }
  return out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const TABLE_SEPARATOR_RE =
  /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*(?::?-{3,}:?\s*\|?)?\s*$/;
const ROUTES_FOOTER_RE = /^\*(?:Fastest route|Quickest way)\b[^*]*\*\.?$/i;
const PROSE_ROUTES_RE = /^\s*(?:[-*]\s+)?\*\*Routes(?::\*\*|\*\*:)/i;
const PROSE_ROUTES_STOP_RE =
  /^(?:\||#{1,6}\s+|\*\*(?:Clock|Primary Objective))/i;

interface PipeTableBlock {
  startLine: number;
  endLine: number;
  headers: string[];
  dataRowCount: number;
}

function parsePipeCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function extractPipeTables(lines: readonly string[]): PipeTableBlock[] {
  const tables: PipeTableBlock[] = [];
  let fence: string | null = null;

  for (let i = 0; i < lines.length - 1; i += 1) {
    const line = lines[i]!;
    const nextFence = updateMarkdownFence(line, fence);
    if (nextFence !== fence) {
      fence = nextFence;
      continue;
    }
    if (
      fence !== null ||
      !line.includes("|") ||
      !TABLE_SEPARATOR_RE.test(lines[i + 1]!)
    ) {
      continue;
    }

    let end = i + 1;
    let dataRowCount = 0;
    while (
      end + 1 < lines.length &&
      lines[end + 1]!.trim() &&
      lines[end + 1]!.includes("|")
    ) {
      end += 1;
      dataRowCount += 1;
    }
    tables.push({
      startLine: i,
      endLine: end,
      headers: parsePipeCells(line),
      dataRowCount,
    });
    i = end;
  }

  return tables;
}

function markRoutesTables(lines: readonly string[], skip: Set<number>): void {
  for (const table of extractPipeTables(lines)) {
    const lower = table.headers.map((h) => h.toLowerCase());
    if (
      !lower.includes("from") ||
      !lower.includes("to") ||
      !lower.includes("dir")
    ) {
      continue;
    }
    for (let k = table.startLine; k <= table.endLine; k += 1) skip.add(k);
    const afterTable = table.endLine + 1;
    const candidate =
      lines[afterTable]?.trim() === "" ? afterTable + 1 : afterTable;
    if (
      candidate < lines.length &&
      ROUTES_FOOTER_RE.test(lines[candidate]!.trim())
    ) {
      skip.add(candidate);
    }
  }
}

interface ProseRoutesState {
  fence: string | null;
  inProseRoutes: boolean;
}

function stepProseRoutesLine(
  line: string,
  index: number,
  state: ProseRoutesState,
  skip: Set<number>,
): void {
  const nextFence = updateMarkdownFence(line, state.fence);
  if (nextFence !== state.fence) {
    state.fence = nextFence;
    state.inProseRoutes = false;
    return;
  }
  if (state.fence !== null || skip.has(index)) {
    state.inProseRoutes = false;
    return;
  }
  const trimmed = line.trim();
  if (ROUTES_FOOTER_RE.test(trimmed)) {
    skip.add(index);
    state.inProseRoutes = false;
    return;
  }
  if (PROSE_ROUTES_RE.test(line)) {
    skip.add(index);
    state.inProseRoutes = true;
    return;
  }
  if (state.inProseRoutes && trimmed && !PROSE_ROUTES_STOP_RE.test(trimmed)) {
    skip.add(index);
    return;
  }
  state.inProseRoutes = false;
}

function markProseRoutes(lines: readonly string[], skip: Set<number>): void {
  const state: ProseRoutesState = { fence: null, inProseRoutes: false };
  for (let i = 0; i < lines.length; i += 1) {
    stepProseRoutesLine(lines[i]!, i, state, skip);
  }
}

/**
 * Remove Routes pipe tables (`From | To | Dir`), trailing `*Fastest route...*`
 * footers, and legacy prose `**Routes:**` paragraphs from
 * `## Primary Objective & Pressure` before reveal on `/share/[shareId]`.
 */
export function stripRoutesFromObjectiveBody(body: string): string {
  if (!body) return "";
  const lines = normalizeNewlines(body).split("\n");
  const skip = new Set<number>();
  markRoutesTables(lines, skip);
  markProseRoutes(lines, skip);

  return lines
    .filter((_, idx) => !skip.has(idx))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function countTopLevelBullets(lines: readonly string[]): number {
  let fence: string | null = null;
  let count = 0;
  for (const line of lines) {
    const nextFence = updateMarkdownFence(line, fence);
    if (nextFence !== fence) fence = nextFence;
    else if (fence === null && /^[-*]\s+\S/.test(line)) count += 1;
  }
  return count;
}

function countDiscoveryTableRows(lines: readonly string[]): number | null {
  for (const table of extractPipeTables(lines)) {
    const hasDiscovery = table.headers.some(
      (h) => h.toLowerCase() === "discovery",
    );
    if (hasDiscovery && table.dataRowCount > 0) return table.dataRowCount;
  }
  return null;
}

export function countSectionItems(section: {
  key: string;
  body: string;
}): number | null {
  if (!section.body.trim()) return null;
  const lines = normalizeNewlines(section.body).split("\n");
  const bullets = countTopLevelBullets(lines);
  if (bullets > 0) return bullets;
  return section.key === "clues-discoveries"
    ? countDiscoveryTableRows(lines)
    : null;
}

export function getIsDesktopViewport(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return true;
  }
  return !window.matchMedia("(max-width: 1023px)").matches;
}

export function subscribeDesktopViewport(
  onChange: (isDesktop: boolean) => void,
): () => void {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    onChange(true);
    return () => {};
  }
  const media = window.matchMedia("(max-width: 1023px)");
  const notify = () => onChange(!media.matches);
  notify();
  if (!media.addEventListener) {
    media.addListener(notify);
    return () => media.removeListener(notify);
  }
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}
