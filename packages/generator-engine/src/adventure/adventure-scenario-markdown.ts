/**
 * Legacy Markdown Semantic Graph Inference for Adventures.
 *
 * Infers an `AdventureScenarioGraph` from Markdown when `output.adventureGraph`
 * is absent (legacy drafts or manually edited Markdown).
 */

import { readDiscoveryClauses } from "./adventure-discovery-line";
import type { PublicGeneratorOutput } from "../public-generator-types";
import type {
  AdventureScenarioEdge,
  AdventureScenarioGraph,
  AdventureScenarioNode,
  AdventureScenarioNodeKind,
} from "./adventure-scenario-graph";
import {
  parseDiscoveryTable,
  parseRoutesTable,
  travelCostLabel,
} from "./adventure-topology-tables";

export function addUniqueScenarioEdge(
  edges: AdventureScenarioEdge[],
  edge: AdventureScenarioEdge,
): void {
  if (!edge.from || !edge.to || edge.from === edge.to) return;
  if (
    edges.some(
      (e) => e.from === edge.from && e.to === edge.to && e.type === edge.type,
    )
  ) {
    return;
  }
  edges.push(edge);
}

export function findScenarioNodesMentionedIn(
  nodes: readonly AdventureScenarioNode[],
  haystack: string,
  kinds?: readonly AdventureScenarioNodeKind[],
): AdventureScenarioNode[] {
  if (!haystack.trim()) return [];
  const lower = haystack.toLowerCase();
  return [...nodes]
    .filter((n) => !kinds || kinds.includes(n.kind))
    .sort((a, b) => b.title.length - a.title.length)
    .filter(
      (n) => n.title.length >= 3 && lower.includes(n.title.toLowerCase()),
    );
}

function splitSections(markdown: string): Map<string, string> {
  const normalized = markdown.replace(/\r\n/g, "\n");
  const matches = [...normalized.matchAll(/^#{1,3}\s+(.+)$/gm)];
  const map = new Map<string, string>();
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i]!;
    const key = m[1]!.trim().toLowerCase();
    const start = m.index! + m[0].length;
    const end = matches[i + 1]?.index ?? normalized.length;
    map.set(key, normalized.slice(start, end).trim());
  }
  return map;
}

function findSec(
  map: Map<string, string>,
  keywords: readonly string[],
): string {
  for (const [k, v] of map.entries()) {
    if (keywords.some((kw) => k.includes(kw))) return v;
  }
  return "";
}

/** A clue line with "Found at:" / "Opens:" labels: use exactly those places. */
function coerceLabelledClue(
  raw: string,
  title: string,
  idx: number,
  castNodes: readonly AdventureScenarioNode[],
): Record<string, unknown> | null {
  const labelled = readDiscoveryClauses(raw);
  if (!labelled.foundAt && !labelled.opens) return null;
  const titleOf = (name: string) =>
    castNodes.find((n) => n.title.toLowerCase() === name.toLowerCase())
      ?.title ?? name;
  const found = (labelled.foundAt ?? []).map(titleOf);
  const { body } = parseScenarioLineTitle(labelled.body, `Clue ${idx + 1}`);
  return {
    title,
    text: body,
    foundAt: found,
    opens: titleOf(labelled.opens?.[0] ?? ""),
    involves: found,
  };
}

export function coerceScenarioConsequence(
  raw: unknown,
  idx: number,
  fallbackPrefix: "Clue" | "Threat" | "Outcome",
  castNodes: readonly AdventureScenarioNode[],
  locationNodes: readonly AdventureScenarioNode[],
): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw !== "string" || !raw.trim()) return {};
  const { title, body } = parseScenarioLineTitle(
    raw,
    `${fallbackPrefix} ${idx + 1}`,
  );
  if (fallbackPrefix === "Outcome") {
    const locHits = findScenarioNodesMentionedIn(locationNodes, raw);
    return {
      title,
      text: body,
      involves: locHits.map((n) => n.title),
    };
  }
  if (fallbackPrefix === "Threat") {
    return {
      title,
      text: body,
      involves: findScenarioNodesMentionedIn(castNodes, raw).map(
        (n) => n.title,
      ),
    };
  }
  const labelled = coerceLabelledClue(raw, title, idx, castNodes);
  if (labelled) return labelled;
  const opensMatch = raw.match(
    /(?:\bopens?:?|\bunlocks?|\bleads?\s+to)\s+(?:a|the)?\s*([^.;\n]+)/i,
  );
  let opensNode = opensMatch?.[1]
    ? findScenarioNodesMentionedIn(castNodes, opensMatch[1])[0]
    : undefined;
  if (!opensNode) {
    const lowerRaw = raw.toLowerCase();
    opensNode = locationNodes.find(
      (loc) =>
        loc.gatedBy?.trim() &&
        lowerRaw.includes(loc.gatedBy.trim().toLowerCase()),
    );
  }
  const sourceWindow = opensMatch?.index ? raw.slice(0, opensMatch.index) : raw;
  const candidateSources = opensMatch
    ? castNodes.filter((n) => n.id !== opensNode?.id)
    : castNodes;
  const sourceHits = findScenarioNodesMentionedIn(
    candidateSources,
    sourceWindow,
  );
  return {
    title,
    text: body,
    foundAt: sourceHits.map((n) => n.title),
    opens: opensNode?.title ?? "",
    involves: sourceHits.map((n) => n.title),
  };
}

