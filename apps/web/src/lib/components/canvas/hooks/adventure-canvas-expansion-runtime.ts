/**
 * Runtime pieces for Adventure Canvas Horizon expansion (#6028): the default
 * expander (local tables or the AI service), abort detection, and the
 * earliest-unexpanded-Act lookup behind Prep Next Act.
 */

import type { Node } from "@xyflow/svelte";
import { expandAdventureHorizonTarget } from "generator-engine/adventure/adventure-horizon-expand";
import type {
  AdventureExpandResult,
  AdventureExpandTarget,
  AdventureScenarioDocument,
} from "generator-engine/adventure/adventure-scenario-types";

export async function defaultExpandHorizon(
  doc: AdventureScenarioDocument,
  target: AdventureExpandTarget,
  options: { useAI?: boolean; partyChoices?: string; signal?: AbortSignal },
): Promise<AdventureExpandResult> {
  if (!options.useAI) {
    return expandAdventureHorizonTarget(doc, target, {
      useAI: false,
      partyChoices: options.partyChoices,
      signal: options.signal,
    });
  }
  const { generatorEngine } =
    await import("#lib/services/seo/generator-engine.js");
  return generatorEngine.expandAdventureHorizon(doc, target, options);
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

const NEXT_ACT_EXPANDABLE_TYPES = new Set([
  "location",
  "npc",
  "clue",
  "threat",
]);

export interface ClimaxSetPieceLike {
  act?: number;
  detailState?: string;
}

export interface NextHorizonActTarget {
  act: 2 | 3 | 4;
  /** Live Flow node used as the expansion baseline anchor. */
  anchorNodeId: string;
}

function isExpandableAct(act: unknown): act is 2 | 3 | 4 {
  return act === 2 || act === 3 || act === 4;
}

function pickAnchorNodeId(
  nodes: readonly Node[],
  act: 2 | 3 | 4,
): string | undefined {
  return (
    nodes.find((n) => ((n.data ?? {}) as Record<string, unknown>).act === act)
      ?.id ?? nodes[0]?.id
  );
}

function earliestNodeHorizonAct(
  nodes: readonly Node[],
): NextHorizonActTarget | null {
  let best: NextHorizonActTarget | null = null;
  for (const node of nodes) {
    const data = (node.data ?? {}) as Record<string, unknown>;
    if (!isExpandableAct(data.act) || data.detailState !== "horizon") continue;
    if (!NEXT_ACT_EXPANDABLE_TYPES.has(String(data.type ?? node.type ?? ""))) {
      continue;
    }
    if (!best || data.act < best.act) {
      best = { act: data.act, anchorNodeId: node.id };
    }
  }
  return best;
}

function earliestClimaxHorizonAct(
  nodes: readonly Node[],
  climaxSetPieces: readonly ClimaxSetPieceLike[],
  current: NextHorizonActTarget | null,
): NextHorizonActTarget | null {
  let best = current;
  for (const piece of climaxSetPieces) {
    if (!isExpandableAct(piece.act) || piece.detailState !== "horizon")
      continue;
    if (best && piece.act >= best.act) continue;
    const anchorNodeId = pickAnchorNodeId(nodes, piece.act);
    if (anchorNodeId) best = { act: piece.act, anchorNodeId };
  }
  return best;
}

/**
 * Earliest Act (II–IV) that still holds an unexpanded Horizon node on the
 * live Canvas or an unexpanded Horizon climax set piece (#6063), or `null`
 * when every Act is detailed.
 */
export function findNextHorizonAct(
  nodes: readonly Node[],
  climaxSetPieces: readonly ClimaxSetPieceLike[] = [],
): NextHorizonActTarget | null {
  return earliestClimaxHorizonAct(
    nodes,
    climaxSetPieces,
    earliestNodeHorizonAct(nodes),
  );
}
