import { normalizeLookupName } from "./id-allocator";
import type {
  CompilableAct,
  CompilableAdventureGraph,
  CompilableAdventureNode,
  CompilableClimaxSetPiece,
  CompilableDiscoveryCard,
  CompilableEscalationBeat,
  CompilableHorizonSketch,
  CompilableLocationCard,
  CompilableNpcCard,
  CompilableThreatCard,
} from "./types";

export interface ParsedCardBlock {
  header: string;
  subBullets: Map<string, string>;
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

const TABLE_SEP_RE = /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?$/;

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
  const rows: string[][] = [];
  let endLine = start + 1;
  for (let j = start + 2; j < lines.length; j += 1) {
    const rowLine = lines[j]!;
    if (!rowLine.trim() || !rowLine.includes("|")) break;
    const cells = splitTableRow(rowLine);
    while (cells.length < headers.length) cells.push("");
    rows.push(cells.slice(0, headers.length));
    endLine = j;
  }
  return { headers, rows, endLine };
}

function extractPipeTables(markdown: string) {
  if (!markdown) return [];
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const tables = [];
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

export function parseSections(
  markdown: string | undefined,
): Map<string, string> {
  const out = new Map<string, string>();
  if (!markdown?.trim()) return out;
  const normalized = markdown.replace(/\r\n/g, "\n");
  const matches = [...normalized.matchAll(/^#{1,3}\s+(.+)$/gm)];
  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i]!;
    const key = match[1]!.trim().toLowerCase();
    const start = match.index! + match[0].length;
    const end = matches[i + 1]?.index ?? normalized.length;
    out.set(key, normalized.slice(start, end).trim());
  }
  return out;
}

export function findSection(
  sections: Map<string, string>,
  keywords: readonly string[],
): string {
  for (const [key, value] of sections.entries()) {
    if (keywords.some((kw) => key.includes(kw))) return value;
  }
  return "";
}

export function parseBulletBlocks(sectionBody: string): ParsedCardBlock[] {
  if (!sectionBody.trim()) return [];
  const lines = sectionBody.replace(/\r\n/g, "\n").split("\n");
  const blocks: ParsedCardBlock[] = [];
  for (const line of lines) {
    const topMatch = line.match(/^[-*]\s+(.+)$/);
    if (topMatch) {
      blocks.push({ header: topMatch[1]!.trim(), subBullets: new Map() });
      continue;
    }
    const subMatch = line.match(/^\s{2,}[-*]\s+\*\*([^*:]+):\*\*\s*(.+)$/);
    if (subMatch && blocks.length > 0) {
      blocks[blocks.length - 1]!.subBullets.set(
        subMatch[1]!.trim().toLowerCase(),
        subMatch[2]!.trim(),
      );
    }
  }
  if (blocks.length > 0) return blocks;
  return lines
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => ({ header: l, subBullets: new Map() }));
}

function splitBoldHeader(raw: string): {
  title: string;
  body: string;
  horizonAct?: CompilableAct;
} {
  const horizonMatch = raw.match(
    /^\*\*\[Horizon\s*[—:-]\s*Act\s*([1-4])\]\s*([^*]+)\*\*\s*:?\s*(.*)$/i,
  );
  if (horizonMatch) {
    return {
      horizonAct: Number(horizonMatch[1]) as CompilableAct,
      title: horizonMatch[2]!.trim(),
      body: horizonMatch[3]!.trim(),
    };
  }
  const boldMatch = raw.match(/^\*\*([^*]+)\*\*\s*:?\s*(.*)$/);
  if (boldMatch) {
    return { title: boldMatch[1]!.trim(), body: boldMatch[2]!.trim() };
  }
  const colonIdx = raw.indexOf(":");
  if (colonIdx > 0 && colonIdx < 60) {
    return {
      title: raw.slice(0, colonIdx).trim(),
      body: raw.slice(colonIdx + 1).trim(),
    };
  }
  return { title: raw.trim(), body: "" };
}

function firstPresent(
  a: string | undefined,
  b: string | undefined,
): string | undefined {
  return a || b || undefined;
}

function readHorizon(
  sub: Map<string, string>,
  graphNode?: CompilableAdventureNode,
): CompilableHorizonSketch | undefined {
  const sketch: Partial<CompilableHorizonSketch> = graphNode?.horizon ?? {};
  const hook = firstPresent(sub.get("hook"), sketch.hook);
  const stakes = firstPresent(sub.get("stakes"), sketch.stakes);
  const gate = firstPresent(sub.get("gate"), sketch.gate);
  const factionOwner = firstPresent(sub.get("faction"), sketch.factionOwner);
  if (![hook, stakes, gate, factionOwner].some(Boolean)) return undefined;
  const result: CompilableHorizonSketch = {
    hook: hook || "Unexpanded horizon sketch.",
    stakes: stakes || "",
  };
  if (gate) result.gate = gate;
  if (factionOwner) result.factionOwner = factionOwner;
  return result;
}

