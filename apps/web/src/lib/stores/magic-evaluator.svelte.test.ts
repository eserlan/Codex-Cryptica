/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAGIC_LIMITS,
  createEmptyMagicEvaluation,
  type MagicSystemAiCritique,
} from "generator-engine/magic-evaluator";
import {
  MAGIC_EVALUATOR_DRAFT_KEY,
  MagicEvaluatorStore,
  type MagicEvaluatorStoreDeps,
} from "./magic-evaluator.svelte";
import { SeoImportService } from "#lib/services/seo/import-handler.js";
import type { StorageLike } from "#lib/utils/runtime-deps.js";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    get length() {
      return map.size;
    },
    key: (index) => Array.from(map.keys())[index] ?? null,
  };
}

function makeStore(overrides: MagicEvaluatorStoreDeps = {}) {
  const storage = overrides.storage ?? createMemoryStorage();
  const defaults = {
    storage,
    copyContent: vi.fn().mockResolvedValue(true),
    stagePendingImport: vi.fn((key: string, value: string) =>
      storage.setItem(key, value),
    ),
    trackSave: vi.fn(),
    trackFailure: vi.fn(),
    trackAction: vi.fn(),
    navigate: vi.fn(),
    resolveRoot: () => "/",
    aiService: { critique: vi.fn() },
    isOnline: () => true,
    now: () => new Date("2026-12-09T12:00:00.000Z"),
  };
  const resolved = { ...defaults, ...overrides };
  const store = new MagicEvaluatorStore(resolved);

  return {
    store,
    storage,
    copyContent: resolved.copyContent,
    stagePendingImport: resolved.stagePendingImport,
    trackSave: resolved.trackSave,
    trackFailure: resolved.trackFailure,
    trackAction: resolved.trackAction,
    navigate: resolved.navigate,
    aiService: resolved.aiService,
  };
}