export function parseScenarioLineTitle(
  rawLine: string,
  fallback: string,
): { title: string; body: string } {
  const firstLine = rawLine.split("\n")[0] ?? rawLine;
  const cleaned = firstLine.replace(/^[-*]\s+/, "").trim();
  const bold = cleaned.match(/^\*\*(.*?)\*\*(?::| -| —)?\s*(.*)$/);
  if (bold && bold[1]!.trim()) {
    return { title: bold[1]!.trim(), body: bold[2]?.trim() || cleaned };
  }
  const colonIdx = cleaned.indexOf(":");
  if (colonIdx > 2 && colonIdx < 50) {
    return {
      title: cleaned.slice(0, colonIdx).trim(),
      body: cleaned.slice(colonIdx + 1).trim() || cleaned,
    };
  }
  const words = cleaned.split(/\s+/).slice(0, 4).join(" ");
  return { title: words || fallback, body: cleaned };
}

function parseBulletBlocks(sectionBody: string): Array<{
  title: string;
  body: string;
}> {
  if (!sectionBody) return [];
  const blocks = sectionBody
    .split(/\n(?=[-*]\s+)/)
    .map((b) => b.trim())
    .filter((b) => /^[-*]\s+/.test(b));
  return blocks.map((block, idx) => ({
    title: parseScenarioLineTitle(block, `Item ${idx + 1}`).title,
    body: block,
  }));
}

function addTableRouteEdges(
  edges: AdventureScenarioEdge[],
  locationNodes: readonly AdventureScenarioNode[],
  pressureSec: string,
): number {
  let added = 0;
  for (const entry of parseRoutesTable(pressureSec)) {
    const from = locationNodes.find(
      (n) => n.title.toLowerCase() === entry.from.toLowerCase(),
    );
    const to = locationNodes.find(
      (n) => n.title.toLowerCase() === entry.to.toLowerCase(),
    );
    if (!from || !to) continue;
    const hasCost = entry.cost !== undefined && Boolean(entry.unit);
    const label = `${hasCost ? travelCostLabel(entry.cost!, entry.unit!) : "leads to"}${entry.status === "locked" ? " · locked" : ""}`;
    const edgeData = {
      type: "leads_to" as const,
      label,
      routeStatus: entry.status,
      ...(hasCost ? { cost: entry.cost, unit: entry.unit } : {}),
    };
    addUniqueScenarioEdge(edges, { from: from.id, to: to.id, ...edgeData });
    if (entry.twoWay) {
      addUniqueScenarioEdge(edges, { from: to.id, to: from.id, ...edgeData });
    }
    added += 1;
  }
  return added;
}

function addProseLocationEdges(
  edges: AdventureScenarioEdge[],
  locationNodes: readonly AdventureScenarioNode[],
  locBlocks: ReadonlyArray<{ title: string; body: string }>,
): void {
  locBlocks.forEach((b, idx) => {
    const src = locationNodes[idx]!;
    const hits = findScenarioNodesMentionedIn(
      locationNodes.filter((l) => l.id !== src.id),
      b.body,
    );
    for (const target of hits) {
      addUniqueScenarioEdge(edges, {
        from: src.id,
        to: target.id,
        type: "leads_to",
        label: "leads to",
      });
    }
  });
}

function addMarkdownLocationEdges(
  edges: AdventureScenarioEdge[],
  locationNodes: readonly AdventureScenarioNode[],
  locBlocks: ReadonlyArray<{ title: string; body: string }>,
  pressureSec: string,
  initialSit: string,
): void {
  if (addTableRouteEdges(edges, locationNodes, pressureSec) === 0) {
    addProseLocationEdges(edges, locationNodes, locBlocks);
  }
  const mentionedInSit = findScenarioNodesMentionedIn(
    locationNodes,
    initialSit,
  );
  for (const loc of locationNodes) {
    const hasIncoming = edges.some(
      (e) => e.to === loc.id && e.type === "leads_to",
    );
    if (mentionedInSit.includes(loc) || !hasIncoming) {
      addUniqueScenarioEdge(edges, {
        from: "situation",
        to: loc.id,
        type: "leads_to",
        label: loc.id === "loc-0" ? "starts at" : "leads to",
      });
    }
  }
  if (
    locationNodes[0] &&
    !edges.some((e) => e.from === "situation" && e.type === "leads_to")
  ) {
    addUniqueScenarioEdge(edges, {
      from: "situation",
      to: locationNodes[0].id,
      type: "leads_to",
      label: "starts at",
    });
  }
}

