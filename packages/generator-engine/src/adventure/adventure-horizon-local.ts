/**
 * Deterministic Local Progressive Horizon Expansion (Phase 2).
 */

import { type Rng, defaultRng, pickFrom } from "../random-utils";
import {
  ADVENTURE_DISCOVERY_TYPES_BY_GENRE,
  forAdventureGenre,
} from "../public-adventure-constants";
import { sameName } from "../adventure-name";
import { resolveAdventureScaleProfile } from "./adventure-scale";
import { sanitizePartyChoices } from "./adventure-horizon-prompts";
import { renderAdventureScenarioToOutput } from "./adventure-scenario-renderer";
import { analyzeScenarioGraph } from "./adventure-scenario-analyzer";
import {
  expandClimaxCard,
  expandLocalHorizonCards,
} from "./adventure-horizon-card-expanders";
import type { AdventureScenarioNode } from "./adventure-scenario-graph";
import type {
  AdventureClimaxSetPiece,
  AdventureDiscoveryCard,
  AdventureExpandResult,
  AdventureExpandTarget,
  AdventureHorizonSketch,
  AdventureScenarioDocument,
} from "./adventure-scenario-types";

export { expandClimaxCard };

const EXPANDABLE_HORIZON_KINDS = new Set<AdventureScenarioNode["kind"]>([
  "location",
  "npc",
  "clue",
  "threat",
]);

const LOST_LEAD_PATTERN =
  /\b(miss|missed|lost|lose|destroy|destroyed|burn|burned|burnt|fail|failed|skip|skipped|dead|killed|collapse|collapsed)\b/i;

export function isExpandableHorizonNode(
  node: Pick<AdventureScenarioNode, "kind" | "detailState">,
): boolean {
  return (
    node.detailState === "horizon" && EXPANDABLE_HORIZON_KINDS.has(node.kind)
  );
}

export function resolveExpansionTargets(
  doc: AdventureScenarioDocument,
  target: AdventureExpandTarget,
): {
  nodes: AdventureScenarioNode[];
  climaxes: AdventureClimaxSetPiece[];
  warning?: string;
} {
  if (target.kind === "node") {
    const found = doc.graph.nodes.find((n) => n.id === target.nodeId);
    if (!found || !isExpandableHorizonNode(found)) {
      return {
        nodes: [],
        climaxes: [],
        warning: `Node "${target.nodeId}" is already detailed, unsupported for expansion, or no longer exists.`,
      };
    }
    return { nodes: [found], climaxes: [] };
  }
  if (target.kind === "climax") {
    const climax = doc.climaxSetPieces.find(
      (c) => c.id === target.climaxId && c.detailState === "horizon",
    );
    if (!climax) {
      return {
        nodes: [],
        climaxes: [],
        warning: `Climax "${target.climaxId}" is already detailed or no longer exists.`,
      };
    }
    return { nodes: [], climaxes: [climax] };
  }
  const actNodes = doc.graph.nodes.filter(
    (n) => n.act === target.act && isExpandableHorizonNode(n),
  );
  const actClimaxes = doc.climaxSetPieces.filter(
    (c) => c.act === target.act && c.detailState === "horizon",
  );
  if (actNodes.length === 0 && actClimaxes.length === 0) {
    return {
      nodes: [],
      climaxes: [],
      warning: `All expandable nodes and climax scenes in Act ${target.act} are already detailed.`,
    };
  }
  return { nodes: actNodes, climaxes: actClimaxes };
}

export function resolveTargetNodes(
  doc: AdventureScenarioDocument,
  target: AdventureExpandTarget,
): { nodes: AdventureScenarioNode[]; warning?: string } {
  const { nodes, warning } = resolveExpansionTargets(doc, target);
  return { nodes, ...(warning ? { warning } : {}) };
}

