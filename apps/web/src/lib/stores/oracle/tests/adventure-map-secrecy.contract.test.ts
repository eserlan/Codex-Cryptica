import { describe, expect, it } from "vitest";
import {
  applyCompletedTurn,
  compileAdventureToJsonV1,
  packageProgressIndex,
  projectPlayScenarioMap,
  validateAdventureJson,
  type AdventureJsonV1,
  type AdventureSession,
} from "@codex/adventure-engine";
import { generateAdventureLocal } from "generator-engine";
import { deriveSoloPlayerView } from "#lib/components/solo/solo-player-view.js";
import { initialSession } from "../adventure-session";
import { completeProposal, packageRefFor } from "./adventure-fixtures";
import { assertNoGmLeak, collectGmOnlyStrings } from "./gm-leak-harness";

function seededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function buildControlledScenarioPackage(
  base: AdventureJsonV1,
  withExtensions: boolean,
): {
  pkg: AdventureJsonV1;
  entryLocId: string;
  neighborLocId: string;
  neighborSceneId: string;
  climaxLocId: string;
  gmOnlyLocId: string;
} {
  const entryLoc = base.locations[0]!;
  const neighborLoc = base.locations[1]!;
  const climaxLoc = base.locations[2] ?? {
    id: "loc-2hop-climax",
    name: "CANARY_2HOP_SANCTUM",
    summary: "Far inner sanctum.",
    visibility: "player-visible" as const,
    epistemicStatus: "explicit" as const,
  };

  const gmOnlyLocId = "loc-canary-gm-vault";
  const cloned = structuredClone(base);
  const ensuredClimax = base.locations[2]
    ? { ...cloned.locations[2]!, name: "CANARY_2HOP_SANCTUM" }
    : climaxLoc;

  const updatedLocations: AdventureJsonV1["locations"] = [
    {
      ...cloned.locations[0]!,
      connections: [
        {
          targetLocationId: neighborLoc.id,
          description: `To ${neighborLoc.name}.`,
          travelConditions: ["Travel: 1 watch"],
        },
        {
          targetLocationId: gmOnlyLocId,
          description: "Concealed door.",
        },
      ],
    },
    {
      ...cloned.locations[1]!,
      connections: [
        {
          targetLocationId: entryLoc.id,
          description: `To ${entryLoc.name}.`,
          travelConditions: ["Travel: 1 watch"],
        },
        {
          targetLocationId: ensuredClimax.id,
          description: `To ${ensuredClimax.name}.`,
          travelConditions: [
            "Gated by: CANARY_OBSIDIAN_KEY",
            "Travel: 2 watches",
          ],
        },
      ],
    },
    ensuredClimax,
    ...cloned.locations.slice(3),
    {
      id: gmOnlyLocId,
      name: "CANARY_SECRET_VAULT",
      summary: "GM-only hidden chamber.",
      description: "Hidden ritual chamber.",
      visibility: "gm-only",
      epistemicStatus: "explicit",
      connections: [],
    },
  ];

  // Ensure every location has a player-visible scene mapped for deterministic moves
  const scenes = [...cloned.scenes];
  if (!scenes.some((s) => s.locationId === entryLoc.id)) {
    scenes.unshift({
      id: "scene-entry-map",
      title: `Arrival at ${entryLoc.name}`,
      summary: "Entry scene.",
      locationId: entryLoc.id,
      visibility: "player-visible",
      epistemicStatus: "explicit",
    });
  }
  let neighborScene = scenes.find(
    (s) => s.locationId === neighborLoc.id && s.visibility === "player-visible",
  );
  if (!neighborScene) {
    neighborScene = {
      id: "scene-neighbor-map",
      title: `Entering ${neighborLoc.name}`,
      summary: "Neighbor scene.",
      locationId: neighborLoc.id,
      visibility: "player-visible",
      epistemicStatus: "explicit",
    };
    scenes.push(neighborScene);
  }

  const pkg = validateAdventureJson({
    ...cloned,
    locations: updatedLocations,
    scenes,
    secrets: [
      ...cloned.secrets,
      {
        id: "sec-canary-map",
        text: "CANARY_GM_SECRET",
        visibility: "gm-only",
        epistemicStatus: "explicit",
      },
    ],
    ...(withExtensions
      ? {
          extensions: {
            ...cloned.extensions,
            "com.codexcryptica.scenario": {
              version: 1,
              clockSpec: {
                mode: "time",
                unit: "watches",
                hasTravelTimes: true,
              },
              routeSummary: {
                hasTravelTimes: true,
                unit: "watches",
                entries: [
                  {
                    fromLocationId: entryLoc.id,
                    toLocationId: neighborLoc.id,
                    from: entryLoc.name,
                    to: neighborLoc.name,
                    twoWay: true,
                    cost: 1,
                    unit: "watches",
                    status: "open",
                  },
                  {
                    fromLocationId: neighborLoc.id,
                    toLocationId: ensuredClimax.id,
                    from: neighborLoc.name,
                    to: ensuredClimax.name,
                    twoWay: false,
                    cost: 2,
                    unit: "watches",
                    status: "locked",
                    gatedBy: "CANARY_OBSIDIAN_KEY",
                    pastLockCost: 0.5,
                  },
                  {
                    fromLocationId: entryLoc.id,
                    toLocationId: gmOnlyLocId,
                    from: entryLoc.name,
                    to: "CANARY_SECRET_VAULT",
                    twoWay: false,
                    cost: 1,
                    unit: "watches",
                    status: "open",
                  },
                ],
              },
            },
          },
        }
      : {}),
  });
  if (!pkg.ok) {
    throw new Error(`Invalid contract fixture: ${JSON.stringify(pkg.errors)}`);
  }

  return {
    pkg: pkg.value,
    entryLocId: entryLoc.id,
    neighborLocId: neighborLoc.id,
    neighborSceneId: neighborScene.id,
    climaxLocId: ensuredClimax.id,
    gmOnlyLocId,
  };
}

