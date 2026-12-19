/**
 * Stage Card Mappers for Structured AdventureScenarioDocument Construction (Phase 2).
 */

import { asArray, asRecord } from "../llm-response-utils";
import {
  sameName,
  trimmedText as text,
  trimmedTexts as texts,
} from "../adventure-name";
import type { AdventureScaleProfile } from "./adventure-scale";
import type {
  AdventureScenarioDetailState,
  AdventureScenarioGraph,
} from "./adventure-scenario-graph";
import type {
  AdventureClimaxSetPiece,
  AdventureDiscoveryCard,
  AdventureEscalationBeat,
  AdventureHorizonSketch,
  AdventureLocationCard,
  AdventureNpcCard,
  AdventurePrepMode,
  AdventureThreatCard,
} from "./adventure-scenario-types";

type Json = Record<string, unknown>;

function clampAct(raw: unknown, fallback: 1 | 2 | 3 | 4): 1 | 2 | 3 | 4 {
  const n = Number(raw);
  if (n === 1 || n === 2 || n === 3 || n === 4) return n;
  return fallback;
}

function readSketch(
  raw: unknown,
  fallbackHook: string,
  fallbackStakes: string,
  fallbackGate?: string,
  fallbackFaction?: string,
): AdventureHorizonSketch {
  const r = asRecord(raw);
  const hook = text(r.hook) || fallbackHook;
  const stakes = text(r.stakes) || fallbackStakes;
  const gate = text(r.gate) || fallbackGate;
  const factionOwner = text(r.factionOwner) || fallbackFaction;
  return {
    hook,
    stakes,
    ...(gate ? { gate } : {}),
    ...(factionOwner ? { factionOwner } : {}),
  };
}

function defaultActForIndex(
  idx: number,
  total: number,
  isEntry: boolean,
  isCrucible: boolean,
  profile: AdventureScaleProfile,
): 1 | 2 | 3 | 4 {
  const finalAct = profile.acts.at(-1) ?? 3;
  if (isEntry || idx === 0) return 1;
  if (isCrucible) return finalAct;
  if (profile.id === "campaign-arc") {
    return idx >= Math.ceil(total / 2) ? 3 : 2;
  }
  return 2;
}

const LOCATION_OPTIONAL_FIELDS = [
  "hazard",
  "leverage",
  "dilemma",
  "role",
  "relation",
] as const;

const NPC_OPTIONAL_FIELDS = [
  "tactic",
  "goal",
  "secret",
  "leverage",
  "dilemma",
  "relation",
] as const;

function applyOptionalTexts<T extends object>(
  target: T,
  source: Json,
  keys: readonly (keyof T & string)[],
): T {
  for (const key of keys) {
    const val = text(source[key]);
    if (val) (target as Json)[key] = val;
  }
  return target;
}

function horizonStateForAct(
  prepMode: AdventurePrepMode,
  act: 1 | 2 | 3 | 4,
): AdventureScenarioDetailState {
  return prepMode === "horizon" && act >= 2 ? "horizon" : "detailed";
}

function resolveLocationFlags(
  loc: Json,
  idx: number,
  gNode: AdventureScenarioGraph["nodes"][number] | undefined,
) {
  const isEntry = loc.isEntry === true || gNode?.isEntry === true || idx === 0;
  const isCrucible = Boolean(gNode?.isCrucible || gNode?.tier === "crucible");
  const tier: AdventureLocationCard["tier"] = isCrucible
    ? "crucible"
    : isEntry
      ? "entry"
      : "core";
  return { isEntry, isCrucible, tier };
}

function attachLocationHorizon(
  card: AdventureLocationCard,
  loc: Json,
  gatedBy: string | undefined,
): void {
  if (card.detailState !== "horizon") return;
  card.horizon = readSketch(
    loc.horizon,
    card.description || `Events converge at ${card.name}.`,
    text(loc.dilemma) || `Control of ${card.name} tips the arc.`,
    gatedBy,
  );
}

function toLocationCard(
  loc: Json,
  idx: number,
  total: number,
  gNode: AdventureScenarioGraph["nodes"][number] | undefined,
  profile: AdventureScaleProfile,
  prepMode: AdventurePrepMode,
): AdventureLocationCard {
  const name = text(loc.name) || gNode?.title || `Location ${idx + 1}`;
  const { isEntry, isCrucible, tier } = resolveLocationFlags(loc, idx, gNode);
  const act = clampAct(
    loc.act ?? gNode?.act,
    defaultActForIndex(idx, total, isEntry, isCrucible, profile),
  );
  const gatedBy = text(loc.gatedBy) || gNode?.gatedBy;
  const card: AdventureLocationCard = {
    id: gNode?.id ?? `loc-${idx}`,
    name,
    act,
    tier,
    detailState: horizonStateForAct(prepMode, act),
    connectsTo: texts(loc.connectsTo),
    description: text(loc.description),
  };
  if (isEntry) card.isEntry = true;
  if (isCrucible) card.isCrucible = true;
  if (gatedBy) card.gatedBy = gatedBy;
  attachLocationHorizon(card, loc, gatedBy);
  return applyOptionalTexts(card, loc, LOCATION_OPTIONAL_FIELDS);
}

