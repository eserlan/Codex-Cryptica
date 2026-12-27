import { describe, expect, it } from "vitest";
import {
  applyCompletedTurn,
  authorisedPackageRevelationScope,
  adventureJsonGmOnlyText,
  buildAdventurePrompt,
  compileAdventureToJsonV1,
  detectPackageLeakage,
  retrieveAdventureJsonContext,
  type AdventureJsonV1,
  type CommitMetadata,
} from "../src";
import {
  deriveGatedRouteSoftLocks,
  projectGmEndings,
} from "../src/package-endings";
import type { CompilableAdventureScenarioDocument } from "../src/adventure-json/compiler/types";
import { meta, proposal, session } from "./reducer-fixtures";

function buildMultiEndingScenario(): CompilableAdventureScenarioDocument {
  return {
    version: 1,
    prepMode: "full",
    themeId: "fantasy",
    genre: "Classic Fantasy",
    archetype: "Investigation & Mystery",
    scale: "One-Shot (Single Session)",
    tone: "Tense & Atmospheric",
    title: "The Sluice Conspiracy",
    summary: "Investigate the stopped mill at Greywater Bend.",
    throughline: "Restore the mill before the bailiff forecloses.",
    hooks: ["Maren Holt asks you to inspect the silent mill wheel."],
    locations: [
      {
        id: "loc-landing",
        name: "Ferry Landing",
        act: 1,
        tier: "entry",
        isEntry: true,
        detailState: "detailed",
        connectsTo: ["Mill Yard", "Sunken Vault"],
        description: "A rotting timber jetty overlooking the millrace.",
      },
      {
        id: "loc-yard",
        name: "Mill Yard",
        act: 2,
        tier: "core",
        detailState: "detailed",
        connectsTo: ["Sunken Vault"],
        gatedBy: "Brass Sluice Key",
        description: "Cobbles slick with millpond spray.",
      },
      {
        id: "loc-vault",
        name: "Sunken Vault",
        act: 3,
        tier: "crucible",
        isCrucible: true,
        detailState: "detailed",
        connectsTo: ["Mill Yard"],
        gatedBy: "Forged Ledger Seal",
        description: "Flooded stone chamber beneath the wheelhouse.",
      },
    ],
    npcs: [
      {
        id: "npc-maren",
        name: "Maren Holt",
        act: 1,
        detailState: "detailed",
        operatesAt: "Ferry Landing",
        role: "Miller's daughter",
        secret: "She hid the spare key under the loose jetty plank.",
      },
    ],
    threats: [
      {
        id: "threat-watch",
        title: "Bailiff Enforcers",
        act: 2,
        detailState: "detailed",
        text: "Armed bailiffs guard the yard gate.",
        involves: ["Maren Holt"],
      },
    ],
    discoveries: [
      {
        id: "clue-key",
        title: "Jetty Plank Ledger",
        act: 1,
        detailState: "detailed",
        text: "UNFOUND_CLUE_TEXT: Brass key taped under the third rotten plank.",
        foundAt: ["Ferry Landing"],
        opens: "Mill Yard",
        involves: ["Maren Holt"],
      },
    ],
    escalationBeats: [
      {
        phase: "Rising Tide",
        trigger: "Night falls without the sluice pinned",
        consequence: "Water rises in the lower cellar.",
      },
    ],
    climaxSetPieces: [
      {
        id: "climax-wheel",
        title: "Confrontation at the Sluice",
        act: 3,
        detailState: "detailed",
        location: "Sunken Vault",
        situation: "Water pours over the shattered weir gate.",
        dynamicElements: "Sabotaged iron pin, rising water",
        stakes: "Save the mill or lose Greywater Bend.",
      },
    ],
    lockedTruth: {
      coldOpen: "The ferry bumps against the rotting jetty.",
      initialSituation: "The great wheel stands still.",
      primaryObjective: "Restore the mill before the bailiff forecloses",
      hiddenTruth: "Tobiah Reed bribed the bailiff to seize the mill.",
      midpointTurn: "The sluice pin was cut from inside.",
      assets: [],
      routeSummary: {
        hasTravelTimes: false,
        entryPlace: "Ferry Landing",
        climaxPlace: "Sunken Vault",
        entries: [
          {
            from: "Ferry Landing",
            to: "Mill Yard",
            twoWay: false,
            status: "locked",
            gatedBy: "Brass Sluice Key",
          },
          {
            from: "Ferry Landing",
            to: "Sunken Vault",
            twoWay: true,
            status: "closed-shortcut",
            gatedBy: "Drain Grate Lever",
          },
        ],
      },
    },
    complications: ["The bailiff arrives early at dusk."],
    rewards: ["The village survives the winter."],
    outcomes: [
      "The Mill Restored: Maren reclaims the deed and the wheel turns again.",
      "The Bend Abandoned: Foreclosure drives the Holts downriver into exile.",
    ],
    graph: { nodes: [], edges: [] },
  };
}