function addBackupClueIfNeeded(
  nextDoc: AdventureScenarioDocument,
  choices: string,
  rng: Rng,
): void {
  if (!choices || !LOST_LEAD_PATTERN.test(choices)) return;
  const entryLoc =
    nextDoc.locations.find((l) => l.isEntry || l.detailState === "detailed") ??
    nextDoc.locations[0];
  const gatedTarget =
    nextDoc.locations.find((l) => Boolean(l.gatedBy)) ??
    nextDoc.locations.find((l) => l.isCrucible || l.tier === "crucible") ??
    nextDoc.locations.at(-1);
  if (!entryLoc || !gatedTarget) return;

  const backupId = `clue-backup-${nextDoc.discoveries.length}`;
  const discoverySeed = pickFrom(
    forAdventureGenre(ADVENTURE_DISCOVERY_TYPES_BY_GENRE, nextDoc.genre),
    rng,
  );
  const backupTitle = `Backup Lead (${entryLoc.name})`;
  const backupCard: AdventureDiscoveryCard = {
    id: backupId,
    title: backupTitle,
    act: Math.max(1, Math.min(4, entryLoc.act)) as 1 | 2 | 3 | 4,
    detailState: "detailed",
    text: `Following table fallout (${choices}), ${discoverySeed} surfaces at ${entryLoc.name}, revealing an alternate path into ${gatedTarget.name}.`,
    foundAt: [entryLoc.name],
    opens: gatedTarget.name,
    involves: [entryLoc.name, gatedTarget.name],
    expandedFromPlayContext: choices,
  };
  nextDoc.discoveries.push(backupCard);
  nextDoc.graph.nodes.push({
    id: backupId,
    kind: "clue",
    title: backupTitle,
    act: backupCard.act,
    tier: "core",
    detailState: "detailed",
    expandedFromPlayContext: choices,
  });
  nextDoc.graph.edges.push(
    {
      from: entryLoc.id,
      to: backupId,
      type: "holds_clue",
      label: "holds backup clue",
    },
    {
      from: backupId,
      to: gatedTarget.id,
      type: "leads_to",
      label: "opens",
    },
    ...(gatedTarget.gatedBy
      ? [
          {
            from: gatedTarget.id,
            to: backupId,
            type: "requires" as const,
            label: "requires",
          },
        ]
      : []),
  );
}

function syncCardArrayHorizon<
  T extends {
    id: string;
    detailState: string;
    horizon?: AdventureHorizonSketch;
  },
>(cards: readonly T[], byId: ReadonlyMap<string, AdventureHorizonSketch>): T[] {
  return cards.map((card) =>
    card.detailState === "horizon" && byId.has(card.id)
      ? { ...card, horizon: byId.get(card.id) }
      : card,
  );
}

/**
 * Sync updated unexpanded Horizon sketches from graph nodes onto matching card
 * records so rendered Markdown and UI panels agree.
 */
export function syncCardHorizonSketches(doc: AdventureScenarioDocument): void {
  const graphHorizonById = new Map(
    doc.graph.nodes
      .filter((n) => n.detailState === "horizon" && n.horizon)
      .map((n) => [n.id, n.horizon!] as const),
  );
  if (graphHorizonById.size === 0) return;
  doc.locations = syncCardArrayHorizon(doc.locations, graphHorizonById);
  doc.npcs = syncCardArrayHorizon(doc.npcs, graphHorizonById);
  doc.threats = syncCardArrayHorizon(doc.threats, graphHorizonById);
  doc.discoveries = syncCardArrayHorizon(doc.discoveries, graphHorizonById);
}

function updateGraphAndClimaxLocal(
  nextDoc: AdventureScenarioDocument,
  targetIdSet: ReadonlySet<string>,
  targetClimaxIdSet: ReadonlySet<string>,
  choices: string,
): void {
  nextDoc.graph.nodes = nextDoc.graph.nodes.map((node) => {
    if (targetIdSet.has(node.id)) {
      return {
        ...node,
        detailState: "detailed",
        ...(choices ? { expandedFromPlayContext: choices } : {}),
      };
    }
    if (node.detailState === "horizon" && choices && node.horizon) {
      return {
        ...node,
        horizon: {
          ...node.horizon,
          hook: `${node.horizon.hook} (Shifted by: ${choices.slice(0, 120)})`,
        },
      };
    }
    return node;
  });

  nextDoc.climaxSetPieces = nextDoc.climaxSetPieces.map((c) => {
    if (targetClimaxIdSet.has(c.id)) {
      return expandClimaxCard(c, choices);
    }
    if (c.detailState === "horizon" && choices && c.horizon) {
      return {
        ...c,
        horizon: {
          ...c.horizon,
          hook: `${c.horizon.hook} (Shifted by: ${choices.slice(0, 120)})`,
        },
      };
    }
    return c;
  });
}