/** The lock on a place's own "Way In" line: "Locked; needs the brass key". */
function parseWayIn(raw: string | undefined): string | undefined {
  return raw?.match(/^Locked; needs\s+(.+?)\.?$/i)?.[1]?.trim();
}

/** Older adventures print the lock after the connections: "(Gated by: ...)". */
function parseConnections(raw: string | undefined): {
  connectsTo: string[];
  gatedBy?: string;
} {
  if (!raw?.trim()) return { connectsTo: [] };
  const gateMatch = raw.match(/\(Gated by:\s*([^)]+)\)/i);
  const cleaned = raw.replace(/\(Gated by:\s*[^)]+\)/i, "").trim();
  const connectsTo = cleaned
    .split(/,\s*/)
    .map((s) => s.trim())
    .filter((s) => s && !/^local approaches$/i.test(s));
  return {
    connectsTo,
    ...(gateMatch ? { gatedBy: gateMatch[1]!.trim() } : {}),
  };
}

function indexGraphNodesByTitle(
  nodes: readonly CompilableAdventureNode[],
): Map<string, CompilableAdventureNode> {
  const index = new Map<string, CompilableAdventureNode>();
  for (const node of nodes) {
    const key = normalizeLookupName(node.title);
    if (key && !index.has(key)) index.set(key, node);
  }
  return index;
}

function resolveLocationDescription(
  isHorizon: boolean,
  body: string,
  title: string,
): string {
  if (isHorizon) return "";
  return body || title;
}

function resolveDefaultLocationIdentity(
  idx: number,
  gatedBy: string | undefined,
  hasNode: boolean,
  nodeEntry: boolean | undefined,
) {
  const isFirst = idx === 0;
  return {
    fallbackAct: (isFirst ? 1 : 2) as CompilableAct,
    fallbackTier: (isFirst
      ? "entry"
      : "core") as CompilableLocationCard["tier"],
    isEntry: hasNode ? Boolean(nodeEntry) : isFirst && !gatedBy,
  };
}

function pickLocationIdentity(
  node: CompilableAdventureNode | undefined,
  parsed: ReturnType<typeof splitBoldHeader>,
  idx: number,
  gatedBy: string | undefined,
) {
  const n: Partial<CompilableAdventureNode> = node ?? {};
  const defaults = resolveDefaultLocationIdentity(
    idx,
    gatedBy,
    Boolean(node),
    n.isEntry,
  );
  const act = (parsed.horizonAct ??
    n.act ??
    defaults.fallbackAct) as CompilableAct;
  return {
    id: n.id || `loc-${idx}`,
    name: parsed.title || `Location ${idx + 1}`,
    act,
    tier: n.tier || defaults.fallbackTier,
    isEntry: defaults.isEntry,
    isCrucible: Boolean(n.isCrucible),
  };
}

function buildLocationFromBlock(
  block: ParsedCardBlock,
  idx: number,
  graphLocIndex: ReadonlyMap<string, CompilableAdventureNode>,
): CompilableLocationCard {
  const parsed = splitBoldHeader(block.header);
  const node = graphLocIndex.get(normalizeLookupName(parsed.title));
  const parsedConn = parseConnections(block.subBullets.get("connections"));
  const horizon = readHorizon(block.subBullets, node);
  const isHorizon =
    parsed.horizonAct !== undefined || node?.detailState === "horizon";
  const gatedBy =
    firstPresent(
      parseWayIn(block.subBullets.get("way in")),
      parsedConn.gatedBy,
    ) || firstPresent(node?.gatedBy, horizon?.gate);
  const sub = block.subBullets;
  return {
    ...pickLocationIdentity(node, parsed, idx, gatedBy),
    detailState: isHorizon ? "horizon" : "detailed",
    connectsTo: parsedConn.connectsTo,
    gatedBy,
    description: resolveLocationDescription(
      isHorizon,
      parsed.body,
      parsed.title,
    ),
    hazard: sub.get("set-piece / hazard"),
    role: sub.get("role"),
    relation: sub.get("relation"),
    leverage: sub.get("leverage"),
    dilemma: sub.get("dilemma"),
    ...(horizon ? { horizon } : {}),
  };
}

