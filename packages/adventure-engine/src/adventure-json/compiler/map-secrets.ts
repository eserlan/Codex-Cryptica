import type {
  AdventureJsonEnding,
  AdventureJsonRumour,
  AdventureJsonSecret,
  AdventureJsonUnresolved,
} from "../schema";
import type { NameIndex, ScopedIdAllocator } from "./id-allocator";
import { dedupeIds } from "./map-encounters";
import type { CompiledScenesResult } from "./map-scenes";
import type { WorldCompilationResult } from "./map-world";
import type { CompilableAdventureScenarioDocument } from "./types";
import { resolveDeclaredTargets } from "./unresolved-helpers";

/** Compile hooks, outcomes, and prioritised GM secrets. */
export function compileRumoursEndingsSecrets(
  scenario: CompilableAdventureScenarioDocument,
  world: WorldCompilationResult,
  scenes: CompiledScenesResult,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  worldSecrets: AdventureJsonSecret[],
  unresolved: AdventureJsonUnresolved[],
): {
  rumours: AdventureJsonRumour[];
  endings: AdventureJsonEnding[];
  secrets: AdventureJsonSecret[];
} {
  const rumours: AdventureJsonRumour[] = scenario.hooks
    .filter((h) => h.trim())
    .map((hook, i) => {
      const lower = hook.toLowerCase();
      const matchedLoc = world.locations.find((l) =>
        lower.includes(l.name.toLowerCase()),
      );
      return {
        id: alloc.allocate("rumour", `hook-${i + 1}`),
        text: hook.trim(),
        truth: "unverified",
        ...(matchedLoc ? { sourceLocationId: matchedLoc.id } : {}),
        visibility: "player-visible" as const,
        fieldVisibility: { truth: "gm-only" as const },
        epistemicStatus: "inferred" as const,
        sourceRef: { section: "Adventure Hooks", anchor: `hook-${i + 1}` },
      };
    });

  const endings: AdventureJsonEnding[] = scenario.outcomes
    .filter((o) => o.trim())
    .map((raw, i) => {
      const colonIdx = raw.indexOf(":");
      const hasHeading = colonIdx > 0 && colonIdx < 64;
      const title = hasHeading
        ? raw.slice(0, colonIdx).replace(/\*\*/g, "").trim()
        : `Ending ${i + 1}`;
      const description = hasHeading
        ? raw.slice(colonIdx + 1).trim() || raw.trim()
        : raw.trim();
      return {
        id: alloc.allocate("ending", title),
        title,
        description,
        conditions: [
          `Resolution of objective: ${scenario.lockedTruth.primaryObjective}`,
        ],
        fieldVisibility: { description: "gm-only", conditions: "gm-only" },
        epistemicStatus: scenario.prepMode === "full" ? "explicit" : "inferred",
        sourceRef: { section: "Possible Outcomes", anchor: `ending-${i + 1}` },
      };
    });

  const secrets: AdventureJsonSecret[] = [];
  const pushSecretWithId = (
    id: string,
    text: string,
    relatedEntityIds: string[],
  ) => {
    if (!text.trim()) return;
    secrets.push({
      id,
      text: text.trim(),
      relatedEntityIds: dedupeIds(
        relatedEntityIds.length > 0
          ? relatedEntityIds
          : [scenes.openingSceneId],
      ),
      visibility: "gm-only",
      epistemicStatus: "explicit",
    });
  };
  const pushSecret = (
    slug: string,
    text: string,
    relatedEntityIds: string[],
  ) => {
    if (!text.trim()) return;
    pushSecretWithId(alloc.allocate("secret", slug), text, relatedEntityIds);
  };

  pushSecret("hidden-truth", scenario.lockedTruth.hiddenTruth, [
    scenes.openingSceneId,
    ...world.entryLocationIds,
  ]);
  pushSecret("villain-motive", scenario.lockedTruth.villainMotive ?? "", [
    scenes.openingSceneId,
    ...world.crucibleLocationIds,
  ]);
  pushSecret("midpoint-turn", scenario.lockedTruth.midpointTurn, [
    scenes.openingSceneId,
    ...world.crucibleLocationIds,
  ]);
  secrets.push(...worldSecrets);
  scenario.escalationBeats.forEach((beat, idx) => {
    const text = `Escalation (${beat.phase}): Trigger — ${beat.trigger}. Consequence — ${beat.consequence}`;
    const secretId = alloc.allocate("secret", `escalation-${idx + 1}`);
    const related = resolveDeclaredTargets(beat.involves, {
      ownerId: secretId,
      context: `secrets[${secretId}].relatedEntityIds`,
      nameIndex,
      alloc,
      unresolved,
    });
    pushSecretWithId(secretId, text, [scenes.openingSceneId, ...related]);
  });
  scenario.complications.forEach((comp, idx) =>
    pushSecret(`complication-${idx + 1}`, comp, [scenes.openingSceneId]),
  );
  scenario.rewards.forEach((reward, idx) =>
    pushSecret(`reward-${idx + 1}`, `Reward / Stakes: ${reward}`, [
      scenes.openingSceneId,
    ]),
  );

  return { rumours, endings, secrets };
}
