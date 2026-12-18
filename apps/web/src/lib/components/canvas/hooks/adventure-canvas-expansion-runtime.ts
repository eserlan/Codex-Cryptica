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

export interface NextHorizonActTarget {
  act: 2 | 3 | 4;
  /** First live Flow node of that Act, used as the expansion baseline anchor. */
  anchorNodeId: string;
}

/**
 * Earliest Act (II–IV) that still holds an unexpanded Horizon node on the
 * live Canvas, or `null` when every Act is detailed.
 */
export function findNextHorizonAct(
  nodes: readonly Node[],
): NextHorizonActTarget | null {
  let best: NextHorizonActTarget | null = null;
  for (const node of nodes) {
    const data = (node.data ?? {}) as Record<string, unknown>;
    const act = data.act;
    if (act !== 2 && act !== 3 && act !== 4) continue;
    if (data.detailState !== "horizon") continue;
    if (!NEXT_ACT_EXPANDABLE_TYPES.has(String(data.type ?? node.type ?? ""))) {
      continue;
    }
    if (!best || act < best.act) best = { act, anchorNodeId: node.id };
  }
  return best;
}
