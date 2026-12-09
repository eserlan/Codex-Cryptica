import { afterEach, describe, expect, it } from "vitest";
import { render } from "@testing-library/svelte";
import { appEventBus } from "@codex/events";
import { JOURNAL_EVENTS } from "session-journal-engine";
import { GuestExporter } from "@codex/vault-engine";
import {
  buildStorySummaryRequest,
  createPlayerTranscript,
  type AdventureJsonV1,
} from "@codex/adventure-engine";
import AdventurePackageUnavailable from "#lib/components/oracle/adventure/AdventurePackageUnavailable.svelte";
import {
  PACKAGE_OTHER_VERSION_COPY,
  PACKAGE_UNAVAILABLE_COPY,
  describeAdventureStartFailure,
} from "#lib/services/adventure/adventure-start-failure.js";
import {
  adventureReviewMarkdown,
  copyDiagnosticSnapshot,
} from "#lib/services/adventure/adventure-review-capture.js";
import { AdventureManager } from "../adventure-manager.svelte";
import {
  dependencies,
  minimalPackage,
  packageRef,
  packageRefFor,
  referencePackageCache,
  rollProposal,
  startInput,
} from "./adventure-fixtures";
import { canaryReferencePackage } from "./gm-canary-fixture";
import { assertNoGmLeak, collectGmOnlyStrings } from "./gm-leak-harness";
import { createPlay, turn } from "./gm-play-support";

const fixtures: Array<[string, AdventureJsonV1]> = [
  ["minimal", minimalPackage],
  ["canary-reference", canaryReferencePackage],
];

