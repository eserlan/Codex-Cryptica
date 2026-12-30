import { describe, expect, it, vi } from "vitest";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import { AdventureState } from "../adventure-state.svelte";
import {
  DEFAULT_CATALOGUE_COMMIT_WAIT_MS,
  createDefaultArtworkCatalogueResolver,
  resolveAdventureDependencies,
} from "../adventure-dependencies";
import { AdventureManager } from "../adventure-manager.svelte";
import { AdventureLifecycle } from "../adventure-lifecycle";
import { AdventureOpening } from "../adventure-opening";
import { vaultEventBus } from "#lib/stores/vault/events.svelte.js";
import { acceptedSession, proposedSession } from "../adventure-session";
import { AdventureTurnRejectedError } from "../adventure-turn-retry";
import {
  completeProposal,
  createAdventureRuntime,
  now,
  packageCacheFor,
  packageRefFor,
  referencePackage,
  startInput,
} from "./adventure-fixtures";

describe("AdventureState", () => {
  it("projects only player-visible data from the shared reactive session", () => {
    const { state, runtime } = createAdventureRuntime();
    const session = state.session!;
    state.session = proposedSession(
      session,
      { ...completeProposal, suggestedActions: ["Explore", "Ask", "Wait"] },
      runtime.newTurnMetadata("Look"),
      "rejected",
    );
    expect(state.transcript?.turns[0].narration).toBe(
      completeProposal.narration,
    );
    expect(state.suggestedActions).toEqual(["Explore", "Ask", "Wait"]);
    expect(state.recap).not.toBeNull();
    expect(state.rollHistory).toEqual([]);
  });

  it("exposes empty projections without an active adventure", () => {
    const state = new AdventureState();
    expect(state.transcript).toBeNull();
    expect(state.recap).toBeNull();
    expect(state.suggestedActions).toEqual([]);
    expect(state.rollHistory).toEqual([]);
  });
});

describe("adventure dependency defaults", () => {
  it("preserves injected services and fills in omitted production utilities", () => {
    const generation = { generate: vi.fn() };
    const deps = resolveAdventureDependencies({ generation });
    expect(deps.generation).toBe(generation);
    expect(deps.idGenerator()).toEqual(expect.any(String));
    expect(Number.isNaN(Date.parse(deps.now()))).toBe(false);
    expect(deps.dice.evaluate("1d1").total).toBe(1);
  });

  it("does not replace a failing injected utility with a default", () => {
    const deps = resolveAdventureDependencies({
      idGenerator: () => {
        throw new Error("id-failed");
      },
    });
    expect(() => deps.idGenerator()).toThrow("id-failed");
  });

  it("resolves artwork catalogue synchronously when peeked or disabled, and bounds cold waits", async () => {
    const asset = { id: "forest-1" } as any;
    const peekedGet = vi.fn();
    const peeked = createDefaultArtworkCatalogueResolver({
      catalogue: { peek: () => [asset], get: peekedGet },
      isFlagEnabled: () => true,
      isArtworkEnabled: () => true,
    });
    expect(peeked()).toEqual([asset]);
    expect(peekedGet).not.toHaveBeenCalled();

    const cachedFlagOffGet = vi.fn();
    const cachedFlagOff = createDefaultArtworkCatalogueResolver({
      catalogue: { peek: () => [asset], get: cachedFlagOffGet },
      isFlagEnabled: () => false,
      isArtworkEnabled: () => true,
    });
    expect(cachedFlagOff()).toEqual([]);
    expect(cachedFlagOffGet).not.toHaveBeenCalled();

    const cachedPrefOffGet = vi.fn();
    const cachedPrefOff = createDefaultArtworkCatalogueResolver({
      catalogue: { peek: () => [asset], get: cachedPrefOffGet },
      isFlagEnabled: () => true,
      isArtworkEnabled: () => false,
    });
    expect(cachedPrefOff()).toEqual([]);
    expect(cachedPrefOffGet).not.toHaveBeenCalled();

    const disabledGet = vi.fn();
    const disabled = createDefaultArtworkCatalogueResolver({
      catalogue: { peek: () => null, get: disabledGet },
      isFlagEnabled: () => false,
      isArtworkEnabled: () => true,
    });
    expect(disabled()).toEqual([]);
    expect(disabledGet).not.toHaveBeenCalled();

    const prefOffGet = vi.fn();
    const prefOff = createDefaultArtworkCatalogueResolver({
      catalogue: { peek: () => null, get: prefOffGet },
      isFlagEnabled: () => true,
      isArtworkEnabled: () => false,
    });
    expect(prefOff()).toEqual([]);
    expect(prefOffGet).not.toHaveBeenCalled();

    const warming = createDefaultArtworkCatalogueResolver({
      catalogue: {
        peek: () => null,
        get: () =>
          new Promise((resolve) => setTimeout(() => resolve([asset]), 10)),
      },
      isFlagEnabled: () => true,
      isArtworkEnabled: () => true,
      waitMs: DEFAULT_CATALOGUE_COMMIT_WAIT_MS,
    });
    await expect(warming()).resolves.toEqual([asset]);

    vi.useFakeTimers();
    try {
      const slow = createDefaultArtworkCatalogueResolver({
        catalogue: {
          peek: () => null,
          get: () => new Promise(() => {}),
        },
        isFlagEnabled: () => true,
        isArtworkEnabled: () => true,
        waitMs: 250,
      });
      const pending = slow();
      await vi.advanceTimersByTimeAsync(250);
      await expect(pending).resolves.toEqual([]);
    } finally {
      vi.useRealTimers();
    }

    const failing = createDefaultArtworkCatalogueResolver({
      catalogue: {
        peek: () => null,
        get: async () => {
          throw new Error("network down");
        },
      },
      isFlagEnabled: () => true,
      isArtworkEnabled: () => true,
    });
    await expect(failing()).resolves.toEqual([]);
  });
});

