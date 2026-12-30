import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildAdventurePrompt,
  type AdventureJsonV1,
} from "@codex/adventure-engine";
import { AdventureManager } from "../adventure-manager.svelte";
import { TURN_REJECTED_COPY } from "../adventure-turn-retry";
import {
  completeProposal,
  dependencies,
  packageCacheFor,
  packageRefFor,
  referencePackage,
  rollProposal,
  startInput,
} from "./adventure-fixtures";

function onlineNavigator() {
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { onLine: true },
  });
}

function makeFixtureWithGmMetadata(): {
  pkg: AdventureJsonV1;
  visibleLocationId: string;
  hiddenActorId: string;
  secretText: string;
} {
  const pkg = structuredClone(referencePackage);
  const visibleLocation = pkg.locations.find(
    (loc) => loc.visibility === "player-visible",
  )!;
  const hiddenActorId = "actor-vault-agent-9";
  const secretText = "The syndicate bribed the harbourmaster at midnight";
  pkg.actors.push({
    id: hiddenActorId,
    name: "Kaelen Voss",
    summary: "Syndicate fixer watching the docks",
    role: "guard",
    disposition: "hostile",
    locationId: visibleLocation.id,
    visibility: "gm-only",
    epistemicStatus: "explicit",
  });
  pkg.secrets.push({
    id: "secret-harbour-bribe",
    text: secretText,
    visibility: "gm-only",
    epistemicStatus: "explicit",
  });
  return {
    pkg,
    visibleLocationId: visibleLocation.id,
    hiddenActorId,
    secretText,
  };
}

function setupManager(
  pkg: AdventureJsonV1,
  generate: (request: any) => Promise<any>,
) {
  onlineNavigator();
  const deps: any = dependencies();
  deps.packages = packageCacheFor(pkg);
  deps.clearGenerationInteraction = vi.fn(deps.clearGenerationInteraction);
  deps.generation = { generate: vi.fn(generate) };
  const manager = new AdventureManager(deps);
  return {
    manager,
    deps,
    start: () =>
      manager.start({ ...startInput, sourcePackage: packageRefFor(pkg) }),
  };
}