export function buildLocationCards(
  rawLocations: Json[],
  graph: AdventureScenarioGraph,
  profile: AdventureScaleProfile,
  prepMode: AdventurePrepMode,
): AdventureLocationCard[] {
  const graphLocs = graph.nodes.filter((n) => n.kind === "location");
  return rawLocations.map((loc, idx) =>
    toLocationCard(
      loc,
      idx,
      rawLocations.length,
      graphLocs[idx],
      profile,
      prepMode,
    ),
  );
}

function resolveNpcAct(
  npc: Json,
  idx: number,
  locations: readonly AdventureLocationCard[],
  gNode: AdventureScenarioGraph["nodes"][number] | undefined,
  operatesAt: string,
): 1 | 2 | 3 | 4 {
  const baseLoc = operatesAt
    ? locations.find((l) => sameName(l.name, operatesAt))
    : undefined;
  return clampAct(npc.act ?? gNode?.act ?? baseLoc?.act, idx === 0 ? 1 : 2);
}

function attachNpcHorizon(card: AdventureNpcCard, npc: Json): void {
  if (card.detailState !== "horizon") return;
  const where = card.operatesAt || "the frontier";
  card.horizon = readSketch(
    npc.horizon,
    text(npc.tactic) || `${card.name} moves to seize leverage at ${where}.`,
    card.agenda || `${card.name}'s agenda threatens rival factions.`,
    undefined,
    card.name,
  );
}

function toNpcCard(
  npc: Json,
  idx: number,
  locations: readonly AdventureLocationCard[],
  gNode: AdventureScenarioGraph["nodes"][number] | undefined,
  prepMode: AdventurePrepMode,
): AdventureNpcCard {
  const name = text(npc.name) || gNode?.title || `NPC ${idx + 1}`;
  const operatesAt = text(npc.operatesAt);
  const act = resolveNpcAct(npc, idx, locations, gNode, operatesAt);
  const agenda = text(npc.agenda) || text(npc.goal);
  const opposes = text(npc.opposes);
  const card: AdventureNpcCard = {
    id: gNode?.id ?? `npc-${idx}`,
    name,
    act,
    detailState: horizonStateForAct(prepMode, act),
    role: text(npc.role) || "Faction actor",
  };
  if (operatesAt) card.operatesAt = operatesAt;
  if (opposes) card.opposes = opposes;
  if (agenda) card.agenda = agenda;
  attachNpcHorizon(card, npc);
  return applyOptionalTexts(card, npc, NPC_OPTIONAL_FIELDS);
}

export function buildNpcCards(
  rawNpcs: Json[],
  locations: readonly AdventureLocationCard[],
  graph: AdventureScenarioGraph,
  prepMode: AdventurePrepMode,
): AdventureNpcCard[] {
  const graphNpcs = graph.nodes.filter((n) => n.kind === "npc");
  return rawNpcs.map((npc, idx) =>
    toNpcCard(npc, idx, locations, graphNpcs[idx], prepMode),
  );
}

function parseTitleAndText(
  raw: unknown,
  fallbackTitle: string,
): { title: string; text: string; record: Json } {
  if (typeof raw === "string") {
    const m = raw.match(/^\*{0,2}([^:*]+)\*{0,2}:\s*([\s\S]*)$/);
    return {
      title: m?.[1]?.trim() || fallbackTitle,
      text: m?.[2]?.trim() || raw.trim(),
      record: {},
    };
  }
  const record = asRecord(raw);
  return {
    title: text(record.title) || fallbackTitle,
    text: text(record.text),
    record,
  };
}

function toThreatCard(
  raw: unknown,
  idx: number,
  gNode: AdventureScenarioGraph["nodes"][number] | undefined,
  prepMode: AdventurePrepMode,
): AdventureThreatCard {
  const {
    title,
    text: body,
    record,
  } = parseTitleAndText(raw, `Threat ${idx + 1}`);
  const act = clampAct(record.act ?? gNode?.act, idx === 0 ? 1 : 2);
  const detailState = horizonStateForAct(prepMode, act);
  const escalates = text(record.escalates);
  const card: AdventureThreatCard = {
    id: gNode?.id ?? `threat-${idx}`,
    title,
    act,
    detailState,
    text: body,
    involves: texts(record.involves),
  };
  if (escalates) card.escalates = escalates;
  if (detailState === "horizon") {
    card.horizon = readSketch(
      record.horizon,
      body || `${title} escalates across the region.`,
      escalates || `${title} forces a costly reckoning.`,
    );
  }
  return card;
}