function ensureExpandedLocationConnections(
  nextDoc: AdventureScenarioDocument,
  targetIdSet: ReadonlySet<string>,
): void {
  for (const loc of nextDoc.locations) {
    if (targetIdSet.has(loc.id) && loc.connectsTo.length === 0) {
      const fallbackDest = nextDoc.locations.find(
        (other) => !sameName(other.name, loc.name),
      );
      if (fallbackDest) loc.connectsTo = [fallbackDest.name];
    }
  }
}

/**
 * Deterministically expand a single Horizon node or an entire Act offline.
 */
export function expandAdventureHorizonLocal(
  doc: AdventureScenarioDocument,
  target: AdventureExpandTarget,
  partyChoices?: string,
  rng: Rng = defaultRng,
  now: () => number = Date.now,
): AdventureExpandResult {
  const {
    nodes: targets,
    climaxes,
    warning,
  } = resolveExpansionTargets(doc, target);
  if (targets.length === 0 && climaxes.length === 0) {
    return {
      document: doc,
      output: renderAdventureScenarioToOutput(doc),
      expandedNodeIds: [],
      warnings: warning ? [warning] : [],
      aiFallback: false,
    };
  }

  const choices = sanitizePartyChoices(partyChoices);
  const targetIdSet = new Set(targets.map((n) => n.id));
  const targetClimaxIdSet = new Set(climaxes.map((c) => c.id));
  const nextDoc: AdventureScenarioDocument = structuredClone(doc);

  expandLocalHorizonCards(nextDoc, targetIdSet, choices, rng);
  updateGraphAndClimaxLocal(nextDoc, targetIdSet, targetClimaxIdSet, choices);
  syncCardHorizonSketches(nextDoc);
  addBackupClueIfNeeded(nextDoc, choices, rng);

  if (choices) {
    const label =
      target.kind === "act"
        ? `Act ${target.act} Expansion`
        : target.kind === "climax"
          ? climaxes.map((c) => c.title).join(", ")
          : targets.map((t) => t.title).join(", ");
    nextDoc.playUpdates.push({
      id: `play-update-${nextDoc.playUpdates.length + 1}`,
      targetLabel: label,
      summary: choices,
      timestamp: new Date(now()).toISOString(),
    });
  }

  ensureExpandedLocationConnections(nextDoc, targetIdSet);

  const profile = resolveAdventureScaleProfile(nextDoc.scale);
  const analysis = analyzeScenarioGraph(nextDoc.graph, profile);
  const warnings = [...analysis.hard, ...analysis.soft];

  return {
    document: nextDoc,
    output: renderAdventureScenarioToOutput(nextDoc),
    expandedNodeIds: [...targetIdSet, ...targetClimaxIdSet],
    warnings,
    aiFallback: false,
  };
}

/** Format a compact GM cheat sheet from a structured AdventureScenarioDocument. */
export function renderAdventureGmSheet(doc: AdventureScenarioDocument): string {
  const actLines = ([1, 2, 3, 4] as const)
    .map((act) => {
      const nodes = doc.graph.nodes.filter((n) => n.act === act);
      const climaxes = doc.climaxSetPieces.filter((c) => c.act === act);
      if (nodes.length === 0 && climaxes.length === 0) return "";
      const entries = [
        ...nodes.map((n) =>
          n.detailState === "horizon"
            ? `- [Horizon] ${n.title} (${n.kind}): ${n.horizon?.hook ?? "Unexpanded"}`
            : `- [Detailed] ${n.title} (${n.kind})`,
        ),
        ...climaxes.map((c) =>
          c.detailState === "horizon"
            ? `- [Horizon] ${c.title} (climax): ${c.horizon?.hook ?? "Unexpanded"}`
            : `- [Detailed] ${c.title} (climax)`,
        ),
      ].join("\n");
      return `## Act ${act}\n${entries}`;
    })
    .filter(Boolean);

  return [
    `# ${doc.title} — GM Cheat Sheet`,
    `**Throughline:** ${doc.throughline}`,
    `**Objective:** ${doc.lockedTruth.primaryObjective}`,
    `**Hidden Truth:** ${doc.lockedTruth.hiddenTruth}`,
    `**Midpoint Turn:** ${doc.lockedTruth.midpointTurn}`,
    ...actLines,
  ].join("\n\n");
}