describe("AdventureRuntime", () => {
  it("saves an artwork assignment with a committed location transition", async () => {
    const { runtime, state, deps } = createAdventureRuntime();
    const asset = {
      id: "forest-1",
      version: 1,
      type: "location",
      genres: ["neutral", "fantasy"],
      primaryCues: ["forest"],
      settingCues: [],
      moodCues: [],
      timeCues: [],
      excludes: [],
      review: { status: "approved" },
    } as never;
    deps.artworkCatalogue = () => [asset];
    const original = state.session!;
    const next = {
      ...original,
      revision: original.revision + 1,
      currentPlaceId: "place-1",
      places: [{ id: "place-1", name: "Forest" }],
      turns: [{ id: "turn-1" }],
    } as typeof original;
    const save = vi.spyOn(deps.repository, "save");
    const flagSpy = vi
      .spyOn(featureFlags, "isEnabled")
      .mockImplementation((flag) => flag === "adventureArtwork");
    let saved: typeof original;
    try {
      saved = await runtime.saveTurn(original, next);
    } finally {
      flagSpy.mockRestore();
    }
    expect(saved.artwork).toMatchObject({
      associations: [
        {
          subject: { id: "place-1" },
          association: {
            automatic: { assetId: "forest-1", assignedOnTurnId: "turn-1" },
          },
        },
      ],
    });
    expect(save).toHaveBeenCalledWith(original.revision, saved);
    expect(next.artwork).toBeUndefined();
  });

  it("continues saving narration if catalogue access fails", async () => {
    const { runtime, state, deps } = createAdventureRuntime();
    deps.artworkCatalogue = () => {
      throw new Error("catalogue unavailable");
    };
    const previous = state.session!;
    const next = { ...previous, revision: previous.revision + 1 };
    await expect(runtime.saveTurn(previous, next)).resolves.toBe(next);

    deps.artworkCatalogue = async () => {
      throw new Error("async catalogue failure");
    };
    await expect(runtime.saveTurn(previous, next)).resolves.toBe(next);
  });

  it("awaits async artworkCatalogue during saveTurn and warms non-blockingly on start() and open()", async () => {
    const asset = {
      id: "forest-1",
      version: 1,
      type: "location",
      genres: ["neutral", "fantasy"],
      primaryCues: ["forest"],
      settingCues: [],
      moodCues: [],
      timeCues: [],
      excludes: [],
      review: { status: "approved" },
    } as never;
    const { runtime, state } = createAdventureRuntime({
      artworkCatalogue: async () => [asset],
    });
    const original = state.session!;
    const next = {
      ...original,
      revision: original.revision + 1,
      currentPlaceId: "place-1",
      places: [{ id: "place-1", name: "Forest" }],
      turns: [{ id: "turn-1" }],
    } as typeof original;
    const flagSpy = vi
      .spyOn(featureFlags, "isEnabled")
      .mockImplementation((flag) => flag === "adventureArtwork");
    let saved: typeof original;
    try {
      saved = await runtime.saveTurn(original, next);
    } finally {
      flagSpy.mockRestore();
    }
    expect(saved.artwork?.associations[0]?.association.automatic?.assetId).toBe(
      "forest-1",
    );

    const warmOnStart = vi.fn();
    const startHarness = createAdventureRuntime({
      warmArtworkCatalogue: warmOnStart,
    });
    await new AdventureOpening(startHarness.runtime).start(startInput);
    expect(warmOnStart).toHaveBeenCalledOnce();

    const warmOnOpen = vi.fn();
    const openHarness = createAdventureRuntime({
      warmArtworkCatalogue: warmOnOpen,
    });
    const session = openHarness.state.session!;
    vi.spyOn(openHarness.deps.repository, "load").mockResolvedValue({
      condition: "normal",
      session,
    });
    await new AdventureLifecycle(openHarness.runtime).open(
      session.vaultId,
      session.id,
    );
    expect(warmOnOpen).toHaveBeenCalledOnce();
  });

  it("saves against the prior revision after verifying control", async () => {
    const { runtime, state, deps } = createAdventureRuntime();
    const verify = vi.spyOn(deps.authority, "verify");
    const save = vi.spyOn(deps.repository, "save");
    const confirm = vi
      .spyOn(deps, "confirmGenerationInteraction")
      .mockResolvedValue();
    const original = state.session!;
    const next = { ...original, revision: 1 };
    expect(await runtime.saveTurn(original, next)).toBe(next);
    expect(verify).toHaveBeenCalledWith(state.lease);
    expect(save).toHaveBeenCalledWith(0, next);
    expect(confirm).toHaveBeenCalledWith(original.id, 1);
    expect(state.session).toBe(original);
    expect(runtime.rollMetadata("existing-input")).toMatchObject({
      inputId: "existing-input",
      now,
    });
  });

  it("prevents a save after control is lost and propagates storage failures", async () => {
    const { runtime, state, deps } = createAdventureRuntime();
    const save = vi.spyOn(deps.repository, "save");
    state.lease = null;
    await expect(
      runtime.saveTurn(state.session!, state.session!),
    ).rejects.toThrow("control-lost");
    expect(save).not.toHaveBeenCalled();
    const {
      runtime: owner,
      state: owned,
      deps: ownerDeps,
    } = createAdventureRuntime();
    vi.spyOn(ownerDeps.repository, "save").mockResolvedValue({
      ok: false,
      error: new Error("disk-full"),
    } as any);
    await expect(
      owner.saveTurn(owned.session!, owned.session!),
    ).rejects.toThrow("disk-full");
  });

  it("does not advance remote memory on a failed save, and clears it on rejected generation", async () => {
    const { runtime, state, deps } = createAdventureRuntime();
    const confirm = vi
      .spyOn(deps, "confirmGenerationInteraction")
      .mockResolvedValue();
    const clear = vi
      .spyOn(deps, "clearGenerationInteraction")
      .mockResolvedValue();
    vi.spyOn(deps.repository, "save").mockResolvedValue({
      ok: false,
      error: new Error("storage-failed"),
    } as any);
    await expect(
      runtime.saveTurn(state.session!, state.session!),
    ).rejects.toThrow("storage-failed");
    expect(confirm).not.toHaveBeenCalled();
    await runtime.runTurnGeneration(async () => {
      throw new Error("turn-rejected");
    }, "ready");
    expect(clear).toHaveBeenCalledWith(state.session!.id);
    expect(state.errorMessage).toBe("turn-rejected");
  });

  it("keeps an already saved turn when remote confirmation fails", async () => {
    const { runtime, state, deps } = createAdventureRuntime();
    vi.spyOn(deps, "confirmGenerationInteraction").mockRejectedValue(
      new Error("worker-disconnected"),
    );
    const clear = vi
      .spyOn(deps, "clearGenerationInteraction")
      .mockResolvedValue();
    const previous = state.session!;
    const next = { ...previous, revision: 1 };
    await expect(runtime.saveTurn(previous, next)).resolves.toBe(next);
    expect(clear).toHaveBeenCalledWith(previous.id);
  });

  it("ignores stale narration and does not clear a newer generation controller", () => {
    const { runtime, state } = createAdventureRuntime();
    const first = runtime.startTurnGeneration();
    const preview = runtime.narrationPreview(state.session!.id, first);
    preview("First preview");
    expect(state.streamedNarration).toBe("First preview");
    const second = runtime.startTurnGeneration();
    expect(first.aborted).toBe(true);
    preview("Late preview");
    runtime.endTurnGeneration(first);
    expect(state.streamedNarration).toBe("");
    expect(runtime.generationController?.signal).toBe(second);
    runtime.narrationPreview("another-session", second)("Wrong session");
    expect(state.streamedNarration).toBe("");
    runtime.endTurnGeneration(second);
    expect(runtime.generationController).toBeNull();
  });

  it("holds clean streamedNarration on authorised pending reveals, clears on abort/error, and hard-suppresses unauthorised leaks or missing meta", () => {
    const authorisedSecret = "The steward forged the charter.";
    const unrevealedSecret = "The basement holds the stolen crown.";
    const { runtime, state } = createAdventureRuntime();
    state.session = {
      ...state.session!,
      hiddenState: {
        secrets: [
          { id: "sec-1", text: authorisedSecret, status: "hidden" },
          { id: "sec-2", text: unrevealedSecret, status: "hidden" },
        ],
        gmThreads: [],
      },
    };

    // 1. Authorised pending reveal freezes streamedNarration at the last clean prefix.
    const signal = runtime.startTurnGeneration();
    const preview = runtime.narrationPreview(state.session.id, signal);
    preview("Rain drums on the slate roof.");
    expect(state.streamedNarration).toBe("Rain drums on the slate roof.");

    preview(`Rain drums on the slate roof. ${authorisedSecret}`, {
      revealSecretIds: ["sec-1"],
    });
    expect(state.streamedNarration).toBe("Rain drums on the slate roof.");

    preview(
      `Rain drums on the slate roof. ${authorisedSecret} Silence follows.`,
      { revealSecretIds: ["sec-1"] },
    );
    expect(state.streamedNarration).toBe("Rain drums on the slate roof.");

    // Abort / endTurnGeneration clears held prefix without ever displaying the secret.
    runtime.generationController?.abort();
    runtime.endTurnGeneration(signal);
    expect(state.streamedNarration).toBe("");

    // Error path after holding clean prefix also clears streamedNarration.
    const errorSignal = runtime.startTurnGeneration();
    const errorPreview = runtime.narrationPreview(
      state.session.id,
      errorSignal,
    );
    errorPreview("Wind rattles the shutters.");
    errorPreview(`Wind rattles the shutters. ${authorisedSecret}`, {
      revealSecretIds: ["sec-1"],
    });
    expect(state.streamedNarration).toBe("Wind rattles the shutters.");
    runtime.recordTurnGenerationError(new Error("boom"), errorSignal, "ready");
    expect(state.streamedNarration).toBe("");
    runtime.endTurnGeneration(errorSignal);

    // 2. Missing meta hard-suppresses to "" and blocks further chunks for the turn.
    const missingMetaSignal = runtime.startTurnGeneration();
    const missingMetaPreview = runtime.narrationPreview(
      state.session.id,
      missingMetaSignal,
    );
    missingMetaPreview("Clean opening.");
    expect(state.streamedNarration).toBe("Clean opening.");
    missingMetaPreview(`Clean opening. ${authorisedSecret}`);
    expect(state.streamedNarration).toBe("");
    missingMetaPreview("Another clean sentence.");
    expect(state.streamedNarration).toBe("");
    runtime.endTurnGeneration(missingMetaSignal);

    // 3. Secondary unrevealed leak alongside an authorised reveal hard-suppresses to "".
    const secondaryLeakSignal = runtime.startTurnGeneration();
    const secondaryLeakPreview = runtime.narrationPreview(
      state.session.id,
      secondaryLeakSignal,
    );
    secondaryLeakPreview("Clean opening.");
    secondaryLeakPreview(
      `Clean opening. ${authorisedSecret} ${unrevealedSecret}`,
      { revealSecretIds: ["sec-1"] },
    );
    expect(state.streamedNarration).toBe("");
    secondaryLeakPreview("Follow-up clean text.");
    expect(state.streamedNarration).toBe("");
    runtime.endTurnGeneration(secondaryLeakSignal);
  });

  it("retains retry phases on cancellation and distinguishes offline actions", () => {
    const { runtime, state } = createAdventureRuntime();
    const signal = runtime.startTurnGeneration();
    runtime.recordTurnGenerationError(new Error("offline"), signal, "ready");
    expect(state.phase).toBe("offline");
    runtime.recordTurnGenerationError(
      new DOMException("Cancelled", "AbortError"),
      signal,
      "ready-to-resolve",
    );
    expect(state.phase).toBe("ready-to-resolve");
    runtime.generationController!.abort();
    state.errorMessage = "new error";
    runtime.recordTurnGenerationError(new Error("old error"), signal, "ready");
    expect(state.errorMessage).toBe("new error");
  });

  it("retains the latest refusal when a retry fails offline", () => {
    const { runtime, state } = createAdventureRuntime();
    const firstSignal = runtime.startTurnGeneration();
    runtime.recordTurnGenerationError(
      new AdventureTurnRejectedError("engine-refused"),
      firstSignal,
      "ready",
    );
    const refusal = state.lastTurnRejection;

    const retrySignal = runtime.startTurnGeneration();
    runtime.recordTurnGenerationError(
      new Error("offline"),
      retrySignal,
      "ready",
    );

    expect(state.lastTurnRejection).toBe(refusal);
    expect(state.lastTurnRejection?.reason).toBe("engine-refused");
    expect(state.phase).toBe("offline");
  });

  it("reconciles background artwork/tool/scenario saves and classifies state-correction or external revision mismatches (#5178)", async () => {
    const { runtime, state, deps } = createAdventureRuntime();
    const confirmSpy = vi
      .spyOn(deps, "confirmGenerationInteraction")
      .mockResolvedValue();
    vi.spyOn(deps.repository, "save").mockImplementation(
      async (expectedRevision, next) => ({
        ok: true,
        session: {
          ...next,
          revision: (expectedRevision ?? next.revision) + 1,
        },
      }),
    );

    const { AdventureTools } = await import("../adventure-tools");
    const tools = new AdventureTools(runtime);

    // 1. Dice preset & resource counter saves reconcile confirmGenerationInteraction
    await tools.addDicePreset("Attack", "1d20+4");
    expect(confirmSpy).toHaveBeenCalledWith(state.session!.id, 1);
    await tools.addResourceCounter("Torches", 3);
    expect(confirmSpy).toHaveBeenCalledWith(state.session!.id, 2);

    // 2. Scenario focus mutation reconciles confirmGenerationInteraction
    await runtime.scenarios.focus(null);
    // (no-op when already null, so add/focus if scenario exists)

    // 3. Explicit state correction does NOT reconcile and stamps revisionMismatchCause: "state-correction"
    confirmSpy.mockClear();
    await tools.submitCorrection({
      objectives: { add: [], update: [], removeIds: [] },
      activeCharacters: { add: [], update: [], removeIds: [] },
      knownFacts: {
        add: [
          { id: "fact-corr-1", text: "Corrected fact", source: "provisional" },
        ],
        update: [],
        removeIds: [],
      },
      relationships: { add: [], update: [], removeIds: [] },
    });
    expect(confirmSpy).not.toHaveBeenCalled();
    const metaAfterCorrection = runtime.newTurnMetadata("Next action", {
      transport: "interaction",
      threadMode: "reset",
      resetReason: "revision-mismatch",
    });
    expect(metaAfterCorrection.generation?.revisionMismatchCause).toBe(
      "state-correction",
    );

    // 4. External/concurrent revision jump beyond last tracked save classifies as "external-or-concurrent"
    state.session = {
      ...state.session!,
      revision: state.session!.revision + 5,
    };
    const metaAfterExternal = runtime.newTurnMetadata("Another action", {
      transport: "interaction",
      threadMode: "reset",
      resetReason: "revision-mismatch",
    });
    expect(metaAfterExternal.generation?.revisionMismatchCause).toBe(
      "external-or-concurrent",
    );
  });

  it("aborts active generation synchronously on vault switch and rejects stale vault checks", async () => {
    let triggerVaultSwitch!: (vaultId: string) => void;
    let vaultCurrent = true;
    const createVaultToolExecutor = vi.fn(() => async () => ({
      ok: true,
      name: "search_vault",
      entityIds: [],
      response: { results: [] },
    }));
    const { runtime, state, deps } = createAdventureRuntime({
      createVaultToolExecutor,
      subscribeVaultSwitch: (listener) => {
        triggerVaultSwitch = listener;
        return () => {};
      },
      isVaultCurrent: () => vaultCurrent,
      generation: {
        async generate(request) {
          expect(request.executeVaultTool).toBeDefined();
          return completeProposal;
        },
      },
    });

    await deps.generation.generate({
      session: state.session!,
      phase: "action",
      playerAction: "Look around.",
      anchors: [],
      relevant: [],
    });
    expect(createVaultToolExecutor).toHaveBeenCalledWith(
      state.session!.vaultId,
      state.session!,
    );

    const signal = runtime.startTurnGeneration();
    state.consultingVault = true;
    state.streamedNarration = "Partial";
    triggerVaultSwitch("vault-other");
    expect(signal.aborted).toBe(true);
    expect(state.consultingVault).toBe(false);
    expect(state.streamedNarration).toBe("");

    vaultCurrent = false;
    await expect(
      deps.generation.generate({
        session: state.session!,
        phase: "action",
        playerAction: "Look around.",
        anchors: [],
        relevant: [],
      }),
    ).rejects.toThrow("stale-adventure-context");
    await expect(
      runtime.saveTurn(state.session!, {
        ...state.session!,
        revision: state.session!.revision + 1,
      }),
    ).rejects.toThrow("stale-adventure-context");
  });

  it("keeps default vault-switch subscription across bus reset, prevents stale saves, and unsubscribes on destroy", async () => {
    let vaultCurrent = true;
    const { subscribeVaultSwitch: _omit, ...baseDeps } =
      createAdventureRuntime().deps;
    const manager = new AdventureManager({
      ...baseDeps,
      isVaultCurrent: () => vaultCurrent,
    });
    const session = createAdventureRuntime().state.session!;
    manager.session = session;
    manager.lease = {
      vaultId: session.vaultId,
      sessionId: session.id,
      ownerId: "owner",
      fencingToken: 1,
      expiresAt: Date.now() + 10_000,
    };

    const spy = vi.spyOn(baseDeps.repository, "save");
    // Vault switches mid-flight right after generation finishes and before saveTurn writes.
    const delayedSaveManager = new AdventureManager({
      ...baseDeps,
      isVaultCurrent: () => vaultCurrent,
      generation: {
        async generate() {
          vaultCurrent = false;
          return completeProposal;
        },
      },
    });
    delayedSaveManager.session = session;
    delayedSaveManager.phase = "ready";
    delayedSaveManager.lease = manager.lease;
    await delayedSaveManager.submitAction("Check vault mismatch");
    expect(spy).not.toHaveBeenCalled();
    expect(delayedSaveManager.phase).toBe("error");
    await delayedSaveManager.destroy();

    // Named subscription survives vaultEventBus.reset() and aborts active turns.
    vaultCurrent = true;
    vaultEventBus.reset();
    let resolveEntered!: () => void;
    const generationEntered = new Promise<void>((resolve) => {
      resolveEntered = resolve;
    });
    let releaseTurn!: () => void;
    const turnStopped = new Promise<void>((resolve) => {
      releaseTurn = resolve;
    });
    const activeTurn = new AdventureManager({
      ...baseDeps,
      isVaultCurrent: () => vaultCurrent,
      generation: {
        generate: (_req, opts) =>
          new Promise((_resolve, reject) => {
            resolveEntered();
            opts?.signal?.addEventListener("abort", () => {
              releaseTurn();
              reject(opts.signal!.reason);
            });
          }),
      },
    });
    activeTurn.session = session;
    activeTurn.phase = "ready";
    activeTurn.lease = manager.lease;
    const pending = activeTurn.submitAction("Look around");
    await generationEntered;
    vaultCurrent = false;
    vaultEventBus.emit({ type: "VAULT_OPENING", vaultId: "vault-2" });
    expect(activeTurn.phase).toBe("ready");
    expect(activeTurn.readOnly).toBe(true);
    expect(activeTurn.lease).toBeNull();
    expect(activeTurn.errorMessage).toBe(
      "Turn cancelled because the active vault changed.",
    );
    expect(await activeTurn.tryTakeControl()).toBe(false);
    await turnStopped;
    await pending;
    expect(activeTurn.phase).toBe("ready");
    expect(activeTurn.readOnly).toBe(true);

    const beforeDestroyCount = (
      vaultEventBus as unknown as { namedListeners: Map<string, unknown> }
    ).namedListeners.size;
    await activeTurn.destroy();
    await manager.destroy();
    const afterDestroyCount = (
      vaultEventBus as unknown as { namedListeners: Map<string, unknown> }
    ).namedListeners.size;
    expect(afterDestroyCount).toBe(beforeDestroyCount - 2);
  });

  it("prevents a late-settling aborted generation from overwriting a new vault session or phase", async () => {
    let vaultCurrent = true;
    let triggerVaultSwitch!: (vaultId: string) => void;
    let resolveLateGeneration!: (value: typeof completeProposal) => void;
    let enteredResolve!: () => void;
    const entered = new Promise<void>((resolve) => {
      enteredResolve = resolve;
    });
    const { state, runtime, deps } = createAdventureRuntime({
      subscribeVaultSwitch: (listener) => {
        triggerVaultSwitch = listener;
        return () => {};
      },
      isVaultCurrent: (vaultId) =>
        vaultId === (vaultCurrent ? "vault-1" : "vault-2"),
      generation: {
        generate: () =>
          new Promise((resolve) => {
            enteredResolve();
            resolveLateGeneration = resolve;
          }),
      },
    });
    const { AdventureActions } = await import("../adventure-actions");
    const actions = new AdventureActions(runtime);
    const oldSession = state.session!;
    state.phase = "ready";

    const pending = actions.submitAction("Open the iron gate");
    await entered;

    vaultCurrent = false;
    triggerVaultSwitch("vault-2");
    expect(state.phase).toBe("ready");
    expect(state.readOnly).toBe(true);

    // Replace with a brand-new session in vault-2 while the old request resolves late.
    const nextSession = {
      ...oldSession,
      id: "adv-vault-2",
      vaultId: "vault-2",
      revision: 3,
    };
    state.session = nextSession;
    state.readOnly = false;
    state.errorMessage = null;
    state.phase = "awaiting-roll";
    const saveSpy = vi.spyOn(deps.repository, "save");

    resolveLateGeneration(completeProposal);
    await pending;

    expect(saveSpy).not.toHaveBeenCalled();
    expect(state.session).toBe(nextSession);
    expect(state.phase).toBe("awaiting-roll");
    expect(state.errorMessage).toBeNull();
    expect(state.draft).toBe("Open the iron gate");
  });

  it("forwards the turn session to createVaultToolExecutor", async () => {
    const createVaultToolExecutor = vi.fn(() => vi.fn());
    const { state, runtime } = createAdventureRuntime({
      createVaultToolExecutor,
    });
    const session = {
      ...state.session!,
      worldEntry: {
        at: { year: 618 },
        location: { kind: "provisional", name: "Harbour" },
      },
      worldTime: { elapsedMinutes: 30 },
    } as any;

    await runtime.deps.generation.generate({
      session,
      phase: "action",
      playerAction: "Look around",
      anchors: [],
      relevant: [],
    });

    expect(createVaultToolExecutor).toHaveBeenCalledWith(
      session.vaultId,
      session,
    );
  });

  it("omits executeVaultTool and default onToolStatus when createVaultToolExecutor returns undefined, while preserving explicit request overrides", async () => {
    const receivedRequests: Array<Record<string, unknown>> = [];
    const { state, runtime } = createAdventureRuntime({
      createVaultToolExecutor: () => undefined,
      generation: {
        async generate(request) {
          receivedRequests.push(request as unknown as Record<string, unknown>);
          return completeProposal;
        },
      },
    });

    await runtime.deps.generation.generate({
      session: state.session!,
      phase: "action",
      playerAction: "Look around",
      anchors: [],
      relevant: [],
    });

    expect(receivedRequests).toHaveLength(1);
    expect(receivedRequests[0]).not.toHaveProperty("executeVaultTool");
    expect(receivedRequests[0]).not.toHaveProperty("onToolStatus");

    const explicitExecutor = vi.fn();
    const explicitToolStatus = vi.fn();
    await runtime.deps.generation.generate({
      session: state.session!,
      phase: "action",
      playerAction: "Search override",
      anchors: [],
      relevant: [],
      executeVaultTool: explicitExecutor,
      onToolStatus: explicitToolStatus,
    });

    expect(receivedRequests).toHaveLength(2);
    expect(receivedRequests[1]?.executeVaultTool).toBe(explicitExecutor);
    expect(receivedRequests[1]?.onToolStatus).toBe(explicitToolStatus);
  });

  it("caches packageMetadata object and packageRecordIds array references for the same immutable package", async () => {
    const pkg = structuredClone(referencePackage);
    const cache = packageCacheFor(pkg);
    const { state, runtime } = createAdventureRuntime({ packages: cache });
    state.session = {
      ...state.session!,
      sourcePackage: packageRefFor(pkg),
      packageProgress: { sceneId: "ros-scene-1-landing" },
    };
    await cache.load(state.session);

    const first = runtime.packageMetadata();
    const second = runtime.packageMetadata();
    expect(second).toBe(first);
    expect(second.packageRecordIds).toBe(first.packageRecordIds);
    expect(second.packageGmOnlyText).toBe(first.packageGmOnlyText);

    // Advancing scene progress preserves the cached packageRecordIds reference.
    state.session = {
      ...state.session,
      packageProgress: { sceneId: "ros-scene-2-yard" },
    };
    const afterScene = runtime.packageMetadata();
    expect(afterScene.packageRecordIds).toBe(first.packageRecordIds);

    // Switching to another cached package instance invalidates and rebuilds metadata.
    const updatedPkg = {
      ...structuredClone(pkg),
      actors: [
        ...pkg.actors,
        {
          id: "actor-new-hidden",
          name: "New Spy",
          summary: "Hidden agent.",
          visibility: "gm-only" as const,
          epistemicStatus: "explicit" as const,
        },
      ],
    };
    const nextCache = packageCacheFor(updatedPkg);
    const nextRef = {
      ...packageRefFor(updatedPkg),
      hash: "c".repeat(64),
    };
    (runtime.deps as { packages: typeof cache }).packages = nextCache;
    state.session = { ...state.session, sourcePackage: nextRef };
    await nextCache.load(state.session);
    const afterSwap = runtime.packageMetadata();
    expect(afterSwap).not.toBe(first);
    expect(afterSwap.packageRecordIds).not.toBe(first.packageRecordIds);
    expect(afterSwap.packageRecordIds).toContain("actor-new-hidden");
  });
});

describe("adventure reducer acceptance", () => {
  it("accepts successful reducers and reports their rejection or fallback", () => {
    const { state } = createAdventureRuntime();
    expect(
      acceptedSession({ ok: true, value: state.session! }, "fallback"),
    ).toBe(state.session);
    expect(() =>
      acceptedSession(
        { ok: false, errors: [{ message: "invalid" }] },
        "fallback",
      ),
    ).toThrow("invalid");
    expect(() => acceptedSession({ ok: false }, "fallback")).toThrow(
      "fallback",
    );
  });
});
