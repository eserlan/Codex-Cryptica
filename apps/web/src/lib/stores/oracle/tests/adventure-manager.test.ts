import { describe, expect, it, vi } from "vitest";
import { AdventureManager } from "../adventure-manager.svelte";
import type { AdventureSession } from "@codex/adventure-engine";

import {
  completeProposal,
  rollProposal,
  dependencies,
  packageRef,
  referencePackage,
  referencePackageCache,
  startInput,
} from "./adventure-fixtures";

const multiStartPackage = {
  ...referencePackage,
  scenes: [
    ...referencePackage.scenes,
    {
      id: "alt-start",
      title: "Alt",
      summary: "Elsewhere",
      visibility: "player-visible" as const,
      optional: true,
    },
  ],
};

async function startedProgress(startSceneId?: string) {
  const deps: any = dependencies();
  const savePinned = vi.fn(deps.repository.savePinned);
  deps.repository.savePinned = savePinned;
  deps.packages = referencePackageCache(async () => ({
    hash: packageRef.hash,
    path: "",
    package: multiStartPackage,
    originFormat: "adventure-json/v1",
  }));
  await new AdventureManager(deps).start({
    ...startInput,
    sourcePackage: packageRef,
    ...(startSceneId ? { startSceneId } : {}),
  });
  return savePinned.mock.calls[0]?.[0] as AdventureSession;
}