export function buildThreatCards(
  rawThreats: unknown[],
  graph: AdventureScenarioGraph,
  prepMode: AdventurePrepMode,
): AdventureThreatCard[] {
  const graphThreats = graph.nodes.filter((n) => n.kind === "threat");
  return rawThreats.map((raw, idx) =>
    toThreatCard(raw, idx, graphThreats[idx], prepMode),
  );
}

/** `{ foreshadowsMidpoint: true }` for a discovery that sets up the midpoint. */
const midpointFlag = (record: Record<string, unknown>) =>
  record.foreshadowsMidpoint === true ? { foreshadowsMidpoint: true } : {};

function toDiscoveryCard(
  raw: unknown,
  idx: number,
  locations: readonly AdventureLocationCard[],
  gNode: AdventureScenarioGraph["nodes"][number] | undefined,
  prepMode: AdventurePrepMode,
): AdventureDiscoveryCard {
  const {
    title,
    text: body,
    record,
  } = parseTitleAndText(raw, `Clue ${idx + 1}`);
  const foundAt = texts(record.foundAt);
  const firstLoc = foundAt[0]
    ? locations.find((l) => sameName(l.name, foundAt[0]))
    : undefined;
  const act = clampAct(
    record.act ?? gNode?.act ?? firstLoc?.act,
    idx === 0 ? 1 : 2,
  );
  const detailState = horizonStateForAct(prepMode, act);
  const opens = text(record.opens);
  const card: AdventureDiscoveryCard = {
    id: gNode?.id ?? `clue-${idx}`,
    title,
    act,
    detailState,
    text: body,
    foundAt,
    opens,
    involves: texts(record.involves),
    ...midpointFlag(record),
  };
  if (String(record.foreshadowsMidpoint).trim().toLowerCase() === "true") {
    card.foreshadowsMidpoint = true;
  }
  if (detailState === "horizon") {
    card.horizon = readSketch(
      record.horizon,
      body || `Lead pointing toward ${opens || "the next front"}.`,
      `Unlocks ${opens || "critical leverage"}.`,
    );
  }
  return card;
}

export function buildDiscoveryCards(
  rawDiscoveries: unknown[],
  locations: readonly AdventureLocationCard[],
  graph: AdventureScenarioGraph,
  prepMode: AdventurePrepMode,
): AdventureDiscoveryCard[] {
  const graphClues = graph.nodes.filter((n) => n.kind === "clue");
  return rawDiscoveries.map((raw, idx) =>
    toDiscoveryCard(raw, idx, locations, graphClues[idx], prepMode),
  );
}

export function buildClimaxCards(
  rawClimaxes: unknown[],
  finalAct: 1 | 2 | 3 | 4,
  prepMode: AdventurePrepMode,
): AdventureClimaxSetPiece[] {
  return asArray(rawClimaxes).map((c, idx) => {
    const r = asRecord(c);
    const title = text(r.title) || `Climax Crucible ${idx + 1}`;
    const location = text(r.location);
    const detailState: AdventureScenarioDetailState =
      prepMode === "horizon" ? "horizon" : "detailed";
    if (detailState === "horizon") {
      const sketch = asRecord(r.horizon);
      return {
        id: `climax-${idx}`,
        title,
        act: finalAct,
        detailState,
        location,
        situation: "",
        dynamicElements: "",
        stakes: "",
        involves: texts(r.involves),
        horizon: {
          hook:
            text(sketch.hook) ||
            `Convergence looms at ${location || "the Crucible"} in Act ${finalAct}.`,
          stakes:
            text(sketch.stakes) ||
            `Decides who controls ${location || "the final confrontation"}.`,
        },
      };
    }
    return {
      id: `climax-${idx}`,
      title,
      act: finalAct,
      detailState,
      location,
      situation: text(r.situation),
      dynamicElements: text(r.dynamicElements),
      stakes: text(r.stakes),
      involves: texts(r.involves),
    };
  });
}

export function buildEscalationBeats(raw: unknown): AdventureEscalationBeat[] {
  return asArray(raw).map((b) => {
    const r = asRecord(b);
    return {
      phase: text(r.phase) || "Beat",
      trigger: text(r.trigger),
      consequence: text(r.consequence),
      ...(texts(r.involves).length ? { involves: texts(r.involves) } : {}),
    };
  });
}

export function lineTexts(raw: unknown): string[] {
  return asArray(raw)
    .map((item) => {
      if (typeof item === "string") return item.trim();
      const r = asRecord(item);
      const t = text(r.title);
      const body = text(r.text);
      return t && body ? `**${t}**: ${body}` : t || body;
    })
    .filter(Boolean);
}
