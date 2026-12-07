import type { AdventureSession, StateFact } from "@codex/adventure-engine";

function extractLocationLabel(fact: Pick<StateFact, "text">): string {
  return fact.text.split(/[,(—–]|\s+-\s+/)[0]?.trim() || fact.text.trim();
}

function resolveInitialLocationLabel(
  session: Pick<AdventureSession, "turns" | "visibleState" | "worldEntry">,
): string | null {
  const finalLocation = session.visibleState?.location;
  if (
    finalLocation &&
    !session.turns.some(
      (turn) => turn.visiblePatch?.location?.id === finalLocation.id,
    )
  ) {
    const label = extractLocationLabel(finalLocation);
    if (label) return label;
  }
  const entryName = session.worldEntry?.location?.name?.trim();
  return entryName || null;
}

/**
 * Computes a map from turn sequence number to the new player-visible location
 * label whenever the active location changes from the previous turn.
 *
 * Strictly reads player-visible state (`visibleState`, `visiblePatch`,
 * `worldEntry`) and never touches `hiddenState` or `hiddenPatch`.
 */
export function computeTurnSceneTransitions(
  session:
    | Pick<AdventureSession, "turns" | "visibleState" | "worldEntry">
    | null
    | undefined,
): Map<number, string> {
  const transitions = new Map<number, string>();
  const turns = session?.turns;
  if (!session || !turns?.length) return transitions;

  let currentKey = resolveInitialLocationLabel(session)?.toLowerCase() ?? null;

  for (let index = 0; index < turns.length; index++) {
    const turn = turns[index]!;
    const patchedLocation = turn.visiblePatch?.location;
    if (patchedLocation === undefined) continue;
    if (patchedLocation === null) {
      currentKey = null;
      continue;
    }

    const label = extractLocationLabel(patchedLocation);
    if (!label) continue;
    const nextKey = label.toLowerCase();
    if (index > 0 && nextKey !== currentKey) {
      transitions.set(turn.sequence, label);
    }
    currentKey = nextKey;
  }

  return transitions;
}