function packageSession(pkg: AdventureJsonV1) {
  const s = session();
  s.sourcePackage = {
    packageId: pkg.id,
    version: pkg.version,
    formatVersion: pkg.formatVersion,
    hash: "a".repeat(64),
  };
  s.packageProgress = {
    sceneId: pkg.scenes[0]!.id,
    version: 1,
    records: [],
    events: [],
  };
  return s;
}

function commitMeta(pkg: AdventureJsonV1, turnId = "turn-1"): CommitMetadata {
  return {
    ...meta,
    turnId,
    inputId: `input-${turnId}`,
    packageSceneIds: pkg.scenes.map((scene) => scene.id),
    packageEndingIds: pkg.endings.map((ending) => ending.id),
    packageRecordIds: [
      ...pkg.secrets.map((s) => s.id),
      ...pkg.clues.map((c) => c.id),
    ],
    packageVisibleRecordIds: pkg.locations
      .filter((l) => l.visibility === "player-visible")
      .map((l) => l.id),
    packageNonSecretRecordIds: [
      ...pkg.locations.map((l) => l.id),
      ...pkg.scenes.map((s) => s.id),
      ...pkg.actors.map((a) => a.id),
      ...pkg.clues.map((c) => c.id),
    ],
    packageRecordKinds: {
      ...Object.fromEntries(pkg.scenes.map((s) => [s.id, "scene" as const])),
      ...Object.fromEntries(pkg.clues.map((c) => [c.id, "clue" as const])),
      ...Object.fromEntries(pkg.secrets.map((s) => [s.id, "secret" as const])),
    },
    packageGmOnlyText: adventureJsonGmOnlyText(pkg),
    packageSecretTexts: Object.fromEntries(
      pkg.secrets.map((s) => [s.id, s.text]),
    ),
  };
}

