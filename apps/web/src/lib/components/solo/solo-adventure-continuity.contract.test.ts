import { describe, expect, it, vi } from "vitest";
import {
  buildAdventurePrompt,
  PROMPT_TRANSCRIPT_TURNS,
  SUMMARY_TRIGGER_TURNS,
  type AdventureSession,
  type AdventureTurnProposal,
} from "@codex/adventure-engine";
import { AdventureControlCoordinator } from "#lib/services/adventure/adventure-control-coordinator.js";
import { AdventureControlAuthority } from "#lib/services/adventure/adventure-control-lease.js";
import { AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import {
  buildVaultPromotionCandidates,
  executeVaultPromotion,
} from "#lib/services/adventure/adventure-vault-promotion.js";
import { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import { SoloAdventureSaveStore } from "./solo-adventure-saves.js";
import { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
import type { SoloAiSettingsPort } from "./solo-adventure-eligibility.js";

function createMemoryDirectory(): FileSystemDirectoryHandle {
  const dirs = new Map<string, ReturnType<typeof createMemoryDirectory>>();
  const files = new Map<string, string>();
  const dir = {
    kind: "directory" as const,
    name: "root",
    async getDirectoryHandle(name: string, options?: { create?: boolean }) {
      const existing = dirs.get(name);
      if (existing) return existing;
      if (!options?.create) throw new DOMException("missing", "NotFoundError");
      const created = createMemoryDirectory();
      dirs.set(name, created);
      return created;
    },
    async getFileHandle(name: string, options?: { create?: boolean }) {
      if (!files.has(name) && !options?.create) {
        throw new DOMException("missing", "NotFoundError");
      }
      if (!files.has(name)) files.set(name, "");
      return {
        kind: "file" as const,
        name,
        async getFile() {
          return { text: async () => files.get(name) ?? "" };
        },
        async createWritable() {
          let buffer = "";
          return {
            async write(chunk: string) {
              buffer = chunk;
            },
            async close() {
              files.set(name, buffer);
            },
            async abort() {},
          };
        },
      };
    },
    async removeEntry(name: string) {
      files.delete(name);
      dirs.delete(name);
    },
    async *entries() {
      for (const [name, value] of files.entries()) {
        yield [
          name,
          {
            kind: "file" as const,
            name,
            getFile: async () => ({ text: async () => value }),
          },
        ] as const;
      }
      for (const [name, value] of dirs.entries()) {
        yield [name, value] as const;
      }
    },
  };
  return dir as unknown as FileSystemDirectoryHandle;
}

function createMemoryDb() {
  const rows = new Map<
    string,
    { key: string; value: unknown; updatedAt: number }
  >();
  return {
    appSettings: {
      get: async (key: string) => rows.get(key),
      put: async (record: {
        key: string;
        value: unknown;
        updatedAt: number;
      }) => {
        rows.set(record.key, record);
      },
      delete: async (key: string) => {
        rows.delete(key);
      },
    },
    transaction: async (
      _mode: string,
      _table: unknown,
      fn: () => Promise<unknown>,
    ) => fn(),
  };
}

function baseProposal(narration: string): AdventureTurnProposal {
  return {
    kind: "complete",
    narration,
    visiblePatch: {
      objectives: { add: [], update: [], removeIds: [] },
      activeCharacters: { add: [], update: [], removeIds: [] },
      knownFacts: { add: [], update: [], removeIds: [] },
      relationships: { add: [], update: [], removeIds: [] },
    },
    hiddenPatch: {
      secrets: { add: [], update: [], removeIds: [] },
      gmThreads: { add: [], update: [], removeIds: [] },
    },
    revealSecretIds: [],
    provisionalFacts: [],
    sourceRecordIds: [],
    suggestedActions: [
      "Watch the river",
      "Check your silver",
      "Ask about the bridge",
    ],
  };
}

async function createContinuityHarness() {
  const root = createMemoryDirectory();
  const db = createMemoryDb();
  let tick = 1_700_000_000_000;
  let seq = 0;
  const clock = { now: () => (tick += 10) };
  const idGen = { uuid: () => `c-${++seq}` };

  const wsVault = await (
    await root.getDirectoryHandle("vaults", { create: true })
  ).getDirectoryHandle("workspace-main", { create: true });
  const entitiesDir = await wsVault.getDirectoryHandle("entities", {
    create: true,
  });
  const canonHandle = await entitiesDir.getFileHandle("canon-lore.md", {
    create: true,
  });
  const canonContent = "# Canon Lore\n\nUntouched main workspace entity.";
  const w = await canonHandle.createWritable();
  await w.write(canonContent);
  await w.close();

  const repository = new AdventureSessionRepository(async () => root, {
    clock,
    idGenerator: idGen,
  });
  const authority = new AdventureControlAuthority(db as never, clock, idGen);
  const policy = { aiDisabled: false, toggleAiDisabled() {} };
  const settings: SoloAiSettingsPort = {
    apiKey: null,
    effectiveApiKey: null,
    modelName: "gemini-3.5-flash-lite",
    connectionMode: "system-proxy",
    setKey: vi.fn(async () => {}),
    clearKey: vi.fn(async () => {}),
  };
  const generation = {
    generate: vi.fn(async () => baseProposal("Fog drifts over the river.")),
  };
  const ooc = {
    ask: vi.fn(async () => ({
      answer: "The river runs high after spring melt.",
      classification: "established" as const,
      decisions: [],
    })),
  };
  const summary = {
    summarize: vi.fn(async (request: { throughSequence: number }) => ({
      text: "Earlier at North Ferry Pier, Mara promised Ferryman Orin two silver coins; later Iron Bridge closed for floodwaters.",
      throughSequence: request.throughSequence,
    })),
  };
  const searchSpy = vi.fn(async () => []);

  const seeded: AdventureSession = {
    ...initialSession({
      vaultId: "vault-ferry",
      title: "The Flooded Crossing",
      premise: "Cross the river before dusk.",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Messenger carrying sealed dispatches.",
      },
      now: "2026-12-20T05:00:00.000Z",
      idGenerator: () => "sess-ferry",
    }),
    places: [{ id: "place-pier", name: "North Ferry Pier" }],
    currentPlaceId: "place-pier",
    visibleState: {
      location: {
        id: "loc-init",
        text: "North Ferry Pier",
        source: "provisional",
        placeId: "place-pier",
      },
      situation: {
        id: "sit-init",
        text: "Rain beads along the wooden jetty.",
        source: "provisional",
      },
      objectives: [],
      activeCharacters: [],
      knownFacts: [],
      relationships: [],
    },
    worldTime: { version: 1, elapsedMinutes: 0, events: [] },
    turns: [],
    revision: 1,
  };
  const saveSeed = await repository.save(null, seeded);
  if (!saveSeed.ok) throw new Error("Failed to seed ferry session");

  function createSoloController() {
    const storageMap = new Map<string, string>();
    const saveStore = new SoloAdventureSaveStore({
      storage: {
        getItem: (key: string) => storageMap.get(key) ?? null,
        setItem: (key: string, value: string) => {
          storageMap.set(key, value);
        },
        removeItem: (key: string) => {
          storageMap.delete(key);
        },
      },
      durableIndex: null,
      repository,
      isGuest: () => false,
    });
    saveStore.registerSoloVault("vault-ferry");
    return new SoloAdventureSessionController({
      repository,
      authority,
      coordinator: new AdventureControlCoordinator(authority, () => null),
      generation,
      ooc,
      summary,
      policy,
      settings,
      saveStore,
      isStorageAiEnabled: () => true,
      isOnline: () => true,
      requireApiKey: () => false,
      bootstrapStorage: async () => {},
      isGuest: () => false,
      now: () => new Date(clock.now()).toISOString(),
      idGenerator: () => idGen.uuid(),
      clearGenerationInteraction: async () => {},
      confirmGenerationInteraction: async () => {},
      packages: {
        peek: () => null,
        load: async () => null,
      } as never,
    });
  }

  async function readCanonFile() {
    const file = await (
      await (
        await (
          await root.getDirectoryHandle("vaults")
        ).getDirectoryHandle("workspace-main")
      ).getDirectoryHandle("entities")
    ).getFileHandle("canon-lore.md");
    return (await file.getFile()).text();
  }

  return {
    root,
    repository,
    authority,
    generation,
    ooc,
    summary,
    searchSpy,
    canonContent,
    readCanonFile,
    createSoloController,
    clock,
    idGen,
  };
}

describe("SoloAdventureSessionController continuity & promotion (#6106)", () => {
  it("retains ferryman identity, promise, places, elapsed time, and compressed storySoFar across failures and cold reload", async () => {
    const h = await createContinuityHarness();
    const controller = h.createSoloController();
    expect(await controller.openSession("vault-ferry", "sess-ferry")).toBe(
      true,
    );

    // Turn 1: Meet Ferryman Orin & promise two silver coins.
    h.generation.generate.mockResolvedValueOnce({
      ...baseProposal(
        "Ferryman Orin agrees to ferry you at dusk for two silver coins.",
      ),
      visiblePatch: {
        location: { text: "North Ferry Pier", source: "provisional" },
        situation: {
          text: "Orin ties his skiff beside the jetty.",
          source: "provisional",
        },
        objectives: { add: [], update: [], removeIds: [] },
        activeCharacters: {
          add: [{ text: "Ferryman Orin, dusk boatman", source: "provisional" }],
          update: [],
          removeIds: [],
        },
        knownFacts: { add: [], update: [], removeIds: [] },
        relationships: {
          add: [
            {
              subjectId: "ferryman-orin",
              disposition: "cautious",
              text: "Ferryman Orin expects two silver coins for crossing at dusk.",
              source: "provisional",
            },
          ],
          update: [],
          removeIds: [],
        },
      },
      provisionalFacts: [
        {
          kind: "person",
          name: "Ferryman Orin",
          summary: "Boats travelers across the river for two silver coins.",
          visibility: "player-visible",
        },
        {
          kind: "event",
          name: "River crossing promise",
          summary: "Mara promised Ferryman Orin two silver coins at dusk.",
          visibility: "player-visible",
        },
      ],
      timeAdvance: {
        minutes: 20,
        cause: "Negotiating passage",
        developments: [],
      },
    });
    await controller.submitPlayAction(
      "Promise Ferryman Orin two silver coins for crossing at dusk",
    );
    expect(controller.session?.people).toHaveLength(1);
    const orinId = controller.session!.people![0]!.id;
    expect(controller.session?.visibleState.activeCharacters[0]?.personId).toBe(
      orinId,
    );
    expect(controller.session?.visibleState.relationships).toHaveLength(1);
    expect(controller.session?.worldTime?.elapsedMinutes).toBe(20);

    // Turn 2: Travel to Iron Bridge & learn it is closed for floodwaters.
    h.generation.generate.mockResolvedValueOnce({
      ...baseProposal("Iron Bridge gates stand shut against the rising river."),
      moveTo: { name: "Iron Bridge", relation: "east of North Ferry Pier" },
      visiblePatch: {
        objectives: { add: [], update: [], removeIds: [] },
        activeCharacters: { add: [], update: [], removeIds: [] },
        knownFacts: {
          add: [
            {
              text: "Iron Bridge gates closed for floodwaters.",
              source: "provisional",
            },
          ],
          update: [],
          removeIds: [],
        },
        relationships: { add: [], update: [], removeIds: [] },
      },
      timeAdvance: {
        minutes: 45,
        cause: "Walking to the bridge",
        developments: [],
      },
    });
    await controller.submitPlayAction("Check whether Iron Bridge is open");
    expect(controller.manager.errorMessage).toBeNull();
    expect(controller.session?.places).toHaveLength(2);
    const pierId = controller.session!.places!.find(
      (p) => p.name === "North Ferry Pier",
    )!.id;
    const bridgeId = controller.session!.places!.find(
      (p) => p.name === "Iron Bridge",
    )!.id;
    expect(controller.session?.currentPlaceId).toBe(bridgeId);
    expect(controller.session?.worldTime?.elapsedMinutes).toBe(65);
    expect(
      controller.session?.visibleState.activeCharacters.find(
        (c) => c.personId === orinId,
      )?.placeId,
    ).toBe(pierId);

    // Ask GM, provider failure, storage write failure (rollback), and retry add no duplicates.
    const snap = structuredClone(controller.session!);
    await controller.submitAskGm("Why is the river so high?");
    expect(controller.session?.turns).toHaveLength(snap.turns.length);
    expect(controller.session?.worldTime?.elapsedMinutes).toBe(65);

    const afterOocRevision = controller.session!.revision;
    h.generation.generate.mockRejectedValueOnce(new Error("500 upstream"));
    await controller.submitPlayAction("Inspect the floodgate chain");
    expect(controller.session?.revision).toBe(afterOocRevision);
    expect(controller.session?.turns).toHaveLength(snap.turns.length);

    const origSave = h.repository.save.bind(h.repository);
    const saveSpy = vi.spyOn(h.repository, "save").mockResolvedValueOnce({
      ok: false,
      error: new DOMException("Disk full", "QuotaExceededError"),
    });
    await controller.submitPlayAction("Inspect the floodgate chain");
    expect(controller.hasUnsavedProgress).toBe(true);
    expect(controller.session?.turns).toHaveLength(snap.turns.length);
    expect(controller.session?.people).toHaveLength(1);
    expect(controller.session?.places).toHaveLength(2);

    saveSpy.mockImplementation(origSave);
    await controller.retryRecovery();
    expect(controller.hasUnsavedProgress).toBe(false);
    expect(controller.session?.turns).toHaveLength(snap.turns.length + 1);
    expect(controller.session?.people).toHaveLength(1);
    expect(controller.session?.places).toHaveLength(2);

    // Advance until AdventureSummarizer triggers (16 total turns) and persists storySoFar on next turn.
    const targetTurns = PROMPT_TRANSCRIPT_TURNS + SUMMARY_TRIGGER_TURNS;
    while ((controller.session?.turns.length ?? 0) < targetTurns) {
      const n = (controller.session?.turns.length ?? 0) + 1;
      await controller.submitPlayAction(`Wait and watch the floodwaters ${n}`);
    }
    await vi.waitFor(() =>
      expect(h.summary.summarize).toHaveBeenCalledTimes(1),
    );
    await Promise.resolve();
    await Promise.resolve();

    // Cold reload before returning (or commit one turn to persist storySoFar, then cold reload).
    await controller.submitPlayAction("Turn back down the mud road");
    expect(controller.session?.storySoFar?.text).toContain("Ferryman Orin");
    await controller.closeSession();
    await controller.destroy();

    const reloaded = h.createSoloController();
    expect(await reloaded.openSession("vault-ferry", "sess-ferry")).toBe(true);

    // Return to North Ferry Pier and verify existing place/person IDs are reused.
    h.generation.generate.mockResolvedValueOnce({
      ...baseProposal(
        "Orin waits beneath the quay lantern as the tide climbs.",
      ),
      moveTo: { name: "North Ferry Pier" },
      visiblePatch: {
        objectives: { add: [], update: [], removeIds: [] },
        activeCharacters: {
          add: [{ text: "Orin", source: "provisional" }],
          update: [],
          removeIds: [],
        },
        knownFacts: { add: [], update: [], removeIds: [] },
        relationships: { add: [], update: [], removeIds: [] },
      },
      provisionalFacts: [
        {
          kind: "person",
          name: "Ferryman Orin",
          summary: "Waiting by his skiff with a lantern.",
          visibility: "player-visible",
        },
      ],
      timeAdvance: {
        minutes: 30,
        cause: "Returning to the pier",
        developments: [],
      },
    });
    await reloaded.submitPlayAction("Return to North Ferry Pier and find Orin");

    const finalSession = reloaded.session!;
    expect(finalSession.places).toHaveLength(2);
    expect(finalSession.currentPlaceId).toBe(pierId);
    expect(finalSession.people).toHaveLength(1);
    expect(finalSession.people![0]!.id).toBe(orinId);
    expect(finalSession.worldTime?.elapsedMinutes).toBe(95);

    const prompt = buildAdventurePrompt({
      session: finalSession,
      phase: "action",
      playerAction:
        "Pay Orin the two silver coins now that Iron Bridge is closed",
      anchors: [],
      relevant: [],
    });
    expect(prompt.state).toContain("Ferryman Orin");
    expect(prompt.state).toContain("two silver coins");
    expect(prompt.state).toContain("North Ferry Pier");
    expect(prompt.state).toContain("95");
    expect(prompt.state).toContain("Iron Bridge closed for floodwaters");
    await reloaded.closeSession();
    await reloaded.destroy();

    // Full AI GM can inspect the exact same session and promote via #5538 without touching unrelated canon.
    const gmManager = new AdventureManager({
      repository: h.repository,
      authority: h.authority,
      coordinator: new AdventureControlCoordinator(h.authority, () => null),
      generation: h.generation,
      ooc: h.ooc,
      summary: h.summary,
      clearGenerationInteraction: async () => {},
      confirmGenerationInteraction: async () => {},
      artworkCatalogue: () => [],
      warmArtworkCatalogue: () => {},
      subscribeVaultSwitch: () => () => {},
      isVaultCurrent: () => true,
      packages: { peek: () => null, load: async () => null } as never,
      now: () => new Date(h.clock.now()).toISOString(),
      idGenerator: () => h.idGen.uuid(),
    });
    await gmManager.open("vault-ferry", "sess-ferry");
    const gmSession = gmManager.session!;
    expect(gmSession.people?.[0]?.id).toBe(orinId);
    expect(gmSession.places).toHaveLength(2);
    expect(gmSession.worldTime?.elapsedMinutes).toBe(95);
    expect(gmSession.storySoFar?.text).toContain("Ferryman Orin");

    const candidates = buildVaultPromotionCandidates(gmSession, []);
    const categories = new Set(candidates.map((c) => c.category));
    expect(categories).toEqual(
      new Set(["person", "place", "fact", "chronicle"]),
    );
    const decisions = Object.fromEntries(
      candidates.map((c) => [c.key, { selected: true }]),
    );
    const createdRecords: Array<{ title: string; type: string }> = [];
    const promotionResult = await executeVaultPromotion(candidates, decisions, {
      isCurrent: () => true,
      getEntities: () => [],
      createEntity: async (type, title) => {
        createdRecords.push({ title, type });
        return `canon-${createdRecords.length}`;
      },
      updateEntity: async () => true,
      linkPersonRecord: async () => {},
      linkPlaceRecord: async () => {},
    });
    expect(promotionResult.created).toBe(candidates.length);
    expect(promotionResult.failed).toEqual([]);
    expect(await h.readCanonFile()).toBe(h.canonContent);
    expect(h.searchSpy).not.toHaveBeenCalled();
    await gmManager.destroy();
  });
});
