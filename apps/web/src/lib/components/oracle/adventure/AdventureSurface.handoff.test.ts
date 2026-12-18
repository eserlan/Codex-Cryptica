/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AdventureJsonV1Schema,
  type AdventureJsonV1,
} from "@codex/adventure-engine";
import {
  PENDING_ADVENTURE_PACKAGE_KEY,
  pendingAdventurePackageService,
} from "#lib/services/adventure/pending-adventure-package.js";

const env = vi.hoisted(() => ({
  vaultReady: true,
  activeVaultId: "vault-1",
  isGuest: false,
  adventureManager: null as any,
  loadAdventureManager: vi.fn(),
  saveApprovedPackage: vi.fn(),
  loadStoredPackage: vi.fn(async () => null as any),
  listApprovedPackages: vi.fn(async () => []),
  notify: vi.fn(),
}));

vi.mock("./AdventureFocusPlay.svelte", async () => ({
  default: (await import("./__fixtures__/FocusPlayStub.svelte")).default,
}));
vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: { worldThemeId: "fantasy" },
}));
vi.mock("#lib/app/init/cloud-backup-config.js", () => ({
  ensureAdventureBackupChangeListener: vi.fn(async () => {}),
}));
vi.mock("#lib/stores/oracle.svelte.js", () => ({
  oracle: {
    vault: {
      get isInitialized() {
        return env.vaultReady;
      },
      get activeVaultId() {
        return env.activeVaultId;
      },
      entities: {},
      allEntities: [],
      getSpecificVaultHandle: vi.fn(),
    },
    get adventure() {
      return null;
    },
    loadAdventureManager: env.loadAdventureManager,
  },
}));
vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    isInitialized: true,
    entities: {},
    allEntities: [],
    get activeVaultId() {
      return env.activeVaultId;
    },
    status: "ready",
    get isGuest() {
      return env.isGuest;
    },
  },
}));
vi.mock("#lib/stores/calendar.svelte.js", () => ({
  calendarStore: { getSnapshot: () => ({ config: {} }) },
}));
vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    openIntentGeneratorWorkflow: vi.fn(),
    openGeneratorWorkflow: vi.fn(),
  },
}));
vi.mock("#lib/services/adventure/adventure-session-repository.js", () => ({
  adventureSessionRepository: {
    setRootResolver: vi.fn(),
    setApprovedPackageLookup: vi.fn(),
    list: vi.fn(async () => ({ effectiveActiveId: null, entries: [] })),
  },
}));
vi.mock("#lib/services/adventure/adventure-package-storage.js", () => ({
  adventurePackageRepository: {
    setRootResolver: vi.fn(),
    setPackagePinCoordination: vi.fn(),
    saveApproved: env.saveApprovedPackage,
    saveApprovedJson: env.saveApprovedPackage,
    loadStored: env.loadStoredPackage,
    removeApproved: vi.fn(),
    listApproved: env.listApprovedPackages,
  },
}));
vi.mock(
  "#lib/services/adventure/adventure-context-service.js",
  async (importOriginal) => ({
    ...(await importOriginal()),
    adventureContextService: { setResolver: vi.fn() },
  }),
);
vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: { notify: env.notify, confirm: vi.fn() },
}));
vi.mock("#lib/stores/oracle/rumour-adventure-handoff.svelte.js", () => ({
  rumourAdventureHandoff: {
    forVault: () => null,
    clear: vi.fn(),
    cancel: vi.fn(() => false),
  },
}));

import { createSubscriber } from "svelte/reactivity";
import AdventureSurface from "./AdventureSurface.svelte";

