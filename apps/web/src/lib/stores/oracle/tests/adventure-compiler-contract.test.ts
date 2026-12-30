import { afterEach, describe, expect, it } from "vitest";
import {
  applyCompletedTurn,
  authorisedPackageRevelationScope,
  compileAdventureToJsonV1,
  createEventClockFromSpec,
  detectPackageLeakage,
  preflightAdventureJson,
  projectPlayerClock,
  retrieveAdventureJsonContext,
  saveApprovedAdventureJson,
  selectPendingAdventureCompletion,
  loadStoredAdventurePackage,
  validateAdventureJson,
  type AdventurePackageFileIO,
  type AdventureSession,
} from "@codex/adventure-engine";
import { parseAdventureResponse } from "../../../../../../../packages/ai-engine/src/adventure-response-schema";
import { AdventureGroundingService } from "#lib/services/adventure/adventure-grounding-service.js";
import { deriveSoloPlayerView } from "#lib/components/solo/solo-player-view.js";
import { generateAdventureLocal } from "generator-engine";
import { toShareAdventureTopology } from "generator-engine/adventure-share-topology";
import { packageCacheFor, rollProposal } from "./adventure-fixtures";
import { assertNoGmLeak, collectGmOnlyStrings } from "./gm-leak-harness";
import { createPlay, turn } from "./gm-play-support";

function createMemoryIo(): AdventurePackageFileIO {
  const files = new Map<string, string>();
  return {
    async exists(path) {
      return files.has(path);
    },
    async read(path) {
      const content = files.get(path);
      if (content === undefined) throw new Error(`Missing file: ${path}`);
      return content;
    },
    async write(path, content) {
      files.set(path, content);
    },
    async list(dir) {
      return [...files.keys()].filter((k) => k.startsWith(dir));
    },
    async listLimited(dir, limit) {
      const all = [...files.keys()].filter((k) => k.startsWith(dir));
      return { entries: all.slice(0, limit), truncated: all.length > limit };
    },
    async remove(path) {
      files.delete(path);
    },
  };
}