describe("package endings & soft locks", () => {
  it("projects compiled multi-ending packages with identical conditions into GM-only prompt state", async () => {
    const compiled = await compileAdventureToJsonV1(buildMultiEndingScenario());
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const pkg = compiled.package;

    expect(pkg.endings).toHaveLength(2);
    expect(pkg.endings[0]!.conditions).toEqual(pkg.endings[1]!.conditions);

    const endings = projectGmEndings(pkg);
    expect(endings.map((e) => e.id)).toEqual(pkg.endings.map((e) => e.id));

    const ctx = retrieveAdventureJsonContext(pkg, {
      sceneId: pkg.scenes[0]!.id,
    });
    const softLocks = deriveGatedRouteSoftLocks(pkg, {
      sceneId: pkg.scenes[0]!.id,
    });
    const prompt = buildAdventurePrompt({
      session: packageSession(pkg),
      phase: "action",
      playerAction: "Look toward the mill yard gate",
      anchors: [],
      relevant: [],
      adventurePackage: {
        ...ctx,
        endings,
        softLocks,
      },
    });
    const serialized = JSON.parse(prompt.serialized);
    expect(serialized.state["GM-ONLY available endings"]).toEqual(endings);
    expect(serialized.state["GM-ONLY gated routes"]).toEqual(softLocks);
    expect(serialized["Adventure package (player-safe source)"]).not.toContain(
      pkg.endings[0]!.description,
    );
    expect(prompt.behavior).toContain("GM-ONLY gated routes");
    expect(prompt.behavior).toContain("reachedEndingId");
  });

  it("derives soft locks from #6439 and #6445 routes and unlocks only on confirmed clue discovery", async () => {
    const compiled = await compileAdventureToJsonV1(buildMultiEndingScenario());
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const pkg = compiled.package;

    const yardLoc = pkg.locations.find((l) => l.name === "Mill Yard")!;
    const vaultLoc = pkg.locations.find((l) => l.name === "Sunken Vault")!;
    const keyClue = pkg.clues.find((c) => c.leadTargetId === yardLoc.id)!;
    expect(keyClue).toBeDefined();

    const initialLocks = deriveGatedRouteSoftLocks(pkg, {
      sceneId: pkg.scenes[0]!.id,
      version: 1,
      records: [],
      events: [],
    });
    expect(initialLocks.some((lock) => lock.toLocationId === yardLoc.id)).toBe(
      true,
    );
    expect(initialLocks.some((lock) => lock.toLocationId === vaultLoc.id)).toBe(
      true,
    );
    // Deduplicates edge between #6439 travelConditions and #6445 routeSummary
    expect(
      initialLocks.filter((lock) => lock.toLocationId === yardLoc.id),
    ).toHaveLength(1);
    // Never leaks unfound clue.text or clue.reveals
    const lockJson = JSON.stringify(initialLocks);
    expect(lockJson).not.toContain(keyClue.text);
    if (keyClue.reveals) expect(lockJson).not.toContain(keyClue.reveals);

    // Claimed clue event does not unlock the route
    const claimedOnlyLocks = deriveGatedRouteSoftLocks(pkg, {
      sceneId: pkg.scenes[0]!.id,
      version: 1,
      records: [{ id: keyClue.id, kind: "clue", status: "available" }],
      events: [],
    });
    expect(
      claimedOnlyLocks.some((lock) => lock.toLocationId === yardLoc.id),
    ).toBe(true);

    // Confirmed clue record unlocks only the target location route
    const unlocked = deriveGatedRouteSoftLocks(pkg, {
      sceneId: pkg.scenes[0]!.id,
      version: 1,
      records: [{ id: keyClue.id, kind: "clue", status: "active" }],
      events: [],
    });
    expect(unlocked.some((lock) => lock.toLocationId === yardLoc.id)).toBe(
      false,
    );
    expect(unlocked.some((lock) => lock.toLocationId === vaultLoc.id)).toBe(
      true,
    );
  });

  it("validates reachedEndingId, drops unknown IDs, preserves leakage guards, and unlocks only reached description", async () => {
    const compiled = await compileAdventureToJsonV1(buildMultiEndingScenario());
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const pkg = compiled.package;
    const [endingOne, endingTwo] = pkg.endings;
    expect(endingOne).toBeDefined();
    expect(endingTwo).toBeDefined();

    const s0 = packageSession(pkg);
    const turnMeta = commitMeta(pkg, "turn-bad-ending");

    // Unknown/hallucinated ending ID is dropped without failing the turn
    const badResult = applyCompletedTurn(
      s0,
      { ...proposal(), reachedEndingId: "ending-hallucinated" },
      turnMeta,
    );
    expect(badResult.ok).toBe(true);
    if (!badResult.ok) return;
    expect(badResult.value.turns.at(-1)?.reachedEndingId).toBeUndefined();
    expect(badResult.value.turns.at(-1)?.dropped).toContain(
      "reachedEndingId: unknown ending ending-hallucinated",
    );
    expect(badResult.value.packageProgress?.reachedEndingIds).toBeUndefined();

    // Valid reachedEndingId never triggers package leakage on itself
    const validProposal = {
      ...proposal(),
      reachedEndingId: endingOne!.id,
    };
    expect(
      detectPackageLeakage(validProposal, turnMeta, badResult.value),
    ).toEqual([]);

    const goodResult = applyCompletedTurn(
      badResult.value,
      validProposal,
      commitMeta(pkg, "turn-good-ending"),
    );
    expect(goodResult.ok).toBe(true);
    if (!goodResult.ok) return;

    const committed = goodResult.value;
    expect(committed.turns.at(-1)?.reachedEndingId).toBe(endingOne!.id);
    expect(committed.packageProgress?.reachedEndingIds).toEqual([
      endingOne!.id,
    ]);

    // Subsequent turn with packageEvents preserves reachedEndingIds
    const afterExplore = applyCompletedTurn(
      committed,
      {
        ...proposal(),
        packageEvents: [
          {
            recordId: pkg.scenes[0]!.id,
            kind: "scene",
            to: "resolved",
            certainty: "confirmed",
            note: "Continued exploring.",
          },
        ],
      },
      commitMeta(pkg, "turn-after-ending"),
    );
    expect(afterExplore.ok).toBe(true);
    if (!afterExplore.ok) return;
    expect(afterExplore.value.packageProgress?.reachedEndingIds).toEqual([
      endingOne!.id,
    ]);

    // Revelation scope unlocks ONLY reached ending's description, keeping conditions and unreached endings guarded
    const scope = authorisedPackageRevelationScope(committed.packageProgress);
    const gmOnly = adventureJsonGmOnlyText(pkg, scope);
    expect(gmOnly).not.toContain(endingOne!.description);
    for (const cond of endingOne!.conditions ?? []) {
      expect(gmOnly).toContain(cond);
    }
    expect(gmOnly).toContain(endingTwo!.description);
    for (const cond of endingTwo!.conditions ?? []) {
      expect(gmOnly).toContain(cond);
    }
  });
});
