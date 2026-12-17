/**
 * Deterministic Local Progressive Horizon Expansion (Phase 2).
 */

import { type Rng, defaultRng, pickFrom } from "../random-utils";
import {
  ADVENTURE_DISCOVERY_TYPES_BY_GENRE,
  ADVENTURE_THREAT_TYPES_BY_GENRE,
  forAdventureGenre,
} from "../public-adventure-constants";
import { sameName } from "../adventure-name";
import { resolveAdventureScaleProfile } from "./adventure-scale";
import { sanitizePartyChoices } from "./adventure-horizon-prompts";
import { renderAdventureScenarioToOutput } from "./adventure-local-renderer";
import { analyzeScenarioGraph } from "./adventure-scenario-analyzer";
import type { AdventureScenarioNode } from "./adventure-scenario-graph";
import type {
  AdventureClimaxSetPiece,
  AdventureDiscoveryCard,
  AdventureExpandResult,
  AdventureExpandTarget,
  AdventureHorizonSketch,
  AdventureLocationCard,
  AdventureNpcCard,
  AdventureScenarioDocument,
  AdventureThreatCard,
} from "./adventure-scenario-types";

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

export function resolveTargetNodes(
  doc: AdventureScenarioDocument,
  target: AdventureExpandTarget,
): { nodes: AdventureScenarioNode[]; warning?: string } {
  if (target.kind === "node") {
    const found = doc.graph.nodes.find((n) => n.id === target.nodeId);
    if (!found || !isExpandableHorizonNode(found)) {
      return {
        nodes: [],
        warning: `Node "${target.nodeId}" is already detailed, unsupported for expansion, or no longer exists.`,
      };
    }
    return { nodes: [found] };
  }
  const actNodes = doc.graph.nodes.filter(
    (n) => n.act === target.act && isExpandableHorizonNode(n),
  );
  if (actNodes.length === 0) {
    return {
      nodes: [],
      warning: `All expandable nodes in Act ${target.act} are already detailed.`,
    };
  }
  return { nodes: actNodes };
}

function expandLocationCard(
  loc: AdventureLocationCard,
  crucibleName: string,
  choices: string,
): AdventureLocationCard {
  const hook = loc.horizon?.hook ?? `Events escalate at ${loc.name}.`;
  const stakes =
    loc.horizon?.stakes ?? `Control of ${loc.name} shifts the arc.`;
  const choiceNote = choices ? ` Adapted to table events: ${choices}.` : "";
  return {
    ...loc,
    detailState: "detailed",
    description: `${hook}${choiceNote}`.trim(),
    hazard:
      loc.hazard ||
      `Escalating resistance and shifting hazards guard ${loc.name}.`,
    leverage:
      loc.leverage ||
      `Exploit ${loc.horizon?.factionOwner ?? "local factions"} to secure leverage toward ${crucibleName}.`,
    dilemma:
      loc.dilemma ||
      `${stakes} — press hard now or preserve allies for the next confrontation.`,
    ...(choices ? { expandedFromPlayContext: choices } : {}),
  };
}

function expandNpcCard(
  npc: AdventureNpcCard,
  choices: string,
): AdventureNpcCard {
  const hook =
    npc.horizon?.hook ?? `${npc.name} forces an immediate confrontation.`;
  const stakes =
    npc.horizon?.stakes ?? `${npc.name}'s move reshapes faction alignments.`;
  const choiceNote = choices ? ` Reacting to: ${choices}.` : "";
  return {
    ...npc,
    detailState: "detailed",
    tactic: npc.tactic || `${hook}${choiceNote}`.trim(),
    secret:
      npc.secret ||
      `Quietly holds critical leverage tied to ${stakes.toLowerCase()}`,
    leverage:
      npc.leverage ||
      `Exploit ${npc.name}'s conflict with ${npc.opposes || "rival powers"}.`,
    dilemma:
      npc.dilemma ||
      `Cut a risky deal with ${npc.name} or expose them before they strike.`,
    ...(choices ? { expandedFromPlayContext: choices } : {}),
  };
}

function expandThreatCard(
  threat: AdventureThreatCard,
  genre: string,
  choices: string,
  rng: Rng,
): AdventureThreatCard {
  const flavor = pickFrom(
    forAdventureGenre(ADVENTURE_THREAT_TYPES_BY_GENRE, genre),
    rng,
  );
  const hook = threat.horizon?.hook ?? threat.text ?? flavor;
  const stakes =
    threat.horizon?.stakes ?? "Delay gives antagonists the upper hand.";
  return {
    ...threat,
    detailState: "detailed",
    text: `${hook}${choices ? ` (Shaped by: ${choices})` : ""}`,
    escalates: threat.escalates || stakes,
    ...(choices ? { expandedFromPlayContext: choices } : {}),
  };
}

