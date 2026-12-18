import type {
  AdventureJsonClue,
  AdventureJsonEncounter,
  AdventureJsonEnding,
  AdventureJsonRumour,
  AdventureJsonScene,
  AdventureJsonSecret,
  AdventureJsonUnresolved,
} from "../schema";
import type { NameIndex, ScopedIdAllocator } from "./id-allocator";
import { compileClues, compileEncounters, dedupeIds } from "./map-encounters";
import { compileRumoursEndingsSecrets } from "./map-secrets";
import { compileScenesAndBranches } from "./map-scenes";
import type { WorldCompilationResult } from "./map-world";
import type { CompilableAdventureScenarioDocument } from "./types";

export interface NarrativeCompilationResult {
  scenes: AdventureJsonScene[];
  clues: AdventureJsonClue[];
  encounters: AdventureJsonEncounter[];
  rumours: AdventureJsonRumour[];
  endings: AdventureJsonEnding[];
  secrets: AdventureJsonSecret[];
}

/** Compile scenes, clues, encounters, rumours, endings, and secrets. */
export function compileNarrativeCollections(
  scenario: CompilableAdventureScenarioDocument,
  world: WorldCompilationResult,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
  worldSecrets: AdventureJsonSecret[],
): NarrativeCompilationResult {
  const compiledScenes = compileScenesAndBranches(
    scenario,
    world,
    alloc,
    nameIndex,
    unresolved,
  );

  // Attach location scene IDs onto location-derived secrets so retrieval surfaces them.
  for (const secret of worldSecrets) {
    const linkedLocs = (secret.relatedEntityIds ?? [])
      .map((id) => compiledScenes.sceneByLocId.get(id))
      .filter((id): id is string => Boolean(id));
    if (linkedLocs.length > 0) {
      secret.relatedEntityIds = dedupeIds([
        ...(secret.relatedEntityIds ?? []),
        ...linkedLocs,
      ]);
    }
  }

  const clues = compileClues(
    scenario,
    world,
    compiledScenes,
    alloc,
    nameIndex,
    unresolved,
  );
  const encounters = compileEncounters(
    scenario,
    world,
    compiledScenes,
    alloc,
    nameIndex,
    unresolved,
    worldSecrets,
  );
  const { rumours, endings, secrets } = compileRumoursEndingsSecrets(
    scenario,
    world,
    compiledScenes,
    alloc,
    nameIndex,
    worldSecrets,
    unresolved,
  );

  return {
    scenes: compiledScenes.scenes,
    clues,
    encounters,
    rumours,
    endings,
    secrets,
  };
}