function findCastMatch(
  castNodes: readonly AdventureScenarioNode[],
  name: string,
): AdventureScenarioNode | undefined {
  const clean = name.trim().toLowerCase();
  if (!clean) return undefined;
  return (
    castNodes.find((n) => n.title.toLowerCase() === clean) ??
    findScenarioNodesMentionedIn(castNodes, name)[0]
  );
}

function resolveOpensTarget(
  castNodes: readonly AdventureScenarioNode[],
  opensName: string,
): AdventureScenarioNode | undefined {
  return /\s[↔→]\s/.test(opensName)
    ? undefined
    : findCastMatch(castNodes, opensName);
}

function wireSingleClueNode(
  clueNode: AdventureScenarioNode,
  body: string,
  idx: number,
  tableRow: { foundAt: string[]; opens?: string } | undefined,
  edges: AdventureScenarioEdge[],
  castNodes: readonly AdventureScenarioNode[],
  locationNodes: readonly AdventureScenarioNode[],
): void {
  const clauses = readDiscoveryClauses(body);
  const foundNames = tableRow?.foundAt.length
    ? tableRow.foundAt
    : (clauses.foundAt ?? []);
  const matchedSources = foundNames
    .map((name) => findCastMatch(castNodes, name))
    .filter((n): n is AdventureScenarioNode => Boolean(n));

  if (matchedSources.length === 0) {
    const locHit = findScenarioNodesMentionedIn(castNodes, body)[0];
    const fallback =
      locHit ?? locationNodes[idx % Math.max(1, locationNodes.length)];
    if (fallback) matchedSources.push(fallback);
  }

  const sourceIds =
    matchedSources.length > 0 ? matchedSources.map((s) => s.id) : ["situation"];
  for (const from of sourceIds) {
    addUniqueScenarioEdge(edges, {
      from,
      to: clueNode.id,
      type: "holds_clue",
      label: "holds clue",
    });
  }

  const opensTarget = resolveOpensTarget(
    castNodes,
    tableRow?.opens ?? clauses.opens?.[0] ?? "",
  );
  if (opensTarget) {
    addUniqueScenarioEdge(edges, {
      from: clueNode.id,
      to: opensTarget.id,
      type: "leads_to",
      label: "opens",
    });
  }
}

function addMarkdownClueNodes(
  nodes: AdventureScenarioNode[],
  edges: AdventureScenarioEdge[],
  clueSec: string,
  castNodes: readonly AdventureScenarioNode[],
  locationNodes: readonly AdventureScenarioNode[],
): void {
  const discoveryRows = parseDiscoveryTable(clueSec);
  const parsedClueBlocks = parseBulletBlocks(clueSec);
  const clueBlocks =
    parsedClueBlocks.length > 0
      ? parsedClueBlocks
      : discoveryRows.map((row) => ({ title: row.title, body: row.title }));

  clueBlocks.forEach((b, idx) => {
    const clueNode: AdventureScenarioNode = {
      id: `clue-${idx}`,
      kind: "clue",
      title: b.title,
      act: 2,
      tier: "core",
      detailState: "detailed",
    };
    nodes.push(clueNode);
    const tableRow = discoveryRows.find(
      (r) => r.title.toLowerCase() === b.title.toLowerCase(),
    );
    wireSingleClueNode(
      clueNode,
      b.body,
      idx,
      tableRow,
      edges,
      castNodes,
      locationNodes,
    );
  });
}

function addMarkdownNpcNodes(
  nodes: AdventureScenarioNode[],
  edges: AdventureScenarioEdge[],
  npcSec: string,
  locationNodes: readonly AdventureScenarioNode[],
): AdventureScenarioNode[] {
  const npcBlocks = parseBulletBlocks(npcSec);
  const npcNodes: AdventureScenarioNode[] = npcBlocks.map((b, idx) => ({
    id: `npc-${idx}`,
    kind: "npc",
    title: b.title,
    act: 2,
    tier: "core",
    detailState: "detailed",
  }));
  nodes.push(...npcNodes);

  npcBlocks.forEach((b, idx) => {
    const npcNode = npcNodes[idx]!;
    const locHits = findScenarioNodesMentionedIn(locationNodes, b.body);
    const sourceLoc =
      locHits[0] ?? locationNodes[idx % Math.max(1, locationNodes.length)];
    if (sourceLoc) {
      addUniqueScenarioEdge(edges, {
        from: sourceLoc.id,
        to: npcNode.id,
        type: "leads_to",
        label: "operates at",
      });
    }
    const rivalHits = findScenarioNodesMentionedIn(
      npcNodes.filter((n) => n.id !== npcNode.id),
      b.body,
    );
    for (const rival of rivalHits) {
      addUniqueScenarioEdge(edges, {
        from: npcNode.id,
        to: rival.id,
        type: "opposes",
        label: "opposes",
      });
    }
  });
  return npcNodes;
}