describe("MagicEvaluatorStore", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("loads valid drafts and degrades gracefully on malformed JSON or blocked storage", () => {
    const storage = createMemoryStorage();
    storage.setItem(
      MAGIC_EVALUATOR_DRAFT_KEY,
      JSON.stringify({
        ...createEmptyMagicEvaluation(),
        profile: {
          ...createEmptyMagicEvaluation().profile,
          name: "Saved Storm-Salt",
          intent: "hard",
        },
      }),
    );

    const { store } = makeStore({ storage });
    store.loadDraft();
    expect(store.evaluation.profile.name).toBe("Saved Storm-Salt");
    expect(store.storageWarning).toBeNull();

    // Malformed JSON fallback
    storage.setItem(MAGIC_EVALUATOR_DRAFT_KEY, "{broken json");
    store.loadDraft();
    expect(store.evaluation.profile.name).toBe("");
    expect(store.storageWarning).toMatch(/unreadable/i);

    // Invalid schema fallback
    storage.setItem(
      MAGIC_EVALUATOR_DRAFT_KEY,
      JSON.stringify({ version: 99, profile: { intent: "invalid" } }),
    );
    store.loadDraft();
    expect(store.evaluation.version).toBe(1);
    expect(store.storageWarning).toMatch(/unreadable/i);

    // SecurityError blocked storage fallback
    const blockedStorage: StorageLike = {
      getItem() {
        throw new DOMException("Denied", "SecurityError");
      },
      setItem() {
        throw new DOMException("Denied", "SecurityError");
      },
      removeItem() {},
      length: 0,
      key: () => null,
    };
    const blocked = makeStore({ storage: blockedStorage }).store;
    blocked.loadDraft();
    expect(blocked.storageWarning).toMatch(/blocked/i);
    blocked.updateProfile({ name: "In Memory Only" });
    expect(blocked.evaluation.profile.name).toBe("In Memory Only");
    expect(blocked.storageWarning).toMatch(/unavailable/i);
  });

  it("supports worked example loading, priority pinning/reordering, reset, and undo", () => {
    const { store, storage } = makeStore();
    store.updateProfile({ name: "My Custom Magic" });
    store.loadWorkedExample();

    expect(store.evaluation.profile.name).toBe("Copper-Thorn Grafting");
    expect(store.undoSnapshot?.profile.name).toBe("My Custom Magic");

    // Undo immediately after Load worked example restores prior draft
    store.undoLastResetOrLoad();
    expect(store.evaluation.profile.name).toBe("My Custom Magic");

    // Reload worked example and edit priorities
    store.loadWorkedExample();
    expect(
      store.diagnostics.revisionPriorities.map((p) => p.dimensionId),
    ).toEqual(["exploits", "limits", "narrative-purpose"]);
    store.movePriority("limits", "up");
    expect(store.undoSnapshot).toBeNull();
    expect(
      store.diagnostics.revisionPriorities.map((p) => p.dimensionId),
    ).toEqual(["limits", "exploits", "narrative-purpose"]);

    // Unpin non-needs-revision dimension
    store.togglePriorityPin("narrative-purpose");
    expect(
      store.diagnostics.revisionPriorities.map((p) => p.dimensionId),
    ).toEqual(["limits", "exploits"]);

    // Reset clears storage and supports undo back to edited worked example
    store.resetEvaluation();
    expect(store.evaluation.profile.name).toBe("");
    expect(storage.getItem(MAGIC_EVALUATOR_DRAFT_KEY)).toBeNull();
    store.undoLastResetOrLoad();
    expect(store.evaluation.profile.name).toBe("Copper-Thorn Grafting");
    expect(
      store.diagnostics.revisionPriorities.map((p) => p.dimensionId),
    ).toEqual(["limits", "exploits"]);
  });

  it.each([
    ["load then load", ["loadWorkedExample", "loadWorkedExample"]],
    ["load then reset", ["loadWorkedExample", "resetEvaluation"]],
    ["reset then load", ["resetEvaluation", "loadWorkedExample"]],
  ] as const)(
    "keeps the authored draft undoable after %s",
    (_label, actions) => {
      const { store, storage } = makeStore();
      store.updateProfile({ name: "My Custom Magic" });

      for (const action of actions) store[action]();
      store.undoLastResetOrLoad();

      expect(store.evaluation.profile.name).toBe("My Custom Magic");
      expect(storage.getItem(MAGIC_EVALUATOR_DRAFT_KEY)).toContain(
        "My Custom Magic",
      );
      expect(store.undoSnapshot).toBeNull();
    },
  );

  it("handles Markdown copy success with timer cleanup and manual-copy fallback on failure", async () => {
    vi.useFakeTimers();
    const { store, copyContent, trackAction } = makeStore();
    store.loadWorkedExample();

    const ok = await store.copyAsMarkdown();
    expect(ok).toBe(true);
    expect(store.copyStatus).toBe("copied");
    expect(store.copyFallbackText).toBeNull();
    expect(copyContent).toHaveBeenCalledOnce();
    expect(trackAction).toHaveBeenCalledWith("copy", {
      generator_type: "magic-system-evaluator",
    });

    vi.advanceTimersByTime(2500);
    expect(store.copyStatus).toBe("idle");

    // Calling destroy cancels pending reset timer without firing post-teardown updates
    await store.copyAsMarkdown();
    expect(store.copyStatus).toBe("copied");
    store.destroy();
    vi.advanceTimersByTime(3000);
    expect(store.copyStatus).toBe("copied");

    // Failure path populates fallback text
    const failing = makeStore({
      copyContent: vi.fn().mockResolvedValue(false),
    }).store;
    failing.loadWorkedExample();
    const failedOk = await failing.copyAsMarkdown();
    expect(failedOk).toBe(false);
    expect(failing.copyStatus).toBe("failed");
    expect(failing.copyFallbackText).toContain("Copper-Thorn Grafting");

    failing.closeCopyFallback();
    expect(failing.copyFallbackText).toBeNull();
    expect(failing.copyStatus).toBe("idle");

    store.destroy();
  });

  it("builds versioned JSON export without any percentage score", () => {
    const { store } = makeStore();
    store.loadWorkedExample();
    const exported = JSON.parse(store.buildJsonExportString()) as {
      format: string;
      evaluation: { profile: { name: string } };
      diagnostics: { statusCounts: { fit: number } };
    };
    expect(exported.format).toBe("codex-cryptica.magic-system-evaluation/v1");
    expect(exported.evaluation.profile.name).toBe("Copper-Thorn Grafting");
    expect(exported.diagnostics.statusCounts.fit).toBe(6);
    expect(store.exportFilename("json")).toBe("copper-thorn-grafting.json");
  });

  it("stages linked Vault notes and passes real SeoImportService cross-layer contract", async () => {
    const storage = createMemoryStorage();
    const { store, navigate, trackSave } = makeStore({ storage });
    store.loadWorkedExample();

    const staged = await store.saveToVault();
    expect(staged).toBe(true);
    expect(store.isSaving).toBe(false);
    expect(trackSave).toHaveBeenCalledWith(
      expect.objectContaining({
        generatorType: "magic-system-evaluator",
        isHubBatch: true,
        itemCount: 2,
      }),
    );
    expect(navigate).toHaveBeenCalledWith(
      "/?utm_source=tools-magic-system-evaluator&utm_medium=save-to-vault&utm_campaign=seo-funnel",
    );

    // Cross-layer handoff into real SeoImportService
    let nextId = 1;
    const entities: Record<string, any> = {};
    const addConnection = vi.fn(
      async (src: string, target: string, type: string, label: string) => {
        entities[src].connections.push({ target, type, label });
      },
    );
    const updateEntity = vi.fn(
      async (id: string, patch: Record<string, unknown>) => {
        Object.assign(entities[id], patch);
      },
    );
    const fakeVault = {
      isInitialized: true,
      activeVaultId: "vault-1",
      selectedEntityId: null as string | null,
      entities,
      get allEntities() {
        return Object.values(entities);
      },
      createEntity: vi.fn(
        async (type: string, title: string, opts: Record<string, unknown>) => {
          const id = `note-${nextId++}`;
          entities[id] = { id, type, title, ...opts, connections: [] };
          return id;
        },
      ),
      updateEntity,
      addConnection,
    };
    const fakeRegistry = {
      availableVaults: [{ id: "vault-1", name: "Test Campaign" }],
      vaultName: "Test Campaign",
      init: vi.fn(),
    };

    const importService = new SeoImportService(
      fakeVault as never,
      fakeRegistry as never,
      storage,
      undefined as never,
      {
        location: { search: "", pathname: "/", hash: "" },
        history: { replaceState: vi.fn() },
      },
      { title: "Codex" },
    );

    const result = await importService.checkAndHandlePendingImport();
    expect(result).toMatchObject({
      status: "imported",
      count: 2,
      rootTitle: "Copper-Thorn Grafting",
      sourceGeneratorType: "magic-system-evaluator",
    });
    expect(Object.values(entities)).toHaveLength(2);
    expect(updateEntity).toHaveBeenCalledWith("note-2", { parent: "note-1" });
    expect(addConnection).toHaveBeenCalled();
  });

  it("handles Save to Vault storage failures cleanly without navigating", async () => {
    const { store, navigate, trackSave, trackFailure } = makeStore({
      stagePendingImport: () => {
        throw new DOMException("Full", "QuotaExceededError");
      },
    });
    store.loadWorkedExample();

    const ok = await store.saveToVault();
    expect(ok).toBe(false);
    expect(store.isSaving).toBe(false);
    expect(store.saveError).toMatch(/storage is full/i);
    expect(trackFailure).toHaveBeenCalledOnce();
    expect(trackSave).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("gates optional AI critique behind explicit consent and online state, supports abort, and adopts questions", async () => {
    let online = false;
    const critiquePayload: MagicSystemAiCritique = {
      intentCheck: "Intent aligns well.",
      blindSpots: [
        {
          dimensionId: "cost",
          observation: "Clean rainwater is rare during fen summers.",
          suggestedQuestion: "Can boiled bog water substitute in an emergency?",
        },
      ],
      exploitRisks: ["Courier chains"],
      questionsForAuthor: ["Who controls winter thorn harvesting?"],
    };
    let resolveAi!: (val: MagicSystemAiCritique) => void;
    const critique = vi.fn(
      (_eval, _signal?: AbortSignal) =>
        new Promise<MagicSystemAiCritique>((resolve) => {
          resolveAi = resolve;
        }),
    );

    const { store } = makeStore({
      aiService: { critique },
      isOnline: () => online,
    });
    store.loadWorkedExample();

    // Gate 1: consent required
    expect(await store.requestAiCritique()).toBe(false);
    expect(store.aiError).toMatch(/privacy notice/i);
    expect(critique).not.toHaveBeenCalled();

    // Gate 2: offline blocked
    store.setAiConsent(true);
    expect(await store.requestAiCritique()).toBe(false);
    expect(store.aiError).toMatch(/offline/i);
    expect(critique).not.toHaveBeenCalled();

    // Gate 3: online + consented + abort cancellation
    online = true;
    const firstCall = store.requestAiCritique();
    expect(store.aiState).toBe("loading");
    store.cancelAiRequest();
    resolveAi(critiquePayload);
    expect(await firstCall).toBe(false);
    expect(store.aiCritique).toBeNull();

    // Gate 4: completes cleanly and adopts question without duplicate
    const secondCall = store.requestAiCritique();
    resolveAi(critiquePayload);
    expect(await secondCall).toBe(true);
    expect(store.aiState).toBe("done");
    expect(store.aiCritique).toEqual(critiquePayload);

    store.adoptAiQuestion(
      "cost",
      "Can boiled bog water substitute in an emergency?",
    );
    expect(store.evaluation.dimensions.cost.openQuestions).toContain(
      "Can boiled bog water substitute in an emergency?",
    );
    const beforeDedupe = store.evaluation.dimensions.cost.openQuestions;
    store.adoptAiQuestion(
      "cost",
      "Can boiled bog water substitute in an emergency?",
    );
    expect(store.evaluation.dimensions.cost.openQuestions).toBe(beforeDedupe);
  });

  it("refuses adoptAiQuestion when appending would exceed MAGIC_LIMITS.dimensionField and preserves the draft across reload", () => {
    const { store, storage } = makeStore();
    const nearCap = "a".repeat(MAGIC_LIMITS.dimensionField - 150);
    store.updateDimension("cost", { openQuestions: nearCap });

    const longQuestion = "q".repeat(250);
    store.adoptAiQuestion("cost", longQuestion);

    expect(store.evaluation.dimensions.cost.openQuestions).toBe(nearCap);
    expect(store.statusMessage).toContain("limit");

    // Reloading from storage must preserve the draft intact rather than wiping it.
    const { store: reloaded } = makeStore({ storage });
    reloaded.loadDraft();
    expect(reloaded.storageWarning).toBeNull();
    expect(reloaded.evaluation.dimensions.cost.openQuestions).toBe(nearCap);
    reloaded.destroy();
    store.destroy();
  });
});
