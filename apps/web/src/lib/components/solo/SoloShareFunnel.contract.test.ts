/** @vitest-environment jsdom */

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdventureTurnProposal } from "@codex/adventure-engine";
import { AdventureContextService } from "#lib/services/adventure/adventure-context-service.js";
import { AdventureControlCoordinator } from "#lib/services/adventure/adventure-control-coordinator.js";
import { AdventureControlAuthority } from "#lib/services/adventure/adventure-control-lease.js";
import { AdventurePackageContextCache } from "#lib/services/adventure/adventure-package-context.js";
import { AdventurePackageRepository } from "#lib/services/adventure/adventure-package-storage.js";
import { AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import { compileAdventureForExport } from "#lib/services/adventure/compiled-adventure-package.js";
import { PendingAdventurePackageService } from "#lib/services/adventure/pending-adventure-package.js";
import ShareAdventureModule from "../../../routes/(marketing)/share/[shareId]/ShareAdventureModule.svelte";
import SoloAdventureCatalog from "./SoloAdventureCatalog.svelte";
import type { SoloAiSettingsPort } from "./solo-adventure-eligibility.js";
import { parseSoloLaunchIntent } from "./solo-adventure-launch.js";
import { SoloAdventureSaveStore } from "./solo-adventure-saves.js";
import { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";

const GM_CANARY_NOTE = "CANARY_SYNDICATE_VAULT_KEY";
const GM_CANARY_TRUTH = "CANARY_DIRECTOR_BETRAYAL";

const CYBERPUNK_SHARE_CONTENT = [
  "# Neon Sublevel Seven",
  "*Slip beneath the Arasaka freight grid before lockdown.*",
  "Labels: adventure, cyberpunk",
  "",
  "## Initial Situation",
  "**Cold Open:** Acid rain hisses across the loading bay grating as patrol drones sweep Sector 7.",
  "",
  "## Primary Objective & Pressure",
  "Extract the courier ledger from Sublevel Seven before the grid seals at dawn.",
  "",
  "## Adventure Hooks",
  "- **Dead Drop**: A flickering relay terminal pings your wrist deck from below.",
  "",
  "## GM Briefing",
  `**GM Note:** ${GM_CANARY_NOTE}`,
  "",
  `**Hidden Truth:** ${GM_CANARY_TRUTH}`,
  "",
  "## Key Locations",
  "- **Loading Bay 7**: Rain-slick concrete apron beside cargo lifts.",
  "  - **Connections:** Sublevel Relay",
  "- **Sublevel Relay**: Hum-filled server tunnel under the dock.",
  "",
  "### Escalation & Act Beats",
  "- **Act I**: Grid sweepers lock the upper hatch while backup turrets boot.",
  "",
  "### Possible Outcomes",
  "- **Clean Extraction**: You vanish into the rain with the courier ledger.",
].join("\n");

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

function openingProposal(): AdventureTurnProposal {
  return {
    kind: "complete",
    narration: "Rain hisses across Loading Bay 7 as your wrist deck chimes.",
    visiblePatch: {
      location: { text: "Loading Bay 7", source: "provisional" },
      situation: { text: "Drones sweep Sector 7.", source: "provisional" },
      objectives: {
        add: [{ text: "Extract the courier ledger", source: "provisional" }],
        update: [],
        removeIds: [],
      },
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
      "Check the relay terminal",
      "Duck behind the cargo lift",
      "Scan drone patrol timing",
    ],
  };
}

describe("Solo share -> pending -> character picker -> play contract (#6444)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("compiles unrevealed share Markdown, withholds gmRevealed, pre-selects genre match, and starts with chosen protagonist without leaking GM secrets", async () => {
    const storage = createMemoryStorage();
    let seq = 0;
    let clockMs = 10_000;
    let vaultSeq = 0;
    const vaultDirs = new Map<string, FileSystemDirectoryHandle>();
    const clock = { now: () => (clockMs += 10) };
    const ids = { uuid: () => `sf-${++seq}` };
    const pendingPackages = new PendingAdventurePackageService(storage, ids);

    let navigated = false;
    const shareView = render(ShareAdventureModule, {
      props: {
        shareId: "share-cyberpunk-sublevel-7a9b",
        title: "Neon Sublevel Seven",
        theme: "Cyberpunk",
        summary: "Slip beneath the Arasaka freight grid before lockdown.",
        content: CYBERPUNK_SHARE_CONTENT,
        labels: ["adventure", "cyberpunk"],
        onCompile: (item, options) => compileAdventureForExport(item, options),
        onStagePending: (pkg, slug, token, opts) =>
          pendingPackages.stage(pkg, slug, token, opts),
        onClearOwnedPending: (token) => pendingPackages.clearIfOwned(token),
        onNavigateSolo: () => {
          navigated = true;
        },
      },
    });

    // 1. Pre-reveal gate renders Play and hides Export .v1.json
    const gate = screen.getByTestId("share-spoiler-gate");
    expect(within(gate).getByTestId("share-play-adventure")).toBeTruthy();
    expect(screen.queryByTestId("share-export-v1-json")).toBeNull();
    expect(gate.textContent).not.toContain(GM_CANARY_NOTE);
    expect(gate.textContent).not.toContain(GM_CANARY_TRUTH);

    await fireEvent.click(within(gate).getByTestId("share-play-adventure"));
    await waitFor(() => expect(navigated).toBe(true));
    shareView.unmount();

    // 2. Staged package compiled escalation beats into GM secrets, kept gmRevealed: false, and carries cyberpunk metadata
    const staged = pendingPackages.peek();
    expect(staged).not.toBeNull();
    expect(staged!.gmRevealed).toBe(false);
    expect(
      staged!.pkg.secrets.some((secret) =>
        secret.text.includes("Grid sweepers lock the upper hatch"),
      ),
    ).toBe(true);

    // 3. Boot SoloAdventureSessionController from ?launch=pending
    const db = createMemoryDb();
    const resolveVaultRoot = async (vaultId: string) => {
      const existing = vaultDirs.get(vaultId);
      if (existing) return existing;
      const created = createMemoryDirectory();
      vaultDirs.set(vaultId, created);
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
    const authority = new AdventureControlAuthority(db as never, clock, ids);
    const saveStore = new SoloAdventureSaveStore({
      storage,
      durableIndex: null,
      repository,
      createVault: async () => {
        const id = `vault-solo-${++vaultSeq}`;
        await resolveVaultRoot(id);
        return id;
      },
      hasVault: async (vaultId) => vaultDirs.has(vaultId),
      isGuest: () => false,
    });
    const generate = vi.fn(async () => openingProposal());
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
      context: new AdventureContextService({
        getById: async (_vaultId, id) =>
          id === "char-vesper"
            ? {
                id: "char-vesper",
                title: "Vesper",
                type: "character",
                text: "Ex-orbital courier with a cracked visor.",
              }
            : null,
        search: async () => [],
      }),
      packages,
      packageRepository,
      pendingPackages,
      saveStore,
      generation: { generate },
      policy: { aiDisabled: false, toggleAiDisabled() {} },
      settings,
      idGenerator: () => `sf-${++seq}`,
      now: () => "2026-12-26T20:00:00.000Z",
      isGuest: () => false,
      isStorageAiEnabled: () => true,
      isOnline: () => true,
      bootstrapStorage: async () => {},
      clearGenerationInteraction: async () => {},
      confirmGenerationInteraction: async () => {},
    });

    const intent = parseSoloLaunchIntent(
      new URLSearchParams({ launch: "pending" }),
    );
    await controller.boot({ incomingLaunch: intent });
    expect(controller.pendingLaunchConsent).not.toBeNull();
    expect(generate).not.toHaveBeenCalled();

    const catalog = render(SoloAdventureCatalog, {
      props: {
        controller,
        vaultCharacters: [{ id: "char-vesper", name: "Vesper" }],
      },
    });

    // Launch card has zero GM spoiler leaks and pre-selects cyberpunk protagonist Rin Sato (not Mara Vale)
    const launchCard = screen.getByTestId("solo-consent-launch-card");
    expect(launchCard.textContent).not.toContain(GM_CANARY_NOTE);
    expect(launchCard.textContent).not.toContain(GM_CANARY_TRUTH);
    expect(
      screen
        .getByTestId("solo-pkg-preset-rin-sato")
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen
        .getByTestId("solo-pkg-preset-mara-vale")
        .getAttribute("aria-pressed"),
    ).toBe("false");

    // Verify blank custom character disables start without triggering AI
    await fireEvent.click(screen.getByTestId("solo-pkg-custom-toggle"));
    expect(
      (screen.getByTestId("solo-consent-continue") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(screen.getByTestId("solo-pkg-custom-error")).toBeTruthy();

    // Pick a canonical Vault character, accept AI disclosure, and start
    await fireEvent.click(screen.getByTestId("solo-pkg-vault-char-vesper"));
    await fireEvent.click(
      screen.getByTestId("solo-catalog-ai-disclosure-checkbox"),
    );
    await fireEvent.click(screen.getByTestId("solo-consent-continue"));

    await waitFor(() => {
      expect(controller.status).toBe("playing");
    });
    expect(generate).toHaveBeenCalledOnce();
    expect(controller.session?.playerCharacter).toEqual({
      kind: "canonical",
      name: "Vesper",
      recordId: "char-vesper",
    });
    expect(controller.session?.sourceRecords).toEqual([
      {
        recordId: "char-vesper",
        recordType: "character",
        displayName: "Vesper",
        role: "player-character",
        availability: "available",
      },
    ]);

    // Projected SoloPlayerView retains zero GM secrets
    const viewJson = JSON.stringify(controller.playerView);
    expect(viewJson).not.toContain(GM_CANARY_NOTE);
    expect(viewJson).not.toContain(GM_CANARY_TRUTH);

    catalog.unmount();
    await controller.destroy();
  });
});