function expandDiscoveryCard(
  disc: AdventureDiscoveryCard,
  choices: string,
): AdventureDiscoveryCard {
  const hook = disc.horizon?.hook ?? disc.text;
  const stakes =
    disc.horizon?.stakes ?? `Opens ${disc.opens || "a decisive route"}.`;
  return {
    ...disc,
    detailState: "detailed",
    text: `${hook} (${stakes})${choices ? ` — Adapted: ${choices}` : ""}`,
    ...(choices ? { expandedFromPlayContext: choices } : {}),
  };
}

export function expandClimaxCard(
  climax: AdventureClimaxSetPiece,
  choices: string,
): AdventureClimaxSetPiece {
  const hook =
    climax.horizon?.hook ||
    `All surviving factions converge at ${climax.location || "the Crucible"}.`;
  const stakes = climax.horizon?.stakes || "Decides the final fate of the arc.";
  const choiceNote = choices ? ` Shaped by table events: ${choices}.` : "";
  return {
    ...climax,
    detailState: "detailed",
    situation: climax.situation || `${hook}${choiceNote}`.trim(),
    dynamicElements:
      climax.dynamicElements ||
      `Escalating clock at ${climax.location || "the Crucible"} with rival objectives colliding each round.`,
    stakes: climax.stakes || stakes,
    ...(choices ? { expandedFromPlayContext: choices } : {}),
  };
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

function expandLocalHorizonCards(
  nextDoc: AdventureScenarioDocument,
  targetIdSet: ReadonlySet<string>,
  choices: string,
  rng: Rng,
): void {
  const crucibleName =
    nextDoc.locations.find((l) => l.isCrucible || l.tier === "crucible")
      ?.name ??
    nextDoc.locations.at(-1)?.name ??
    "the Crucible";

  nextDoc.locations = nextDoc.locations.map((l) =>
    targetIdSet.has(l.id) ? expandLocationCard(l, crucibleName, choices) : l,
  );
  nextDoc.npcs = nextDoc.npcs.map((n) =>
    targetIdSet.has(n.id) ? expandNpcCard(n, choices) : n,
  );
  nextDoc.threats = nextDoc.threats.map((t) =>
    targetIdSet.has(t.id)
      ? expandThreatCard(t, nextDoc.genre, choices, rng)
      : t,
  );
  nextDoc.discoveries = nextDoc.discoveries.map((d) =>
    targetIdSet.has(d.id) ? expandDiscoveryCard(d, choices) : d,
  );
}

function updateGraphAndClimaxLocal(
  nextDoc: AdventureScenarioDocument,
  target: AdventureExpandTarget,
  targetIdSet: ReadonlySet<string>,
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

  if (target.kind === "act") {
    nextDoc.climaxSetPieces = nextDoc.climaxSetPieces.map((c) =>
      c.act === target.act && c.detailState === "horizon"
        ? expandClimaxCard(c, choices)
        : c,
    );
  } else if (choices) {
    nextDoc.climaxSetPieces = nextDoc.climaxSetPieces.map((c) =>
      c.detailState === "horizon" && c.horizon
        ? {
            ...c,
            horizon: {
              ...c.horizon,
              hook: `${c.horizon.hook} (Shifted by: ${choices.slice(0, 120)})`,
            },
          }
        : c,
    );
  }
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
  const { nodes: targets, warning } = resolveTargetNodes(doc, target);
  if (targets.length === 0) {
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
  const nextDoc: AdventureScenarioDocument = structuredClone(doc);

  expandLocalHorizonCards(nextDoc, targetIdSet, choices, rng);
  updateGraphAndClimaxLocal(nextDoc, target, targetIdSet, choices);
  syncCardHorizonSketches(nextDoc);
  addBackupClueIfNeeded(nextDoc, choices, rng);

  if (choices) {
    const label =
      target.kind === "act"
        ? `Act ${target.act} Expansion`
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
    expandedNodeIds: [...targetIdSet],
    warnings,
    aiFallback: false,
  };
}

/** Format a compact GM cheat sheet from a structured AdventureScenarioDocument. */
export function renderAdventureGmSheet(doc: AdventureScenarioDocument): string {
  const actLines = ([1, 2, 3, 4] as const)
    .map((act) => {
      const nodes = doc.graph.nodes.filter((n) => n.act === act);
      if (nodes.length === 0) return "";
      const entries = nodes
        .map((n) =>
          n.detailState === "horizon"
            ? `- [Horizon] ${n.title} (${n.kind}): ${n.horizon?.hook ?? "Unexpanded"}`
            : `- [Detailed] ${n.title} (${n.kind})`,
        )
        .join("\n");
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
