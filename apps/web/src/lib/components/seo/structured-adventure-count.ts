import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";

function sumCollectionLengths(
  lists: ReadonlyArray<unknown[] | undefined>,
): number {
  let total = 0;
  for (const list of lists) {
    if (Array.isArray(list)) total += list.length;
  }
  return total;
}

function countUniqueSceneLocations(
  scenes: NonNullable<GeneratorOutput["oneShot"]>["scenes"],
): number {
  const seen = new Set<string>();
  for (const scene of scenes ?? []) {
    const loc = scene.location?.trim().toLowerCase();
    if (loc) seen.add(loc);
  }
  return seen.size;
}

function countOneShotItems(
  oneShot: NonNullable<GeneratorOutput["oneShot"]>,
): number {
  return (
    2 +
    sumCollectionLengths([oneShot.scenes, oneShot.npcs, oneShot.endings]) +
    countUniqueSceneLocations(oneShot.scenes)
  );
}

function countAdventureScenarioItems(
  scenario: NonNullable<GeneratorOutput["adventureScenario"]>,
): number {
  const graphNodes = scenario.graph?.nodes;
  if (Array.isArray(graphNodes) && graphNodes.length > 0) {
    return graphNodes.length + 1;
  }
  return (
    2 +
    sumCollectionLengths([
      scenario.locations,
      scenario.npcs,
      scenario.outcomes,
      scenario.climaxSetPieces,
    ])
  );
}

export function countStructuredAdventureItems(
  data: Pick<GeneratorOutput, "oneShot" | "adventureScenario">,
): number | null {
  if (data.oneShot) return countOneShotItems(data.oneShot);
  if (data.adventureScenario) {
    return countAdventureScenarioItems(data.adventureScenario);
  }
  return null;
}
