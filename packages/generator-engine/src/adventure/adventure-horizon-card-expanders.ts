/**
 * Deterministic Local Card Expanders for Horizon Sketches (Phase 2).
 */

import { type Rng, pickFrom } from "../random-utils";
import {
  ADVENTURE_THREAT_TYPES_BY_GENRE,
  forAdventureGenre,
} from "../public-adventure-constants";
import type {
  AdventureClimaxSetPiece,
  AdventureDiscoveryCard,
  AdventureLocationCard,
  AdventureNpcCard,
  AdventureScenarioDocument,
  AdventureThreatCard,
} from "./adventure-scenario-types";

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

/** Expand a deferred Horizon Climax Set-Piece into full table craft locally. */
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

/** Expand targeted location, NPC, threat, and discovery cards deterministically. */
export function expandLocalHorizonCards(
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
