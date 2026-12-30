/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { createRawSnippet } from "svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AdventureJsonV1Schema,
  applyCompletedTurn,
  parseAdventureSession,
} from "@codex/adventure-engine";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import { pendingAdventurePackageService } from "#lib/services/adventure/pending-adventure-package.js";

const basePathState = vi.hoisted(() => ({ value: "" }));
vi.mock("#lib/utils/base-path.js", () => ({
  basePath: () => basePathState.value,
}));

const appPageState = vi.hoisted(() => ({
  status: 404,
  error: { message: "Page not found" } as { message?: string } | null,
  url: new URL("http://localhost/play/solo"),
}));
vi.mock("$app/state", () => ({
  page: appPageState,
}));

const themeMock = vi.hoisted(() => ({
  init: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: themeMock,
}));

const vaultRegistryMock = vi.hoisted(() => ({
  activeVaultId: null as string | null,
  rootHandle: undefined as FileSystemDirectoryHandle | undefined,
  init: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("#lib/stores/vault-registry.svelte.js", () => ({
  vaultRegistry: vaultRegistryMock,
}));

const entityDbMock = vi.hoisted(() => {
  const rows = new Map<
    string,
    { key: string; value: unknown; updatedAt: number }
  >();
  return {
    rows,
    appSettings: {
      get: vi.fn(async (key: string) => rows.get(key)),
      put: vi.fn(
        async (record: { key: string; value: unknown; updatedAt: number }) => {
          rows.set(record.key, record);
        },
      ),
      delete: vi.fn(async (key: string) => {
        rows.delete(key);
      }),
    },
    transaction: vi.fn(
      async (_mode: string, _table: unknown, fn: () => Promise<unknown>) =>
        fn(),
    ),
  };
});
vi.mock("#lib/utils/entity-db.js", () => ({
  entityDb: entityDbMock,
}));

const repoMock = vi.hoisted(() => ({
  list: vi.fn().mockResolvedValue({ effectiveActiveId: null, entries: [] }),
  load: vi.fn(),
  save: vi.fn(),
  archive: vi.fn(),
  setRootResolver: vi.fn(),
  setApprovedPackageLookup: vi.fn(),
  listPinnedPackageHashes: vi.fn().mockResolvedValue(new Set()),
}));
vi.mock("#lib/services/adventure/adventure-session-repository.js", () => ({
  adventureSessionRepository: repoMock,
}));

vi.mock("#lib/services/adventure/adventure-package-storage.js", () => ({
  adventurePackageRepository: {
    setRootResolver: vi.fn(),
    setPackagePinCoordination: vi.fn(),
    loadStored: vi.fn().mockResolvedValue(null),
  },
}));

import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { guestVault } from "#lib/stores/guest-vault.svelte.js";
import { SOLO_SAVE_INDEX_KEY } from "#lib/components/solo/solo-adventure-saves.js";
import SoloLayout from "../../+layout.svelte";
import SoloError from "../../+error.svelte";
import SoloPage from "./+page.svelte";

function makeFixtureSession(vaultId: string, sessionId: string) {
  const base = initialSession({
    vaultId,
    title: "Fixture Voyage",
    premise: "Cross the bay.",
    playerCharacter: {
      kind: "provisional",
      name: "Mara",
      description: "Scout",
    },
    now: "2026-12-20T04:00:00.000Z",
    idGenerator: () => sessionId,
  });
  const committed = applyCompletedTurn(
    { ...base, worldTime: { version: 1, elapsedMinutes: 10, events: [] } },
    {
      kind: "complete",
      narration: "Waves slap against the skiff.",
      visiblePatch: {
        location: { text: "Salt Bay", source: "provisional" },
        situation: { text: "At sea", source: "provisional" },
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
    },
    {
      turnId: "t1",
      inputId: "i1",
      playerAction: "",
      now: "2026-12-20T04:05:00.000Z",
    },
  );
  if (!committed.ok)
    throw new Error(committed.error.map((e) => e.message).join("; "));
  return parseAdventureSession(committed.value);
}

beforeEach(() => {
  localStorage.clear();
  basePathState.value = "";
  appPageState.status = 404;
  appPageState.error = { message: "Page not found" };
  appPageState.url = new URL("http://localhost/play/solo");
  sessionModeStore.isGuestMode = false;
  guestVault.publishId = null;
  vaultRegistryMock.activeVaultId = null;
  vaultRegistryMock.rootHandle = undefined;
  themeMock.init.mockClear();
  vaultRegistryMock.init.mockClear();
  repoMock.list
    .mockClear()
    .mockResolvedValue({ effectiveActiveId: null, entries: [] });
  repoMock.load.mockReset();
  entityDbMock.rows.clear();
  entityDbMock.appSettings.get.mockClear();
  entityDbMock.appSettings.put.mockClear();
  entityDbMock.appSettings.delete.mockClear();
});

describe("(solo)/play/solo route", () => {
  it("renders the dedicated layout, initializes theme, and omits workspace chrome", async () => {
    const child = createRawSnippet(() => ({
      render: () => '<p data-testid="solo-child">Solo body</p>',
    }));
    render(SoloLayout, { children: child });

    expect(screen.getByTestId("solo-adventure-layout")).toBeTruthy();
    expect(screen.getByTestId("solo-child")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Skip to content" })).toBeTruthy();
    expect(screen.queryByTestId("graph-canvas")).toBeNull();
    expect(screen.queryByTestId("oracle-sidebar-panel")).toBeNull();
    expect(screen.queryByTestId("adventure-workspace")).toBeNull();
    await waitFor(() => expect(themeMock.init).toHaveBeenCalledOnce());
  });

  it("renders the solo library menu with Start and Surprise me and basePath-aware Play link after boot", async () => {
    basePathState.value = "/codex";
    render(SoloPage);
    await waitFor(() =>
      expect(screen.getByTestId("solo-adventure-menu")).toBeTruthy(),
    );
    expect(screen.getByTestId("solo-back-to-play").getAttribute("href")).toBe(
      "/codex/play",
    );
    expect(screen.getByTestId("solo-action-start-new")).toBeTruthy();
    expect(screen.getByTestId("solo-action-choose-adventure")).toBeTruthy();
    expect(screen.getByTestId("solo-action-surprise-me")).toBeTruthy();
    expect(screen.queryByTestId("solo-adventure-empty")).toBeNull();
  });

  it("blocks guest sessions without touching storage and returns to guest vault when available", async () => {
    sessionModeStore.isGuestMode = true;
    guestVault.publishId = "pub-42";
    const { rerender } = render(SoloPage);
    expect(screen.getByTestId("solo-adventure-guest-notice")).toBeTruthy();
    expect(screen.getByTestId("solo-guest-return").getAttribute("href")).toBe(
      "/guest/pub-42",
    );
    expect(vaultRegistryMock.init).not.toHaveBeenCalled();
    expect(repoMock.list).not.toHaveBeenCalled();
    expect(repoMock.load).not.toHaveBeenCalled();

    guestVault.publishId = null;
    await rerender({});
    expect(screen.getByTestId("solo-guest-return").getAttribute("href")).toBe(
      "/play",
    );
  });

  it("exits guest mode while preserving pending package and hides .v1.json export unless gmRevealed === true (#6444)", async () => {
    const samplePkg = AdventureJsonV1Schema.parse({
      formatVersion: "adventure-json/v1",
      id: "drowned-quay-abc123",
      title: "The Drowned Quay",
      version: "1.0.0",
      premise: {
        background: "Salt spray lashes Ash Pier.",
        hook: "Seal the floodgate before midnight.",
      },
      source: { title: "The Drowned Quay" },
      system: { name: "System-Agnostic TTRPG" },
      locations: [
        {
          id: "loc-ash-pier",
          name: "Ash Pier",
          summary: "Timber wharf above dark water.",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      actors: [],
      factions: [],
      scenes: [
        {
          id: "scene-opening",
          title: "Opening: Ash Pier",
          summary: "The warning bell tolls.",
          locationId: "loc-ash-pier",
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

    // Case 1: unrevealed share launch (gmRevealed: false) -> export hidden
    pendingAdventurePackageService.stage(samplePkg, "share-quay", "tok-1", {
      gmRevealed: false,
    });
    sessionModeStore.isGuestMode = true;
    sessionModeStore.guestUsername = null;
    guestVault.publishId = "pub-99";
    appPageState.url = new URL("http://localhost/play/solo?launch=pending");

    const view1 = render(SoloPage);
    expect(screen.getByTestId("solo-guest-exit-local")).toBeTruthy();
    expect(screen.queryByTestId("solo-guest-export-v1")).toBeNull();
    view1.unmount();

    // Case 2: legacy payload without gmRevealed -> still fail-closed (export hidden)
    pendingAdventurePackageService.stage(samplePkg, "legacy-quay", "tok-2");
    const view2 = render(SoloPage);
    expect(screen.queryByTestId("solo-guest-export-v1")).toBeNull();
    view2.unmount();

    // Case 3: revealed share launch (gmRevealed: true) -> export visible
    pendingAdventurePackageService.stage(samplePkg, "share-quay", "tok-3", {
      gmRevealed: true,
    });
    const view = render(SoloPage);
    expect(screen.getByTestId("solo-guest-export-v1")).toBeTruthy();

    // Clicking "Exit guest view & play locally" clears guest state, keeps pending package, and boots launch
    await fireEvent.click(screen.getByTestId("solo-guest-exit-local"));
    await waitFor(() => {
      expect(sessionModeStore.isGuestMode).toBe(false);
      expect(guestVault.publishId).toBeNull();
      expect(screen.queryByTestId("solo-adventure-guest-notice")).toBeNull();
    });
    expect(pendingAdventurePackageService.peek()?.pkg.id).toBe(
      "drowned-quay-abc123",
    );
    await waitFor(() => {
      expect(screen.getByTestId("solo-consent-launch-card")).toBeTruthy();
    });
    view.unmount();
  });

  it("opens a session by stable URL identity and cleans up on unmount", async () => {
    const originalStorage = Object.getOwnPropertyDescriptor(
      navigator,
      "storage",
    );
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: { getDirectory: vi.fn().mockResolvedValue({}) },
    });
    try {
      localStorage.setItem(
        SOLO_SAVE_INDEX_KEY,
        JSON.stringify({
          version: 1,
          vaultIds: ["v1"],
          lastPlayed: null,
          pendingVault: null,
        }),
      );
      const fixture = makeFixtureSession("v1", "s1");
      repoMock.load.mockResolvedValue({
        condition: "normal",
        session: fixture,
      });
      appPageState.url = new URL(
        "http://localhost/play/solo?vault=v1&session=s1",
      );

      const rendered = render(SoloPage);
      await waitFor(() =>
        expect(screen.getByTestId("solo-session-view")).toBeTruthy(),
      );
      expect(screen.getByTestId("solo-active-header").textContent).toContain(
        "Fixture Voyage",
      );
      expect(repoMock.load).toHaveBeenCalledWith("v1", "s1");
      expect(
        screen.getByTestId("solo-session-location").textContent?.trim(),
      ).toBe("Salt Bay");

      rendered.unmount();
      await waitFor(() =>
        expect(entityDbMock.appSettings.delete).toHaveBeenCalledWith(
          "adventure-control:v1:s1",
        ),
      );
    } finally {
      if (originalStorage) {
        Object.defineProperty(navigator, "storage", originalStorage);
      } else {
        Reflect.deleteProperty(navigator, "storage");
      }
    }
  });

  it("cancels an in-flight open and acquires no lease when guest mode activates", async () => {
    const originalStorage = Object.getOwnPropertyDescriptor(
      navigator,
      "storage",
    );
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: { getDirectory: vi.fn().mockResolvedValue({}) },
    });
    try {
      localStorage.setItem(
        SOLO_SAVE_INDEX_KEY,
        JSON.stringify({
          version: 1,
          vaultIds: ["v1"],
          lastPlayed: null,
          pendingVault: null,
        }),
      );
      const fixture = makeFixtureSession("v1", "s-guest");
      let resolveLoad!: (value: {
        condition: "normal";
        session: typeof fixture;
      }) => void;
      repoMock.load.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveLoad = resolve;
          }),
      );
      appPageState.url = new URL(
        "http://localhost/play/solo?vault=v1&session=s-guest",
      );

      const rendered = render(SoloPage);
      await waitFor(() =>
        expect(repoMock.load).toHaveBeenCalledWith("v1", "s-guest"),
      );

      sessionModeStore.isGuestMode = true;
      await rendered.rerender({});
      await waitFor(() =>
        expect(screen.getByTestId("solo-adventure-guest-notice")).toBeTruthy(),
      );

      resolveLoad({ condition: "normal", session: fixture });
      await Promise.resolve();
      await Promise.resolve();

      expect(screen.queryByTestId("solo-session-view")).toBeNull();
      expect(entityDbMock.appSettings.put).not.toHaveBeenCalled();

      rendered.unmount();
    } finally {
      if (originalStorage) {
        Object.defineProperty(navigator, "storage", originalStorage);
      } else {
        Reflect.deleteProperty(navigator, "storage");
      }
    }
  });

  it("blocks unregistered workspace vault URLs without loading from the repository", async () => {
    const originalStorage = Object.getOwnPropertyDescriptor(
      navigator,
      "storage",
    );
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: { getDirectory: vi.fn().mockResolvedValue({}) },
    });
    try {
      appPageState.url = new URL(
        "http://localhost/play/solo?vault=workspace-1&session=ws-1",
      );

      const rendered = render(SoloPage);
      await waitFor(() =>
        expect(screen.getByTestId("solo-adventure-error")).toBeTruthy(),
      );
      expect(repoMock.load).not.toHaveBeenCalled();
      rendered.unmount();
    } finally {
      if (originalStorage) {
        Object.defineProperty(navigator, "storage", originalStorage);
      } else {
        Reflect.deleteProperty(navigator, "storage");
      }
    }
  });

  it("renders the dedicated error boundary with basePath-aware links", () => {
    basePathState.value = "/codex";
    appPageState.status = 500;
    appPageState.error = { message: "Could not load adventure." };
    render(SoloError);

    const err = screen.getByTestId("solo-adventure-route-error");
    expect(err.getAttribute("role")).toBe("alert");
    expect(err.textContent).toContain("500");
    expect(err.textContent).toContain("Could not load adventure.");
    expect(
      screen.getByRole("link", { name: "Solo library" }).getAttribute("href"),
    ).toBe("/codex/play/solo");
    expect(
      screen.getByRole("link", { name: "Back to Play" }).getAttribute("href"),
    ).toBe("/codex/play");
  });
});
