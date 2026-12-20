/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import {
  applyCompletedTurn,
  parseAdventureSession,
  type AdventureTurnProposal,
} from "@codex/adventure-engine";
import { AdventureControlCoordinator } from "#lib/services/adventure/adventure-control-coordinator.js";
import { AdventureControlAuthority } from "#lib/services/adventure/adventure-control-lease.js";
import { AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import SoloAdventureLibraryPanel from "./SoloAdventureLibraryPanel.svelte";
import SoloAdventureShell from "./SoloAdventureShell.svelte";
import SoloAdventureSessionView from "./SoloAdventureSessionView.svelte";
import { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
import type { SoloAiSettingsPort } from "./solo-adventure-eligibility.js";
import { createRawSnippet } from "svelte";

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

function proposal(narration: string): AdventureTurnProposal {
  return {
    kind: "complete",
    narration,
    visiblePatch: {
      location: { text: "Stone Quay", source: "provisional" },
      situation: { text: "Quiet harbor", source: "provisional" },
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
  };
}

async function setup() {
  const root = createMemoryDirectory();
  const db = createMemoryDb();
  let seq = 0;
  const clock = { now: () => 2000 };
  const ids = { uuid: () => `id-${++seq}` };
  const repository = new AdventureSessionRepository(async () => root, {
    clock,
    idGenerator: ids,
  });
  const authority = new AdventureControlAuthority(db as never, clock, ids);
  const policy = {
    aiDisabled: false,
    toggleAiDisabled(enabled: boolean) {
      policy.aiDisabled = enabled;
    },
  };
  let apiKey: string | null = null;
  let connectionMode: "system-proxy" | "custom-key" = "system-proxy";
  const settings: SoloAiSettingsPort = {
    get apiKey() {
      return apiKey;
    },
    get effectiveApiKey() {
      return apiKey;
    },
    get modelName() {
      return "gemini-3.5-flash-lite";
    },
    get connectionMode() {
      return connectionMode;
    },
    setKey: vi.fn(async (key: string) => {
      apiKey = key;
      connectionMode = "custom-key";
    }),
    clearKey: vi.fn(async () => {
      apiKey = null;
      connectionMode = "system-proxy";
    }),
  };
  const generation = {
    generate: vi.fn(async () => proposal("The bell tolls twice in the fog.")),
  };
  const ooc = {
    ask: vi.fn(async () => ({
      answer: "Saltmere sits at the mouth of the Greys.",
      classification: "established" as const,
      decisions: [],
    })),
  };
  const base = initialSession({
    vaultId: "vault-1",
    title: "Harbor Watch",
    premise: "Guard the quay.",
    playerCharacter: {
      kind: "provisional",
      name: "Mara",
      description: "Scout",
    },
    now: "2026-12-20T04:00:00.000Z",
    idGenerator: () => "session-1",
  });
  const withOpening = applyCompletedTurn(
    { ...base, worldTime: { version: 1, elapsedMinutes: 45, events: [] } },
    proposal("Salt wind rolls across the quay."),
    {
      turnId: "t1",
      inputId: "i1",
      playerAction: "",
      now: "2026-12-20T04:05:00.000Z",
    },
  );
  if (!withOpening.ok)
    throw new Error(withOpening.error.map((e) => e.message).join("; "));
  await repository.save(null, parseAdventureSession(withOpening.value));

  function makeController() {
    return new SoloAdventureSessionController({
      repository,
      authority,
      coordinator: new AdventureControlCoordinator(authority, () => null),
      generation,
      ooc,
      summary: {
        summarize: vi.fn(async (req: { throughSequence: number }) => ({
          text: "Notes",
          throughSequence: req.throughSequence,
        })),
      },
      clearGenerationInteraction: async () => {},
      confirmGenerationInteraction: async () => {},
      now: () => "2026-12-20T05:00:00.000Z",
      idGenerator: () => `id-${++seq}`,
      policy,
      settings,
      isStorageAiEnabled: () => true,
      isOnline: () => true,
      bootstrapStorage: async () => {},
      getDefaultVaultId: () => "vault-1",
    });
  }

  return { makeController, policy, generation, ooc, repository };
}

describe("SoloAdventureSessionView", () => {
  it("supports Play, Ask GM without advancing time/turns, and exits cleanly to Continue", async () => {
    const { makeController } = await setup();
    const controller = makeController();
    await controller.openSession("vault-1", "session-1");

    render(SoloAdventureShell, {
      get status() {
        return controller.status;
      },
      get activeTitle() {
        return controller.activeTitle;
      },
      get capabilities() {
        return controller.capabilities;
      },
      onExitSession: () => controller.closeSession(),
      activeView: createRawSnippet(() => ({
        render: () => "<div data-testid='slot'></div>",
      })),
    });
    // Render the session view directly to verify interactive controls cleanly.
    const view = render(SoloAdventureSessionView, { controller });

    expect(
      screen.getByTestId("solo-session-location").textContent?.trim(),
    ).toBe("Stone Quay");
    expect(screen.getByTestId("solo-turn-count").textContent).toContain("1");
    expect(screen.getByTestId("solo-elapsed-time").textContent).toContain(
      "45m elapsed",
    );
    expect(screen.queryByTestId("oracle-sidebar-panel")).toBeNull();
    expect(screen.queryByTestId("adventure-workspace")).toBeNull();

    const input = screen.getByTestId(
      "solo-composer-input",
    ) as HTMLTextAreaElement;
    await fireEvent.input(input, { target: { value: "Approach the bell" } });
    await fireEvent.click(screen.getByTestId("solo-composer-submit"));

    await waitFor(() =>
      expect(screen.getAllByTestId("solo-turn")).toHaveLength(2),
    );
    expect(screen.getByTestId("solo-turn-count").textContent).toContain("2");

    await fireEvent.click(screen.getByTestId("solo-mode-ooc"));
    expect(screen.getByTestId("solo-ooc-hint")).toBeTruthy();
    await fireEvent.input(input, { target: { value: "Where is Saltmere?" } });
    await fireEvent.click(screen.getByTestId("solo-composer-submit"));

    await waitFor(() =>
      expect(screen.getByTestId("solo-ooc-exchange")).toBeTruthy(),
    );
    expect(screen.getByTestId("solo-turn-count").textContent).toContain("2");
    expect(screen.getByTestId("solo-elapsed-time").textContent).toContain(
      "45m elapsed",
    );

    await controller.closeSession();
    await waitFor(() =>
      expect(screen.getByTestId("solo-action-continue")).toBeTruthy(),
    );
    view.unmount();
    await controller.destroy();
  });

  it("renders inline recovery for AI disabled, credentials, rate limits, and concurrent lease takeover without dropping drafts", async () => {
    const { makeController, policy, generation } = await setup();
    const owner = makeController();
    const controller = makeController();
    await controller.openSession("vault-1", "session-1");
    render(SoloAdventureSessionView, { controller });

    const input = screen.getByTestId(
      "solo-composer-input",
    ) as HTMLTextAreaElement;

    // AI disabled recovery
    policy.aiDisabled = true;
    await fireEvent.input(input, { target: { value: "Raise the lantern" } });
    await fireEvent.click(screen.getByTestId("solo-composer-submit"));
    await waitFor(() =>
      expect(screen.getByTestId("solo-recovery-enable-ai")).toBeTruthy(),
    );
    expect(generation.generate).not.toHaveBeenCalled();
    expect(input.value).toBe("Raise the lantern");
    await fireEvent.click(screen.getByTestId("solo-recovery-enable-ai"));
    expect(policy.aiDisabled).toBe(false);
    expect(input.value).toBe("Raise the lantern");

    // Rate limit (429) recovery
    generation.generate.mockRejectedValueOnce(new Error("429 rate limit"));
    await fireEvent.click(screen.getByTestId("solo-composer-submit"));
    await waitFor(() =>
      expect(
        screen.getByTestId("solo-adventure-recovery").textContent,
      ).toContain("Rate limit reached"),
    );
    expect(input.value).toBe("Raise the lantern");
    await fireEvent.click(screen.getByTestId("solo-recovery-retry"));
    await waitFor(() =>
      expect(screen.getAllByTestId("solo-turn")).toHaveLength(2),
    );

    // Credentials recovery
    generation.generate.mockRejectedValueOnce(new Error("401 unauthorized"));
    await fireEvent.input(input, { target: { value: "Search the skiff" } });
    await fireEvent.click(screen.getByTestId("solo-composer-submit"));
    await waitFor(() =>
      expect(screen.getByTestId("solo-recovery-api-key-input")).toBeTruthy(),
    );
    expect(input.value).toBe("Search the skiff");
    await fireEvent.input(screen.getByTestId("solo-recovery-api-key-input"), {
      target: { value: "sk-new-key" },
    });
    await fireEvent.click(screen.getByTestId("solo-recovery-save-key"));
    await waitFor(() =>
      expect(screen.queryByTestId("solo-adventure-recovery")).toBeNull(),
    );
    expect(input.value).toBe("Search the skiff");

    // Concurrent session takeover banner
    await controller.closeSession();
    await owner.openSession("vault-1", "session-1");
    await controller.openSession("vault-1", "session-1");
    await waitFor(() =>
      expect(screen.getByTestId("solo-concurrent-control")).toBeTruthy(),
    );
    expect(input.disabled).toBe(true);
    await owner.closeSession();
    await fireEvent.click(screen.getByTestId("solo-take-control"));
    await waitFor(() => expect(input.disabled).toBe(false));

    await owner.destroy();
    await controller.destroy();
  });

  it("displays an unsaved-progress indicator on storage write failure and renders library metadata/backup controls (#6104)", async () => {
    const { makeController, repository } = await setup();
    const controller = makeController();
    await controller.openSession("vault-1", "session-1");
    render(SoloAdventureSessionView, { controller });

    const origSave = repository.save.bind(repository);
    const saveSpy = vi.spyOn(repository, "save").mockResolvedValueOnce({
      ok: false,
      error: new DOMException("Storage full", "QuotaExceededError"),
    });
    const input = screen.getByTestId(
      "solo-composer-input",
    ) as HTMLTextAreaElement;
    await fireEvent.input(input, { target: { value: "Check the quay gate" } });
    await fireEvent.click(screen.getByTestId("solo-composer-submit"));

    await waitFor(() =>
      expect(screen.getByTestId("solo-unsaved-indicator")).toBeTruthy(),
    );
    expect(input.value).toBe("Check the quay gate");
    saveSpy.mockImplementation(origSave);
    await fireEvent.click(screen.getByTestId("solo-recovery-retry"));
    await waitFor(() =>
      expect(screen.queryByTestId("solo-unsaved-indicator")).toBeNull(),
    );
    await controller.destroy();

    const onResume = vi.fn();
    const onExportBackup = vi.fn().mockResolvedValue(undefined);
    const onDismissMissingSave = vi.fn();
    const onRetryLibrary = vi.fn();
    render(SoloAdventureLibraryPanel, {
      items: [
        {
          vaultId: "vault-1",
          isLastPlayed: true,
          entry: {
            id: "session-1",
            title: "Harbor Watch",
            status: "active",
            updatedAt: new Date().toISOString(),
            loadCondition: "normal",
            lastLocation: "Stone Quay",
          },
        },
      ],
      missingSave: { vaultId: "vault-old", sessionId: "gone" },
      onResume,
      onExportBackup,
      onDismissMissingSave,
      onRetryLibrary,
    });

    expect(screen.getByTestId("solo-device-storage-notice")).toBeTruthy();
    expect(screen.getByTestId("solo-missing-save-notice")).toBeTruthy();
    expect(
      screen.getByTestId("solo-saved-adventures-list").textContent,
    ).toContain("Stone Quay");
    await fireEvent.click(screen.getByTestId("solo-backup-session-1"));
    expect(onExportBackup).toHaveBeenCalledWith("vault-1", "session-1");
    await fireEvent.click(screen.getByTestId("solo-resume-session-1"));
    expect(onResume).toHaveBeenCalledWith("vault-1", "session-1");
  });

  it("keeps hidden aliases, motives, future places, diagnostics, and raw errors out of DOM and metadata (#6105)", async () => {
    const { makeController, repository } = await setup();
    const loaded = await repository.load("vault-1", "session-1");
    if (loaded.condition !== "normal") throw new Error("missing seed");
    const seeded = parseAdventureSession({
      ...loaded.session,
      hiddenState: {
        ...loaded.session.hiddenState,
        secrets: [
          {
            id: "sec-1",
            text: "Secret villain alias: Red Ledger",
            status: "hidden",
          },
          {
            id: "sec-2",
            text: "Hidden motive: poison the harbor master",
            status: "hidden",
          },
        ],
        gmThreads: [
          {
            id: "gm-1",
            text: "Future site: Clockwork Sanctum",
            status: "hidden",
          },
        ],
      },
      people: [
        {
          id: "person-1",
          name: "Captain Vane",
          aliases: ["Red Ledger"],
          linkedFactIds: [],
        },
      ],
      places: [
        { id: "place-quay", name: "Stone Quay" },
        { id: "place-future", name: "Clockwork Sanctum" },
      ],
      currentPlaceId: "place-quay",
      worldTime: {
        version: 1,
        elapsedMinutes: 45,
        events: [
          {
            id: "evt-1",
            turnId: loaded.session.turns[0]!.id,
            atMinute: 45,
            threadId: "gm-1",
            text: "Private timeline event at Clockwork Sanctum.",
          },
        ],
      },
      turns: loaded.session.turns.map((turn) => ({
        ...turn,
        dropped: ["diag-dropped-token"],
      })),
      oocExchanges: [
        {
          id: "ooc-err",
          kind: "ooc",
          question: "Who is behind it?",
          status: "failed",
          errorMessage: "RAW_OOC_ERROR_TOKEN",
          afterTurnCount: 1,
          createdAt: "2026-12-20T05:10:00.000Z",
          updatedAt: "2026-12-20T05:10:00.000Z",
          retrievalFailure: {
            purpose: "ooc",
            search: "failed",
            failure: "lookup",
            candidates: [],
            selected: ["RETRIEVAL_FAIL_TOKEN"],
            selectedSources: [],
            candidateCount: 0,
          },
        },
      ],
    });
    const saved = await repository.save(loaded.session.revision, seeded);
    expect(saved.ok).toBe(true);

    const controller = makeController();
    expect(await controller.openSession("vault-1", "session-1")).toBe(true);
    const { container } = render(SoloAdventureSessionView, { controller });

    const attrValues = [...container.querySelectorAll("*")]
      .flatMap((el) =>
        ["alt", "title", "aria-label", "href"]
          .map((attr) => el.getAttribute(attr))
          .filter(Boolean),
      )
      .join(" ");
    const combined = `${container.innerHTML}\n${container.textContent ?? ""}\n${attrValues}\n${controller.playerView?.pageTitle ?? ""}`;

    for (const forbidden of [
      "Red Ledger",
      "poison the harbor master",
      "Clockwork Sanctum",
      "Private timeline event",
      "diag-dropped-token",
      "RAW_OOC_ERROR_TOKEN",
      "DIAG_TOKEN",
      "RETRIEVAL_FAIL_TOKEN",
    ]) {
      expect(combined).not.toContain(forbidden);
    }
    expect(container.textContent).toContain("45m elapsed");
    expect(container.textContent).toContain(
      "Couldn't answer that question right now.",
    );
    await controller.destroy();
  });
});
