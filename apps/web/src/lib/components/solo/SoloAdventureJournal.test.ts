/** @vitest-environment jsdom */

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AdventureJsonV1Schema,
  applyCompletedTurn,
  compileAdventureJsonV1Sync,
  parseAdventureSession,
  type AdventureJsonV1,
  type AdventureSession,
  type AdventureTurnProposal,
} from "@codex/adventure-engine";
import { AdventureControlCoordinator } from "#lib/services/adventure/adventure-control-coordinator.js";
import { AdventureControlAuthority } from "#lib/services/adventure/adventure-control-lease.js";
import { AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import SoloAdventureSessionView from "./SoloAdventureSessionView.svelte";
import { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
import {
  SOLO_SAVE_INDEX_KEY,
  SoloAdventureSaveStore,
} from "./solo-adventure-saves.js";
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

function makeTurnProposal(
  narration: string,
  knownFactText: string,
  includeOrin: boolean,
): AdventureTurnProposal {
  return {
    kind: "complete",
    narration,
    visiblePatch: {
      location: { text: "Stone Quay", source: "provisional" },
      situation: { text: "Dusk settles over the bay.", source: "provisional" },
      objectives: {
        add: includeOrin
          ? [{ text: "Cross the harbor", source: "provisional" }]
          : [],
        update: [],
        removeIds: [],
      },
      activeCharacters: {
        add: includeOrin
          ? [
              {
                text: "Ferryman Orin",
                source: "provisional",
                personId: "person-orin",
              },
            ]
          : [],
        update: [],
        removeIds: [],
      },
      knownFacts: {
        add: [{ text: knownFactText, source: "provisional" }],
        update: [],
        removeIds: [],
      },
      relationships: { add: [], update: [], removeIds: [] },
    },
    hiddenPatch: {
      secrets: {
        add: includeOrin
          ? [
              {
                text: "Orin hides a Crimson Mask seal under his coat.",
                status: "hidden",
              },
            ]
          : [],
        update: [],
        removeIds: [],
      },
      gmThreads: { add: [], update: [], removeIds: [] },
    },
    revealSecretIds: [],
    provisionalFacts: includeOrin
      ? [
          {
            kind: "person",
            name: "Ferryman Orin",
            summary: "Waits beside the lantern-lit skiff.",
            visibility: "player-visible",
          },
          {
            kind: "clue",
            name: "Secret ledger",
            summary: "Crimson Mask pays for quiet crossings.",
            visibility: "gm-only",
          },
        ]
      : [],
    sourceRecordIds: [],
    suggestedActions: ["Board the skiff", "Speak with Orin", "Watch the quay"],
  };
}

function makeHarness(root: FileSystemDirectoryHandle) {
  let seq = 0;
  let tick = 5_000;
  const clock = { now: () => (tick += 10) };
  const ids = { uuid: () => `j-${++seq}` };
  const db = createMemoryDb();
  const repository = new AdventureSessionRepository(async () => root, {
    clock,
    idGenerator: ids,
  });
  const authority = new AdventureControlAuthority(db as never, clock, ids);
  const policy = { aiDisabled: false, toggleAiDisabled() {} };
  const settings: SoloAiSettingsPort = {
    apiKey: null,
    effectiveApiKey: null,
    modelName: "gemini-3.5-flash-lite",
    connectionMode: "system-proxy",
    setKey: vi.fn(async () => {}),
    clearKey: vi.fn(async () => {}),
  };
  const storageMap = new Map<string, string>([
    [
      SOLO_SAVE_INDEX_KEY,
      JSON.stringify({
        version: 1,
        vaultIds: ["vault-journal-ui"],
        lastPlayed: null,
        pendingVault: null,
      }),
    ],
  ]);
  const saveStore = new SoloAdventureSaveStore({
    storage: {
      getItem: (key) => storageMap.get(key) ?? null,
      setItem: (key, value) => {
        storageMap.set(key, value);
      },
      removeItem: (key) => {
        storageMap.delete(key);
      },
    },
    durableIndex: null,
    repository,
    isGuest: () => false,
    hasVault: async (vaultId) => vaultId === "vault-journal-ui",
  });
  const controller = new SoloAdventureSessionController({
    repository,
    authority,
    coordinator: new AdventureControlCoordinator(authority, () => null),
    saveStore,
    policy,
    settings,
    isStorageAiEnabled: () => true,
    isOnline: () => true,
    requireApiKey: () => false,
    bootstrapStorage: async () => {},
    isGuest: () => false,
    now: () => "2026-12-20T05:10:00.000Z",
    idGenerator: () => ids.uuid(),
  });
  return { controller, repository };
}

function buildSeedSession(): AdventureSession {
  const base = initialSession({
    vaultId: "vault-journal-ui",
    title: "Harbor Lantern",
    premise: "Cross the bay before midnight.",
    playerCharacter: {
      kind: "provisional",
      name: "Mara",
      description: "Night courier.",
    },
    now: "2026-12-20T05:00:00.000Z",
    idGenerator: () => "sess-journal-ui",
  });
  let seq = 0;
  const committed = applyCompletedTurn(
    base,
    makeTurnProposal(
      "Orin hands Mara the brass ferry token beside Stone Quay.",
      "Mara carries the brass ferry token.",
      true,
    ),
    {
      turnId: "turn-1",
      inputId: "in-1",
      playerAction: "Meet Orin",
      now: "2026-12-20T05:05:00.000Z",
    },
    "2026-12-20T05:05:00.000Z",
    () => `id-${++seq}`,
  );
  if (!committed.ok) throw new Error(committed.error);
  return parseAdventureSession(committed.value);
}

describe("SoloAdventureJournal", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("navigates tabs with keyboard, opens people in place, omits editor links and secrets, and restores scroll & focus on close", async () => {
    const root = createMemoryDirectory();
    const { controller, repository } = makeHarness(root);
    const seed = buildSeedSession();
    const saved = await repository.save(null, seed);
    expect(saved.ok).toBe(true);
    await controller.openSession(seed.vaultId, seed.id);

    const { unmount } = render(SoloAdventureSessionView, {
      props: { controller },
    });

    const viewport = screen.getByTestId("solo-session-transcript");
    viewport.scrollTop = 140;

    // Open via pointer click without pre-focusing trigger so focusTrap returnFocusTarget is exercised
    await fireEvent.click(screen.getByTestId("solo-journal-trigger"));
    const dialog = await screen.findByTestId("solo-journal-dialog");
    expect(dialog.className).toContain("inset-0");
    expect(dialog.className).toContain("sm:max-w-lg");

    // Zero anchor tags / editor links / GM secrets inside Journal DOM
    expect(dialog.querySelectorAll("a")).toHaveLength(0);
    expect(dialog.textContent).not.toContain("Crimson Mask");
    expect(dialog.textContent).not.toContain("Secret ledger");

    // Open known person in place
    const personId = controller.playerView?.knownPeople[0]?.id;
    expect(personId).toBeTruthy();
    const personToggle = screen.getByTestId(`solo-person-toggle-${personId}`);
    await fireEvent.click(personToggle);
    const detail = screen.getByTestId(`solo-person-detail-${personId}`);
    expect(detail.textContent).toContain("Waits beside the lantern-lit skiff.");

    // Keyboard tablist navigation: Discoveries -> Situation -> Recap -> Character -> Discoveries
    const discoveriesTab = screen.getByTestId("solo-journal-tab-discoveries");
    discoveriesTab.focus();
    await fireEvent.keyDown(discoveriesTab, { key: "ArrowRight" });
    expect(
      screen
        .getByTestId("solo-journal-tab-situation")
        .getAttribute("aria-selected"),
    ).toBe("true");
    expect(screen.getByTestId("solo-objectives-active").textContent).toContain(
      "Cross the harbor",
    );

    await fireEvent.keyDown(screen.getByTestId("solo-journal-tab-situation"), {
      key: "End",
    });
    expect(
      screen
        .getByTestId("solo-journal-tab-character")
        .getAttribute("aria-selected"),
    ).toBe("true");
    expect(
      screen.getByTestId("solo-character-inventory").textContent,
    ).toContain("brass ferry token");
    expect(screen.queryByTestId("solo-character-unstructured-note")).toBeNull();
    expect(screen.queryByTestId("solo-character-abilities")).toBeNull();
    expect(screen.queryByTestId("solo-character-conditions")).toBeNull();
    expect(screen.queryByTestId("solo-character-resources")).toBeNull();

    await fireEvent.keyDown(screen.getByTestId("solo-journal-tab-character"), {
      key: "Home",
    });
    expect(
      screen
        .getByTestId("solo-journal-tab-discoveries")
        .getAttribute("aria-selected"),
    ).toBe("true");

    // Close via Escape restores scrollTop and returns focus to opener button
    await fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("solo-journal-dialog")).toBeNull();
    });
    await waitFor(() => {
      expect(viewport.scrollTop).toBe(140);
      expect(document.activeElement).toBe(
        screen.getByTestId("solo-journal-trigger"),
      );
    });

    unmount();
  });

  it("persists an item gain and later loss across cold reload via AdventureSessionRepository", async () => {
    const root = createMemoryDirectory();
    const seed = buildSeedSession();
    const first = makeHarness(root);
    const saved1 = await first.repository.save(null, seed);
    expect(saved1.ok).toBe(true);
    if (!saved1.ok) return;
    await first.controller.openSession(seed.vaultId, seed.id);

    const view1 = render(SoloAdventureSessionView, {
      props: { controller: first.controller },
    });
    // Open via pointer click without pre-focusing trigger so focusTrap returnFocusTarget is exercised
    await fireEvent.click(screen.getByTestId("solo-journal-trigger"));
    await fireEvent.click(screen.getByTestId("solo-journal-tab-character"));
    expect(
      screen.getByTestId("solo-character-inventory").textContent,
    ).toContain("brass ferry token");
    view1.unmount();

    // Advance session in repository so the token is explicitly lost
    let seq = 100;
    const lostTurn = applyCompletedTurn(
      saved1.session,
      makeTurnProposal(
        "The ferry token slips from Mara's glove into the harbor.",
        "Mara no longer has the brass ferry token.",
        false,
      ),
      {
        turnId: "turn-2",
        inputId: "in-2",
        playerAction: "Reach for the rope",
        now: "2026-12-20T05:10:00.000Z",
      },
      "2026-12-20T05:10:00.000Z",
      () => `id-${++seq}`,
    );
    if (!lostTurn.ok) throw new Error(lostTurn.error);
    const saved2 = await first.repository.save(
      saved1.session.revision,
      parseAdventureSession(lostTurn.value),
    );
    expect(saved2.ok).toBe(true);

    // Cold reload with a fresh controller over the same storage root
    const second = makeHarness(root);
    await second.controller.openSession(seed.vaultId, seed.id);
    const view2 = render(SoloAdventureSessionView, {
      props: { controller: second.controller },
    });
    const journalTrigger2 = screen.getByTestId("solo-journal-trigger");
    journalTrigger2.focus();
    await fireEvent.click(journalTrigger2);
    await fireEvent.click(screen.getByTestId("solo-journal-tab-character"));
    const inv = screen.getByTestId("solo-character-inventory");
    expect(inv.textContent).not.toContain("brass ferry token");
    expect(inv.textContent).toContain("No carried items recorded yet.");
    expect(
      screen
        .getByTestId("solo-character-unstructured-note")
        .textContent?.replace(/\s+/g, " ")
        .trim(),
    ).toContain(
      "Narrative character — items, resources, and strikes earned in play appear below.",
    );
    view2.unmount();
  });

  it("renders structured sheet values distinguishing 0 from Unknown", async () => {
    const root = createMemoryDirectory();
    const { controller, repository } = makeHarness(root);
    const seed = buildSeedSession();
    const saved = await repository.save(null, seed);
    expect(saved.ok).toBe(true);
    await controller.openSession(seed.vaultId, seed.id);

    const { unmount } = render(SoloAdventureSessionView, {
      props: {
        controller,
        structuredCharacter: {
          abilities: [
            { id: "grit", label: "Grit", value: 0 },
            { id: "lore", label: "Lore", value: null },
          ],
          conditions: [{ id: "chill", label: "Chilled" }],
          resources: [{ id: "coins", label: "Coins", value: 0 }],
        },
      },
    });

    // Open via pointer click without pre-focusing trigger so focusTrap returnFocusTarget is exercised
    await fireEvent.click(screen.getByTestId("solo-journal-trigger"));
    await fireEvent.click(screen.getByTestId("solo-journal-tab-character"));
    expect(screen.queryByTestId("solo-character-unstructured-note")).toBeNull();
    expect(
      screen.getByTestId("solo-character-abilities-item-grit").textContent,
    ).toContain("0");
    expect(
      screen.getByTestId("solo-character-abilities-item-lore").textContent,
    ).toContain("Unknown");
    expect(
      screen.getByTestId("solo-character-conditions").textContent,
    ).toContain("Chilled");
    expect(
      screen.getByTestId("solo-character-resources-item-coins").textContent,
    ).toContain("0");
    unmount();
  });

  it("renders Turn 1 fog-of-war map inside Journal Discoveries even when places is empty and leaks zero GM rooms", async () => {
    const pkg: AdventureJsonV1 = AdventureJsonV1Schema.parse({
      formatVersion: "adventure-json/v1",
      id: "solo-journal-map-pkg",
      title: "Harbor Lantern",
      version: "1.0.0",
      premise: { background: "Mist", hook: "Find the bell" },
      source: { title: "Harbor Lantern" },
      locations: [
        {
          id: "loc-quay",
          name: "Stone Quay",
          summary: "Quay",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          connections: [
            { targetLocationId: "loc-tower" },
            { targetLocationId: "loc-secret" },
          ],
        },
        {
          id: "loc-tower",
          name: "Bell Tower",
          summary: "Tower",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          connections: [
            {
              targetLocationId: "loc-vault",
              travelConditions: ["Gated by: CANARY_SOLO_KEY"],
            },
          ],
        },
        {
          id: "loc-vault",
          name: "Deep Vault",
          summary: "Vault",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          connections: [],
        },
        {
          id: "loc-secret",
          name: "CANARY_SOLO_SECRET_ROOM",
          summary: "Hidden",
          visibility: "gm-only",
          epistemicStatus: "explicit",
          connections: [],
        },
      ],
      actors: [],
      factions: [],
      scenes: [
        {
          id: "scene-quay",
          title: "Quay Arrival",
          summary: "Mist rolls in.",
          locationId: "loc-quay",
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

    const root = createMemoryDirectory();
    const { controller, repository } = makeHarness(root);
    const base = initialSession({
      vaultId: "vault-journal-ui",
      title: "Harbor Lantern",
      premise: "Find the bell.",
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Courier",
      },
      now: "2026-12-20T05:00:00.000Z",
      idGenerator: () => "sess-solo-map",
    });
    const turn1Session: AdventureSession = {
      ...base,
      packageProgress: { sceneId: "scene-quay" },
      places: undefined,
    };
    const saved = await repository.save(null, turn1Session);
    expect(saved.ok).toBe(true);
    vi.spyOn(controller.manager, "loadSourcePackage").mockResolvedValue(pkg);
    expect(
      await controller.openSession(turn1Session.vaultId, turn1Session.id),
    ).toBe(true);
    await waitFor(() => expect(controller.sourcePackage).not.toBeNull());

    const { unmount } = render(SoloAdventureSessionView, {
      props: { controller },
    });

    await fireEvent.click(screen.getByTestId("solo-journal-trigger"));
    const journalDialog = screen.getByTestId("solo-journal-overlay");
    const panel = await within(journalDialog).findByTestId(
      "adventure-play-map-panel",
    );
    expect(panel).toBeTruthy();
    // The desktop scene sidebar has the same map, and the same shield.
    const sidebar = screen.getByTestId("solo-scene-panel");
    expect(
      within(sidebar).getByTestId("adventure-play-map-panel"),
    ).toBeTruthy();
    expect(document.body.innerHTML).not.toContain("CANARY_SOLO");

    await fireEvent.click(panel.querySelector("summary")!);
    const map = await screen.findByTestId("adventure-scenario-map");
    expect(map.textContent).toContain("Stone Quay");
    expect(map.textContent).toContain("Bell Tower");
    expect(map.textContent).not.toContain("Deep Vault");
    expect(map.textContent).not.toContain("CANARY_SOLO_SECRET_ROOM");
    expect(map.textContent).not.toContain("CANARY_SOLO_KEY");
    expect(screen.queryByTestId("solo-journal-places")).toBeNull();
    unmount();
  });

  it("renders clock readout and Horizon badge inside the Situation tab while keeping Character tab intact", async () => {
    const root = createMemoryDirectory();
    const { controller, repository } = makeHarness(root);
    const seed = {
      ...buildSeedSession(),
      eventClock: {
        version: 1 as const,
        steps: 3,
        currentStep: 2,
        movedBy: "a bell cracks",
        events: [
          {
            id: "t1:clock",
            turnId: "t1",
            fromStep: 0,
            toStep: 2,
            cause: "SECRET_JOURNAL_CAUSE",
          },
        ],
      },
    };
    const compiled = compileAdventureJsonV1Sync({
      title: "Harbor Lantern",
      summary: "Cross the bay.",
      content: [
        "## Initial Situation",
        "**Cold Open:** Fog settles.",
        "",
        "## Primary Objective & Pressure",
        "Cross the bay.",
        "",
        "| Clock | Value |",
        "|---|---|",
        "| Mode | Events |",
        "| Steps | 3 |",
        "| Trigger | a bell cracks |",
        "",
        "## Key Locations",
        "- **Dock**: Timber pier.",
        "- **[Horizon — Act 2] Fog Shoal**: Distant shoal.",
        "  - **Hook:** Lights flicker.",
        "  - **Stakes:** Secret shoal stakes.",
      ].join("\n"),
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const saved = await repository.save(null, seed);
    expect(saved.ok).toBe(true);
    await controller.openSession(seed.vaultId, seed.id);
    controller.sourcePackage = compiled.package;

    const { unmount } = render(SoloAdventureSessionView, {
      props: { controller },
    });

    await fireEvent.click(screen.getByTestId("solo-journal-trigger"));
    await fireEvent.click(screen.getByTestId("solo-journal-tab-situation"));

    const clockSection = screen.getByTestId("solo-journal-clock-status");
    expect(clockSection.textContent).toContain("2/3 steps");
    expect(clockSection.textContent).toContain("Advances when a bell cracks");
    expect(clockSection.textContent).toContain(
      "Act I prepped · AI improvising beyond Act I",
    );
    expect(clockSection.textContent).not.toContain("SECRET_JOURNAL_CAUSE");

    // Character tab remains intact
    await fireEvent.click(screen.getByTestId("solo-journal-tab-character"));
    expect(
      screen.getByTestId("solo-character-inventory").textContent,
    ).toContain("brass ferry token");
    unmount();
  });
});
