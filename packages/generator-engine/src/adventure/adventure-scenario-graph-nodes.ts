/**
 * Scenario Graph Node Coercion & Gate-Key Helpers (Phase 1/2).
 */

import { findNamed, normName, trimmedText as text } from "../adventure-name";
import {
  addUniqueScenarioEdge as addUniqueEdge,
  findScenarioNodesMentionedIn as findNodesMentionedIn,
} from "./adventure-scenario-markdown";
import type {
  AdventureScenarioDetailState,
  AdventureScenarioEdge,
  AdventureScenarioNode,
  AdventureScenarioNodeKind,
  AdventureScenarioTier,
} from "./adventure-scenario-graph";
import type { AdventureHorizonSketch } from "./adventure-scenario-types";

type Json = Record<string, unknown>;

const UNLOCK_ACTION_RE =
  /\b(open\w*|unlock\w*|access|enter|entry|passage|route|bypass|admit\w*|clearance|key|seal|pass|gate\w*|smuggl\w*|escort\w*|grant\w*|allow\w*|control\w*|command\w*|guard\w*)\b/i;

export function clampAct(raw: unknown, fallback: 1 | 2 | 3 | 4): 1 | 2 | 3 | 4 {
  const num = Number(raw);
  if (num === 1 || num === 2 || num === 3 || num === 4) return num;
  return fallback;
}

export function readHorizonSketch(
  raw: unknown,
): AdventureHorizonSketch | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const hook = text(r.hook);
  const stakes = text(r.stakes);
  if (!hook && !stakes) return undefined;
  const gate = text(r.gate) || undefined;
  const factionOwner = text(r.factionOwner) || undefined;
  return {
    hook: hook || stakes,
    stakes: stakes || hook,
    ...(gate ? { gate } : {}),
    ...(factionOwner ? { factionOwner } : {}),
  };
}

export function readDetailState(raw: unknown): AdventureScenarioDetailState {
  return raw === "horizon" ? "horizon" : "detailed";
}

export function findNodeByName(
  nodes: readonly AdventureScenarioNode[],
  name: string,
  kinds?: readonly AdventureScenarioNodeKind[],
): AdventureScenarioNode | undefined {
  return findNamed(
    kinds ? nodes.filter((n) => kinds.includes(n.kind)) : nodes,
    name,
    (n) => n.title,
  );
}

export function toLocationNode(
  loc: Json,
  idx: number,
  hasExplicitEntry: boolean,
  /** The climax places, by the exact names the locations have. */
  crucibleNames: readonly string[],
  finalAct: 1 | 2 | 3 | 4,
): AdventureScenarioNode {
  const name = text(loc.name) || `Location ${idx + 1}`;
  const gatedBy = text(loc.gatedBy) || undefined;
  const isCrucible = crucibleNames.includes(name);
  const isEntry =
    loc.isEntry === true || (!hasExplicitEntry && idx === 0 && !gatedBy);
  const tier: AdventureScenarioTier = isCrucible
    ? "crucible"
    : isEntry
      ? "entry"
      : "core";
  const defaultAct: 1 | 2 | 3 | 4 = isCrucible ? finalAct : isEntry ? 1 : 2;
  const horizon = readHorizonSketch(loc.horizon);
  return {
    id: `loc-${idx}`,
    kind: "location",
    title: name,
    act: clampAct(loc.act, defaultAct),
    tier,
    detailState: readDetailState(loc.detailState),
    ...(horizon ? { horizon } : {}),
    ...(gatedBy ? { gatedBy } : {}),
    ...(isEntry ? { isEntry: true } : {}),
    ...(isCrucible ? { isCrucible: true } : {}),
  };
}

export function toNpcNode(
  npc: Json,
  idx: number,
  locationNodes: readonly AdventureScenarioNode[],
  edges: AdventureScenarioEdge[],
): AdventureScenarioNode {
  const name = text(npc.name) || `NPC ${idx + 1}`;
  const agenda = text(npc.agenda || npc.goal) || undefined;
  const baseName = text(npc.operatesAt);
  const baseLoc = baseName
    ? findNodeByName(locationNodes, baseName)
    : findNodesMentionedIn(
        locationNodes,
        `${text(npc.relation)} ${text(npc.role)}`,
      )[0];
  const horizon = readHorizonSketch(npc.horizon);
  const node: AdventureScenarioNode = {
    id: `npc-${idx}`,
    kind: "npc",
    title: name,
    act: clampAct(npc.act, baseLoc?.act ?? 2),
    tier: baseLoc?.tier === "entry" ? "entry" : "core",
    detailState: readDetailState(npc.detailState),
    ...(horizon ? { horizon } : {}),
    ...(agenda ? { agenda } : {}),
  };
  const anchor =
    baseLoc ??
    (locationNodes.length > 0
      ? locationNodes[idx % locationNodes.length]
      : undefined);
  if (anchor) {
    addUniqueEdge(edges, {
      from: anchor.id,
      to: node.id,
      type: "leads_to",
      label: "operates at",
    });
  }
  return node;
}

function mentionsPhrase(haystack: string, target: string): boolean {
  const h = normName(haystack);
  const t = normName(target);
  return t.length >= 3 && ` ${h} `.includes(` ${t} `);
}

export function npcOpensGatedLocation(
  rawNpc: Json,
  npcNode: AdventureScenarioNode,
  locNode: AdventureScenarioNode,
): boolean {
  const gatedBy = locNode.gatedBy?.trim();
  if (!gatedBy) return false;
  if (normName(gatedBy) === normName(npcNode.title)) return true;
  if (!/'s\b|s'\b/i.test(gatedBy) && mentionsPhrase(gatedBy, npcNode.title)) {
    return true;
  }
  const combined = `${text(rawNpc.leverage)} ${text(rawNpc.secret)}`.trim();
  if (!combined) return false;
  if (mentionsPhrase(combined, gatedBy)) return true;
  return (
    mentionsPhrase(combined, locNode.title) && UNLOCK_ACTION_RE.test(combined)
  );
}