describe("AdventureManager", () => {
  it("uses the coordinated save path when starting from an imported package", async () => {
    const deps: any = dependencies();
    const savePinned = vi.fn(deps.repository.savePinned);
    deps.repository.savePinned = savePinned;
    deps.packages = referencePackageCache();
    const manager = new AdventureManager(deps);

    await manager.start({
      vaultId: "vault-1",
      title: "Imported Module",
      premise: "Follow the lantern.",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
      sourcePackage: packageRef,
    });

    expect(savePinned).toHaveBeenCalledOnce();
    const pinnedSession = savePinned.mock.calls[0]?.[0] as AdventureSession;
    expect(pinnedSession.sourcePackage?.hash).toBe(packageRef.hash);
    expect(pinnedSession.packageProgress).toEqual({
      sceneId: "ros-scene-1-landing",
    });
  });

  it("starts at a chosen start candidate", async () => {
    const saved = await startedProgress("alt-start");
    expect(saved.packageProgress).toEqual({ sceneId: "alt-start" });
    expect("startSceneId" in saved).toBe(false);
  });

  it.each(["nope", "ros-scene-2-yard"])(
    "falls back to the entry scene for %s",
    async (id) => {
      const saved = await startedProgress(id);
      expect(saved.packageProgress).toEqual({ sceneId: "ros-scene-1-landing" });
      expect("startSceneId" in saved).toBe(false);
    },
  );

  it("does not save anything when the pinned package cannot be loaded", async () => {
    const deps: any = dependencies();
    const savePinned = vi.fn(deps.repository.savePinned);
    deps.repository.savePinned = savePinned;
    deps.packages = referencePackageCache(async () => null as any);
    const manager = new AdventureManager(deps);

    await expect(
      manager.start({ ...startInput, sourcePackage: packageRef }),
    ).rejects.toThrow("adventure-package-unavailable");
    expect(savePinned).not.toHaveBeenCalled();
    expect(manager.errorCause).toBe("package-unavailable");
  });

  it("does not save anything when the pinned package has no scenes", async () => {
    const deps: any = dependencies();
    const savePinned = vi.fn(deps.repository.savePinned);
    deps.repository.savePinned = savePinned;
    deps.packages = referencePackageCache(async () => ({
      status: "approved",
      hash: packageRef.hash,
      package: { ...referencePackage, scenes: [] },
    }));
    const manager = new AdventureManager(deps);

    await expect(
      manager.start({ ...startInput, sourcePackage: packageRef }),
    ).rejects.toThrow("adventure-package-has-no-scenes");
    expect(savePinned).not.toHaveBeenCalled();
  });

  it("gives a session without a package no packageProgress", async () => {
    const deps: any = dependencies();
    const save = vi.fn(deps.repository.save);
    deps.repository.save = save;
    const manager = new AdventureManager(deps);

    await manager.start(startInput);

    expect(save.mock.calls[0]?.[1]).not.toHaveProperty("packageProgress");
  });

  it("saves local artwork changes through adventure ownership and rejects stale revisions", async () => {
    const deps: any = dependencies();
    const manager = new AdventureManager(deps);
    manager.session = {
      id: "s1",
      vaultId: "vault-1",
      revision: 3,
      places: [{ id: "p1", name: "Forest" }],
    } as unknown as AdventureSession;
    manager.phase = "ready";
    manager.lease = {
      vaultId: "vault-1",
      sessionId: "s1",
      ownerId: "owner",
      fencingToken: 1,
      expiresAt: Date.now() + 10000,
    };
    const context = {
      vaultId: "vault-1",
      sessionId: "s1",
      expectedRevision: 3,
    };
    expect(
      (
        await manager.mutateLocalArtwork(
          { kind: "place", id: "p1" },
          { kind: "dismiss" },
          context,
        )
      ).ok,
    ).toBe(true);
    expect(manager.session?.revision).toBe(4);
    expect(
      await manager.mutateLocalArtwork(
        { kind: "place", id: "p1" },
        { kind: "restore" },
        context,
      ),
    ).toEqual({ ok: false, reason: "stale-adventure" });
  });
  it("uses the paired output of the normal Rumour Generator", async () => {
    const { generateRumourLocal } = await import("generator-engine");
    const deps: any = dependencies();
    const batch = generateRumourLocal({ locationContext: "Northbrook" });
    const manager = new AdventureManager(deps);
    const generateRumours = vi.fn(async () => batch);
    manager.setWorldEntryRumourGenerator(generateRumours);
    await manager.start({
      vaultId: "vault-1",
      title: "Northbrook",
      premise: "Explore Northbrook",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
      worldEntry: {
        version: 1,
        location: { kind: "provisional", name: "Northbrook" },
        intent: "explore",
      },
    });
    expect(generateRumours).toHaveBeenCalledOnce();
    expect(manager.session?.scenarioCollection?.items).toHaveLength(3);
    expect(
      manager.session?.scenarioCollection?.items.every(
        (item) => item.knowledge === "unheard",
      ),
    ).toBe(true);
  });

  it("persists world-entry situations across actions", async () => {
    const deps: any = dependencies();
    const generate = vi.fn(async (_request: any) => completeProposal);
    deps.generation = { generate };
    const manager = new AdventureManager(deps);
    await manager.start({
      vaultId: "vault-1",
      title: "Lira in Northbrook",
      premise: "Enter Northbrook",
      playerCharacter: {
        kind: "provisional",
        name: "Lira",
        description: "Traveller",
      },
      worldEntry: {
        version: 1,
        location: { kind: "provisional", name: "Northbrook" },
        intent: "explore",
      },
    });
    const opening = generate.mock.calls[0]?.[0] as any;
    expect(opening.session.scenarioCollection?.items).toHaveLength(3);
    expect(opening.session.hiddenState.secrets).toHaveLength(0);
    expect(manager.session?.scenarioCollection?.items).toHaveLength(3);
    expect(manager.session?.turns).toHaveLength(1);
    expect(manager.transcript?.turns[0]?.narration).not.toContain(
      "NOT YET HEARD",
    );

    await manager.submitAction("Ask the innkeeper what is happening nearby");
    const action = generate.mock.calls[1]?.[0] as any;
    expect(action.session.hiddenState).toEqual(manager.session?.hiddenState);
    expect(manager.session?.scenarioCollection?.items).toHaveLength(3);
  });

  it("cancels pending rumour preparation before starting turn generation", async () => {
    const deps: any = dependencies();
    const generate = vi.fn(async () => completeProposal);
    deps.generation = { generate };
    const manager = new AdventureManager(deps);
    await manager.start({
      vaultId: "vault-1",
      title: "Northbrook",
      premise: "Explore Northbrook",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });
    manager.session = {
      ...manager.session!,
      worldEntry: {
        version: 1,
        location: { kind: "provisional", name: "Northbrook" },
        intent: "explore",
      },
    };

    let observedSignal: AbortSignal | undefined;
    let signalPreparationStarted!: () => void;
    const preparationStarted = new Promise<void>((resolve) => {
      signalPreparationStarted = resolve;
    });
    manager.setWorldEntryRumourGenerator(
      (_session, signal) =>
        new Promise((_, reject) => {
          observedSignal = signal;
          signalPreparationStarted();
          signal?.addEventListener(
            "abort",
            () =>
              reject(
                signal.reason ?? new DOMException("Cancelled", "AbortError"),
              ),
            { once: true },
          );
        }),
    );

    const action = manager.submitAction("Ask what is happening nearby");
    await preparationStarted;
    manager.cancel();
    await action;

    expect(observedSignal?.aborted).toBe(true);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("preserves the opening and commits a grounded action through the repository", async () => {
    const manager = new AdventureManager(dependencies() as any);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });
    expect(manager.session?.turns).toHaveLength(1);
    await manager.submitAction("Walk toward the lantern");
    expect(manager.session?.turns).toHaveLength(2);
    expect(manager.session?.turns[1]?.playerAction).toBe(
      "Walk toward the lantern",
    );
  });

  it("retries a read-only lease without stealing control or losing the draft", async () => {
    const deps: any = dependencies();
    const manager = new AdventureManager(deps);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });

    manager.readOnly = true;
    manager.lease = null;
    manager.draft = "Ask about the shutter";
    const lease = {
      vaultId: "vault-1",
      sessionId: manager.session!.id,
      ownerId: "new-owner",
      fencingToken: 2,
      expiresAt: Date.now() + 10_000,
    };
    deps.authority.acquire = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, reason: "held" })
      .mockResolvedValueOnce({ ok: true, lease });

    // One click: the lapsed holder is waited out instead of failing first.
    vi.useFakeTimers();
    const retry = manager.tryTakeControl();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await retry).toBe(true);
    vi.useRealTimers();
    expect(manager.readOnly).toBe(false);
    expect(manager.lease).toMatchObject({ ownerId: "new-owner" });
    expect(manager.session?.turns).toHaveLength(1);
    expect(manager.draft).toBe("Ask about the shutter");
    expect(deps.authority.acquire).toHaveBeenCalledTimes(2);
  });

  it("keeps waiting for a live holder, then gives up once after the lease window", async () => {
    const deps: any = dependencies();
    const manager = new AdventureManager(deps);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });
    manager.readOnly = true;
    manager.lease = null;
    deps.authority.acquire = vi
      .fn()
      .mockResolvedValue({ ok: false, reason: "held" });
    vi.useFakeTimers();
    try {
      const retry = manager.tryTakeControl();
      await vi.advanceTimersByTimeAsync(12_000);
      expect(await retry).toBe(false);
      expect(manager.readOnly).toBe(true);
      const calls = deps.authority.acquire.mock.calls.length;
      expect(calls).toBeGreaterThan(5);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(deps.authority.acquire).toHaveBeenCalledTimes(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not wait when read-only for a reason a lease cannot fix", async () => {
    const deps: any = dependencies();
    const manager = new AdventureManager(deps);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });
    manager.readOnly = true;
    manager.lease = null;
    manager.session = { ...manager.session!, status: "archived" } as any;
    deps.authority.acquire = vi.fn();
    expect(await manager.tryTakeControl()).toBe(false);
    expect(deps.authority.acquire).not.toHaveBeenCalled();
  });

  it("reloads the session after acquiring a retry lease", async () => {
    const deps: any = dependencies();
    const manager = new AdventureManager(deps);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });

    manager.readOnly = true;
    manager.lease = null;
    let resolveAcquire!: (result: any) => void;
    let signalAcquireStarted!: () => void;
    const acquireStarted = new Promise<void>((resolve) => {
      signalAcquireStarted = resolve;
    });
    deps.authority.acquire = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveAcquire = resolve;
          signalAcquireStarted();
        }),
    );

    const retry = manager.tryTakeControl();
    await acquireStarted;
    const stale = manager.session!;
    const latest = { ...stale, revision: stale.revision + 1 };
    await deps.repository.save(stale.revision, latest);
    const lease = {
      vaultId: "vault-1",
      sessionId: stale.id,
      ownerId: "retry-owner",
      fencingToken: 2,
      expiresAt: Date.now() + 10_000,
    };
    resolveAcquire({ ok: true, lease });

    expect(await retry).toBe(true);
    expect(manager.session?.revision).toBe(latest.revision);
    expect(manager.readOnly).toBe(false);
    expect(manager.lease).toEqual(lease);
  });

  it("releases a retry lease when refreshing the session fails", async () => {
    const deps: any = dependencies();
    const manager = new AdventureManager(deps);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });

    manager.readOnly = true;
    manager.lease = null;
    const loadedSession = manager.session!;
    const lease = {
      vaultId: "vault-1",
      sessionId: loadedSession.id,
      ownerId: "retry-owner",
      fencingToken: 2,
      expiresAt: Date.now() + 10_000,
    };
    const load = deps.repository.load;
    deps.repository.load = vi
      .fn()
      .mockImplementationOnce(load)
      .mockResolvedValueOnce({
        condition: "unreadable",
        error: new Error("session-unreadable"),
      });
    deps.authority.release = vi.fn(async () => undefined);
    deps.authority.acquire = vi.fn().mockResolvedValue({ ok: true, lease });

    await expect(manager.tryTakeControl()).rejects.toThrow(
      "session-unreadable",
    );
    expect(deps.authority.release).toHaveBeenCalledWith(lease);
    expect(manager.session).toBe(loadedSession);
    expect(manager.readOnly).toBe(true);
  });

  it("releases a retry lease acquired after the adventure closes", async () => {
    const deps: any = dependencies();
    const manager = new AdventureManager(deps);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });

    manager.readOnly = true;
    manager.lease = null;
    const lease = {
      vaultId: "vault-1",
      sessionId: manager.session!.id,
      ownerId: "retry-owner",
      fencingToken: 2,
      expiresAt: Date.now() + 10_000,
    };
    let resolveAcquire!: (result: any) => void;
    let signalAcquireStarted!: () => void;
    const acquireStarted = new Promise<void>((resolve) => {
      signalAcquireStarted = resolve;
    });
    deps.authority.acquire = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveAcquire = resolve;
          signalAcquireStarted();
        }),
    );
    deps.authority.release = vi.fn(async () => undefined);

    const retry = manager.tryTakeControl();
    await acquireStarted;
    await manager.close();
    resolveAcquire({ ok: true, lease });

    expect(await retry).toBe(false);
    expect(manager.session).toBeNull();
    expect(manager.readOnly).toBe(false);
    expect(deps.authority.release).toHaveBeenCalledWith(lease);
  });

  it("plays a suggested action and clears the preserved draft after commit", async () => {
    const manager = new AdventureManager(dependencies() as any);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });

    await manager.submitSuggestedAction("Search the wreckage");

    expect(manager.session?.turns[1]?.playerAction).toBe("Search the wreckage");
    expect(manager.draft).toBe("");
    expect(manager.phase).toBe("ready");
  });

  it("keeps a failed suggested action in the composer for an editable retry", async () => {
    const deps: any = dependencies();
    deps.generation = {
      async generate(request: any) {
        if (request.phase === "opening") return completeProposal;
        throw new Error("provider-unavailable");
      },
    };
    const manager = new AdventureManager(deps);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });

    await manager.submitSuggestedAction("Search the wreckage");

    expect(manager.errorMessage).toBe("provider-unavailable");
    expect(manager.phase).toBe("error");
    expect(manager.draft).toBe("Search the wreckage");
    expect(manager.session?.turns).toHaveLength(1);
  });

  it("supplies ranked vault records with the opening request", async () => {
    const deps: any = dependencies();
    const relevant = [
      {
        recordId: "bridge-1",
        displayName: "Flooded Bridge",
        content: "The bridge is watched.",
        role: "turn-source",
      },
    ];
    deps.context.resolveOpeningRelevant = vi.fn(async () => relevant);
    const generate = vi.fn().mockResolvedValue(completeProposal);
    deps.generation = { generate };
    const manager = new AdventureManager(deps);

    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });

    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({ phase: "opening", relevant }),
    );
    expect(deps.context.resolveOpeningRelevant).toHaveBeenCalledOnce();
  });

  it("keeps a typed action local when offline", async () => {
    const manager = new AdventureManager(dependencies() as any);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { onLine: false },
    });
    await manager.submitAction("Wait for dawn");
    expect(manager.phase).toBe("offline");
    expect(manager.draft).toBe("Wait for dawn");
  });

  it("archives a failed opening so the adventure can be restarted", async () => {
    const deps: any = dependencies();
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { onLine: true },
    });
    let openingAttempts = 0;
    deps.generation = {
      async generate(request: any) {
        if (request.phase !== "opening") return completeProposal;
        openingAttempts += 1;
        if (openingAttempts === 1) throw new Error("provider-unavailable");
        return completeProposal;
      },
    };
    const manager = new AdventureManager(deps);

    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });

    expect(manager.session).toBeNull();
    expect(manager.phase).toBe("error");
    expect(manager.errorMessage).toBe("provider-unavailable");

    await expect(
      manager.start({
        vaultId: "Road-2",
        title: "Second road",
        premise: "Try again",
        playerCharacter: {
          kind: "provisional",
          name: "Mara",
          description: "Guide",
        },
      }),
    ).resolves.toBeDefined();
    expect(manager.session?.turns).toHaveLength(1);
  });

  it("starts a new adventure alongside one that is already active", async () => {
    const deps: any = dependencies();
    const existing = {
      id: "existing-session",
      vaultId: "vault-1",
      status: "active",
      turns: [],
      revision: 0,
    } as any;
    deps.repository.list = async () => ({
      effectiveActiveId: existing.id,
      entries: [],
    });
    deps.repository.load = async () => ({
      condition: "normal",
      session: existing,
    });
    const archive = vi.fn();
    deps.repository.archive = archive;

    const manager = new AdventureManager(deps);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });

    expect(archive).not.toHaveBeenCalled();
    expect(manager.session?.id).not.toBe("existing-session");
    expect(manager.session?.turns).toHaveLength(1);
  });

  it("resolves a recorded outcome immediately without a confirmation step", async () => {
    const deps: any = dependencies();
    const generate = vi.fn(async (request: any) => {
      if (request.phase === "opening") return completeProposal;
      if (request.phase === "action") return rollProposal;
      return completeProposal;
    });
    deps.generation = { generate };
    const manager = new AdventureManager(deps);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });

    const relevant = [
      {
        recordId: "bridge-npc",
        displayName: "Bridge Keeper",
        content: "The bridge is closed at dusk.",
        role: "turn-source",
      },
    ];
    deps.context.resolveActionRelevant = vi.fn(async () => relevant);
    await manager.submitAction("Cross the bridge");
    await manager.recordRollOutcome({ kind: "numeric", value: 16 });

    expect(deps.context.resolveActionRelevant).toHaveBeenLastCalledWith(
      expect.anything(),
      "Cross the bridge",
      expect.objectContaining({ purpose: "roll-resolution" }),
    );
    expect(deps.context.resolveActionRelevant).toHaveBeenCalledTimes(2);
    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({ phase: "roll-resolution", relevant }),
      expect.anything(),
    );
    expect(manager.session?.pendingRoll).toBeNull();
    expect(manager.session?.turns).toHaveLength(2);
    expect(manager.phase).toBe("ready");
  });

  it("records the dice actually rolled alongside a numeric outcome (#3443)", async () => {
    const deps: any = dependencies();
    const generate = vi.fn(async (request: any) => {
      if (request.phase === "opening") return completeProposal;
      if (request.phase === "action") return rollProposal;
      return completeProposal;
    });
    deps.generation = { generate };
    deps.dice = {
      evaluate: () => ({
        total: 14,
        formula: "1d20",
        timestamp: 0,
        parts: [{ type: "dice", sides: 20, rolls: [14], value: 14 }],
      }),
    };
    const manager = new AdventureManager(deps);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });

    await manager.submitAction("Cross the bridge");
    await manager.rollCodexDice();

    expect(manager.session?.turns[1]?.resolvedRoll?.outcome.parts).toEqual([
      { type: "dice", sides: 20, rolls: [14], value: 14 },
    ]);
  });

  it("keeps a recorded outcome available for retry when resolution fails", async () => {
    const deps: any = dependencies();
    deps.generation = {
      async generate(request: any) {
        if (request.phase === "opening") return completeProposal;
        if (request.phase === "action") return rollProposal;
        throw new Error("provider-unavailable");
      },
    };
    const manager = new AdventureManager(deps);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });

    await manager.submitAction("Cross the bridge");
    await manager.recordRollOutcome({ kind: "numeric", value: 3 });

    expect(manager.session?.pendingRoll?.suppliedOutcome?.value).toBe(3);
    expect(manager.phase).toBe("error");
    expect(manager.errorMessage).toBe("provider-unavailable");
  });

  it("restores an unresolved roll with its input controls available", async () => {
    const deps: any = dependencies();
    deps.generation = {
      async generate(request: any) {
        if (request.phase === "opening") return completeProposal;
        if (request.phase === "action") return rollProposal;
        return completeProposal;
      },
    };
    const startingManager = new AdventureManager(deps);
    await startingManager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });
    await startingManager.submitAction("Cross the bridge");

    const resumedManager = new AdventureManager(deps);
    await resumedManager.open("vault-1", startingManager.session!.id);

    expect(resumedManager.phase).toBe("awaiting-roll");
    expect(
      resumedManager.session?.pendingRoll?.suppliedOutcome,
    ).toBeUndefined();
  });

  it("opens the effective active adventure before a new one is started", async () => {
    const deps: any = dependencies();
    const activeSession = {
      id: "active-adventure",
      vaultId: "vault-1",
      status: "active",
      pendingRoll: null,
    };
    deps.repository.list = async () => ({
      effectiveActiveId: activeSession.id,
      entries: [],
    });
    deps.repository.load = async () => ({
      condition: "normal",
      session: activeSession,
    });
    const manager = new AdventureManager(deps);

    await expect(manager.openActive("vault-1")).resolves.toBe(true);

    expect(manager.session?.id).toBe(activeSession.id);
  });

  it("allows a new adventure when no active one exists", async () => {
    const deps: any = dependencies();
    deps.repository.list = async () => ({
      effectiveActiveId: null,
      entries: [],
    });
    const manager = new AdventureManager(deps);

    await expect(manager.openActive("vault-1")).resolves.toBe(false);
    expect(manager.session).toBeNull();
  });

  it("clears another vault's session before checking for an active adventure", async () => {
    const deps: any = dependencies();
    const stop = vi.fn(async () => undefined);
    deps.coordinator.stop = stop;
    deps.repository.list = async () => ({
      effectiveActiveId: null,
      entries: [],
    });
    const manager = new AdventureManager(deps);
    manager.session = { vaultId: "vault-1", status: "active" } as any;
    manager.draft = "Old action";

    await expect(manager.openActive("vault-2")).resolves.toBe(false);

    expect(stop).toHaveBeenCalledOnce();
    expect(manager.session).toBeNull();
    expect(manager.draft).toBe("");
  });

  it("keeps the newest vault restore when an earlier lookup resolves late", async () => {
    const deps: any = dependencies();
    let resolveFirst!: (value: {
      effectiveActiveId: string | null;
      entries: never[];
    }) => void;
    const firstListing = new Promise<{
      effectiveActiveId: string | null;
      entries: never[];
    }>((resolve) => {
      resolveFirst = resolve;
    });
    deps.repository.list = vi.fn((vaultId: string) =>
      vaultId === "vault-1"
        ? firstListing
        : Promise.resolve({ effectiveActiveId: "active-2", entries: [] }),
    );
    deps.repository.load = vi.fn(
      async (vaultId: string, sessionId: string) => ({
        condition: "normal",
        session: {
          id: sessionId,
          vaultId,
          status: "active",
          pendingRoll: null,
        },
      }),
    );
    const manager = new AdventureManager(deps);

    const firstRestore = manager.openActive("vault-1");
    const secondRestore = manager.openActive("vault-2");

    await expect(secondRestore).resolves.toBe(true);
    resolveFirst({ effectiveActiveId: "active-1", entries: [] });
    await expect(firstRestore).resolves.toBe(false);

    expect(manager.session?.id).toBe("active-2");
    expect(manager.session?.vaultId).toBe("vault-2");
    expect(deps.repository.load).not.toHaveBeenCalledWith(
      "vault-1",
      "active-1",
    );
  });

  it("automatically resolves a recorded roll when the adventure is resumed", async () => {
    const deps: any = dependencies();
    const generate = vi.fn(async (request: any) => {
      if (request.phase === "opening") return completeProposal;
      if (request.phase === "action") return rollProposal;
      return completeProposal;
    });
    deps.generation = { generate };
    const startingManager = new AdventureManager(deps);
    await startingManager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });
    await startingManager.submitAction("Cross the bridge");
    const pendingSession = startingManager.session!;
    deps.repository.load = async () => ({
      condition: "normal",
      session: {
        ...pendingSession,
        pendingRoll: {
          ...pendingSession.pendingRoll!,
          suppliedOutcome: { kind: "numeric", value: 16 },
        },
      },
    });

    const resumedManager = new AdventureManager(deps);
    await resumedManager.open("vault-1", pendingSession.id);

    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({ phase: "roll-resolution" }),
      expect.anything(),
    );
    expect(resumedManager.session?.pendingRoll).toBeNull();
    expect(resumedManager.phase).toBe("ready");
  });

  it("ignores a late cancelled response when a newer action is active", async () => {
    let actionCalls = 0;
    let resolveFirst!: (proposal: typeof completeProposal) => void;
    let resolveStarted!: () => void;
    const generationStarted = new Promise<void>((resolve) => {
      resolveStarted = resolve;
    });
    const firstResponse = new Promise<typeof completeProposal>((resolve) => {
      resolveFirst = resolve;
    });
    let firstSignal: AbortSignal | undefined;
    const deps: any = dependencies();
    const clearGenerationInteraction = vi.fn(async () => undefined);
    deps.clearGenerationInteraction = clearGenerationInteraction;
    deps.generation = {
      async generate(request: any, options?: { signal?: AbortSignal }) {
        if (request.phase === "opening") return completeProposal;
        actionCalls += 1;
        if (actionCalls === 1) {
          firstSignal = options?.signal;
          resolveStarted();
          return firstResponse;
        }
        return {
          ...completeProposal,
          narration: "The second action wins.",
        };
      },
    };
    const manager = new AdventureManager(deps as any);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });

    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { onLine: true },
    });
    const first = manager.submitAction("first action");
    await generationStarted;
    manager.cancel();
    const second = manager.submitAction("second action");
    await second;
    resolveFirst(completeProposal);
    await first;

    expect(firstSignal?.aborted).toBe(true);
    expect(clearGenerationInteraction).toHaveBeenCalledWith(
      manager.session?.id,
    );
    expect(manager.session?.turns.at(-1)?.playerAction).toBe("second action");
    expect(manager.errorMessage).toBeNull();
  });
});