export function buildLocations(
  body: string,
  graph?: CompilableAdventureGraph,
): CompilableLocationCard[] {
  const graphLocIndex = indexGraphNodesByTitle(
    (graph?.nodes ?? []).filter((n) => n.kind === "location"),
  );
  return parseBulletBlocks(body).map((block, idx) =>
    buildLocationFromBlock(block, idx, graphLocIndex),
  );
}

function stripDriveField(
  driveParts: readonly string[],
  prefix: RegExp,
): string | undefined {
  const matched = driveParts.find((p) => prefix.test(p));
  return matched ? matched.replace(prefix, "").trim() : undefined;
}

function parseNpcSecrets(sub: Map<string, string>): {
  secret?: string;
  leverage?: string;
} {
  const secLev = (sub.get("secret & leverage") ?? "").split(/\s*\|\s*/);
  const fallbackSecret = secLev.find((p) => !/^leverage:/i.test(p));
  const leverageLine = secLev.find((p) => /^leverage:/i.test(p));
  const fallbackLev = leverageLine
    ? leverageLine.replace(/^leverage:\s*/i, "")
    : undefined;
  return {
    secret: sub.get("secret") ?? fallbackSecret,
    leverage: sub.get("leverage") ?? fallbackLev,
  };
}

function parseNpcDrive(
  sub: Map<string, string>,
  fallbackAgenda: string | undefined,
): { agenda?: string; operatesAt?: string; opposes?: string } {
  const driveParts = (sub.get("drive & faction") ?? "").split(/\s*\|\s*/);
  const parsedAgenda = driveParts.find(
    (p) => !/^operates at /i.test(p) && !/^opposes /i.test(p),
  );
  return {
    agenda: parsedAgenda || fallbackAgenda,
    operatesAt: stripDriveField(driveParts, /^operates at /i),
    opposes: stripDriveField(driveParts, /^opposes /i),
  };
}

function resolveNpcIdentity(
  parsed: ReturnType<typeof splitBoldHeader>,
  node: Partial<CompilableAdventureNode>,
  idx: number,
) {
  const isHorizon =
    parsed.horizonAct !== undefined || node.detailState === "horizon";
  return {
    id: node.id ?? `npc-${idx}`,
    name: parsed.title || `NPC ${idx + 1}`,
    act: parsed.horizonAct ?? node.act ?? 2,
    detailState: (isHorizon ? "horizon" : "detailed") as "horizon" | "detailed",
    role: parsed.body || "Key Figure",
  };
}

function buildNpcFromBlock(
  block: ParsedCardBlock,
  idx: number,
  graphNpcIndex: ReadonlyMap<string, CompilableAdventureNode>,
): CompilableNpcCard {
  const parsed = splitBoldHeader(block.header);
  const matchedNode = graphNpcIndex.get(normalizeLookupName(parsed.title));
  const node: Partial<CompilableAdventureNode> = matchedNode ?? {};
  const sub = block.subBullets;
  const card: CompilableNpcCard = {
    ...resolveNpcIdentity(parsed, node, idx),
    ...parseNpcDrive(sub, node.agenda),
    tactic: sub.get("active move"),
    goal: sub.get("wants"),
    ...parseNpcSecrets(sub),
    dilemma: sub.get("dilemma"),
    relation: sub.get("relation"),
  };
  const horizon = readHorizon(sub, matchedNode);
  if (horizon) card.horizon = horizon;
  return card;
}

export function buildNpcs(
  body: string,
  graph?: CompilableAdventureGraph,
): CompilableNpcCard[] {
  const graphNpcIndex = indexGraphNodesByTitle(
    (graph?.nodes ?? []).filter((n) => n.kind === "npc"),
  );
  return parseBulletBlocks(body).map((block, idx) =>
    buildNpcFromBlock(block, idx, graphNpcIndex),
  );
}

export function buildThreats(body: string): CompilableThreatCard[] {
  return parseBulletBlocks(body).map((block, idx) => {
    const parsed = splitBoldHeader(block.header);
    const horizon = readHorizon(block.subBullets);
    return {
      id: `threat-${idx}`,
      title: parsed.title || `Threat ${idx + 1}`,
      act: parsed.horizonAct ?? 2,
      detailState: parsed.horizonAct ? "horizon" : "detailed",
      text: parsed.body || parsed.title,
      involves: [],
      ...(horizon ? { horizon } : {}),
    };
  });
}

interface DiscoveryTableEntry {
  title: string;
  foundAt: string[];
  opens: string;
}

function splitPlaceList(raw: string): string[] {
  if (!raw || /^[-—]+$/.test(raw)) return [];
  const sep = raw.includes(";") ? ";" : ",";
  return raw
    .split(sep)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^[-—]+$/.test(s));
}