/**
 * Infer a semantic AdventureScenarioGraph from Markdown when `output.adventureGraph`
 * is absent (legacy drafts or manually edited Markdown).
 */
export function buildScenarioGraphFromMarkdown(
  output: PublicGeneratorOutput,
): AdventureScenarioGraph {
  const combined = [output.content, output.lore].filter(Boolean).join("\n\n");
  const sections = splitSections(combined);
  const initialSit = findSec(sections, ["initial situation"]);
  const pressureSec = findSec(sections, ["primary objective", "objective"]);
  const climaxText = findSec(sections, ["climax crucible", "climax"]);

  const nodes: AdventureScenarioNode[] = [
    {
      id: "situation",
      kind: "situation",
      title: output.title || "Initial Situation",
      act: 1,
      tier: "entry",
      detailState: "detailed",
    },
  ];
  const edges: AdventureScenarioEdge[] = [];

  const locBlocks = parseBulletBlocks(findSec(sections, ["key locations"]));
  const locationNodes: AdventureScenarioNode[] = locBlocks.map((b, idx) => {
    const isCrucible = Boolean(
      climaxText && climaxText.toLowerCase().includes(b.title.toLowerCase()),
    );
    return {
      id: `loc-${idx}`,
      kind: "location",
      title: b.title,
      act: isCrucible ? 3 : idx === 0 ? 1 : 2,
      tier: isCrucible ? "crucible" : idx === 0 ? "entry" : "core",
      detailState: "detailed",
      ...(idx === 0 ? { isEntry: true } : {}),
      ...(isCrucible ? { isCrucible: true } : {}),
    };
  });
  nodes.push(...locationNodes);

  addMarkdownLocationEdges(
    edges,
    locationNodes,
    locBlocks,
    pressureSec,
    initialSit,
  );

  const npcNodes = addMarkdownNpcNodes(
    nodes,
    edges,
    findSec(sections, ["important npcs", "npcs & factions", "npcs"]),
    locationNodes,
  );
  const castNodes = [...locationNodes, ...npcNodes];

  addMarkdownClueNodes(
    nodes,
    edges,
    findSec(sections, ["clues, secrets", "discoveries", "clues"]),
    castNodes,
    locationNodes,
  );

  const threatBlocks = parseBulletBlocks(
    findSec(sections, ["threats & antagonists", "threats"]),
  );
  threatBlocks.forEach((b, idx) => {
    const threatNode: AdventureScenarioNode = {
      id: `threat-${idx}`,
      kind: "threat",
      title: b.title,
      act: 2,
      tier: "core",
      detailState: "detailed",
    };
    nodes.push(threatNode);
    addUniqueScenarioEdge(edges, {
      from: "situation",
      to: threatNode.id,
      type: "threatens",
      label: "threatens",
    });
    for (const target of findScenarioNodesMentionedIn(castNodes, b.body)) {
      addUniqueScenarioEdge(edges, {
        from: threatNode.id,
        to: target.id,
        type: "threatens",
        label: "threatens",
      });
    }
  });

  const outcomeBlocks = parseBulletBlocks(
    findSec(sections, ["possible outcomes", "outcomes"]),
  );
  const crucibles = locationNodes.filter((l) => l.tier === "crucible");
  outcomeBlocks.forEach((b, idx) => {
    const outcomeNode: AdventureScenarioNode = {
      id: `outcome-${idx}`,
      kind: "outcome",
      title: b.title,
      act: 3,
      tier: "crucible",
      detailState: "detailed",
    };
    nodes.push(outcomeNode);
    const locHit = findScenarioNodesMentionedIn(locationNodes, b.body)[0];
    const src =
      locHit ??
      crucibles[0] ??
      locationNodes[idx % Math.max(1, locationNodes.length)];
    addUniqueScenarioEdge(edges, {
      from: src ? src.id : "situation",
      to: outcomeNode.id,
      type: "resolves_to",
      label: "resolves to",
    });
  });

  return { nodes, edges };
}