async function startedManager() {
  const manager = new AdventureManager(dependencies() as any);
  await manager.start({
    vaultId: "vault-1",
    title: "Road",
    premise: "Find the road",
    playerCharacter: {
      kind: "provisional",
      name: "Mara",
      description: "Guide",
    },
  });
  return manager;
}

describe("AdventureManager Phase 2 tools", () => {
  it("recap and roll history are empty view models with no session", () => {
    const manager = new AdventureManager(dependencies() as any);
    expect(manager.recap).toBeNull();
    expect(manager.rollHistory).toEqual([]);
  });

  it("recap reflects committed visible state and narration only", async () => {
    const manager = await startedManager();
    expect(manager.recap?.situation?.text).toBe("A lantern flickers");
    expect(manager.recap?.recentTurnSummaries).toContain(
      "A lantern flickers at the road's end.",
    );
  });

  it("applies a visible-state correction and persists it", async () => {
    const manager = await startedManager();
    const revisionBefore = manager.session!.revision;
    const outcome = await manager.submitCorrection({
      location: {
        id: "loc-1",
        text: "The east crossing",
        source: "provisional",
      },
      objectives: { add: [], update: [], removeIds: [] },
      activeCharacters: { add: [], update: [], removeIds: [] },
      knownFacts: { add: [], update: [], removeIds: [] },
      relationships: { add: [], update: [], removeIds: [] },
    });
    expect(outcome).toBe("applied");
    expect(manager.session?.visibleState.location?.text).toBe(
      "The east crossing",
    );
    expect(manager.session!.revision).toBe(revisionBefore + 1);
  });

  it("adds, uses, and removes a dice preset", async () => {
    const manager = await startedManager();
    await manager.addDicePreset("Advantage", "2d20kh1");
    expect(manager.session?.dicePresets).toHaveLength(1);
    const presetId = manager.session!.dicePresets[0]!.id;
    await manager.removeDicePreset(presetId);
    expect(manager.session?.dicePresets).toHaveLength(0);
  });

  it("adds, adjusts, and removes a resource counter", async () => {
    const manager = await startedManager();
    await manager.addResourceCounter("Ammo", 6);
    const counterId = manager.session!.resourceCounters[0]!.id;
    expect(manager.session?.resourceCounters[0]?.value).toBe(6);

    await manager.adjustResourceCounter(counterId, 3);
    expect(manager.session?.resourceCounters[0]?.value).toBe(3);

    await manager.removeResourceCounter(counterId);
    expect(manager.session?.resourceCounters).toHaveLength(0);
  });

  it("rejects a non-finite resource counter value", async () => {
    const manager = await startedManager();
    await expect(
      manager.addResourceCounter("Ammo", Number.NaN),
    ).rejects.toThrow();
  });

  it("resumes an archived adventure as active when none is currently active", async () => {
    const deps: any = dependencies();
    let current: any = {
      id: "archived-1",
      vaultId: "vault-1",
      status: "archived",
      revision: 2,
      turns: [],
      pendingRoll: null,
    };
    deps.repository.list = async () => ({
      effectiveActiveId: null,
      entries: [],
    });
    deps.repository.load = async () => ({
      condition: "normal",
      session: current,
    });
    deps.repository.save = async (_rev: number, session: any) => {
      current = session;
      return { ok: true, session };
    };
    const manager = new AdventureManager(deps);

    const resumed = await manager.resumeArchived("vault-1", "archived-1");
    expect(resumed.status).toBe("active");
    expect(manager.session?.status).toBe("active");
  });

  it("resumes an archived adventure while another one is open and releases the first", async () => {
    const deps: any = dependencies();
    const manager = new AdventureManager(deps);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: { kind: "provisional", name: "Mara", description: "G" },
    });
    const firstId = manager.session!.id;
    const firstLease = manager.lease;
    const archived: any = {
      id: "archived-1",
      vaultId: "vault-1",
      status: "archived",
      revision: 2,
      turns: [],
      pendingRoll: null,
    };
    let current = archived;
    deps.repository.load = async (_v: string, id: string) => ({
      condition: "normal",
      session: id === "archived-1" ? current : manager.session,
    });
    deps.repository.save = async (_rev: number, session: any) => {
      current = session;
      return { ok: true, session };
    };
    deps.authority.release = vi.fn(async () => undefined);

    const resumed = await manager.resumeArchived("vault-1", "archived-1");

    expect(resumed.status).toBe("active");
    expect(manager.session?.id).toBe("archived-1");
    expect(manager.session?.id).not.toBe(firstId);
    expect(deps.authority.release).toHaveBeenCalledWith(firstLease);
  });

  it("switchTo is a no-op for the adventure already being played", async () => {
    const deps: any = dependencies();
    const manager = new AdventureManager(deps);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: { kind: "provisional", name: "Mara", description: "G" },
    });
    const load = vi.spyOn(deps.repository, "load");
    await manager.switchTo("vault-1", manager.session!.id);
    expect(load).not.toHaveBeenCalled();
  });

  it("forceEnd archives a stuck read-only session and clears it back to idle", async () => {
    const deps: any = dependencies();
    const clearGenerationInteraction = vi.fn(async () => undefined);
    deps.clearGenerationInteraction = clearGenerationInteraction;
    const coordinatorStop = vi.fn(async () => undefined);
    deps.coordinator.stop = coordinatorStop;
    const manager = new AdventureManager(deps as any);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });
    // Simulate what open() produces when this tab couldn't acquire the
    // lease for an otherwise-orphaned active session.
    manager.readOnly = true;
    manager.lease = null;
    manager.lastTurnRejection = {
      reason: "engine-refused",
      revision: manager.session!.revision,
      recordedAt: "2026-11-22T00:00:00.000Z",
    };

    await manager.forceEnd();

    expect(manager.session).toBeNull();
    expect(manager.lastTurnRejection).toBeNull();
    expect(manager.readOnly).toBe(false);
    expect(manager.phase).toBe("idle");
    expect(coordinatorStop).toHaveBeenCalled();
    expect(clearGenerationInteraction).toHaveBeenCalled();
  });

  it("forceEnd surfaces a revision conflict instead of cutting off a genuinely active tab", async () => {
    const deps: any = dependencies();
    deps.repository.archive = async () => ({
      ok: false,
      error: new Error("revision-conflict"),
    });
    const manager = new AdventureManager(deps as any);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });
    manager.readOnly = true;

    await expect(manager.forceEnd()).rejects.toThrow("revision-conflict");
    expect(manager.session).not.toBeNull();
  });

  it("close releases the lease and resets session to idle without archiving", async () => {
    const deps: any = dependencies();
    const coordinatorStop = vi.fn(async () => undefined);
    deps.coordinator.stop = coordinatorStop;
    const releaseLease = vi.fn(async () => undefined);
    deps.authority.release = releaseLease;
    const clearGenerationInteraction = vi.fn(async () => undefined);
    deps.clearGenerationInteraction = clearGenerationInteraction;
    const archiveSpy = vi.spyOn(deps.repository, "archive");

    const manager = new AdventureManager(deps as any);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });

    expect(manager.session).not.toBeNull();
    const sessionId = manager.session!.id;
    const currentLease = manager.lease;
    expect(currentLease).not.toBeNull();
    manager.draft = "an uncommitted action";

    await manager.close();

    expect(manager.session).toBeNull();
    expect(manager.phase).toBe("idle");
    expect(manager.readOnly).toBe(false);
    expect(manager.draft).toBe("");
    expect(coordinatorStop).toHaveBeenCalled();
    expect(releaseLease).toHaveBeenCalledWith(currentLease);
    expect(clearGenerationInteraction).toHaveBeenCalledWith(sessionId);
    expect(archiveSpy).not.toHaveBeenCalled();
  });

  it("end surfaces a cleanup failure after archiving, and leaving still works", async () => {
    const deps: any = dependencies();
    deps.coordinator.stop = vi
      .fn()
      .mockRejectedValueOnce(new Error("lease release failed"))
      .mockResolvedValue(undefined);
    deps.authority.release = vi.fn(async () => undefined);
    const manager = new AdventureManager(deps as any);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });

    await expect(manager.end()).rejects.toThrow("lease release failed");
    expect(manager.session?.status).toBe("archived");
    expect(manager.readOnly).toBe(true);
    expect(manager.phase).toBe("ready");
    expect(manager.lease).toBeNull();

    // The recovery action the player is told to take must not retry the
    // same failing release.
    await expect(manager.close()).resolves.toBeUndefined();
    expect(manager.session).toBeNull();
    expect(manager.phase).toBe("idle");
  });

  it("close resets the view even when lease cleanup fails, then surfaces it", async () => {
    const deps: any = dependencies();
    deps.coordinator.stop = vi
      .fn()
      .mockRejectedValueOnce(new Error("lease release failed"))
      .mockResolvedValue(undefined);
    deps.authority.release = vi.fn(async () => undefined);
    const manager = new AdventureManager(deps as any);
    await manager.start({
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });
    manager.draft = "an uncommitted action";

    await expect(manager.close()).rejects.toThrow("lease release failed");
    expect(manager.session).toBeNull();
    expect(manager.phase).toBe("idle");
    expect(manager.readOnly).toBe(false);
    expect(manager.draft).toBe("");
    expect(manager.lease).toBeNull();

    await expect(manager.close()).resolves.toBeUndefined();
  });

  describe("start safeguards", () => {
    const startInput = {
      vaultId: "vault-1",
      title: "Road",
      premise: "Find the road",
      playerCharacter: {
        kind: "provisional" as const,
        name: "Mara",
        description: "Guide",
      },
    };
    const seed = (truth: string) => ({
      version: 1 as const,
      id: "scenario-1",
      origin: {
        kind: "rumour" as const,
        batchId: "batch-1",
        batchTitle: "Town",
        index: 1,
      },
      playerVisible: { rumour: "A rumour", lead: "A lead" },
      gmOnly: { truth },
      status: "open" as const,
      stage: "hearsay" as const,
      events: [],
    });

    function onlineNavigator() {
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: { onLine: true },
      });
    }

    it("rejects an invalid seed before archiving or writing anything", async () => {
      onlineNavigator();
      const deps: any = dependencies();
      deps.repository.list = vi.fn(async () => ({
        effectiveActiveId: "stale",
        entries: [],
      }));
      deps.repository.archive = vi.fn();
      deps.repository.save = vi.fn();
      const manager = new AdventureManager(deps);
      await expect(
        manager.start({ ...startInput, scenarioSeed: seed("x".repeat(601)) }),
      ).rejects.toThrow("invalid-adventure-setup");
      expect(deps.repository.list).not.toHaveBeenCalled();
      expect(deps.repository.archive).not.toHaveBeenCalled();
      expect(deps.repository.save).not.toHaveBeenCalled();
      expect(manager.starting).toBe(false);
    });

    it("saves a valid seeded start that reloads through the same schema", async () => {
      onlineNavigator();
      const deps: any = dependencies();
      const manager = new AdventureManager(deps);
      await manager.start({
        ...startInput,
        scenarioSeed: seed("The miller hides grain."),
      });
      expect(manager.session?.scenarioCollection?.items[0]?.gmOnly.truth).toBe(
        "The miller hides grain.",
      );
      const { parseAdventureSession } = await import("@codex/adventure-engine");
      expect(() =>
        parseAdventureSession(JSON.parse(JSON.stringify(manager.session))),
      ).not.toThrow();
    });

    it("refuses a second start while the first is still in flight", async () => {
      onlineNavigator();
      const deps: any = dependencies();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const saved = deps.repository.save;
      deps.repository.save = vi.fn(async (...args: any[]) => {
        await gate;
        return saved(...args);
      });
      const manager = new AdventureManager(deps);
      const first = manager.start(startInput);
      expect(manager.starting).toBe(true);
      await expect(manager.start(startInput)).rejects.toThrow(
        "start-in-progress",
      );
      release();
      await first;
      expect(manager.starting).toBe(false);
    });

    it.each([
      [
        "a provider failure",
        () => Promise.reject(new Error("provider-unavailable")),
        undefined,
        "opening-failed",
      ],
      [
        "an unusable opening",
        async () => ({ ...completeProposal, kind: "nonsense" }),
        undefined,
        "opening-rejected",
      ],
      [
        "a full disk while saving the opening",
        async () => completeProposal,
        Object.assign(new Error("quota"), { name: "QuotaExceededError" }),
        "storage-full",
      ],
      [
        "a failed opening write",
        async () => completeProposal,
        new Error("write failed"),
        "save-failed",
      ],
    ])(
      "records a typed cause for %s",
      async (_label, generate, saveError, expected) => {
        onlineNavigator();
        const deps: any = dependencies();
        deps.generation = { generate };
        if (saveError) {
          const save = deps.repository.save;
          deps.repository.save = vi.fn(async (revision: any, session: any) =>
            revision === null
              ? save(revision, session)
              : { ok: false, error: saveError },
          );
        }
        const manager = new AdventureManager(deps);
        await manager.start(startInput);
        expect(manager.errorCause).toBe(expected);
      },
    );

    it("clears the typed cause on the next start", async () => {
      onlineNavigator();
      const deps: any = dependencies();
      let fail = true;
      deps.generation = {
        async generate() {
          if (fail) throw new Error("provider-unavailable");
          return completeProposal;
        },
      };
      const manager = new AdventureManager(deps);
      await manager.start(startInput);
      expect(manager.errorCause).toBe("opening-failed");
      fail = false;
      await manager.start(startInput);
      expect(manager.errorCause).toBeNull();
    });
  });
});