function parseDiscoveryTableEntries(body: string): DiscoveryTableEntry[] {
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

function parseLegacyDiscoveryClauses(text: string): {
  cleanText: string;
  foundAt: string[];
  opens: string;
} {
  const foundMatch = /\s*\bFound at:([\s\S]*?)(?=\s*\bOpens:|$)/i.exec(text);
  const opensMatch = /\s*\bOpens:([\s\S]*)$/i.exec(text);
  let cleanText = text;
  if (foundMatch) cleanText = cleanText.replace(foundMatch[0], "");
  if (opensMatch) cleanText = cleanText.replace(opensMatch[0], "");
  const cleanClause = (raw: string | undefined) =>
    (raw ?? "").replace(/\.\s*$/, "").trim();
  const foundAt = foundMatch ? splitPlaceList(cleanClause(foundMatch[1])) : [];
  const opens = opensMatch ? cleanClause(opensMatch[1]) : "";
  return { cleanText: cleanText.trim() || text, foundAt, opens };
}

function buildDiscoveryCardFromBlock(
  block: ParsedCardBlock,
  idx: number,
  tableByTitle: ReadonlyMap<string, DiscoveryTableEntry>,
): CompilableDiscoveryCard {
  const parsed = splitBoldHeader(block.header);
  const title = parsed.title || `Clue ${idx + 1}`;
  const horizon = readHorizon(block.subBullets);
  const tableRow = tableByTitle.get(normalizeLookupName(title));
  const legacy = parseLegacyDiscoveryClauses(parsed.body || title);
  const foundAt = tableRow?.foundAt.length ? tableRow.foundAt : legacy.foundAt;
  const opens = tableRow?.opens || legacy.opens;
  const hasLegacy = legacy.foundAt.length > 0 || Boolean(legacy.opens);
  return {
    id: `clue-${idx}`,
    title,
    act: parsed.horizonAct ?? 2,
    detailState: parsed.horizonAct ? "horizon" : "detailed",
    text: hasLegacy ? legacy.cleanText : parsed.body || title,
    foundAt,
    opens,
    involves: [],
    ...(horizon ? { horizon } : {}),
  };
}

export function buildDiscoveries(body: string): CompilableDiscoveryCard[] {
  const tableEntries = parseDiscoveryTableEntries(body);
  const tableByTitle = new Map(
    tableEntries.map((row) => [normalizeLookupName(row.title), row] as const),
  );
  const bulletBlocks = parseBulletBlocks(stripMarkdownTables(body));
  if (bulletBlocks.length === 0 && tableEntries.length > 0) {
    return tableEntries.map((row, idx) => ({
      id: `clue-${idx}`,
      title: row.title,
      act: 2,
      detailState: "detailed",
      text: row.title,
      foundAt: row.foundAt,
      opens: row.opens,
      involves: [],
    }));
  }
  return bulletBlocks.map((block, idx) =>
    buildDiscoveryCardFromBlock(block, idx, tableByTitle),
  );
}

export function buildEscalation(body: string): CompilableEscalationBeat[] {
  return parseBulletBlocks(body).map((block, idx) => {
    const parsed = splitBoldHeader(block.header);
    const [trigger, consequence] = parsed.body.split(/\s*->\s*/);
    return {
      phase: parsed.title || `Beat ${idx + 1}`,
      trigger: trigger?.trim() || parsed.body || parsed.title,
      consequence: consequence?.trim() || "",
    };
  });
}

export function buildClimaxes(body: string): CompilableClimaxSetPiece[] {
  return parseBulletBlocks(body).map((block, idx) => {
    const parsed = splitBoldHeader(block.header);
    const locMatch = parsed.title.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    const title = locMatch ? locMatch[1]!.trim() : parsed.title;
    const location = locMatch ? locMatch[2]!.trim() : "";
    const stakesMatch = parsed.body.match(/Stakes:\s*(.+)$/i);
    const dynMatch = parsed.body.match(
      /Dynamic Element:\s*(.+?)(?:\s+Stakes:|$)/i,
    );
    const situation = parsed.body
      .replace(/Dynamic Element:.*$/i, "")
      .replace(/Stakes:.*$/i, "")
      .trim();
    return {
      id: `climax-${idx}`,
      title: title || `Climax ${idx + 1}`,
      act: 3,
      detailState: "detailed",
      location,
      situation: situation || parsed.body || title,
      dynamicElements: dynMatch?.[1]?.trim() ?? "",
      stakes: stakesMatch?.[1]?.trim() ?? "",
    };
  });
}
