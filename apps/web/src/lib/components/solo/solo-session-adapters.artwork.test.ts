import { afterEach, describe, expect, it, vi } from "vitest";
import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
import type {
  AdventureSession,
  AdventureTurnProposal,
} from "@codex/adventure-engine";
import { AdventureControlCoordinator } from "#lib/services/adventure/adventure-control-coordinator.js";
import { AdventureControlAuthority } from "#lib/services/adventure/adventure-control-lease.js";
import { AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import { artworkPreferences } from "#lib/services/adventure/artwork/artwork-preferences.js";
import { defaultArtworkCatalogue } from "#lib/services/adventure/artwork/default-artwork-catalogue.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import type { SoloAiSettingsPort } from "./solo-adventure-eligibility.js";
import { SoloAdventureSaveStore } from "./solo-adventure-saves.js";
import { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
import type { SoloAdventureSessionControllerDeps } from "./solo-session-types.js";

function createMemoryDirectory(): FileSystemDirectoryHandle {
  const dirs = new Map<string, ReturnType<typeof createMemoryDirectory>>();
  const files = new Map<string, string>();
  return {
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
  } as unknown as FileSystemDirectoryHandle;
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

function makeAsset(id: string, primaryCue: string): ArtworkAsset {
  return {
    id,
    version: 1,
    type: "location",
    genres: ["neutral", "fantasy"],
    primaryCues: [primaryCue],
    settingCues: [],
    moodCues: [],
    timeCues: [],
    excludes: [],
    review: { status: "approved" },
  } as ArtworkAsset;
}

function makeProposal(narration: string): AdventureTurnProposal {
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
    suggestedActions: ["Follow the trail", "Listen closely", "Wait"],
  };
}

async function createSoloHarness(
  overrides: Partial<SoloAdventureSessionControllerDeps> = {},
) {
  const root = createMemoryDirectory();
  const db = createMemoryDb();
  let tick = 1_700_000_000_000;
  let seq = 0;
  const clock = { now: () => (tick += 10) };
  const idGen = { uuid: () => `id-${++seq}` };

  const repository = new AdventureSessionRepository(async () => root, {
    clock,
    idGenerator: idGen,
  });
  const authority = new AdventureControlAuthority(db as never, clock, idGen);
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
  saveStore.registerSoloVault("vault-solo");

  const seeded: AdventureSession = {
    ...initialSession({
      vaultId: "vault-solo",
      title: "Into the Woods",
      premise: "Survey the timberline before dusk.",
      playerCharacter: {
        kind: "provisional",
        name: "Rowan",
        description: "Trail surveyor.",
      },
      now: "2026-12-22T09:00:00.000Z",
      idGenerator: () => "sess-solo",
    }),
    places: [{ id: "place-forest", name: "Forest" }],
    currentPlaceId: "place-forest",
    visibleState: {
      location: {
        id: "loc-init",
        text: "Forest",
        source: "provisional",
        placeId: "place-forest",
      },
      situation: {
        id: "sit-init",
        text: "Pine needles hush your steps.",
        source: "provisional",
      },
      objectives: [],
      activeCharacters: [],
      knownFacts: [],
      relationships: [],
    },
    turns: [],
    revision: 1,
  };
  const savedSeed = await repository.save(null, seeded);
  if (!savedSeed.ok) throw new Error("Failed to seed solo session");

  const settings: SoloAiSettingsPort = {
    apiKey: null,
    effectiveApiKey: null,
    modelName: "gemini-3.5-flash-lite",
    connectionMode: "system-proxy",
    setKey: vi.fn(async () => {}),
    clearKey: vi.fn(async () => {}),
  };
  const generation = {
    generate: vi.fn(async () =>
      makeProposal("Wind stirs the upper canopy of the forest."),
    ),
  };

  const controller = new SoloAdventureSessionController({
    repository,
    authority,
    coordinator: new AdventureControlCoordinator(authority, () => null),
    generation,
    ooc: {
      ask: vi.fn(async () => ({
        answer: "Tall pines line the ridge.",
        classification: "established" as const,
        decisions: [],
      })),
    },
    summary: {
      summarize: vi.fn(async (req: { throughSequence: number }) => ({
        text: "Rowan surveyed the forest.",
        throughSequence: req.throughSequence,
      })),
    },
    policy: { aiDisabled: false, toggleAiDisabled() {} },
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
    packages: { peek: () => null, load: async () => null } as never,
    ...overrides,
  });

  return { controller, repository, generation };
}

function mockArtworkState(flagEnabled: boolean, prefEnabled: boolean) {
  vi.spyOn(featureFlags, "isEnabled").mockImplementation(
    (flag) => flag === "adventureArtwork" && flagEnabled,
  );
  vi.spyOn(artworkPreferences, "enabled", "get").mockReturnValue(prefEnabled);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("solo-session-adapters artwork catalogue wiring", () => {
  it("inherits default resolver and warmer when omitted and persists place artwork on saveTurn", async () => {
    const forestAsset = makeAsset("forest-default-1", "forest");
    mockArtworkState(true, true);
    const peekSpy = vi
      .spyOn(defaultArtworkCatalogue, "peek")
      .mockReturnValueOnce(null) // warmer on open
      .mockReturnValue([forestAsset]);
    const getSpy = vi
      .spyOn(defaultArtworkCatalogue, "get")
      .mockResolvedValue([forestAsset]);

    const { controller, repository } = await createSoloHarness();
    expect(await controller.openSession("vault-solo", "sess-solo")).toBe(true);
    expect(getSpy).toHaveBeenCalledOnce();

    await controller.submitPlayAction("Follow the pine trail");
    expect(peekSpy).toHaveBeenCalled();
    expect(controller.lastSaveError).toBeNull();

    const committed = controller.session!;
    expect(committed.turns).toHaveLength(1);
    expect(committed.artwork).toMatchObject({
      associations: [
        {
          subject: { kind: "place", id: "place-forest" },
          association: {
            automatic: {
              assetId: "forest-default-1",
              assignedOnTurnId: committed.turns[0]!.id,
            },
          },
        },
      ],
    });

    const reloaded = await repository.load("vault-solo", "sess-solo");
    expect(reloaded.condition).toBe("normal");
    if (reloaded.condition !== "normal")
      throw new Error("Expected normal load");
    expect(reloaded.session.artwork).toEqual(committed.artwork);

    await controller.closeSession();
    await controller.destroy();
  });

  it("uses explicit deps.artworkCatalogue override and leaves warmArtworkCatalogue as a no-op unless supplied", async () => {
    const overrideAsset = makeAsset("forest-override-1", "forest");
    mockArtworkState(true, true);
    const defaultPeek = vi.spyOn(defaultArtworkCatalogue, "peek");
    const defaultGet = vi
      .spyOn(defaultArtworkCatalogue, "get")
      .mockResolvedValue([makeAsset("forest-unused", "forest")]);
    const overrideCatalogue = vi.fn(() => [overrideAsset]);

    const { controller } = await createSoloHarness({
      artworkCatalogue: overrideCatalogue,
    });
    expect(await controller.openSession("vault-solo", "sess-solo")).toBe(true);
    expect(defaultGet).not.toHaveBeenCalled();

    await controller.submitPlayAction("Follow the pine trail");
    expect(overrideCatalogue).toHaveBeenCalledOnce();
    expect(defaultPeek).not.toHaveBeenCalled();
    expect(defaultGet).not.toHaveBeenCalled();
    expect(
      controller.session?.artwork?.associations[0]?.association.automatic
        ?.assetId,
    ).toBe("forest-override-1");

    await controller.closeSession();
    await controller.destroy();

    const customWarmer = vi.fn();
    const withWarmer = await createSoloHarness({
      artworkCatalogue: () => [],
      warmArtworkCatalogue: customWarmer,
    });
    expect(
      await withWarmer.controller.openSession("vault-solo", "sess-solo"),
    ).toBe(true);
    expect(customWarmer).toHaveBeenCalledOnce();

    await withWarmer.controller.closeSession();
    await withWarmer.controller.destroy();
  });

  it("commits turns cleanly without error when catalogue rejects or adventureArtwork is disabled", async () => {
    mockArtworkState(true, true);
    vi.spyOn(defaultArtworkCatalogue, "peek").mockReturnValue(null);
    const rejectingGet = vi
      .spyOn(defaultArtworkCatalogue, "get")
      .mockRejectedValue(new Error("catalogue unavailable"));

    const rejecting = await createSoloHarness();
    expect(
      await rejecting.controller.openSession("vault-solo", "sess-solo"),
    ).toBe(true);
    await rejecting.controller.submitPlayAction("Inspect the ridge");

    expect(rejectingGet).toHaveBeenCalledTimes(2);
    expect(rejecting.controller.lastSaveError).toBeNull();
    expect(rejecting.controller.recovery).toBeNull();
    expect(rejecting.controller.session?.revision).toBe(2);
    expect(rejecting.controller.session?.turns).toHaveLength(1);
    expect(rejecting.controller.session?.artwork).toBeUndefined();

    await rejecting.controller.closeSession();
    await rejecting.controller.destroy();

    vi.restoreAllMocks();
    mockArtworkState(false, true);
    vi.spyOn(defaultArtworkCatalogue, "peek").mockReturnValue(null);
    const disabledGet = vi.spyOn(defaultArtworkCatalogue, "get");

    const disabled = await createSoloHarness();
    expect(
      await disabled.controller.openSession("vault-solo", "sess-solo"),
    ).toBe(true);
    await disabled.controller.submitPlayAction("Inspect the ridge");

    expect(disabledGet).not.toHaveBeenCalled();
    expect(disabled.controller.lastSaveError).toBeNull();
    expect(disabled.controller.recovery).toBeNull();
    expect(disabled.controller.session?.revision).toBe(2);
    expect(disabled.controller.session?.turns).toHaveLength(1);
    expect(disabled.controller.session?.artwork).toBeUndefined();

    await disabled.controller.closeSession();
    await disabled.controller.destroy();

    // Non-empty cached catalogue while adventureArtwork flag is disabled
    vi.restoreAllMocks();
    mockArtworkState(false, true);
    vi.spyOn(defaultArtworkCatalogue, "peek").mockReturnValue([
      makeAsset("forest-cached-disabled", "forest"),
    ]);
    const cachedDisabledGet = vi.spyOn(defaultArtworkCatalogue, "get");

    const cachedDisabled = await createSoloHarness();
    expect(
      await cachedDisabled.controller.openSession("vault-solo", "sess-solo"),
    ).toBe(true);
    await cachedDisabled.controller.submitPlayAction("Inspect the ridge");

    expect(cachedDisabledGet).not.toHaveBeenCalled();
    expect(cachedDisabled.controller.lastSaveError).toBeNull();
    expect(cachedDisabled.controller.recovery).toBeNull();
    expect(cachedDisabled.controller.session?.revision).toBe(2);
    expect(cachedDisabled.controller.session?.turns).toHaveLength(1);
    expect(cachedDisabled.controller.session?.artwork).toBeUndefined();
    const cachedDisabledReloaded = await cachedDisabled.repository.load(
      "vault-solo",
      "sess-solo",
    );
    expect(cachedDisabledReloaded.condition).toBe("normal");
    if (cachedDisabledReloaded.condition !== "normal")
      throw new Error("Expected normal load");
    expect(cachedDisabledReloaded.session.artwork).toBeUndefined();

    await cachedDisabled.controller.closeSession();
    await cachedDisabled.controller.destroy();

    // Flag disabled mid-flight while deferred catalogue load resolves
    vi.restoreAllMocks();
    let flagEnabled = true;
    vi.spyOn(featureFlags, "isEnabled").mockImplementation(
      (flag) => flag === "adventureArtwork" && flagEnabled,
    );
    vi.spyOn(artworkPreferences, "enabled", "get").mockReturnValue(true);
    vi.spyOn(defaultArtworkCatalogue, "peek").mockReturnValue(null);
    let resolveTurnGet!: (assets: ArtworkAsset[]) => void;
    const midFlightGet = vi
      .spyOn(defaultArtworkCatalogue, "get")
      .mockResolvedValueOnce([])
      .mockImplementationOnce(
        () =>
          new Promise<ArtworkAsset[]>((resolve) => {
            resolveTurnGet = resolve;
          }),
      );

    const midFlight = await createSoloHarness();
    expect(
      await midFlight.controller.openSession("vault-solo", "sess-solo"),
    ).toBe(true);
    const turnPromise =
      midFlight.controller.submitPlayAction("Inspect the ridge");
    await vi.waitFor(() => expect(midFlightGet).toHaveBeenCalledTimes(2));
    flagEnabled = false;
    resolveTurnGet([makeAsset("forest-deferred-disabled", "forest")]);
    await turnPromise;

    expect(midFlight.controller.lastSaveError).toBeNull();
    expect(midFlight.controller.session?.revision).toBe(2);
    expect(midFlight.controller.session?.turns).toHaveLength(1);
    expect(midFlight.controller.session?.artwork).toBeUndefined();

    await midFlight.controller.closeSession();
    await midFlight.controller.destroy();
  });

  it("skips warming when artwork is disabled or catalogue is already loaded", async () => {
    // Flag disabled
    mockArtworkState(false, true);
    vi.spyOn(defaultArtworkCatalogue, "peek").mockReturnValue(null);
    const flagOffGet = vi.spyOn(defaultArtworkCatalogue, "get");
    const flagOff = await createSoloHarness();
    expect(
      await flagOff.controller.openSession("vault-solo", "sess-solo"),
    ).toBe(true);
    expect(flagOffGet).not.toHaveBeenCalled();
    await flagOff.controller.closeSession();
    await flagOff.controller.destroy();

    // Preference disabled
    vi.restoreAllMocks();
    mockArtworkState(true, false);
    vi.spyOn(defaultArtworkCatalogue, "peek").mockReturnValue(null);
    const prefOffGet = vi.spyOn(defaultArtworkCatalogue, "get");
    const prefOff = await createSoloHarness();
    expect(
      await prefOff.controller.openSession("vault-solo", "sess-solo"),
    ).toBe(true);
    expect(prefOffGet).not.toHaveBeenCalled();
    await prefOff.controller.closeSession();
    await prefOff.controller.destroy();

    // Already loaded in cache
    vi.restoreAllMocks();
    mockArtworkState(true, true);
    vi.spyOn(defaultArtworkCatalogue, "peek").mockReturnValue([
      makeAsset("forest-cached-1", "forest"),
    ]);
    const cachedGet = vi.spyOn(defaultArtworkCatalogue, "get");
    const cached = await createSoloHarness();
    expect(await cached.controller.openSession("vault-solo", "sess-solo")).toBe(
      true,
    );
    expect(cachedGet).not.toHaveBeenCalled();
    await cached.controller.closeSession();
    await cached.controller.destroy();
  });
});