it("keeps an incomplete opening after a lookup failure and retries the same record", async () => {
  const deps: any = dependencies();
  const retrieve = vi
    .fn()
    .mockRejectedValue(new Error("private lookup failure"));
  deps.context.resolveOpeningRelevant = retrieve;
  const archive = vi.spyOn(deps.repository, "archive");
  const generate = vi.fn(async () => completeProposal);
  deps.generation = { generate };
  const manager = new AdventureManager(deps);
  await manager.start({
    vaultId: "vault-1",
    title: "Road",
    premise: "Find the road",
    playerCharacter: {
      kind: "provisional",
      name: "Mara",
      description: "Guide",
    },
  });
  const initialId = manager.session?.id;
  expect(initialId).toBeTruthy();
  expect(manager.session?.revision).toBe(0);
  expect(archive).not.toHaveBeenCalled();
  expect(generate).not.toHaveBeenCalled();
  expect(manager.errorMessage).not.toContain("private lookup failure");
  retrieve.mockResolvedValue([]);
  await manager.retryOpening();
  expect(manager.session?.id).toBe(initialId);
  expect(manager.session?.turns).toHaveLength(1);
  expect(generate).toHaveBeenCalledOnce();
});

it("preserves a recorded dice outcome through failed retrieval and retry", async () => {
  const deps: any = dependencies();
  const generate = vi.fn(async (request: any) =>
    request.phase === "action" ? rollProposal : completeProposal,
  );
  deps.generation = { generate };
  deps.dice = { evaluate: vi.fn() };
  const manager = new AdventureManager(deps);
  await manager.start({
    vaultId: "vault-1",
    title: "Road",
    premise: "Find the road",
    playerCharacter: {
      kind: "provisional",
      name: "Mara",
      description: "Guide",
    },
  });
  await manager.submitAction("Cross the bridge");
  deps.context.resolveActionRelevant = vi
    .fn()
    .mockRejectedValue(new Error("lookup failure"));
  const calls = generate.mock.calls.length;
  await manager.recordRollOutcome({ kind: "numeric", value: 16 });
  expect(manager.session?.pendingRoll?.inputId).toBeTruthy();
  expect(manager.session?.pendingRoll?.suppliedOutcome).toEqual({
    kind: "numeric",
    value: 16,
  });
  expect(generate).toHaveBeenCalledTimes(calls);
  deps.context.resolveActionRelevant.mockResolvedValue([]);
  await manager.resolveRoll();
  expect(deps.context.resolveActionRelevant).toHaveBeenLastCalledWith(
    expect.anything(),
    "Cross the bridge",
    expect.objectContaining({ purpose: "roll-resolution" }),
  );
  expect(manager.session?.pendingRoll).toBeNull();
  expect(
    manager.session?.turns.filter(
      (turn) =>
        turn.playerAction === "Cross the bridge" &&
        turn.rollOutcome?.value === 16,
    ),
  ).toHaveLength(1);
  expect(deps.dice.evaluate).not.toHaveBeenCalled();
});