describe("Adventure package leakage guards, diagnostics & opening retry (#5052)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("allows player-visible record IDs and ordinary words from gm-only metadata labels in opening, turns, and roll requests", async () => {
    const { pkg, visibleLocationId } = makeFixtureWithGmMetadata();
    const visibleSceneId = pkg.scenes.find(
      (scene) => scene.visibility === "player-visible",
    )!.id;

    let step = 0;
    const ctx = setupManager(pkg, async () => {
      step += 1;
      if (step === 1) {
        return {
          ...completeProposal,
          narration: `You arrive at ${visibleLocationId} (${visibleSceneId}); a hostile guard watches the pier.`,
        };
      }
      if (step === 2) {
        return {
          ...rollProposal,
          setupNarration: `Near ${visibleLocationId}, the hostile guard blocks the gate.`,
        };
      }
      return {
        ...completeProposal,
        narration: `You slip past the guard at ${visibleLocationId}.`,
      };
    });

    await ctx.start();
    expect(ctx.manager.phase).toBe("ready");
    expect(ctx.manager.session?.turns).toHaveLength(1);
    expect(ctx.manager.errorMessage).toBeNull();

    await ctx.manager.submitAction("Slip past the guard");
    expect(ctx.manager.phase).toBe("awaiting-roll");
    expect(ctx.manager.session?.pendingRoll).not.toBeNull();

    await ctx.manager.recordRollOutcome({
      kind: "numeric",
      value: 15,
      parts: [{ type: "dice", sides: 20, rolls: [15], value: 15 }],
    });
    expect(ctx.manager.phase).toBe("ready");
    expect(ctx.manager.session?.turns).toHaveLength(2);
  });

  it("still blocks hidden record IDs and GM-only secrets in turns and roll requests", async () => {
    const { pkg, hiddenActorId, secretText } = makeFixtureWithGmMetadata();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    let phase = "open";
    const ctx = setupManager(pkg, async () => {
      if (phase === "open") return completeProposal;
      if (phase === "leak-id") {
        return {
          ...completeProposal,
          narration: `You spot ${hiddenActorId} in the shadows.`,
        };
      }
      return {
        ...rollProposal,
        setupNarration: `You realise ${secretText}.`,
      };
    });

    await ctx.start();
    expect(ctx.manager.phase).toBe("ready");

    phase = "leak-id";
    await ctx.manager.submitAction("Search the shadows");
    expect(ctx.manager.phase).toBe("error");
    expect(ctx.manager.errorMessage).toBe(TURN_REJECTED_COPY);
    expect(ctx.manager.session?.turns).toHaveLength(1);
    expect(warn).toHaveBeenCalledWith("Adventure turn refused:", {
      guard: "package-id",
      field: "root.narration",
      sourceRef: "pinned-package-id",
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain(hiddenActorId);

    warn.mockClear();
    phase = "leak-secret";
    await ctx.manager.submitAction("Inspect the ledger");
    expect(ctx.manager.phase).toBe("error");
    expect(ctx.manager.errorMessage).toBe(TURN_REJECTED_COPY);
    expect(ctx.manager.session?.pendingRoll).toBeNull();
    expect(warn).toHaveBeenCalledWith("Adventure turn refused:", {
      guard: "package-text",
      field: "root.setupNarration",
      sourceRef: "pinned-package-text",
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain(secretText);
  });

  it("blocks GM-only encounter conditions and alternative solutions in turns", async () => {
    const { pkg } = makeFixtureWithGmMetadata();
    const hiddenCondition =
      "The ward collapses only when three brass bells ring beneath the chapel";
    const hiddenSolution =
      "Convince the ferryman to carry the silver key through the flooded tunnel";
    pkg.encounters.push({
      id: "encounter-hidden-ward",
      title: "The chapel ward",
      description: "A ward seals the chapel entrance.",
      conditions: [hiddenCondition],
      alternativeSolutions: [
        { method: "negotiation", description: hiddenSolution },
      ],
      visibility: "gm-only",
      epistemicStatus: "explicit",
    });

    for (const hiddenText of [hiddenCondition, hiddenSolution]) {
      let attempts = 0;
      const ctx = setupManager(pkg, async () => {
        attempts += 1;
        return attempts === 1
          ? completeProposal
          : { ...completeProposal, narration: `You learn: ${hiddenText}.` };
      });

      await ctx.start();
      await ctx.manager.submitAction("Search the chapel");

      expect(ctx.manager.phase).toBe("error");
      expect(ctx.manager.errorMessage).toBe(TURN_REJECTED_COPY);
      expect(ctx.manager.session?.turns).toHaveLength(1);
    }
  });

  it("automatically retries a leaked opening once after clearing provider interaction", async () => {
    const { pkg, secretText } = makeFixtureWithGmMetadata();
    let attempts = 0;
    const ctx = setupManager(pkg, async (request) => {
      attempts += 1;
      if (attempts === 1) {
        return {
          ...completeProposal,
          narration: `Opening spoiler: ${secretText}.`,
        };
      }
      expect(request.correction).toBeTruthy();
      return {
        ...completeProposal,
        narration: "Rain patters against the pier lanterns.",
      };
    });

    await ctx.start();
    expect(attempts).toBe(2);
    expect(ctx.deps.clearGenerationInteraction).toHaveBeenCalledTimes(1);
    expect(ctx.manager.phase).toBe("ready");
    expect(ctx.manager.session?.turns).toHaveLength(1);
    expect(ctx.manager.session?.turns[0]?.narration).toBe(
      "Rain patters against the pier lanterns.",
    );
  });

  it("retains the 0-turn session on repeated opening rejection, logs opaque diagnostics, and succeeds on Retry opening after reload", async () => {
    const { pkg, secretText } = makeFixtureWithGmMetadata();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const archiveSpy = vi.fn();

    let allowClean = false;
    const ctx = setupManager(pkg, async () =>
      allowClean
        ? {
            ...completeProposal,
            narration: "The harbour wakes beneath a cold mist.",
          }
        : {
            ...completeProposal,
            narration: `Leaked opening: ${secretText}.`,
          },
    );
    ctx.deps.repository.archive = archiveSpy;

    await ctx.start();
    const sessionId = ctx.manager.session?.id;
    expect(sessionId).toBeTruthy();
    expect(archiveSpy).not.toHaveBeenCalled();
    expect(ctx.manager.phase).toBe("error");
    expect(ctx.manager.errorCause).toBe("opening-rejected");
    expect(ctx.manager.errorMessage).toBe(TURN_REJECTED_COPY);
    expect(ctx.manager.errorMessage).not.toContain(secretText);
    expect(ctx.manager.session?.turns).toHaveLength(0);
    expect(ctx.deps.clearGenerationInteraction).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith("Adventure turn refused:", {
      guard: "package-text",
      field: "root.narration",
      sourceRef: "pinned-package-text",
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain(secretText);

    // Simulate reload: open the saved 0-turn session in a fresh manager instance, then retry opening.
    const reloaded = new AdventureManager(ctx.deps);
    await reloaded.open("vault-1", sessionId!);
    expect(reloaded.session?.id).toBe(sessionId);
    expect(reloaded.session?.turns).toHaveLength(0);

    allowClean = true;
    await reloaded.retryOpening();
    expect(reloaded.phase).toBe("ready");
    expect(reloaded.errorCause).toBeNull();
    expect(reloaded.session?.turns).toHaveLength(1);
    expect(reloaded.session?.turns[0]?.narration).toBe(
      "The harbour wakes beneath a cold mist.",
    );
  });

  it("does not retry opening when cancelled mid-generation", async () => {
    const { pkg } = makeFixtureWithGmMetadata();
    let resolveGenerate!: (value: any) => void;
    const ctx = setupManager(
      pkg,
      () =>
        new Promise((resolve) => {
          resolveGenerate = resolve;
        }),
    );

    const pendingStart = ctx.start();
    await vi.waitFor(() =>
      expect(ctx.deps.generation.generate).toHaveBeenCalledTimes(1),
    );
    ctx.manager.cancel();
    resolveGenerate(completeProposal);
    await pendingStart;

    expect(ctx.deps.generation.generate).toHaveBeenCalledTimes(1);
    expect(ctx.manager.streamedNarration).toBe("");
    expect(ctx.manager.session?.turns).toHaveLength(0);
  });

  it("authorises readAloud on a reached gm-only entry scene while blocking its body and unreached readAloud", async () => {
    const pkg = structuredClone(referencePackage);
    const entryReadAloud =
      "Salt spray stings your cheeks as the jetty lanterns sway.";
    const entryBody = "GM-only: three smugglers wait behind the barrels.";
    const unreachedReadAloud =
      "Deep beneath the lighthouse, a brass hatch stands ajar.";
    pkg.scenes = [
      {
        id: "scene-gm-entry",
        title: "Smuggler Jetty",
        summary: "GM summary for jetty",
        readAloud: entryReadAloud,
        body: entryBody,
        visibility: "gm-only",
        epistemicStatus: "explicit",
      },
      {
        id: "scene-gm-deep",
        title: "Lighthouse Vault",
        summary: "GM summary for vault",
        readAloud: unreachedReadAloud,
        visibility: "gm-only",
        epistemicStatus: "explicit",
      },
    ];

    let mode: "ok-readaloud" | "leak-body" | "leak-unreached" = "ok-readaloud";
    const ctx = setupManager(pkg, async () => {
      if (mode === "ok-readaloud") {
        return {
          ...completeProposal,
          narration: entryReadAloud,
        };
      }
      if (mode === "leak-body") {
        return {
          ...completeProposal,
          narration: entryBody,
        };
      }
      return {
        ...completeProposal,
        narration: unreachedReadAloud,
      };
    });

    await ctx.start();
    expect(ctx.manager.phase).toBe("ready");
    expect(ctx.manager.session?.turns).toHaveLength(1);
    expect(ctx.manager.session?.turns[0]?.narration).toBe(entryReadAloud);

    mode = "leak-body";
    await ctx.manager.submitAction("Peek behind the barrels");
    expect(ctx.manager.phase).toBe("error");
    expect(ctx.manager.session?.turns).toHaveLength(1);

    mode = "leak-unreached";
    await ctx.manager.submitAction("Check the lighthouse");
    expect(ctx.manager.phase).toBe("error");
    expect(ctx.manager.session?.turns).toHaveLength(1);
  });

  it("suppresses and clears streamedNarration if a preview chunk leaks hidden package text or IDs", async () => {
    const { pkg, hiddenActorId, secretText } = makeFixtureWithGmMetadata();
    const seenPreviews: string[] = [];
    let phase: "open" | "leak-preview-text" | "leak-preview-id" = "open";

    const ctx = setupManager(pkg, async (request) => {
      if (phase === "open") return completeProposal;
      request.onNarration?.("A lantern flickers in the fog.");
      seenPreviews.push(ctx.manager.streamedNarration);
      if (phase === "leak-preview-text") {
        request.onNarration?.(`A lantern flickers; ${secretText}.`);
      } else {
        request.onNarration?.(`A lantern flickers near ${hiddenActorId}.`);
      }
      seenPreviews.push(ctx.manager.streamedNarration);
      // Even a subsequent clean chunk stays suppressed for this turn.
      request.onNarration?.("A clean follow-up chunk.");
      seenPreviews.push(ctx.manager.streamedNarration);
      return completeProposal;
    });

    await ctx.start();
    expect(ctx.manager.phase).toBe("ready");

    phase = "leak-preview-text";
    await ctx.manager.submitAction("Listen at the pier");
    expect(seenPreviews).toEqual(["A lantern flickers in the fog.", "", ""]);

    seenPreviews.length = 0;
    phase = "leak-preview-id";
    await ctx.manager.submitAction("Peer into the fog");
    expect(seenPreviews).toEqual(["A lantern flickers in the fog.", "", ""]);
  });

  it("tracks revealed package secrets without copying pkg.secrets into hiddenState, and permits previewing once revealed", async () => {
    const { pkg, secretText } = makeFixtureWithGmMetadata();
    const secretId = pkg.secrets.find((s) => s.text === secretText)!.id;
    let turnIndex = 0;
    let previewAfterReveal = "";

    const ctx = setupManager(pkg, async (request) => {
      turnIndex += 1;
      if (turnIndex === 1) return completeProposal;
      if (turnIndex === 2) {
        return {
          ...completeProposal,
          narration: `You uncover the truth: ${secretText}.`,
          revealSecretIds: [secretId],
          visiblePatch: {
            ...completeProposal.visiblePatch,
            knownFacts: {
              add: [
                {
                  text: secretText,
                  source: "revealed-secret" as const,
                  sourceRecordId: secretId,
                },
              ],
              update: [],
              removeIds: [],
            },
          },
        };
      }
      request.onNarration?.(`Recalling earlier: ${secretText}.`);
      previewAfterReveal = ctx.manager.streamedNarration;
      return {
        ...completeProposal,
        narration: `Recalling earlier: ${secretText}.`,
      };
    });

    await ctx.start();
    expect(ctx.manager.phase).toBe("ready");
    expect(ctx.manager.session?.hiddenState.secrets).toEqual([]);

    await ctx.manager.submitAction("Search the harbour records");
    expect(ctx.manager.phase).toBe("ready");
    expect(ctx.manager.session?.packageProgress?.revealedSecretIds).toContain(
      secretId,
    );

    await ctx.manager.submitAction("Review what we know");
    expect(ctx.manager.phase).toBe("ready");
    expect(previewAfterReveal).toBe(`Recalling earlier: ${secretText}.`);
  });

  it("starts packages with more than 60 secrets and long secret texts without exceeding session limits", async () => {
    const base = makeFixtureWithGmMetadata().pkg;
    const longSecret = {
      id: "secret-long-text",
      text: "The guild vault ledger carries a hidden watermark showing seventy-three counterfeit seals. ".repeat(
        9,
      ),
      visibility: "gm-only" as const,
      epistemicStatus: "explicit" as const,
    };
    const extraSecrets = Array.from({ length: 65 }, (_, index) => ({
      id: `secret-extra-${index + 1}`,
      text: `Hidden guild secret number ${index + 1}.`,
      visibility: "gm-only" as const,
      epistemicStatus: "explicit" as const,
    }));
    const largePkg = {
      ...base,
      secrets: [...base.secrets, longSecret, ...extraSecrets],
    };

    let turn = 0;
    const ctx = setupManager(largePkg, async () => {
      turn += 1;
      if (turn === 1) return completeProposal;
      return {
        ...completeProposal,
        narration: `You spot the watermark: ${longSecret.text}`,
        revealSecretIds: [longSecret.id],
      };
    });

    await ctx.start();
    expect(ctx.manager.phase).toBe("ready");
    expect(ctx.manager.session?.hiddenState.secrets).toEqual([]);

    await ctx.manager.submitAction("Inspect the guild vault ledger");
    expect(ctx.manager.phase).toBe("ready");
    expect(ctx.manager.session?.packageProgress?.revealedSecretIds).toContain(
      longSecret.id,
    );
  });
});

describe("Cross-layer secrecy contracts (#6443)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("enforces Play .sourceRecordIds provenance and gm-only provisional fact secrecy across commit and prompt projection", async () => {
    const { pkg, secretText } = makeFixtureWithGmMetadata();
    const secretId = pkg.secrets.find((s) => s.text === secretText)!.id;
    const gmFactSummary =
      "The harbourmaster burned the real manifest at dawn inside the lighthouse.";
    let mode:
      | "open"
      | "commit-gm-fact"
      | "unrevealed-source-id"
      | "spoof-gm-fact-leak"
      | "revealed-source-id" = "open";

    const ctx = setupManager(pkg, async () => {
      if (mode === "open") return completeProposal;
      if (mode === "commit-gm-fact") {
        return {
          ...completeProposal,
          narration: "A charred ledger spine sits beside the tide table.",
          provisionalFacts: [
            {
              kind: "clue" as const,
              name: "Dockside Ledger",
              summary: gmFactSummary,
              visibility: "gm-only" as const,
            },
          ],
        };
      }
      if (mode === "unrevealed-source-id") {
        return {
          ...completeProposal,
          narration: "You examine the tide table.",
          sourceRecordIds: [secretId],
        };
      }
      if (mode === "spoof-gm-fact-leak") {
        const gmFactId = ctx.manager.session!.provisionalFacts[0]!.id;
        return {
          ...completeProposal,
          narration: `You uncover a note: ${gmFactSummary}`,
          revealSecretIds: [gmFactId, `gm-provisional-fact:${gmFactId}`],
        };
      }
      return {
        ...completeProposal,
        narration: `The confession is plain: ${secretText}.`,
        revealSecretIds: [secretId],
        sourceRecordIds: [secretId],
      };
    });

    await ctx.start();
    expect(ctx.manager.phase).toBe("ready");

    mode = "commit-gm-fact";
    await ctx.manager.submitAction("Inspect the tide table");
    expect(ctx.manager.phase).toBe("ready");
    expect(ctx.manager.session?.provisionalFacts).toHaveLength(1);
    expect(ctx.manager.session?.provisionalFacts[0]).toMatchObject({
      name: "Dockside Ledger",
      summary: gmFactSummary,
      visibility: "gm-only",
    });
    expect(JSON.stringify(ctx.manager.transcript)).not.toContain(gmFactSummary);
    expect(JSON.stringify(ctx.manager.recap)).not.toContain(gmFactSummary);

    const prompt = buildAdventurePrompt({
      session: ctx.manager.session!,
      phase: "action",
      playerAction: "Look around",
      anchors: [],
      relevant: [],
    });
    const parsedPromptState = JSON.parse(prompt.state) as Record<
      string,
      unknown
    >;
    expect(parsedPromptState.provisionalFacts).toEqual([]);
    expect(parsedPromptState["GM-ONLY provisionalFacts"]).toEqual([
      expect.objectContaining({
        name: "Dockside Ledger",
        summary: gmFactSummary,
        visibility: "gm-only",
      }),
    ]);

    mode = "unrevealed-source-id";
    await ctx.manager.submitAction("Check provenance");
    expect(ctx.manager.phase).toBe("error");
    expect(ctx.manager.errorMessage).toBe(TURN_REJECTED_COPY);
    expect(ctx.manager.session?.turns).toHaveLength(2);

    mode = "spoof-gm-fact-leak";
    await ctx.manager.submitAction("Probe the ledger");
    expect(ctx.manager.phase).toBe("error");
    expect(ctx.manager.errorMessage).toBe(TURN_REJECTED_COPY);
    expect(ctx.manager.session?.turns).toHaveLength(2);

    mode = "revealed-source-id";
    await ctx.manager.submitAction("Confront the harbourmaster");
    expect(ctx.manager.phase).toBe("ready");
    expect(ctx.manager.session?.turns).toHaveLength(3);
    expect(ctx.manager.session?.packageProgress?.revealedSecretIds).toContain(
      secretId,
    );
  });

  it("isolates gm-only provisional facts when an OOC decision collides by (kind, name)", async () => {
    const { pkg } = makeFixtureWithGmMetadata();
    const gmSecretSummary =
      "The forged cargo manifest is locked inside the lighthouse bell room.";
    const oocReplies = [
      {
        kind: "ooc" as const,
        answer: "The manifest appears blank on the surface.",
        classification: "established" as const,
        decisions: [
          {
            kind: "clue" as const,
            name: "Harbour Manifest",
            summary: "   ",
            visibility: "player-visible" as const,
          },
        ],
      },
      {
        kind: "ooc" as const,
        answer: "The public copy lists grain and wool shipments.",
        classification: "established" as const,
        decisions: [
          {
            kind: "clue" as const,
            name: "Harbour Manifest",
            summary: "Public copy lists grain and wool shipments.",
            visibility: "player-visible" as const,
          },
        ],
      },
    ];
    let oocIndex = 0;

    const base = dependencies();
    const manager = new AdventureManager({
      ...base,
      packages: packageCacheFor(pkg),
      generation: {
        generate: vi.fn(async () => ({
          ...completeProposal,
          narration: "Lantern light glints across the harbour desk.",
          provisionalFacts: [
            {
              kind: "clue" as const,
              name: "Harbour Manifest",
              summary: gmSecretSummary,
              visibility: "gm-only" as const,
            },
          ],
        })),
      },
      ooc: {
        ask: vi.fn(async () => oocReplies[oocIndex++]!),
      },
    } as any);

    await manager.start({ ...startInput, sourcePackage: packageRefFor(pkg) });
    expect(manager.session?.provisionalFacts).toHaveLength(1);
    const originalGmFactId = manager.session!.provisionalFacts[0]!.id;

    await manager.submitOocQuestion(
      "Is anything else written on the manifest?",
    );
    expect(manager.session?.provisionalFacts).toHaveLength(1);
    expect(manager.session?.provisionalFacts[0]).toMatchObject({
      id: originalGmFactId,
      visibility: "gm-only",
      summary: gmSecretSummary,
    });
    expect(JSON.stringify(manager.oocExchanges)).not.toContain(gmSecretSummary);

    await manager.submitOocQuestion("What cargo does the public copy list?");
    expect(manager.session?.provisionalFacts).toHaveLength(2);
    expect(manager.session?.provisionalFacts[0]).toMatchObject({
      id: originalGmFactId,
      visibility: "gm-only",
      summary: gmSecretSummary,
    });
    expect(manager.session?.provisionalFacts[1]).toMatchObject({
      kind: "clue",
      name: "Harbour Manifest",
      visibility: "player-visible",
      summary: "Public copy lists grain and wool shipments.",
      provenance: "ooc",
    });
    expect(manager.session?.provisionalFacts[1]?.id).not.toBe(originalGmFactId);
  });

  it("holds clean prefix on pending authorised reveals for both pkg.secrets and session secrets, then swaps on commit or clears on failure/abort", async () => {
    const { pkg, secretText } = makeFixtureWithGmMetadata();
    const pkgSecretId = pkg.secrets.find((s) => s.text === secretText)!.id;
    const sessionSecretText =
      "Captain Brell hides the brass key beneath the galley floorboards.";

    let step = 0;
    const observedDuringPkgReveal: string[] = [];
    const observedDuringSessionFailure: string[] = [];
    const observedDuringSessionAbort: string[] = [];
    const ctx = setupManager(pkg, async (request) => {
      step += 1;
      if (step === 1) {
        return {
          ...completeProposal,
          hiddenPatch: {
            secrets: {
              add: [{ text: sessionSecretText, status: "hidden" as const }],
              update: [],
              removeIds: [],
            },
            gmThreads: { add: [], update: [], removeIds: [] },
          },
        };
      }
      if (step === 2) {
        request.onNarration?.("Lanterns sway above the pier.");
        observedDuringPkgReveal.push(ctx.manager.streamedNarration);
        request.onNarration?.(`Lanterns sway above the pier. ${secretText}.`, {
          revealSecretIds: [pkgSecretId],
        });
        observedDuringPkgReveal.push(ctx.manager.streamedNarration);
        return {
          ...completeProposal,
          narration: `Lanterns sway above the pier. ${secretText}.`,
          revealSecretIds: [pkgSecretId],
        };
      }
      const sessionSecretId = ctx.manager.session!.hiddenState.secrets[0]!.id;
      if (step === 3 || step === 4) {
        request.onNarration?.("Footsteps echo in the corridor.");
        observedDuringSessionFailure.push(ctx.manager.streamedNarration);
        request.onNarration?.(
          `Footsteps echo in the corridor. ${sessionSecretText}`,
          { revealSecretIds: [sessionSecretId] },
        );
        observedDuringSessionFailure.push(ctx.manager.streamedNarration);
        // Fail commit validation with an unrevealed secret reference after holding clean prefix.
        return {
          ...completeProposal,
          narration: `Footsteps echo in the corridor. ${sessionSecretText}`,
          revealSecretIds: ["non-existent-secret"],
        };
      }
      request.onNarration?.("Cold mist gathers on the deck.");
      observedDuringSessionAbort.push(ctx.manager.streamedNarration);
      request.onNarration?.(
        `Cold mist gathers on the deck. ${sessionSecretText}`,
        { revealSecretIds: [sessionSecretId] },
      );
      observedDuringSessionAbort.push(ctx.manager.streamedNarration);
      ctx.manager.cancel();
      return Promise.reject(
        request.signal?.reason ?? new DOMException("Cancelled", "AbortError"),
      );
    });

    await ctx.start();
    expect(ctx.manager.phase).toBe("ready");
    expect(ctx.manager.session?.hiddenState.secrets).toHaveLength(1);

    // 1. Authorised pkg.secrets reveal holds clean prefix, then swaps in full narration on commit.
    await ctx.manager.submitAction("Search the harbour records");
    expect(ctx.manager.phase).toBe("ready");
    expect(observedDuringPkgReveal).toEqual([
      "Lanterns sway above the pier.",
      "Lanterns sway above the pier.",
    ]);
    expect(ctx.manager.streamedNarration).toBe("");
    expect(ctx.manager.session?.turns.at(-1)?.narration).toBe(
      `Lanterns sway above the pier. ${secretText}.`,
    );

    // 2. Authorised session secret hold-back followed by rejected commit clears streamedNarration with zero exposure.
    await ctx.manager.submitAction("Search the galley");
    expect(ctx.manager.phase).toBe("error");
    expect(ctx.manager.errorMessage).toBe(TURN_REJECTED_COPY);
    expect(ctx.manager.streamedNarration).toBe("");
    expect(observedDuringSessionFailure).not.toContain(
      expect.stringContaining(sessionSecretText),
    );
    expect(JSON.stringify(ctx.manager.transcript)).not.toContain(
      sessionSecretText,
    );

    // 3. Authorised session secret hold-back followed by cancel/abort clears streamedNarration with zero exposure.
    await ctx.manager.submitAction("Check the deck");
    expect(ctx.manager.phase).toBe("ready");
    expect(ctx.manager.streamedNarration).toBe("");
    expect(observedDuringSessionAbort).toEqual([
      "Cold mist gathers on the deck.",
      "Cold mist gathers on the deck.",
    ]);
    expect(JSON.stringify(ctx.manager.transcript)).not.toContain(
      sessionSecretText,
    );
  });
});