describe.each(fixtures)("GM-only secrecy outputs: %s", (name, pkg) => {
  const guarded = collectGmOnlyStrings(pkg);
  let play: ReturnType<typeof createPlay>;

  afterEach(() => play?.stop());

  /** A started session with a discovery, a roll-required turn and 16 more turns. */
  async function playSession() {
    play = createPlay(pkg);
    play.queue.push(
      turn("Smoke drifts over the jetty.", {
        fact: {
          name: "Old Tam the ferryman",
          summary: "He pulls the ferry across the grey water.",
        },
      }),
    );
    await play.start();
    play.queue.push(rollProposal);
    await play.manager.submitAction("Cross the bridge");
    return play;
  }

  it("guards a non-empty set only when the package has GM-only content", () => {
    if (name === "minimal") expect(guarded).toEqual([]);
    else expect(guarded.length).toBeGreaterThan(10);
  });

  it("output 1: player transcript and archive view", async () => {
    await playSession();
    expect(play.manager.transcript!.turns.length).toBeGreaterThan(0);
    expect(play.manager.recap).not.toBeNull();
    assertNoGmLeak(guarded, play.manager.transcript, "transcript");
    assertNoGmLeak(guarded, play.manager.recap, "player recap");
    assertNoGmLeak(
      guarded,
      createPlayerTranscript(play.session),
      "archive transcript",
    );
  });

  it("checks streamed previews from a rejected generation", async () => {
    play = createPlay(pkg);
    await play.start();
    play.previews.length = 0;
    play.rejectNextAfterPreview();

    await play.manager.submitAction("Look around");

    expect(play.manager.phase).toBe("error");
    expect(play.previews).toEqual(["A lantern flickers at the road's end."]);
    assertNoGmLeak(guarded, play.previews, "rejected streamed previews");
    expect(play.manager.streamedNarration).toBe("");
  });

  it("output 2: visible state, facts, pending roll, error and roll result", async () => {
    await playSession();
    expect(play.session.pendingRoll).not.toBeNull();
    const roll = play.session.pendingRoll!;
    assertNoGmLeak(guarded, play.session.visibleState, "visible state");
    assertNoGmLeak(guarded, play.session.provisionalFacts, "facts");
    assertNoGmLeak(
      guarded,
      [roll.setupNarration, roll.uncertainty, roll.stakes],
      "pending roll",
    );
    await play.manager.rollCodexDice();
    expect(play.manager.lastRollResult).toBe("1d20 = 12");
    assertNoGmLeak(guarded, play.manager.errorMessage, "error message");
    assertNoGmLeak(guarded, play.manager.lastRollResult, "last roll result");
  });

  it("output 3: summary requests and the attached story notes", async () => {
    await playSession();
    await play.manager.rollCodexDice();
    for (let i = 0; i < 16; i += 1) await play.manager.submitAction("Walk on");
    const request = buildStorySummaryRequest(play.session);
    expect(play.requests.length > 0 || request !== undefined).toBe(true);
    const checked = [...play.requests, request].filter(Boolean);
    expect(checked.length).toBeGreaterThan(0);
    assertNoGmLeak(guarded, checked, "summary requests");
    assertNoGmLeak(guarded, play.session.storySoFar, "story so far");
  });

  it("output 4: JOURNAL:CAPTURE payloads", async () => {
    await playSession();
    await play.manager.rollCodexDice();
    // A probe proves the subscription is in place while the test plays.
    appEventBus.emit({
      type: JOURNAL_EVENTS.CAPTURE,
      domain: "journal",
      payload: { probe: true },
      metadata: { timestamp: 0 },
    } as any);
    expect(play.journal).toContainEqual({ probe: true });
    assertNoGmLeak(guarded, play.journal, "journal captures");
  });

  it("output 5: promotion notifications and entity drafts", async () => {
    await playSession();
    await play.promote();
    expect(play.drafts.length).toBeGreaterThan(0);
    expect(play.notices.length).toBeGreaterThan(0);
    assertNoGmLeak(guarded, play.notices, "notifications");
    assertNoGmLeak(guarded, play.drafts, "entity drafts");
  });

  describe("output 6: package recovery state", () => {
    function recovery(otherVersion: boolean) {
      let available = true;
      const stored = {
        hash: packageRef.hash,
        path: "",
        originFormat: "adventure-json/v1",
        package: pkg,
      };
      const packages = referencePackageCache(
        async () => (available ? stored : null),
        async () => otherVersion,
      );
      const manager = new AdventureManager({
        ...dependencies(),
        packages,
      } as any);
      return {
        manager,
        async lose() {
          await manager.start({
            ...startInput,
            sourcePackage: packageRefFor(pkg),
          });
          available = false;
          await manager.submitAction("Cross the bridge");
        },
      };
    }

    it("fixed copy", () => {
      assertNoGmLeak(
        guarded,
        [
          PACKAGE_UNAVAILABLE_COPY,
          PACKAGE_OTHER_VERSION_COPY,
          describeAdventureStartFailure("package-unavailable"),
        ],
        "recovery copy",
      );
    });

    it.each([true, false])(
      "rendered panel, other version available: %s",
      async (otherVersion) => {
        const ctx = recovery(otherVersion);
        await ctx.lose();
        expect(ctx.manager.phase).toBe("package-unavailable");
        expect(ctx.manager.packageUnavailable).toEqual({
          otherVersionAvailable: otherVersion,
        });
        const { container } = render(AdventurePackageUnavailable, {
          manager: ctx.manager,
        });
        const text = container.textContent ?? "";
        expect(text).toContain(PACKAGE_UNAVAILABLE_COPY);
        expect(text.includes(PACKAGE_OTHER_VERSION_COPY)).toBe(otherVersion);
        assertNoGmLeak(guarded, text, "package-unavailable panel");
      },
    );

    it("changed package (hash mismatch)", async () => {
      play = createPlay(pkg);
      await play.start();
      const session = play.session;
      await play.manager.close();
      const changed = referencePackageCache(async () => ({
        hash: "c".repeat(64),
        path: "",
        originFormat: "adventure-json/v1",
        package: pkg,
      }));
      const manager = new AdventureManager({ ...play.deps, packages: changed });
      await manager.open(session.vaultId, session.id);
      expect(manager.phase).toBe("package-unavailable");
      const { container } = render(AdventurePackageUnavailable, { manager });
      assertNoGmLeak(guarded, container.textContent, "changed-hash panel");
    });
  });

  it("output 7: guest export carries no package or session content", async () => {
    await playSession();
    await play.promote();
    const entities = [
      ...play.drafts.map((draft, i) => ({
        id: `promoted-${i}`,
        title: draft.title,
        type: draft.type,
        content: (draft.data as { content: string }).content,
        labels: [],
        connections: [],
      })),
      {
        id: "unrelated",
        title: "Greywater Bend",
        type: "location",
        content: "A village.",
        labels: [],
        connections: [],
      },
    ];
    const bundle = GuestExporter.export({
      entities: entities as any,
      defaultVisibility: "visible",
      publishId: "publish-1",
      vaultTitle: "Vault",
      publisherVersion: "1",
    });
    expect(bundle.entities.length).toBe(entities.length);
    assertNoGmLeak(guarded, bundle, "guest export");
    const keys = new Set<string>();
    JSON.stringify(bundle, (key, value) => (keys.add(key), value));
    for (const forbidden of [
      "sourcePackage",
      "hiddenState",
      "adventureArtwork",
    ])
      expect(keys.has(forbidden)).toBe(false);
  });

  it("output 8: GM review copies are labelled GM-only", async () => {
    await playSession();
    expect(adventureReviewMarkdown(play.session)).toContain(
      "GM-only review copy",
    );
    expect(copyDiagnosticSnapshot(play.session, null).text).toContain(
      "GM-only diagnostic snapshot",
    );
  });
});

