/**
 * Structured AdventureScenarioDocument Builder & Horizon Sync Helpers (Phase 2).
 */

import { asArray, asRecord } from "../llm-response-utils";
import { trimmedText as text } from "../adventure-name";
import type { AdventureGeneratorOptions } from "../public-adventure";
import {
  resolveAdventurePrepMode,
  resolveAdventureScaleProfile,
  type AdventureScaleProfile,
} from "./adventure-scale";
import {
  buildClimaxCards,
  buildDiscoveryCards,
  buildEscalationBeats,
  buildLocationCards,
  buildNpcCards,
  buildThreatCards,
  lineTexts,
} from "./adventure-scenario-cards";
import type {
  AdventureScenarioDetailState,
  AdventureScenarioGraph,
  AdventureScenarioNode,
} from "./adventure-scenario-graph";
import type {
  AdventureDiscoveryCard,
  AdventureHorizonSketch,
  AdventureLocationCard,
  AdventureNpcCard,
  AdventurePrepMode,
  AdventureScenarioDocument,
  AdventureThreatCard,
} from "./adventure-scenario-types";

type Json = Record<string, unknown>;

function syncGraphNodesFromCards(
  graph: AdventureScenarioGraph,
  locations: readonly AdventureLocationCard[],
  npcs: readonly AdventureNpcCard[],
  threats: readonly AdventureThreatCard[],
  discoveries: readonly AdventureDiscoveryCard[],
  finalAct: 1 | 2 | 3 | 4,
  prepMode: AdventurePrepMode,
): AdventureScenarioGraph {
  const cardById = new Map<
    string,
    {
      act: 1 | 2 | 3 | 4;
      detailState: AdventureScenarioDetailState;
      horizon?: AdventureHorizonSketch;
    }
  >();
  for (const l of locations) cardById.set(l.id, l);
  for (const n of npcs) cardById.set(n.id, n);
  for (const t of threats) cardById.set(t.id, t);
  for (const d of discoveries) cardById.set(d.id, d);

  const nodes: AdventureScenarioNode[] = graph.nodes.map((node) => {
    const matched = cardById.get(node.id);
    if (matched) {
      return {
        ...node,
        act: matched.act,
        detailState: matched.detailState,
        ...(matched.horizon
          ? { horizon: matched.horizon }
          : { horizon: undefined }),
      };
    }
    if (node.kind === "outcome") {
      const detailState: AdventureScenarioDetailState =
        prepMode === "horizon" ? "horizon" : "detailed";
      return {
        ...node,
        act: finalAct,
        detailState,
        ...(detailState === "horizon"
          ? {
              horizon: node.horizon ?? {
                hook: `${node.title} looms as an unresolved Act ${finalAct} ending.`,
                stakes: `Determines the final shape of the crisis.`,
              },
            }
          : {}),
      };
    }
    return { ...node, act: 1, detailState: "detailed" };
  });

  return {
    nodes,
    edges: graph.edges.map((e) => ({ ...e })),
  };
}

/**
 * Construct a canonical AdventureScenarioDocument from Stage 1-3 or parsed AI/local JSON.
 */
export function buildScenarioDocumentFromStages(params: {
  situation: Json;
  cast: Json;
  consequences: Json;
  options: AdventureGeneratorOptions;
  graph: AdventureScenarioGraph;
  scaleProfile?: AdventureScaleProfile;
}): AdventureScenarioDocument {
  const { situation, cast, consequences, options, graph } = params;
  const profile =
    params.scaleProfile ?? resolveAdventureScaleProfile(options.scale);
  const prepMode = resolveAdventurePrepMode(profile.label, options.prepMode);
  const finalAct = profile.acts.at(-1) ?? 3;

  const rawLocations = asArray(cast.keyLocations).map(asRecord);
  const rawNpcs = asArray(cast.npcs).map(asRecord);
  const locations = buildLocationCards(rawLocations, graph, profile, prepMode);
  const npcs = buildNpcCards(rawNpcs, locations, graph, prepMode);
  const threats = buildThreatCards(
    asArray(consequences.threats),
    graph,
    prepMode,
  );
  const discoveries = buildDiscoveryCards(
    asArray(consequences.discoveries),
    locations,
    graph,
    prepMode,
  );
  const syncedGraph = syncGraphNodesFromCards(
    graph,
    locations,
    npcs,
    threats,
    discoveries,
    finalAct,
    prepMode,
  );

  return {
    version: 1,
    prepMode,
    themeId: options.themeId || "fantasy",
    genre: options.genre || "Classic Fantasy",
    archetype: options.archetype || "Investigation & Mystery",
    scale: profile.label,
    tone: options.tone || "Heroic & High Stakes",
    title: text(situation.title) || "Untitled Adventure",
    summary: text(situation.summary),
    throughline: text(situation.throughline),
    lockedTruth: {
      coldOpen: text(situation.coldOpen),
      initialSituation: text(situation.initialSituation),
      primaryObjective: text(situation.primaryObjective),
      hiddenTruth: text(situation.hiddenTruth),
      midpointTurn: text(situation.midpointTurn),
      assets: asArray(situation.assets).map((a) => {
        const r = asRecord(a);
        return {
          name: text(r.name),
          status: text(r.status),
          place: text(r.place),
          heldBy: text(r.heldBy),
        };
      }),
    },
    locations,
    npcs,
    threats,
    discoveries,
    escalationBeats: buildEscalationBeats(consequences.escalationBeats),
    climaxSetPieces: buildClimaxCards(
      asArray(consequences.climaxSetPieces),
      finalAct,
      prepMode,
    ),
    complications: lineTexts(consequences.complications),
    rewards: lineTexts(consequences.rewards),
    outcomes: lineTexts(consequences.outcomes),
    hooks: lineTexts(consequences.hooks),
    graph: syncedGraph,
    playUpdates: [],
  };
}
