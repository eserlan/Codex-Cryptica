import type {
  AdventureJsonEnding,
  AdventureJsonRumour,
  AdventureJsonSecret,
} from "../schema";
import type { NameIndex, ScopedIdAllocator } from "./id-allocator";
import type { CompiledScenesResult } from "./map-scenes";
import type { WorldCompilationResult } from "./map-world";
import type { CompilableAdventureScenarioDocument } from "./types";

function dedupeIds(ids: readonly (string | undefined)[]): string[] {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))];
}

/** Compile hooks, outcomes, and prioritised GM secrets. */
export function compileRumoursEndingsSecrets(
  scenario: CompilableAdventureScenarioDocument,
  world: WorldCompilationResult,
  scenes: CompiledScenesResult,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  worldSecrets: AdventureJsonSecret[],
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
  const pushSecret = (
    slug: string,
    text: string,
    relatedEntityIds: string[],
  ) => {
    if (!text.trim()) return;
    secrets.push({
      id: alloc.allocate("secret", slug),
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

  pushSecret("hidden-truth", scenario.lockedTruth.hiddenTruth, [
    scenes.openingSceneId,
    ...world.entryLocationIds,
  ]);
  pushSecret("midpoint-turn", scenario.lockedTruth.midpointTurn, [
    scenes.openingSceneId,
    ...world.crucibleLocationIds,
  ]);
  secrets.push(...worldSecrets);
  scenario.escalationBeats.forEach((beat, idx) => {
    const related = (beat.involves ?? []).map((name) =>
      nameIndex.resolveAnyEntityId(name),
    );
    pushSecret(
      `escalation-${idx + 1}`,
      `Escalation (${beat.phase}): Trigger — ${beat.trigger}. Consequence — ${beat.consequence}`,
      dedupeIds([scenes.openingSceneId, ...related]),
    );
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
