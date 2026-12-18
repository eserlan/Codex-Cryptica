/**
 * Pure helpers for the Adventure Canvas hydration hook (#6026): the Act I
 * summary shown on the Canvas and the message for a finished batch.
 */

import type { Node } from "@xyflow/svelte";
import {
  isActOneHydratableNode,
  toAdventureNode,
  type HydrationVaultPort,
  type MaterializeActOneResult,
} from "#lib/services/adventure/adventure-node-hydration-service.js";

const ACT_ONE_TYPES = new Set(["location", "npc", "clue", "threat"]);

export function isDomAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

export function summarizeActOne(
  nodes: readonly Node[],
  entities: NonNullable<HydrationVaultPort["entities"]>,
  isGuest: boolean,
): { totalCount: number; remainingCount: number } {
  if (isGuest) return { totalCount: 0, remainingCount: 0 };
  const actOne = nodes
    .map(toAdventureNode)
    .filter(
      (n): n is NonNullable<ReturnType<typeof toAdventureNode>> =>
        n !== null &&
        ACT_ONE_TYPES.has(n.type) &&
        n.data.detailState !== "horizon" &&
        (n.data.act === undefined || n.data.act === 1),
    );
  return {
    totalCount: actOne.length,
    remainingCount: actOne.filter((n) => isActOneHydratableNode(n, entities))
      .length,
  };
}

const entries = (count: number) => (count === 1 ? "entry" : "entries");

export function describeBatchResult(result: MaterializeActOneResult): {
  level: "notice" | "warning" | "error" | "success";
  message: string;
} {
  const count = result.hydratedCount;
  const skipped = result.skippedCount;
  if (result.recoveryMessage) {
    return { level: "error", message: result.recoveryMessage };
  }
  if (result.aborted) {
    return {
      level: "notice",
      message:
        count > 0
          ? `Cancelled after materializing ${count} Act I ${entries(count)}.`
          : "Cancelled Act I materialization.",
    };
  }
  if (!result.ok && result.error) {
    return {
      level: "error",
      message:
        skipped > 0
          ? `Could not materialize ${skipped} Act I ${entries(skipped)}: ${result.error}`
          : result.error,
    };
  }
  if (count > 0 && skipped > 0) {
    return {
      level: "warning",
      message: `Materialized ${count} Act I ${entries(count)}; ${skipped} could not be saved: ${result.error ?? "unknown error"}`,
    };
  }
  if (count > 0) {
    return {
      level: "success",
      message: `Materialized ${count} Act I ${entries(count)} to Vault`,
    };
  }
  return {
    level: "notice",
    message: "All detailed Act I elements are already in your Vault.",
  };
}
