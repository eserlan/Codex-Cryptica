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

function readHorizon(
  sub: Map<string, string>,
  graphNode?: CompilableAdventureNode,
): CompilableHorizonSketch | undefined {
  const sketch = graphNode?.horizon;
  const hook = sub.get("hook") ?? sketch?.hook;
  const stakes = sub.get("stakes") ?? sketch?.stakes;
  const gate = sub.get("gate") ?? sketch?.gate;
  const factionOwner = sub.get("faction") ?? sketch?.factionOwner;
  if (!hook && !stakes && !gate && !factionOwner) return undefined;
  return {
    hook: hook || stakes || "Unexpanded horizon sketch.",
    stakes: stakes || hook || "",
    ...(gate ? { gate } : {}),
    ...(factionOwner ? { factionOwner } : {}),
  };
}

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

function matchGraphNode(
  nodes: readonly CompilableAdventureNode[],
  title: string,
): CompilableAdventureNode | undefined {
  const target = normalizeLookupName(title);
  return nodes.find((n) => normalizeLookupName(n.title) === target);
}

function resolveLocationDescription(
  isHorizon: boolean,
  body: string,
  title: string,
): string {
  if (isHorizon) return "";
  return body || title;
}

function pickLocationIdentity(
  node: CompilableAdventureNode | undefined,
  parsed: ReturnType<typeof splitBoldHeader>,
  idx: number,
  gatedBy: string | undefined,
) {
  const isFirst = idx === 0;
  return {
    id: node?.id || `loc-${idx}`,
    name: parsed.title || `Location ${idx + 1}`,
    act: (parsed.horizonAct || node?.act || (isFirst ? 1 : 2)) as CompilableAct,
    tier: node?.tier || (isFirst ? "entry" : "core"),
    isEntry: node ? Boolean(node.isEntry) : isFirst && !gatedBy,
    isCrucible: Boolean(node?.isCrucible),
  };
}

function buildLocationFromBlock(
  block: ParsedCardBlock,
  idx: number,
  graphLocs: readonly CompilableAdventureNode[],
): CompilableLocationCard {
  const parsed = splitBoldHeader(block.header);
  const node = matchGraphNode(graphLocs, parsed.title);
  const parsedConn = parseConnections(block.subBullets.get("connections"));
  const horizon = readHorizon(block.subBullets, node);
  const isHorizon =
    parsed.horizonAct !== undefined || node?.detailState === "horizon";
  const gatedBy = parsedConn.gatedBy || node?.gatedBy || horizon?.gate;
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
  const graphLocs = (graph?.nodes ?? []).filter((n) => n.kind === "location");
  return parseBulletBlocks(body).map((block, idx) =>
    buildLocationFromBlock(block, idx, graphLocs),
  );
}

function buildNpcFromBlock(
  block: ParsedCardBlock,
  idx: number,
  graphNpcs: readonly CompilableAdventureNode[],
): CompilableNpcCard {
  const parsed = splitBoldHeader(block.header);
  const node = matchGraphNode(graphNpcs, parsed.title);
  const driveParts = (block.subBullets.get("drive & faction") ?? "").split(
    /\s*\|\s*/,
  );
  const agenda = driveParts.find(
    (p) => !/^operates at /i.test(p) && !/^opposes /i.test(p),
  );
  const stripDrive = (prefix: RegExp) =>
    driveParts
      .find((p) => prefix.test(p))
      ?.replace(prefix, "")
      .trim();
  const secLev = (block.subBullets.get("secret & leverage") ?? "").split(
    /\s*\|\s*/,
  );
  const horizon = readHorizon(block.subBullets, node);
  const isHorizon = Boolean(
    parsed.horizonAct || node?.detailState === "horizon",
  );
  return {
    id: node?.id ?? `npc-${idx}`,
    name: parsed.title || `NPC ${idx + 1}`,
    act: parsed.horizonAct ?? node?.act ?? 2,
    detailState: isHorizon ? "horizon" : "detailed",
    role: parsed.body || "Key Figure",
    agenda: agenda || node?.agenda,
    operatesAt: stripDrive(/^operates at /i),
    opposes: stripDrive(/^opposes /i),
    tactic: block.subBullets.get("active move"),
    goal: block.subBullets.get("wants"),
    secret:
      block.subBullets.get("secret") ??
      secLev.find((p) => !/^leverage:/i.test(p)),
    leverage:
      block.subBullets.get("leverage") ??
      secLev.find((p) => /^leverage:/i.test(p))?.replace(/^leverage:\s*/i, ""),
    dilemma: block.subBullets.get("dilemma"),
    relation: block.subBullets.get("relation"),
    ...(horizon ? { horizon } : {}),
  };
}

export function buildNpcs(
  body: string,
  graph?: CompilableAdventureGraph,
): CompilableNpcCard[] {
  const graphNpcs = (graph?.nodes ?? []).filter((n) => n.kind === "npc");
  return parseBulletBlocks(body).map((block, idx) =>
    buildNpcFromBlock(block, idx, graphNpcs),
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

export function buildDiscoveries(body: string): CompilableDiscoveryCard[] {
  return parseBulletBlocks(body).map((block, idx) => {
    const parsed = splitBoldHeader(block.header);
    const horizon = readHorizon(block.subBullets);
    return {
      id: `clue-${idx}`,
      title: parsed.title || `Clue ${idx + 1}`,
      act: parsed.horizonAct ?? 2,
      detailState: parsed.horizonAct ? "horizon" : "detailed",
      text: parsed.body || parsed.title,
      foundAt: [],
      opens: "",
      involves: [],
      ...(horizon ? { horizon } : {}),
    };
  });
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
