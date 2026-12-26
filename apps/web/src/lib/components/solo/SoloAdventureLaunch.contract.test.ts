/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeAdventureJsonHash,
  entrySceneId,
  type AdventureJsonV1,
  type AdventureTurnProposal,
} from "@codex/adventure-engine";
import { generateAdventureLocal } from "generator-engine";
import referenceRaw from "../../../../static/schemas/adventure-json/examples/reference-one-shot.v1.json";
import { AdventureControlCoordinator } from "#lib/services/adventure/adventure-control-coordinator.js";
import { AdventureControlAuthority } from "#lib/services/adventure/adventure-control-lease.js";
import { AdventurePackageContextCache } from "#lib/services/adventure/adventure-package-context.js";
import { AdventurePackageRepository } from "#lib/services/adventure/adventure-package-storage.js";
import { AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import { compileAdventureForExport } from "#lib/services/adventure/compiled-adventure-package.js";
import { PendingAdventurePackageService } from "#lib/services/adventure/pending-adventure-package.js";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import SoloAdventureCatalog from "./SoloAdventureCatalog.svelte";
import { SoloAdventureSaveStore } from "./solo-adventure-saves.js";
import { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
import { parseSoloLaunchIntent } from "./solo-adventure-launch.js";
import type { SoloAiSettingsPort } from "./solo-adventure-eligibility.js";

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

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

function openingProposal(narration: string): AdventureTurnProposal {
  return {
    kind: "complete",
    narration,
    visiblePatch: {
      location: { text: "The Ferry Landing", source: "provisional" },
      situation: { text: "The mill stands silent.", source: "provisional" },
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
    suggestedActions: ["Greet Maren", "Check the jetty", "Walk to the mill"],
  };
}

function createHarness(
  shared: {
    root: FileSystemDirectoryHandle;
    db: ReturnType<typeof createMemoryDb>;
    storage: ReturnType<typeof createMemoryStorage>;
    vaultDirs: Map<string, FileSystemDirectoryHandle>;
    clockMs: number;
    seq: number;
    vaultSeq: number;
  },
  overrides: {
    fetchPublished?: (
      id: string,
    ) => Promise<{ ok: true; raw: unknown } | { ok: false; error: string }>;
    generate?: ReturnType<typeof vi.fn>;
  } = {},
) {
  const clock = { now: () => (shared.clockMs += 10) };
  const ids = { uuid: () => `l-${++shared.seq}` };
  const resolveVaultRoot = async (vaultId: string) => {
    const existing = shared.vaultDirs.get(vaultId);
    if (existing) return existing;
    const created = createMemoryDirectory();
    shared.vaultDirs.set(vaultId, created);
    return created;
  };
  const withPackagePinLock = async <T>(
    _vaultId: string,
    _hash: string,
    work: () => Promise<T>,
  ): Promise<T> => work();
  const packageRepository = new AdventurePackageRepository(resolveVaultRoot);
  packageRepository.setPackagePinCoordination(
    withPackagePinLock,
    async () => new Set<string>(),
  );
  const repository = new AdventureSessionRepository(resolveVaultRoot, {
    clock,
    idGenerator: ids,
    withPackagePinLock,
    hasApprovedPackage: async (vaultId, hash) =>
      (await packageRepository.loadStored(vaultId, hash)) !== null,
  });
  const packages = new AdventurePackageContextCache(
    (vaultId, hash) => packageRepository.loadStored(vaultId, hash),
    (vaultId, pkgId, excluded) =>
      packageRepository.hasOtherApprovedVersion(vaultId, pkgId, excluded),
  );
  const authority = new AdventureControlAuthority(
    shared.db as never,
    clock,
    ids,
  );
  const pendingPackages = new PendingAdventurePackageService(
    shared.storage,
    ids,
  );
  const saveStore = new SoloAdventureSaveStore({
    storage: shared.storage,
    durableIndex: null,
    repository,
    createVault: async () => {
      const id = `vault-solo-${++shared.vaultSeq}`;
      await resolveVaultRoot(id);
      return id;
    },
    hasVault: async (vaultId) => shared.vaultDirs.has(vaultId),
    isGuest: () => false,
  });
  const generate =
    overrides.generate ??
    vi.fn(async () => openingProposal("Mist curls across the ferry landing."));
  const settings: SoloAiSettingsPort = {
    apiKey: null,
    effectiveApiKey: null,
    modelName: "gemini-3.5-flash-lite",
    connectionMode: "system-proxy",
    setKey: vi.fn(async () => {}),
    clearKey: vi.fn(async () => {}),
  };
  const controller = new SoloAdventureSessionController({
    repository,
    authority,
    coordinator: new AdventureControlCoordinator(authority, () => null),
    packages,
    packageRepository,
    pendingPackages,
    saveStore,
    generation: { generate },
    policy: { aiDisabled: false, toggleAiDisabled() {} },
    settings,
    idGenerator: () => `l-${++shared.seq}`,
    now: () => "2026-12-20T06:00:00.000Z",
    isGuest: () => false,
    isStorageAiEnabled: () => true,
    isOnline: () => true,
    bootstrapStorage: async () => {},
    clearGenerationInteraction: async () => {},
    confirmGenerationInteraction: async () => {},
    fetchPublished:
      overrides.fetchPublished ??
      (async (packageId) =>
        packageId === "the-last-grind"
          ? { ok: true, raw: referenceRaw }
          : { ok: false, error: "Not found" }),
  });
  return {
    controller,
    repository,
    packageRepository,
    pendingPackages,
    saveStore,
    generate,
  };
}

function makeShared() {
  return {
    root: createMemoryDirectory(),
    db: createMemoryDb(),
    storage: createMemoryStorage(),
    vaultDirs: new Map<string, FileSystemDirectoryHandle>(),
    clockMs: 15_000,
    seq: 0,
    vaultSeq: 0,
  };
}

describe("SoloAdventure launch contract (#6112)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("launches a published package to its entry scene, distinguishes premises, and handles repeated/changed launches", async () => {
    const shared = makeShared();
    const first = createHarness(shared);
    await first.controller.boot();
    first.controller.openChooser();

    const view = render(SoloAdventureCatalog, {
      props: { controller: first.controller },
    });

    // Clearly distinguish Playable package vs Premise, with zero spoilers
    const pkgCard = screen.getByTestId("solo-package-card-the-last-grind");
    expect(pkgCard.textContent).toContain("Playable package");
    expect(
      screen.getByTestId("solo-premise-card-harbor-watch").textContent,
    ).toContain("Premise");
    const secretText = (referenceRaw as unknown as AdventureJsonV1).secrets[0]
      ?.text;
    if (secretText) {
      expect(pkgCard.textContent).not.toContain(secretText);
    }

    // Unacknowledged launch must NOT call AI generation
    await fireEvent.click(
      screen.getByTestId("solo-catalog-play-the-last-grind"),
    );
    await waitFor(() => {
      expect(first.controller.handoffError).toContain("AI disclosure");
    });
    expect(first.generate).not.toHaveBeenCalled();

    // Acknowledge AI disclosure and open package launch Character Picker
    await fireEvent.click(
      screen.getByTestId("solo-catalog-ai-disclosure-checkbox"),
    );
    await fireEvent.click(
      screen.getByTestId("solo-catalog-play-the-last-grind"),
    );
    await waitFor(() => {
      expect(screen.getByTestId("solo-consent-launch-card")).toBeTruthy();
    });
    expect(first.generate).not.toHaveBeenCalled();
    expect(
      screen
        .getByTestId("solo-pkg-preset-kaelen-ward")
        .getAttribute("aria-pressed"),
    ).toBe("true");
    await fireEvent.click(screen.getByTestId("solo-consent-continue"));
    await waitFor(() => {
      expect(first.controller.status).toBe("playing");
    });
    expect(first.generate).toHaveBeenCalledOnce();
    expect(first.controller.session?.playerCharacter.name).toBe("Kaelen Ward");
    expect(first.controller.session?.sourcePackage?.packageId).toBe(
      "the-last-grind",
    );
    expect(first.controller.session?.packageProgress?.sceneId).toBe(
      entrySceneId(referenceRaw as unknown as AdventureJsonV1),
    );
    const savedSessionId = first.controller.session!.id;
    view.unmount();

    // Relaunching a changed version offers Resume vs Start fresh
    const modified = {
      ...(referenceRaw as unknown as AdventureJsonV1),
      description: "Revised edition of the village mill one-shot.",
    };
    const second = createHarness(shared, {
      fetchPublished: async () => ({ ok: true, raw: modified }),
    });
    await second.controller.boot({
      incomingLaunch: { kind: "published", packageId: "the-last-grind" },
    });
    expect(second.controller.handoffPrompt?.match.kind).toBe("changed-version");
    expect(second.generate).not.toHaveBeenCalled();
    await second.controller.confirmHandoffResume();
    expect(second.controller.session?.id).toBe(savedSessionId);
  });

  it("launches a generated adventure handoff once and resumes on refresh without duplicate generation", async () => {
    const shared = makeShared();
    const generated = generateAdventureLocal({
      genre: "Classic Fantasy",
      scale: "One-Shot (Single Session)",
      prepMode: "full",
    }) as GeneratorOutput;
    const compiled = await compileAdventureForExport(generated);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const first = createHarness(shared);
    const staged = first.pendingPackages.stage(
      compiled.package,
      "adventure-generator",
      "tok-gen-1",
    );
    expect(staged.ok).toBe(true);

    const intent = parseSoloLaunchIntent(
      new URLSearchParams({ launch: "pending" }),
    );
    first.controller.setAiDisclosureAccepted(true);
    await first.controller.boot({ incomingLaunch: intent });
    expect(first.controller.pendingLaunchConsent?.pkg.id).toBe(
      compiled.package.id,
    );
    expect(first.generate).not.toHaveBeenCalled();
    expect(await first.controller.continuePendingPackageLaunch()).toBe(true);
    expect(first.controller.status).toBe("playing");
    expect(first.generate).toHaveBeenCalledOnce();
    const sessionId = first.controller.session!.id;
    const vaultId = first.controller.session!.vaultId;
    const expectedHash = await computeAdventureJsonHash(compiled.package);
    expect(first.controller.session?.sourcePackage?.hash).toBe(expectedHash);

    // Simulate refresh at ?launch=pending WITHOUT restaging the cleared payload
    const refreshed = createHarness(shared);
    await refreshed.controller.boot({ incomingLaunch: intent });
    expect(refreshed.controller.status).toBe("playing");
    expect(refreshed.controller.session?.vaultId).toBe(vaultId);
    expect(refreshed.controller.session?.id).toBe(sessionId);
    expect(refreshed.generate).not.toHaveBeenCalled();
  });

  it("stays safely inside solo view for invalid URLs, unavailable packages, and missing pinned packages", async () => {
    const shared = makeShared();
    const bad = createHarness(shared);
    await bad.controller.boot({
      incomingLaunch: parseSoloLaunchIntent(
        new URLSearchParams({ apiKey: "secret-key-999" }),
      ),
    });
    expect(bad.controller.chooserOpen).toBe(true);
    expect(bad.controller.handoffError).toContain(
      "cannot be passed in the URL",
    );
    expect(bad.controller.handoffError).not.toContain("secret-key-999");

    // Start a real package run, then delete its stored package file -> fails closed
    bad.controller.setAiDisclosureAccepted(true);
    await bad.controller.launchPublishedAdventure("the-last-grind");
    expect(bad.controller.pendingLaunchConsent?.pkg.id).toBe("the-last-grind");
    await bad.controller.continuePendingPackageLaunch();
    expect(bad.controller.status).toBe("playing");
    const vaultId = bad.controller.session!.vaultId;
    const sessionId = bad.controller.session!.id;
    await bad.controller.closeSession();
    shared.vaultDirs.get(vaultId); // replace package file lookup with empty dir
    const missingPkgHarness = createHarness(shared);
    vi.spyOn(
      missingPkgHarness.packageRepository,
      "loadStored",
    ).mockResolvedValue(null);
    // Use repository directly via custom controller with missing pin
    const brokenPkgCache = new AdventurePackageContextCache(
      async () => null,
      async () => false,
    );
    const checkController = new SoloAdventureSessionController({
      repository: missingPkgHarness.repository,
      packages: brokenPkgCache,
      packageRepository: missingPkgHarness.packageRepository,
      pendingPackages: missingPkgHarness.pendingPackages,
      saveStore: missingPkgHarness.saveStore,
      policy: { aiDisabled: false, toggleAiDisabled() {} },
      settings: {
        apiKey: null,
        effectiveApiKey: null,
        modelName: "gemini-3.5-flash-lite",
        connectionMode: "system-proxy",
        setKey: vi.fn(async () => {}),
        clearKey: vi.fn(async () => {}),
      },
      bootstrapStorage: async () => {},
      isGuest: () => false,
      isStorageAiEnabled: () => true,
      isOnline: () => true,
    });
    await checkController.openSession(vaultId, sessionId);
    expect(checkController.status).toBe("error");
    expect(checkController.loadError).toContain("unavailable on this device");
  });

  it("gates pending handoff and premise starters on AI disclosure and aborts launch on closeChooser", async () => {
    const shared = makeShared();
    const generated = generateAdventureLocal({
      genre: "Classic Fantasy",
      scale: "One-Shot (Single Session)",
      prepMode: "full",
    }) as GeneratorOutput;
    const compiled = await compileAdventureForExport(generated);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    // 1. ?launch=pending before disclosure keeps pendingLaunchConsent without calling AI
    const gated = createHarness(shared);
    gated.pendingPackages.stage(
      compiled.package,
      "adventure-generator",
      "tok-consent-1",
    );
    await gated.controller.boot({ incomingLaunch: { kind: "pending" } });
    expect(gated.generate).not.toHaveBeenCalled();
    expect(gated.controller.chooserOpen).toBe(true);
    expect(gated.controller.pendingLaunchConsent?.pkg.id).toBe(
      compiled.package.id,
    );

    // Premise starter without disclosure also stays in chooser without calling AI
    const premiseBlocked =
      await gated.controller.launchPremiseStarter("iron-road");
    expect(premiseBlocked).toBe(false);
    expect(gated.controller.chooserOpen).toBe(true);
    expect(gated.generate).not.toHaveBeenCalled();

    // Accepting disclosure and continuing starts the staged generated package
    gated.controller.setAiDisclosureAccepted(true);
    const launched = await gated.controller.continuePendingPackageLaunch();
    expect(launched).toBe(true);
    expect(gated.controller.status).toBe("playing");
    expect(gated.generate).toHaveBeenCalledOnce();

    // 2. Closing chooser during an in-flight published fetch aborts without starting
    let releaseFetch!: (val: { ok: true; raw: unknown }) => void;
    const fetchGate = new Promise<{ ok: true; raw: unknown }>((resolve) => {
      releaseFetch = resolve;
    });
    const aborted = createHarness(shared, {
      fetchPublished: () => fetchGate,
    });
    await aborted.controller.boot();
    aborted.controller.openChooser();
    aborted.controller.setAiDisclosureAccepted(true);
    const launchPromise =
      aborted.controller.launchPublishedAdventure("the-last-grind");
    aborted.controller.closeChooser();
    releaseFetch({ ok: true, raw: referenceRaw });
    expect(await launchPromise).toBe(false);
    expect(aborted.generate).not.toHaveBeenCalled();
    expect(aborted.controller.status).toBe("ready");
  });

  it("cancels a slow confirmHandoffResume via dismissHandoff/closeChooser and matches active package saves beyond 100 entries (#6163)", async () => {
    const shared = makeShared();

    // Seed an active package run first
    const first = createHarness(shared);
    first.controller.setAiDisclosureAccepted(true);
    await first.controller.launchPublishedAdventure("the-last-grind");
    expect(await first.controller.continuePendingPackageLaunch()).toBe(true);
    const targetVaultId = first.controller.session!.vaultId;
    const targetSessionId = first.controller.session!.id;
    await first.controller.closeSession();

    // Seed 110 newer unrelated solo vaults so the active package run sits past 100 saves
    const bulkStore = createHarness(shared);
    for (let i = 0; i < 110; i += 1) {
      const vaultId = `vault-bulk-${String(i).padStart(3, "0")}`;
      const dir = createMemoryDirectory();
      shared.vaultDirs.set(vaultId, dir);
      bulkStore.saveStore.registerSoloVault(vaultId);
    }

    // Re-launching the package still finds the active run via indexed lookup without draining UI pagination
    const second = createHarness(shared);
    await second.controller.boot({
      incomingLaunch: { kind: "published", packageId: "the-last-grind" },
    });
    expect(second.controller.handoffPrompt?.match.item.vaultId).toBe(
      targetVaultId,
    );
    expect(second.controller.handoffPrompt?.match.item.entry.id).toBe(
      targetSessionId,
    );
    expect(second.controller.savedAdventures.length).toBeLessThanOrEqual(20);

    // Pausing open during confirmHandoffResume and cancelling via dismissHandoff never opens the session
    let releaseOpen!: () => void;
    let openStarted!: () => void;
    const openReady = new Promise<void>((resolve) => {
      openStarted = resolve;
    });
    const origOpen = second.controller.manager.open.bind(
      second.controller.manager,
    );
    vi.spyOn(second.controller.manager, "open").mockImplementationOnce(
      async (v, s, isCurrent) => {
        openStarted();
        await new Promise<void>((resolve) => {
          releaseOpen = resolve;
        });
        return origOpen(v, s, isCurrent);
      },
    );

    const resumePromise = second.controller.confirmHandoffResume();
    await openReady;
    expect(second.controller.resumingHandoff).toBe(true);
    second.controller.dismissHandoff();
    expect(second.controller.resumingHandoff).toBe(false);
    expect(second.controller.handoffPrompt).toBeNull();
    releaseOpen();

    expect(await resumePromise).toBe(false);
    expect(second.controller.status).toBe("ready");
    expect(second.controller.session).toBeNull();

    // Cancelling during post-activation loadSourcePackage() also releases manager session & lease
    const third = createHarness(shared);
    await third.controller.boot({
      incomingLaunch: { kind: "published", packageId: "the-last-grind" },
    });
    expect(third.controller.handoffPrompt?.match.item.entry.id).toBe(
      targetSessionId,
    );

    let releasePkgLoad!: () => void;
    let pkgLoadStarted!: () => void;
    const pkgLoadReady = new Promise<void>((resolve) => {
      pkgLoadStarted = resolve;
    });
    const origLoadPkg = third.controller.manager.loadSourcePackage.bind(
      third.controller.manager,
    );
    vi.spyOn(
      third.controller.manager,
      "loadSourcePackage",
    ).mockImplementationOnce(async () => {
      pkgLoadStarted();
      await new Promise<void>((resolve) => {
        releasePkgLoad = resolve;
      });
      return origLoadPkg();
    });

    const lateCancelResume = third.controller.confirmHandoffResume();
    await pkgLoadReady;
    // Manager has already activated session and acquired lease here
    expect(third.controller.manager.session?.id).toBe(targetSessionId);
    third.controller.dismissHandoff();
    releasePkgLoad();

    expect(await lateCancelResume).toBe(false);
    expect(third.controller.status).toBe("ready");
    expect(third.controller.manager.session).toBeNull();

    // Another tab can immediately acquire write control (lease was released)
    const otherTab = createHarness(shared);
    expect(
      await otherTab.controller.openSession(targetVaultId, targetSessionId),
    ).toBe(true);
    expect(otherTab.controller.manager.readOnly).toBe(false);
    await otherTab.controller.destroy();

    // Cancelling during package load then reopening the SAME session before that load settles keeps the session open
    const fourth = createHarness(shared);
    await fourth.controller.boot({
      incomingLaunch: { kind: "published", packageId: "the-last-grind" },
    });
    let releaseFirstPkgLoad!: () => void;
    let firstPkgLoadStarted!: () => void;
    const firstPkgLoadReady = new Promise<void>((resolve) => {
      firstPkgLoadStarted = resolve;
    });
    const origLoadPkg4 = fourth.controller.manager.loadSourcePackage.bind(
      fourth.controller.manager,
    );
    vi.spyOn(
      fourth.controller.manager,
      "loadSourcePackage",
    ).mockImplementationOnce(async () => {
      firstPkgLoadStarted();
      await new Promise<void>((resolve) => {
        releaseFirstPkgLoad = resolve;
      });
      return origLoadPkg4();
    });

    const firstResume = fourth.controller.confirmHandoffResume();
    await firstPkgLoadReady;
    fourth.controller.dismissHandoff();

    // Immediately reopen the SAME session before the cancelled loadSourcePackage() resolves
    const reopenOk = await fourth.controller.openSession(
      targetVaultId,
      targetSessionId,
    );
    expect(reopenOk).toBe(true);
    expect(fourth.controller.status).toBe("playing");
    expect(fourth.controller.sourcePackage).not.toBeNull();

    releaseFirstPkgLoad();
    expect(await firstResume).toBe(false);
    expect(fourth.controller.status).toBe("playing");
    expect(fourth.controller.manager.session?.id).toBe(targetSessionId);
    expect(fourth.controller.manager.readOnly).toBe(false);
    await fourth.controller.destroy();

    // Reopening the same session while cancelled-resume close() is in flight awaits cleanup and stays open
    const fifth = createHarness(shared);
    await fifth.controller.boot({
      incomingLaunch: { kind: "published", packageId: "the-last-grind" },
    });
    let releaseClose!: () => void;
    let closeStarted!: () => void;
    const closeReady = new Promise<void>((resolve) => {
      closeStarted = resolve;
    });
    const origClose5 = fifth.controller.manager.close.bind(
      fifth.controller.manager,
    );
    vi.spyOn(fifth.controller.manager, "close").mockImplementationOnce(
      async () => {
        closeStarted();
        await new Promise<void>((resolve) => {
          releaseClose = resolve;
        });
        return origClose5();
      },
    );
    let releasePkg5!: () => void;
    let pkg5Started!: () => void;
    const pkg5Ready = new Promise<void>((resolve) => {
      pkg5Started = resolve;
    });
    const origLoadPkg5 = fifth.controller.manager.loadSourcePackage.bind(
      fifth.controller.manager,
    );
    vi.spyOn(
      fifth.controller.manager,
      "loadSourcePackage",
    ).mockImplementationOnce(async () => {
      pkg5Started();
      await new Promise<void>((resolve) => {
        releasePkg5 = resolve;
      });
      return origLoadPkg5();
    });

    const resume5 = fifth.controller.confirmHandoffResume();
    await pkg5Ready;
    fifth.controller.dismissHandoff();
    releasePkg5();
    await closeReady;

    const reopenDuringClose = fifth.controller.openSession(
      targetVaultId,
      targetSessionId,
    );
    releaseClose();
    expect(await resume5).toBe(false);
    expect(await reopenDuringClose).toBe(true);
    expect(fifth.controller.status).toBe("playing");
    expect(fifth.controller.manager.session?.id).toBe(targetSessionId);
    expect(fifth.controller.manager.readOnly).toBe(false);
    await fifth.controller.destroy();
  });
});