it("does not dispatch when lookup is superseded by the same session ID in another Vault", async () => {
  const deps: any = dependencies();
  const generate = vi.fn(async () => completeProposal);
  deps.generation = { generate };
  const manager = new AdventureManager(deps);
  await manager.start({
    vaultId: "vault-1",
    title: "Road",
    premise: "Find the road",
    playerCharacter: {
      kind: "provisional",
      name: "Mara",
      description: "Guide",
    },
  });
  const calls = generate.mock.calls.length;
  deps.context.resolveActionRelevant = async () => {
    manager.session = { ...manager.session!, vaultId: "vault-2" };
    return [];
  };
  await manager.submitAction("Ask a local");
  expect(generate).toHaveBeenCalledTimes(calls);
  expect(manager.session?.vaultId).toBe("vault-2");
  expect(manager.session?.turns).toHaveLength(1);
});

describe("AdventureManager.loadSourcePackage", () => {
  it("returns null when the session has no sourcePackage", async () => {
    const deps: any = dependencies();
    const load = vi.fn(async () => referencePackage);
    deps.packages = { load };
    const manager = new AdventureManager(deps);
    manager.session = { id: "s1", vaultId: "vault-1" } as AdventureSession;

    expect(await manager.loadSourcePackage()).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it("delegates to deps.packages.load when sourcePackage is set", async () => {
    const deps: any = dependencies();
    const load = vi.fn(async () => referencePackage);
    deps.packages = { load };
    const manager = new AdventureManager(deps);
    manager.session = {
      id: "s1",
      vaultId: "vault-1",
      sourcePackage: packageRef,
    } as AdventureSession;

    expect(await manager.loadSourcePackage()).toBe(referencePackage);
    expect(load).toHaveBeenCalledWith(manager.session);
  });

  it("returns null when deps.packages.load rejects", async () => {
    const deps: any = dependencies();
    deps.packages = {
      load: vi.fn(async () => {
        throw new Error("missing package");
      }),
    };
    const manager = new AdventureManager(deps);
    manager.session = {
      id: "s1",
      vaultId: "vault-1",
      sourcePackage: packageRef,
    } as AdventureSession;

    expect(await manager.loadSourcePackage()).toBeNull();
  });
});

describe("AdventureManager.start proxy and package validation (#4983)", () => {
  it("starts cleanly when sourcePackage and worldEntry are JS Proxies and preserves pin + start scene", async () => {
    const deps: any = dependencies();
    deps.packages = {
      verifyPin: vi.fn(async () => ({ status: "ok" })),
      load: vi.fn(async () => referencePackage),
    };
    const manager = new AdventureManager(deps);
    const proxiedPackage = new Proxy({ ...packageRef }, {});
    const proxiedWorldEntry = new Proxy(
      {
        version: 1 as const,
        location: new Proxy(
          { kind: "provisional" as const, name: "Harbor Pier" },
          {},
        ),
        intent: "explore" as const,
      },
      {},
    );

    const started = await manager.start({
      vaultId: "vault-1",
      title: "Starliner Cook",
      premise: "The galley reactor hums.",
      playerCharacter: {
        kind: "provisional",
        name: "Starliner Cook",
        description: "Space man engineer",
      },
      sourcePackage: proxiedPackage,
      worldEntry: proxiedWorldEntry,
    });

    expect(started.sourcePackage).toEqual(packageRef);
    expect(() => structuredClone(started.sourcePackage)).not.toThrow();
    expect(started.packageProgress?.sceneId).toBe(
      referencePackage.scenes[0]?.id,
    );
    expect(started.worldEntry?.location.name).toBe("Harbor Pier");
  });

  it("rejects an invalid package reference with invalid-adventure-package before persisting", async () => {
    const deps: any = dependencies();
    const save = vi.spyOn(deps.repository, "save");
    const savePinned = vi.spyOn(deps.repository, "savePinned");
    const manager = new AdventureManager(deps);

    await expect(
      manager.start({
        vaultId: "vault-1",
        title: "Starliner Cook",
        premise: "The galley reactor hums.",
        playerCharacter: {
          kind: "provisional",
          name: "Starliner Cook",
          description: "Space man engineer",
        },
        sourcePackage: {
          packageId: "starliner-cook",
          version: "1.0.0",
          formatVersion: "adventure-json/v1",
          hash: "not-a-valid-sha256",
        },
      }),
    ).rejects.toThrow("invalid-adventure-package");

    expect(save).not.toHaveBeenCalled();
    expect(savePinned).not.toHaveBeenCalled();
    expect(manager.session).toBeNull();
  });

  it("ignores a stale end() completion if the player switched to another session while archiving", async () => {
    const deps: any = dependencies();
    const sessions = new Map<string, AdventureSession>();
    deps.repository.save = vi.fn(
      async (_revision: number | null, session: AdventureSession) => {
        sessions.set(session.id, session);
        return { ok: true, session };
      },
    );
    deps.repository.load = vi.fn(
      async (_vaultId: string, sessionId: string) => ({
        condition: "normal" as const,
        session: sessions.get(sessionId)!,
      }),
    );
    let releaseArchive!: () => void;
    const archiveGate = new Promise<void>((resolve) => {
      releaseArchive = resolve;
    });
    deps.repository.archive = vi.fn(
      async (_vaultId: string, sessionId: string) => {
        await archiveGate;
        const archived = {
          ...sessions.get(sessionId)!,
          status: "archived" as const,
        };
        sessions.set(sessionId, archived);
        return { ok: true, session: archived };
      },
    );
    const coordinatorStop = vi.spyOn(deps.coordinator, "stop");

    const manager = new AdventureManager(deps);
    const sessionA = await manager.start({
      vaultId: "vault-1",
      title: "Session A",
      premise: "Open the first gate.",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Guide",
      },
    });
    const sessionB = await manager.start({
      vaultId: "vault-1",
      title: "Session B",
      premise: "Open the second gate.",
      playerCharacter: {
        kind: "provisional",
        name: "Tarin",
        description: "Scout",
      },
    });
    await manager.switchTo("vault-1", sessionA.id);
    expect(manager.session?.id).toBe(sessionA.id);

    const endPromise = manager.end();
    await manager.switchTo("vault-1", sessionB.id);
    expect(manager.session?.id).toBe(sessionB.id);

    const stopCallsAfterSwitch = coordinatorStop.mock.calls.length;
    releaseArchive();
    await endPromise;

    expect(manager.session?.id).toBe(sessionB.id);
    expect(manager.session?.status).toBe("active");
    expect(manager.readOnly).toBe(false);
    expect(coordinatorStop).toHaveBeenCalledTimes(stopCallsAfterSwitch);
  });
});