describe("adventure fog-of-war map secrecy contract (#6448)", () => {
  it.each([
    { label: "locations[].connections[] fallback", withExtensions: false },
    { label: "extensions routeSummary + clockSpec", withExtensions: true },
  ])(
    "enforces Turn 1 fog-of-war, 1-hop move expansion, GM full-map reveal, and /play/solo non-escalation ($label)",
    async ({ withExtensions }) => {
      const generated = generateAdventureLocal(
        {
          themeId: "fantasy",
          genre: "Classic Fantasy",
          archetype: "Investigation & Mystery",
          scale: "One-Shot (Single Session)",
          prepMode: "full",
          tone: "Tense & Atmospheric",
          seed: "Fog Contract Harbor",
        },
        seededRng(42),
      );
      const compiled = await compileAdventureToJsonV1(
        generated.adventureScenario!,
      );
      expect(compiled.ok).toBe(true);
      if (!compiled.ok) return;

      const {
        pkg,
        entryLocId,
        neighborLocId,
        neighborSceneId,
        climaxLocId,
        gmOnlyLocId,
      } = buildControlledScenarioPackage(compiled.package, withExtensions);

      const entryScene = pkg.scenes.find(
        (s) => s.locationId === entryLocId && s.visibility === "player-visible",
      )!;
      expect(entryScene).toBeTruthy();

      const session1: AdventureSession = {
        ...initialSession({
          vaultId: "vault-contract",
          title: pkg.title,
          premise: pkg.premise.hook,
          playerCharacter: {
            kind: "provisional",
            name: "Mara",
            description: "Investigator",
          },
          sourcePackage: packageRefFor(pkg),
          now: "2026-12-20T00:00:00.000Z",
          idGenerator: () => "sess-map-contract",
        }),
        packageProgress: { sceneId: entryScene.id },
      };

      const guarded = collectGmOnlyStrings(pkg);
      const turn1Map = projectPlayScenarioMap(pkg, session1);
      expect(turn1Map).not.toBeNull();
      expect(turn1Map!.nodes.map((n) => n.id)).toEqual([
        entryLocId,
        neighborLocId,
      ]);
      expect(turn1Map!.nodes.find((n) => n.id === entryLocId)?.isCurrent).toBe(
        true,
      );

      const turn1Json = JSON.stringify(turn1Map);
      for (const canary of [
        "CANARY_SECRET_VAULT",
        "CANARY_OBSIDIAN_KEY",
        "CANARY_2HOP_SANCTUM",
        "CANARY_GM_SECRET",
      ]) {
        expect(turn1Json).not.toContain(canary);
      }
      assertNoGmLeak(guarded, turn1Map, "Turn 1 player-safe map");

      // Solo view must match Turn 1 player-safe map and never allow escalation
      const soloView1 = deriveSoloPlayerView({
        session: session1,
        sourcePackage: pkg,
        revealAllGmSpoilers: true,
      } as Parameters<typeof deriveSoloPlayerView>[0]);
      expect(soloView1.scenarioMap).toEqual(turn1Map);
      assertNoGmLeak(guarded, soloView1.scenarioMap, "Turn 1 solo map");

      // Move to neighbor via real applyCompletedTurn
      const pkgIndex = packageProgressIndex(pkg);
      const neighborLoc = pkg.locations.find((l) => l.id === neighborLocId)!;
      const moved = applyCompletedTurn(
        session1,
        {
          ...completeProposal,
          narration: `Mara walks into ${neighborLoc.name}.`,
          moveTo: { name: neighborLoc.name },
          visiblePatch: {
            ...completeProposal.visiblePatch,
            packageSceneId: neighborSceneId,
            location: {
              text: neighborLoc.name,
              source: "canonical",
              sourceRecordId: neighborLoc.id,
            },
          },
        },
        {
          turnId: "t-move",
          inputId: "in-move",
          playerAction: `Head to ${neighborLoc.name}`,
          now: "2026-12-20T00:05:00.000Z",
          ...pkgIndex,
        },
        "2026-12-20T00:05:00.000Z",
        (() => {
          let i = 0;
          return () => `id-${++i}`;
        })(),
      );
      expect(moved.ok).toBe(true);
      if (!moved.ok) return;

      const turn2Map = projectPlayScenarioMap(pkg, moved.value);
      expect(turn2Map).not.toBeNull();
      expect(turn2Map!.nodes.map((n) => n.id)).toContain(climaxLocId);
      expect(turn2Map!.nodes.map((n) => n.id)).not.toContain(gmOnlyLocId);
      expect(
        turn2Map!.nodes.find((n) => n.id === neighborLocId)?.isCurrent,
      ).toBe(true);
      expect(turn2Map!.nodes.find((n) => n.id === climaxLocId)).toMatchObject({
        playState: "frontier",
        isLocked: true,
        isCrucible: false,
      });
      // Unfound key still must NOT leak
      expect(JSON.stringify(turn2Map)).not.toContain("CANARY_OBSIDIAN_KEY");
      expect(JSON.stringify(turn2Map)).not.toContain("CANARY_SECRET_VAULT");
      assertNoGmLeak(guarded, turn2Map, "Turn 2 player-safe map");

      // GM full-map mode reveals all rooms including gm-only and locked key
      const gmMap = projectPlayScenarioMap(pkg, moved.value, {
        revealAllGmSpoilers: true,
      });
      expect(gmMap).not.toBeNull();
      expect(gmMap!.nodes.find((n) => n.id === gmOnlyLocId)).toMatchObject({
        title: "CANARY_SECRET_VAULT",
        isGmOnly: true,
      });
      expect(JSON.stringify(gmMap)).toContain("CANARY_OBSIDIAN_KEY");

      // Solo view remains locked to player-safe even after moving
      const soloView2 = deriveSoloPlayerView({
        session: moved.value,
        sourcePackage: pkg,
      });
      expect(soloView2.scenarioMap).toEqual(turn2Map);
      expect(JSON.stringify(soloView2.scenarioMap)).not.toContain(
        "CANARY_SECRET_VAULT",
      );
      expect(JSON.stringify(soloView2.scenarioMap)).not.toContain(
        "CANARY_OBSIDIAN_KEY",
      );
    },
  );
});