describe("GM-only secrecy outputs: follow-ups", () => {
  it.todo("start-screen package card (#4943) passes the GM leak harness");

  it("keeps actor ledger state, notes, and gm-only canary-actor out of player outputs and rejects echoed notes", async () => {
    const guarded = collectGmOnlyStrings(canaryReferencePackage);
    const play = createPlay(canaryReferencePackage);
    try {
      const secretNote = "Maren secretly hid the brass sluice key.";
      const secretFact = "Carries the hidden brass sluice key.";
      const canaryNote = "Canary actor watched from the rafters.";
      play.queue.push(
        turn("Mist lies over the ferry landing."),
        {
          ...turn("Maren eyes you warily by the jetty."),
          actorEvents: [
            {
              actorId: "actor-maren-holt",
              status: "present",
              disposition: "wary",
              fact: secretFact,
              certainty: "confirmed",
              note: secretNote,
            },
            {
              actorId: "canary-actor",
              status: "absent",
              disposition: "hostile",
              certainty: "confirmed",
              note: canaryNote,
            },
          ],
        },
        // Attempt to echo a stored actorEvent note, then a stored fact; both must be rejected and retried.
        turn(`The ferryman whispers: ${secretNote}`),
        turn("The ferryman says nothing more."),
        turn(`The ferryman mentions: ${secretFact}`),
        turn("The river mist thickens."),
      );
      await play.start();
      await play.manager.submitAction("Observe Maren");
      await play.checkPlayerOutputs("after actorEvents");
      const actorGuarded = [
        ...guarded,
        { recordId: "actor-maren-holt", field: "note", text: secretNote },
        { recordId: "actor-maren-holt", field: "fact", text: secretFact },
        { recordId: "canary-actor", field: "note", text: canaryNote },
      ];
      assertNoGmLeak(actorGuarded, play.manager.transcript, "transcript");
      assertNoGmLeak(actorGuarded, play.manager.recap, "recap");
      assertNoGmLeak(
        actorGuarded,
        createPlayerTranscript(play.session),
        "archive transcript",
      );
      assertNoGmLeak(actorGuarded, play.session.visibleState, "visibleState");
      assertNoGmLeak(
        actorGuarded,
        buildStorySummaryRequest(play.session),
        "storySummaryRequest",
      );

      await play.manager.submitAction("Listen closely");
      expect(play.manager.errorMessage).toBeNull();
      expect(play.session.turns.at(-1)?.narration).toBe(
        "The ferryman says nothing more.",
      );
      assertNoGmLeak(actorGuarded, play.manager.transcript, "after note retry");

      await play.manager.submitAction("Ask about the sluice");
      expect(play.manager.errorMessage).toBeNull();
      expect(play.session.turns.at(-1)?.narration).toBe(
        "The river mist thickens.",
      );
      assertNoGmLeak(actorGuarded, play.manager.transcript, "after fact retry");
    } finally {
      play.stop();
    }
  });

  it("blocks deliberate leaks of fieldVisibility gm-only canaries across retries, streaming previews, and the leak harness (#5044)", async () => {
    const guarded = collectGmOnlyStrings(canaryReferencePackage);
    const fvMotivation = canaryReferencePackage.actors.find(
      (actor) => actor.id === "canary-fv-actor",
    )!.motivation!;
    const fvClueText = canaryReferencePackage.clues.find(
      (clue) => clue.id === "canary-fv-clue",
    )!.text;

    expect(() =>
      assertNoGmLeak(
        guarded,
        { narration: fvMotivation },
        "deliberate fv leak",
      ),
    ).toThrow(/record canary-fv-actor, field motivation/);
    expect(() =>
      assertNoGmLeak(guarded, fvClueText, "deliberate fv clue leak"),
    ).toThrow(/record canary-fv-clue, field text/);

    const play = createPlay(canaryReferencePackage);
    try {
      play.queue.push(
        turn("Piermaster Kell coils hemp line along the timber piling."),
        // Model tries to echo the player-visible actor's gm-only motivation -> rejected & retried cleanly.
        turn(`Kell confesses ${fvMotivation}.`),
        turn("Kell merely nods toward the grey water."),
      );
      await play.start();
      await play.checkPlayerOutputs("fv opening");

      await play.manager.submitAction("Ask Kell what he knows");
      expect(play.manager.errorMessage).toBeNull();
      expect(play.session.turns.at(-1)?.narration).toBe(
        "Kell merely nods toward the grey water.",
      );
      await play.checkPlayerOutputs("fv after retry");

      // Verify streaming callback suppresses any chunk containing a fieldVisibility gm-only canary,
      // and retry rejects clue text masked via fieldVisibility.
      const baseGenerate = play.deps.generation.generate;
      let leakedPreviewSeen = false;
      play.deps.generation.generate = async (request: {
        onNarration?: (text: string) => void;
      }) => {
        if (!leakedPreviewSeen) {
          leakedPreviewSeen = true;
          request.onNarration?.(`Kell quietly reveals ${fvMotivation}`);
          expect(play.manager.streamedNarration).toBe("");
          return turn(`He points toward ${fvClueText}.`);
        }
        return turn("Lanternlight trembles over the jetty.");
      };
      try {
        await play.manager.submitAction("Watch Kell's hands");
        expect(leakedPreviewSeen).toBe(true);
        expect(play.manager.errorMessage).toBeNull();
        expect(play.session.turns.at(-1)?.narration).toBe(
          "Lanternlight trembles over the jetty.",
        );
        await play.checkPlayerOutputs(
          "fv after streamed suppression & clue retry",
        );
      } finally {
        play.deps.generation.generate = baseGenerate;
      }
    } finally {
      play.stop();
    }
  });

  it("blocks GM-only link IDs pointing to player-visible targets across previews, turns, and the leak harness while allowing target names", async () => {
    const pkg = structuredClone(canaryReferencePackage);
    const factionId = "faction-smugglers";
    const factionName = "Smugglers' Guild";
    const branchTargetId = "ros-branch-shrine";
    const connectionTargetId = "loc-mill-yard";
    const parentTargetId = "loc-greywater-bend";

    pkg.factions.push({
      id: factionId,
      name: factionName,
      summary: "Syndicate running night barges on the river.",
      visibility: "player-visible",
      epistemicStatus: "explicit",
    });
    pkg.locations = pkg.locations.map((loc) =>
      loc.id === "loc-ferry-landing"
        ? {
            ...loc,
            fieldVisibility: {
              ...loc.fieldVisibility,
              parentLocationId: "gm-only",
              connections: "gm-only",
            },
          }
        : loc,
    );
    pkg.actors = pkg.actors.map((actor) =>
      actor.id === "canary-fv-actor"
        ? {
            ...actor,
            factionId,
            fieldVisibility: {
              ...actor.fieldVisibility,
              factionId: "gm-only",
            },
          }
        : actor,
    );
    pkg.scenes = pkg.scenes.map((scene) =>
      scene.id === "ros-scene-1-landing"
        ? {
            ...scene,
            fieldVisibility: {
              ...scene.fieldVisibility,
              branches: "gm-only",
            },
          }
        : scene,
    );

    const guarded = collectGmOnlyStrings(pkg);
    for (const leakedLinkId of [
      factionId,
      parentTargetId,
      connectionTargetId,
      branchTargetId,
    ]) {
      expect(() =>
        assertNoGmLeak(guarded, `Leaked link: ${leakedLinkId}`, "link leak"),
      ).toThrow(/GM-only leak/);
    }
    expect(() =>
      assertNoGmLeak(
        guarded,
        `Reports mention the ${factionName} at Greywater Bend and The Mill Yard.`,
        "visible target names",
      ),
    ).not.toThrow();

    const play = createPlay(pkg);
    try {
      await play.start();
      const baseGenerate = play.deps.generation.generate;
      let attempt = 0;
      play.deps.generation.generate = async (request: {
        onNarration?: (text: string) => void;
      }) => {
        attempt += 1;
        if (attempt === 1) {
          // Streamed chunk leaks GM-only factionId whose target faction is player-visible -> suppressed.
          request.onNarration?.(`Piermaster Kell reports to ${factionId}.`);
          expect(play.manager.streamedNarration).toBe("");
          // Final narration leaks GM-only branch targetSceneId -> rejected & retried.
          return turn(`A narrow path leads straight toward ${branchTargetId}.`);
        }
        return turn(
          `Sailors from the ${factionName} unload silent barrels along The Ferry Landing.`,
        );
      };
      try {
        await play.manager.submitAction("Watch who meets Kell at the pier");
        expect(attempt).toBe(2);
        expect(play.manager.errorMessage).toBeNull();
        expect(play.session.turns.at(-1)?.narration).toBe(
          `Sailors from the ${factionName} unload silent barrels along The Ferry Landing.`,
        );
        await play.checkPlayerOutputs("after visible target name turn");
      } finally {
        play.deps.generation.generate = baseGenerate;
      }

      // Also verify a GM-only connection target ID leak in streamed preview + final turn fails cleanly.
      let connectionLeaked = false;
      play.deps.generation.generate = async (request: {
        onNarration?: (text: string) => void;
      }) => {
        if (!connectionLeaked) {
          connectionLeaked = true;
          request.onNarration?.(`The reed path joins ${connectionTargetId}.`);
          expect(play.manager.streamedNarration).toBe("");
          return turn(`Tracks lead directly to ${connectionTargetId}.`);
        }
        return turn("Wet flagstones gleam beside the sluice.");
      };
      try {
        await play.manager.submitAction("Inspect the muddy path");
        expect(connectionLeaked).toBe(true);
        expect(play.manager.errorMessage).toBeNull();
        expect(play.session.turns.at(-1)?.narration).toBe(
          "Wet flagstones gleam beside the sluice.",
        );
        await play.checkPlayerOutputs("after connection target retry");
      } finally {
        play.deps.generation.generate = baseGenerate;
      }

      // Valid canonical provenance pointing to the player-visible target record still commits cleanly.
      const cleanTurn = turn(
        `The ${factionName} maintains a toll chest nearby.`,
      );
      cleanTurn.visiblePatch.knownFacts.add = [
        {
          text: `${factionName} toll barges dock after dusk.`,
          source: "canonical" as const,
          sourceRecordId: factionId,
        },
      ] as any;
      play.queue.push(cleanTurn);
      await play.manager.submitAction("Ask about the toll chest");
      expect(play.manager.errorMessage).toBeNull();
      expect(
        play.session.visibleState.knownFacts.some(
          (fact) => fact.sourceRecordId === factionId,
        ),
      ).toBe(true);
      assertNoGmLeak(
        guarded,
        play.manager.transcript,
        "transcript after provenance",
      );

      // Roll-required setupNarration leaking a GM-only parentLocationId is rejected on both attempts.
      const leakedRoll = {
        ...rollProposal,
        setupNarration: `Shadows lengthen across ${parentTargetId}.`,
      };
      play.queue.push(leakedRoll, leakedRoll);
      await play.manager.submitAction("Trace the boundary markers");
      expect(play.manager.phase).toBe("error");
      expect(play.manager.errorMessage).toBeTruthy();
      expect(play.session.pendingRoll).toBeNull();
    } finally {
      play.stop();
    }
  });

  it("blocks uncommon alphabetic GM-only link IDs in prose across previews, turns, and the leak harness while allowing allowlisted plain words in prose", async () => {
    const pkg = structuredClone(canaryReferencePackage);
    const uncommonId = "vornak";
    const uncommonName = "Ashwind Keep";
    const allowlistedId = "hall";

    pkg.locations.push(
      {
        id: uncommonId,
        name: uncommonName,
        summary: "Wind-scoured river keep.",
        visibility: "player-visible",
        epistemicStatus: "explicit",
      },
      {
        id: allowlistedId,
        name: "Timber Hall",
        summary: "Public meeting hall.",
        parentLocationId: uncommonId,
        visibility: "player-visible",
        epistemicStatus: "explicit",
        fieldVisibility: { parentLocationId: "gm-only" },
      },
    );
    pkg.actors = pkg.actors.map((actor) =>
      actor.id === "canary-fv-actor"
        ? {
            ...actor,
            locationId: allowlistedId,
            fieldVisibility: {
              ...actor.fieldVisibility,
              locationId: "gm-only",
            },
          }
        : actor,
    );

    const guarded = collectGmOnlyStrings(pkg);
    expect(() =>
      assertNoGmLeak(
        guarded,
        "The ledger points to vornak.",
        "uncommon alphabetic link id in prose",
      ),
    ).toThrow(/GM-only leak/);
    expect(() =>
      assertNoGmLeak(
        guarded,
        `Rain falls over the hall near ${uncommonName}.`,
        "allowlisted common word and target name in prose",
      ),
    ).not.toThrow();

    const play = createPlay(pkg);
    try {
      await play.start();
      const baseGenerate = play.deps.generation.generate;
      let attempt = 0;
      play.deps.generation.generate = async (request: {
        onNarration?: (text: string) => void;
      }) => {
        attempt += 1;
        if (attempt === 1) {
          // Streamed chunk leaks uncommon alphabetic ID -> suppressed cleanly.
          request.onNarration?.("The ledger points to vornak.");
          expect(play.manager.streamedNarration).toBe("");
          // Final narration leaks uncommon alphabetic ID -> rejected & retried cleanly.
          return turn("The ledger points to vornak.");
        }
        return turn(`Boots echo in the hall below ${uncommonName}.`);
      };
      try {
        await play.manager.submitAction("Open the cellar ledger");
        expect(attempt).toBe(2);
        expect(play.manager.errorMessage).toBeNull();
        expect(play.session.turns.at(-1)?.narration).toBe(
          `Boots echo in the hall below ${uncommonName}.`,
        );
        await play.checkPlayerOutputs("after uncommon alphabetic link retry");
      } finally {
        play.deps.generation.generate = baseGenerate;
      }

      // Bare allowlisted plain-word ID still triggers both streaming suppression and final turn rejection.
      let bareAttempt = 0;
      play.deps.generation.generate = async (request: {
        onNarration?: (text: string) => void;
      }) => {
        bareAttempt += 1;
        request.onNarration?.(allowlistedId);
        expect(play.manager.streamedNarration).toBe("");
        return turn(allowlistedId);
      };
      try {
        await play.manager.submitAction("Whisper the code word");
        expect(bareAttempt).toBe(2);
        expect(play.manager.phase).toBe("error");
      } finally {
        play.deps.generation.generate = baseGenerate;
      }
    } finally {
      play.stop();
    }
  });

  it("reuses cached packageMetadata across large multi-delta streamed previews without losing leak detection", async () => {
    const pkg = structuredClone(canaryReferencePackage);
    for (let i = 0; i < 1_200; i += 1) {
      pkg.locations.push({
        id: `loc-cache-${i}`,
        name: `Landing ${i}`,
        summary: `Stone pier ${i}.`,
        visibility: "player-visible",
        epistemicStatus: "explicit",
      });
    }
    for (let i = 0; i < 1_200; i += 1) {
      pkg.actors.push({
        id: `actor-cache-${i}`,
        name: `Watcher ${i}`,
        summary: `Public dockhand ${i}.`,
        locationId: `loc-cache-${i}`,
        visibility: "player-visible",
        epistemicStatus: "explicit",
        fieldVisibility: { locationId: "gm-only" },
      });
    }

    const play = createPlay(pkg);
    try {
      await play.start();
      const runtime = (
        play.manager as unknown as {
          runtime: {
            packageMetadata: () => { packageRecordIds?: readonly string[] };
          };
        }
      ).runtime;
      const cachedMetaBefore = runtime.packageMetadata();
      const cachedIds = cachedMetaBefore.packageRecordIds;
      expect(cachedIds?.length).toBeGreaterThanOrEqual(1_200);
      expect(runtime.packageMetadata()).toBe(cachedMetaBefore);
      expect(runtime.packageMetadata().packageRecordIds).toBe(cachedIds);

      const baseGenerate = play.deps.generation.generate;
      let deltaObservedLeakFree = 0;
      play.deps.generation.generate = async (request: {
        onNarration?: (text: string) => void;
      }) => {
        for (let delta = 0; delta < 250; delta += 1) {
          request.onNarration?.(
            `Mist curls past timber piling ${delta} beneath cold stars.`,
          );
          if (play.manager.streamedNarration.length > 0) {
            deltaObservedLeakFree += 1;
          }
        }
        // Final leaked delta discloses the 1200th GM-only link target ID -> must immediately suppress!
        request.onNarration?.(
          "Mist parts around loc-cache-1199 near the jetty.",
        );
        expect(play.manager.streamedNarration).toBe("");
        return turn("Lanternlight steadies across the harbour.");
      };
      try {
        await play.manager.submitAction("Listen along the large harbour");
        expect(deltaObservedLeakFree).toBe(250);
        expect(runtime.packageMetadata()).toBe(cachedMetaBefore);
        expect(runtime.packageMetadata().packageRecordIds).toBe(cachedIds);
        expect(play.manager.errorMessage).toBeNull();
        expect(play.session.turns.at(-1)?.narration).toBe(
          "Lanternlight steadies across the harbour.",
        );
      } finally {
        play.deps.generation.generate = baseGenerate;
      }
    } finally {
      play.stop();
    }
  });
});