const samplePackage: AdventureJsonV1 = AdventureJsonV1Schema.parse({
  formatVersion: "adventure-json/v1",
  id: "sunken-bell",
  title: "The Sunken Bell",
  version: "1.0.0",
  premise: {
    background: "Storm waters expose a submerged spire.",
    hook: "Recover the harbourmaster's seal before high tide.",
  },
  source: { title: "The Sunken Bell" },
  system: { name: "System-Agnostic TTRPG" },
  locations: [
    {
      id: "loc-jetty",
      name: "Silt Jetty",
      summary: "Timber pilings coated in black kelp.",
      visibility: "player-visible",
      epistemicStatus: "explicit",
    },
  ],
  actors: [],
  factions: [],
  scenes: [
    {
      id: "scene-opening",
      title: "Opening: The Sunken Bell",
      summary: "Water laps over the stone causeway.",
      locationId: "loc-jetty",
      visibility: "player-visible",
      epistemicStatus: "explicit",
    },
  ],
  encounters: [],
  clues: [],
  rumours: [],
  items: [],
  secrets: [],
  endings: [],
  unresolved: [],
});

describe("AdventureSurface pending package handoff", () => {
  beforeEach(() => {
    localStorage.clear();
    env.vaultReady = true;
    env.activeVaultId = "vault-1";
    env.isGuest = false;
    env.notify.mockReset();
    const hash = "d".repeat(64);
    env.saveApprovedPackage.mockReset();
    env.saveApprovedPackage.mockResolvedValue({
      status: "created",
      path: `.codex/adventures/packages/${hash}.json`,
      hash,
      package: samplePackage,
    });
    env.loadStoredPackage.mockReset();
    env.loadStoredPackage.mockResolvedValue(null);
    env.listApprovedPackages.mockReset();
    env.listApprovedPackages.mockResolvedValue([]);
    let activeSession: any = null;
    let notifySessionChange = () => {};
    const subscribeSession = createSubscriber((update) => {
      notifySessionChange = update;
      return () => {};
    });
    env.adventureManager = {
      get session() {
        subscribeSession();
        return activeSession;
      },
      set session(val: any) {
        activeSession = val;
        notifySessionChange();
      },
      openActive: vi.fn(async () => Boolean(activeSession)),
      open: vi.fn(async () => {}),
      end: vi.fn(async () => {
        env.adventureManager.session = null;
      }),
      close: vi.fn(async () => {
        env.adventureManager.session = null;
      }),
      resumeArchived: vi.fn(async () => {}),
      setWorldEntryRumourGenerator: vi.fn(),
      readOnly: false,
      switchTo: vi.fn(),
      linkPlaceRecord: vi.fn(),
      provisionalFacts: [],
      transcript: { turns: [], recap: "" },
      phase: "idle",
      pendingRoll: null,
      errorMessage: null,
      streamedNarration: "",
      busy: false,
      oocExchanges: [],
      oocGenerating: false,
    };
    env.loadAdventureManager.mockReset();
    env.loadAdventureManager.mockResolvedValue(env.adventureManager);
  });

  it("saves a staged package to the owner Vault and opens the prefilled start screen when idle", async () => {
    pendingAdventurePackageService.stage(samplePackage, "adventure-generator");
    render(AdventureSurface);

    await waitFor(() => {
      expect(env.saveApprovedPackage).toHaveBeenCalledWith(
        "vault-1",
        expect.objectContaining({ id: "sunken-bell" }),
      );
    });
    expect(await screen.findByDisplayValue("The Sunken Bell")).toBeTruthy();
    await waitFor(() => {
      expect(localStorage.getItem(PENDING_ADVENTURE_PACKAGE_KEY)).toBeNull();
    });
  });

  it("keeps the staged package intact and shows Export .v1.json in Guest mode", async () => {
    env.isGuest = true;
    pendingAdventurePackageService.stage(samplePackage, "adventure-generator");
    render(AdventureSurface);

    expect(
      await screen.findByTestId("pending-package-guest-notice"),
    ).toBeTruthy();
    expect(env.saveApprovedPackage).not.toHaveBeenCalled();
    expect(localStorage.getItem(PENDING_ADVENTURE_PACKAGE_KEY)).toBeTruthy();

    await fireEvent.click(screen.getByTestId("pending-package-dismiss"));
    expect(screen.queryByTestId("pending-package-guest-notice")).toBeNull();
    expect(localStorage.getItem(PENDING_ADVENTURE_PACKAGE_KEY)).toBeNull();
  });

  it("does not clobber an active session and offers stay vs archive & start choices", async () => {
    pendingAdventurePackageService.stage(samplePackage, "adventure-generator");
    env.adventureManager.session = {
      id: "active-session-1",
      vaultId: "vault-1",
      title: "Ongoing Session",
      status: "active",
      turns: [],
      visibleState: {
        situation: "Rain falls on the cobblestones.",
        objectives: [],
        activeCharacters: [],
        knownFacts: [],
        relationships: [],
      },
      hiddenState: { secrets: [], gmThreads: [] },
      provisionalFacts: [],
      pendingRoll: null,
      storySoFar: "",
      summaryThroughSequence: 0,
      scenarioCollection: { items: [] },
    };
    env.adventureManager.openActive = vi.fn(async () => true);

    let releaseEnd!: () => void;
    env.adventureManager.end = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseEnd = () => {
            env.adventureManager.session = null;
            resolve();
          };
        }),
    );

    render(AdventureSurface);

    expect(
      await screen.findByTestId("pending-package-conflict-choice"),
    ).toBeTruthy();
    expect(env.adventureManager.end).not.toHaveBeenCalled();

    const stayBtn = screen.getByTestId(
      "pending-package-stay-here",
    ) as HTMLButtonElement;
    const archiveBtn = screen.getByTestId(
      "pending-package-archive-start",
    ) as HTMLButtonElement;
    await fireEvent.click(archiveBtn);
    await waitFor(() => {
      expect(stayBtn.disabled).toBe(true);
      expect(archiveBtn.disabled).toBe(true);
    });
    releaseEnd();
    await waitFor(() => {
      expect(env.adventureManager.end).toHaveBeenCalledTimes(1);
      expect(env.adventureManager.close).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByDisplayValue("The Sunken Bell")).toBeTruthy();
  });

  it("does not consume or clear a ready handoff belonging to another Vault", async () => {
    const hash = "e".repeat(64);
    pendingAdventurePackageService.stageReadyStart(
      samplePackage,
      hash,
      "vault-2",
      "adventure-canvas",
    );

    render(AdventureSurface);

    await waitFor(() => {
      expect(env.loadAdventureManager).toHaveBeenCalledTimes(1);
    });
    expect(env.loadStoredPackage).not.toHaveBeenCalled();
    expect(screen.queryByDisplayValue("The Sunken Bell")).toBeNull();
    expect(pendingAdventurePackageService.peek()?.readyVaultId).toBe("vault-2");
  });

  it("blocks ready prefill and preserves export fallback when package is absent from matching Vault", async () => {
    const hash = "f".repeat(64);
    env.loadStoredPackage.mockResolvedValueOnce(null);
    pendingAdventurePackageService.stageReadyStart(
      samplePackage,
      hash,
      "vault-1",
      "adventure-canvas",
    );

    render(AdventureSurface);

    expect(
      await screen.findByTestId("pending-package-save-error"),
    ).toBeTruthy();
    expect(env.loadStoredPackage).toHaveBeenCalledWith("vault-1", hash);
    expect(screen.queryByDisplayValue("The Sunken Bell")).toBeNull();
  });

  it("retains staged handoff on unmount mid-consumption and replays cleanly when re-entering Adventure Mode", async () => {
    let releaseRefresh!: () => void;
    env.listApprovedPackages.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseRefresh = () => resolve([]);
        }),
    );
    pendingAdventurePackageService.stage(samplePackage, "adventure-generator");

    const { unmount } = render(AdventureSurface);
    await waitFor(() => {
      expect(env.saveApprovedPackage).toHaveBeenCalledTimes(1);
    });
    // Still awaiting library refresh — unmounting now must abort safely without clearing storage.
    unmount();
    releaseRefresh();
    await Promise.resolve();
    expect(localStorage.getItem(PENDING_ADVENTURE_PACKAGE_KEY)).toBeTruthy();

    // Returning to Adventure Mode completes the handoff cleanly.
    render(AdventureSurface);
    expect(await screen.findByDisplayValue("The Sunken Bell")).toBeTruthy();
    await waitFor(() => {
      expect(localStorage.getItem(PENDING_ADVENTURE_PACKAGE_KEY)).toBeNull();
    });
  });
});