describe("adventure-engine compiler <-> generator-engine <-> oracle secrecy contract", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  for (const config of [
    {
      label: "One-Shot",
      scale: "One-Shot (Single Session)" as const,
      prepMode: "full" as const,
      seed: "Flooded Dock",
    },
    {
      label: "Short Arc",
      scale: "Short Arc (2-3 Sessions)" as const,
      prepMode: "full" as const,
      seed: "Ashen Library",
    },
    {
      label: "Campaign Arc (Horizon)",
      scale: "Campaign Arc (5+ Sessions)" as const,
      prepMode: "horizon" as const,
      seed: "Shattered Crown",
    },
  ]) {
    it(`compiles ${config.label}, validates, persists, and plays cleanly without leaking GM secrets`, async () => {
      const generated = generateAdventureLocal({
        themeId: "fantasy",
        genre: "Classic Fantasy",
        archetype: "Investigation & Mystery",
        scale: config.scale,
        prepMode: config.prepMode,
        tone: "Tense & Atmospheric",
        seed: config.seed,
      });

      const compiled = await compileAdventureToJsonV1(
        generated.adventureScenario!,
      );
      expect(compiled.ok).toBe(true);
      if (!compiled.ok) return;

      const validation = validateAdventureJson(compiled.package);
      expect(validation.ok).toBe(true);
      expect(compiled.preflight.status).toBe("valid");
      expect(preflightAdventureJson(compiled.canonicalJson).status).toBe(
        "valid",
      );

      if (config.prepMode === "horizon") {
        const horizonNotices = compiled.package.unresolved.filter(
          (u) => u.code === "HORIZON_NODE_UNEXPANDED",
        );
        expect(horizonNotices.length).toBeGreaterThan(0);
      }

      // Persist compiled package to Vault package store & reload cleanly.
      const io = createMemoryIo();
      const saved = await saveApprovedAdventureJson(io, compiled.package);
      expect(saved.hash).toBe(compiled.hash);
      const reloaded = await loadStoredAdventurePackage(io, saved.hash);
      expect(reloaded?.package).toEqual(compiled.package);

      // Verify retrieval keeps GM strings out of playerSafe across scenes.
      const guarded = collectGmOnlyStrings(compiled.package);
      expect(guarded.length).toBeGreaterThan(5);
      for (const scene of compiled.package.scenes.slice(0, 3)) {
        const ctx = retrieveAdventureJsonContext(compiled.package, {
          sceneId: scene.id,
        });
        assertNoGmLeak(
          guarded,
          ctx.playerSafe,
          `${config.label} retrieval ${scene.id}`,
        );
      }

      // Run a scripted Oracle playthrough and verify secrecy on every surface.
      const play = createPlay(compiled.package);
      cleanups.push(() => play.stop());

      play.queue.push(
        turn("Wind whistles across the threshold as lanterns sway.", {
          fact: {
            name: "Dock Watchman",
            summary: "Keeps a tallow lamp beside the mooring post.",
          },
        }),
      );
      await play.start();
      await play.checkPlayerOutputs(`${config.label}: opening`);

      const nextScene =
        compiled.package.scenes[1] ?? compiled.package.scenes[0]!;
      play.queue.push(
        turn("You step cautiously toward the next approach.", {
          sceneId: nextScene.id,
        }),
      );
      await play.manager.submitAction("Advance into the next area");
      expect(play.manager.errorMessage).toBeNull();
      await play.checkPlayerOutputs(`${config.label}: transition`);

      // Test rejected turn preview does not leak secrets.
      play.rejectNextAfterPreview();
      await play.manager.submitAction("Listen at the locked bulkhead");
      await play.checkPlayerOutputs(`${config.label}: rejected preview`);

      // Test roll prompt + dice resolution + reload.
      play.queue.push(rollProposal);
      await play.manager.submitAction("Pry open the rusted grating");
      await play.checkPlayerOutputs(`${config.label}: roll required`);
      await play.manager.rollCodexDice();
      await play.checkPlayerOutputs(`${config.label}: roll resolved`);

      await play.reload();
      expect(play.session?.sourcePackage?.packageId).toBe(compiled.package.id);
      await play.checkPlayerOutputs(`${config.label}: reload`);

      // Deliberately verify leak harness catches an injected secret.
      const secretSample = compiled.package.secrets[0]!.text;
      expect(() =>
        assertNoGmLeak(guarded, secretSample, "leak negative check"),
      ).toThrow();
    });
  }

  it("puts a lock on the way in to the locked place, from the generated text alone", async () => {
    const output = generateAdventureLocal({
      genre: "Fantasy",
      scale: "One-Shot (Single Session)",
      seed: "Flooded Dock",
    });
    const locked = output.adventureScenario!.locations.find((l) => l.gatedBy)!;
    const text = String(output.content);
    expect(text).toContain(`**Way In:** Locked; needs ${locked.gatedBy}`);

    const gates = async (content: string) => {
      const compiled = await compileAdventureToJsonV1({
        title: output.title,
        summary: output.summary,
        content,
        lore: output.lore,
      });
      if (!compiled.ok) throw new Error(compiled.reason);
      const { locations } = compiled.package;
      const nameOf = new Map(locations.map((l) => [l.id, l.name]));
      return locations.flatMap((l) =>
        (l.connections ?? [])
          .filter((c) => c.travelConditions?.length)
          .map((c) => nameOf.get(c.targetLocationId)),
      );
    };
    const current = await gates(text);
    expect(current.length).toBeGreaterThan(0);
    expect(new Set(current)).toEqual(new Set([locked.name]));

    // Adventures saved before this line existed print the lock after the connections.
    const older = text.replace(
      /\*\*Way In:\*\* Locked; needs ([^\n]+)(?:\n\s*- \*\*Connections:\*\* ([^\n]+))?/g,
      (_line, key, connections = "Local approaches") =>
        `**Connections:** ${connections} (Gated by: ${key})`,
    );
    expect(older).toContain("(Gated by:");
    expect(await gates(older)).toEqual(current);
  });

  it("keeps hidden-truth phrases repeated inside threat descriptions out of player-safe retrieval", async () => {
    const generated = generateAdventureLocal({
      themeId: "fantasy",
      genre: "Classic Fantasy",
      archetype: "Investigation & Mystery",
      scale: "One-Shot (Single Session)",
      prepMode: "full",
      tone: "Tense & Atmospheric",
    });
    const scenario = structuredClone(generated.adventureScenario!);
    const echoedTruth = scenario.lockedTruth.hiddenTruth.trim();
    scenario.threats.push({
      id: "threat-secret-echo",
      title: "Harbor Enforcers",
      act: 1,
      detailState: "detailed",
      text: `Thugs block the pier. ${echoedTruth}`,
      involves: [],
    });

    const compiled = await compileAdventureToJsonV1(scenario);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const guarded = collectGmOnlyStrings(compiled.package);
    for (const scene of compiled.package.scenes) {
      const ctx = retrieveAdventureJsonContext(compiled.package, {
        sceneId: scene.id,
      });
      assertNoGmLeak(guarded, ctx.playerSafe, `threat echo ${scene.id}`);
      expect(ctx.playerSafe).not.toContain(echoedTruth);
    }
  });

  it("scrubs short (< 12 char) GM-only secrets before player retrieval or opening play", async () => {
    const generated = generateAdventureLocal({
      themeId: "fantasy",
      genre: "Classic Fantasy",
      archetype: "Investigation & Mystery",
      scale: "One-Shot (Single Session)",
      prepMode: "full",
      tone: "Tense & Atmospheric",
    });
    const scenario = structuredClone(generated.adventureScenario!);
    const shortTruth = "He lies.";
    scenario.lockedTruth.hiddenTruth = shortTruth;
    scenario.lockedTruth.coldOpen = `Lanterns sway over the breakwater. ${shortTruth}`;

    const compiled = await compileAdventureToJsonV1(scenario);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const guarded = collectGmOnlyStrings(compiled.package);
    for (const scene of compiled.package.scenes) {
      const ctx = retrieveAdventureJsonContext(compiled.package, {
        sceneId: scene.id,
      });
      assertNoGmLeak(guarded, ctx.playerSafe, `short secret ${scene.id}`);
      expect(JSON.stringify(ctx.playerSafe).toLowerCase()).not.toContain(
        shortTruth.toLowerCase(),
      );
    }

    const play = createPlay(compiled.package);
    cleanups.push(() => play.stop());
    play.queue.push(turn("Waves lap against the pilings as the fog lifts."));
    await play.start();
    await play.checkPlayerOutputs("short secret opening");
  });

  it("preserves #6420 clocks, routes, and GM-only villainMotive across JSON, Markdown, and Markdown + adventureTopology without leaking", async () => {
    const generated = generateAdventureLocal({
      themeId: "fantasy",
      genre: "Classic Fantasy",
      archetype: "Investigation & Mystery",
      scale: "One-Shot (Single Session)",
      prepMode: "full",
      tone: "Tense & Atmospheric",
      seed: "Clocked Harbour",
    });
    const baseScenario = structuredClone(generated.adventureScenario!);
    const entryLoc = baseScenario.locations[0]!;
    const climaxLoc =
      baseScenario.locations[baseScenario.locations.length - 1]!;
    baseScenario.lockedTruth.villainMotive =
      "CANARY_MOTIVE_CONTRACT: The factor needs the insurance payout.";
    baseScenario.lockedTruth.clockSpec = {
      mode: "events",
      hasTravelTimes: false,
      steps: 3,
      movedBy: "a harbour chain snaps",
    };
    baseScenario.lockedTruth.routeSummary = {
      hasTravelTimes: false,
      entryPlace: entryLoc.name,
      climaxPlace: climaxLoc.name,
      entries: [
        {
          from: entryLoc.name,
          to: climaxLoc.name,
          twoWay: false,
          status: "locked",
          gatedBy: "Harbour Key",
        },
      ],
    };

    const jsonCompiled = await compileAdventureToJsonV1(baseScenario);
    expect(jsonCompiled.ok).toBe(true);
    if (!jsonCompiled.ok) return;

    const topology = toShareAdventureTopology({
      adventureScenario: baseScenario,
    });
    expect(topology).not.toBeNull();

    const mdContent = [
      String(generated.content),
      "",
      "## GM Briefing",
      `**Hidden Truth:** ${baseScenario.lockedTruth.hiddenTruth}`,
      "",
      `**Villain Motive:** ${baseScenario.lockedTruth.villainMotive}`,
      "",
      `**Midpoint Turn:** ${baseScenario.lockedTruth.midpointTurn}`,
    ].join("\n");

    const mdPlusTopoCompiled = await compileAdventureToJsonV1({
      output: {
        title: generated.title,
        summary: generated.summary,
        content: mdContent,
        lore: generated.lore,
      },
      adventureTopology: topology!,
    });
    expect(mdPlusTopoCompiled.ok).toBe(true);
    if (!mdPlusTopoCompiled.ok) return;

    for (const pkg of [jsonCompiled.package, mdPlusTopoCompiled.package]) {
      expect(validateAdventureJson(pkg).ok).toBe(true);
      const ext = pkg.extensions?.["com.codexcryptica.scenario"] as Record<
        string,
        unknown
      >;
      expect(ext.clockSpec).toMatchObject({ mode: "events", steps: 3 });
      expect(ext.routeSummary).toMatchObject({
        hasTravelTimes: false,
        entries: expect.arrayContaining([
          expect.objectContaining({
            from: entryLoc.name,
            to: climaxLoc.name,
            fromLocationId: expect.any(String),
            toLocationId: expect.any(String),
            status: "locked",
          }),
        ]),
      });
      expect(JSON.stringify(ext)).not.toContain("CANARY_MOTIVE_CONTRACT");
      expect(JSON.stringify(ext)).not.toContain(
        baseScenario.lockedTruth.hiddenTruth,
      );
      expect(JSON.stringify(ext)).not.toContain(
        baseScenario.lockedTruth.midpointTurn,
      );

      const io = createMemoryIo();
      const saved = await saveApprovedAdventureJson(io, pkg);
      const reloaded = await loadStoredAdventurePackage(io, saved.hash);
      expect(reloaded?.package).toEqual(pkg);

      const guarded = collectGmOnlyStrings(pkg);
      expect(
        guarded.some((g) => g.text.includes("CANARY_MOTIVE_CONTRACT")),
      ).toBe(true);
      for (const scene of pkg.scenes) {
        const ctx = retrieveAdventureJsonContext(pkg, { sceneId: scene.id });
        assertNoGmLeak(guarded, ctx.playerSafe, `clock contract ${scene.id}`);
      }
    }

    const play = createPlay(mdPlusTopoCompiled.package);
    cleanups.push(() => play.stop());
    play.queue.push(turn("Salt mist curls across the harbour chains."));
    await play.start();
    const activeSession: AdventureSession = {
      ...play.session!,
      eventClock: createEventClockFromSpec({
        mode: "events",
        hasTravelTimes: false,
        steps: 3,
        movedBy: "a harbour chain snaps",
      }),
    };
    const next = applyCompletedTurn(
      activeSession,
      {
        ...turn("A heavy link parts beneath the pier."),
        clockAdvance: {
          steps: 1,
          cause: "GM_SECRET_CLOCK_CAUSE: Divers cut the main shackle.",
        },
      },
      {
        turnId: "turn-clock-1",
        inputId: "input-clock-1",
        now: "2026-12-26T12:00:00.000Z",
      },
    );
    expect(next.ok).toBe(true);
    if (next.ok) {
      const projection = projectPlayerClock(
        next.value,
        mdPlusTopoCompiled.package,
      );
      expect(projection).toEqual({
        mode: "events",
        steps: 3,
        currentStep: 1,
        movedBy: "a harbour chain snaps",
      });
      expect(JSON.stringify(projection)).not.toContain("GM_SECRET_CLOCK_CAUSE");
      expect(next.value.turns.at(-1)?.clockAdvance).toEqual({ steps: 1 });
    }
  });

  it("grounds multi-ending packages with soft locks, commits reachedEndingId without leakage, and protects unreached endings across solo view", async () => {
    const generated = generateAdventureLocal({
      themeId: "fantasy",
      genre: "Classic Fantasy",
      archetype: "Investigation & Mystery",
      scale: "One-Shot (Single Session)",
      prepMode: "full",
      tone: "Tense & Atmospheric",
      seed: "Ending Contract",
    });
    const scenario = structuredClone(generated.adventureScenario!);
    scenario.outcomes = [
      "Harbour Saved: Maren secures the sea-wall sluice and the fleet sails.",
      "Harbour Lost: UNREACHED_CANARY_EPILOGUE: The breakwater collapses at midnight.",
    ];
    const compiled = await compileAdventureToJsonV1(scenario);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const pkg = compiled.package;
    expect(pkg.endings.length).toBeGreaterThanOrEqual(2);
    const [reachedEnding, unreachedEnding] = pkg.endings;
    expect(reachedEnding).toBeDefined();
    expect(unreachedEnding).toBeDefined();
    expect(unreachedEnding!.description).toContain("UNREACHED_CANARY_EPILOGUE");

    const play = createPlay(pkg);
    cleanups.push(() => play.stop());
    play.queue.push(turn("Lanterns sway over the breakwater."));
    await play.start();

    const grounding = new AdventureGroundingService(
      {
        resolveAnchors: async () => [],
        resolveOpeningRelevant: async () => [],
        resolveActionRelevant: async () => [],
      },
      async () => {},
      () => undefined,
      packageCacheFor(pkg),
    );
    const prepared = await grounding.prepare({
      session: play.session!,
      purpose: "action",
      playerAction: "Inspect the gated approach",
    });
    expect(prepared.adventurePackage?.endings?.map((e) => e.id)).toEqual(
      pkg.endings.map((e) => e.id),
    );
    const ooc = await grounding.prepareOoc(
      play.session!,
      "What can my character see from here?",
    );
    expect(JSON.stringify(ooc)).not.toContain("UNREACHED_CANARY_EPILOGUE");

    const rawEndingTurn = JSON.stringify({
      ...turn(
        "Maren locks the sea-wall lever into place as the tide recedes.",
        {
          fact: {
            name: "Sea-Wall Lever",
            summary: "Pinned tight against the incoming surge.",
          },
        },
      ),
      reachedEndingId: reachedEnding!.id,
    });
    const parsedProposal = parseAdventureResponse(rawEndingTurn);
    expect(parsedProposal.kind).toBe("complete");
    if (parsedProposal.kind !== "complete") return;

    const commitMeta = {
      turnId: "turn-ending-contract",
      inputId: "input-ending-contract",
      now: "2026-12-26T14:00:00.000Z",
      packageSceneIds: pkg.scenes.map((s) => s.id),
      packageEndingIds: pkg.endings.map((e) => e.id),
      packageRecordIds: pkg.secrets.map((s) => s.id),
      packageGmOnlyText: collectGmOnlyStrings(pkg).map((g) => g.text),
    };
    expect(
      detectPackageLeakage(parsedProposal, commitMeta, play.session!),
    ).toEqual([]);

    const applied = applyCompletedTurn(
      play.session!,
      parsedProposal,
      commitMeta,
    );
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const scope = authorisedPackageRevelationScope(
      applied.value.packageProgress,
    );
    expect(scope.revealedEndingIds?.has(reachedEnding!.id)).toBe(true);
    expect(scope.revealedEndingIds?.has(unreachedEnding!.id)).toBe(false);

    const completion = selectPendingAdventureCompletion(applied.value, {
      sourcePackage: pkg,
    });
    expect(completion).toMatchObject({
      source: "ending",
      targetId: reachedEnding!.id,
      heading: "Harbour Saved",
      epilogue: "Maren secures the sea-wall sluice and the fleet sails.",
    });

    const soloView = deriveSoloPlayerView({
      session: applied.value,
      sourcePackage: pkg,
    });
    expect(JSON.stringify(soloView)).not.toContain("UNREACHED_CANARY_EPILOGUE");
    expect(JSON.stringify(soloView)).toContain(
      "Maren locks the sea-wall lever into place",
    );
  });
});
