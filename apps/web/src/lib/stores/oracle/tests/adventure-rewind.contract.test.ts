/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { unzipSync, strFromU8 } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Entity, StatSheetField } from "schema";
import { ESSER_CHARACTER_TEMPLATE_ID } from "@codex/stat-sheet-engine";
import {
  applyCompletedTurn,
  type AdventureSession,
  type AdventureTurnProposal,
} from "@codex/adventure-engine";
import {
  AdventureControlAuthority,
  type AdventureControlLease,
  type AdventureLeaseKey,
} from "#lib/services/adventure/adventure-control-lease.js";
import { AdventureControlCoordinator } from "#lib/services/adventure/adventure-control-coordinator.js";
import { createAdventureEsserPort } from "#lib/services/adventure/adventure-esser-port.js";
import { AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import {
  createMemoryAdventureUndoStore,
  createOpfsAdventureUndoStore,
  type AdventureUndoSnapshot,
} from "#lib/services/adventure/adventure-undo-storage.js";
import { EsserCheckService } from "#lib/services/esser/esser-check-service.js";
import {
  ADVENTURE_UNDO_DIR,
  VAULTS_DIR,
  deleteVaultDir,
  getDirHandle,
  readFileAsText,
} from "#lib/utils/opfs.js";
import { exportVaultToZip } from "#lib/utils/vault-archive.js";
import {
  AdventureManager,
  type AdventureManagerDependencies,
} from "#lib/stores/oracle/adventure-manager.svelte.js";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import AdventureLatestTurnActions from "#lib/components/oracle/adventure/AdventureLatestTurnActions.svelte";
import { SoloAdventureSessionController } from "#lib/components/solo/solo-adventure-session.svelte.js";
import {
  SOLO_SAVE_INDEX_KEY,
  SoloAdventureSaveStore,
} from "#lib/components/solo/solo-adventure-saves.js";
import type { SoloAiSettingsPort } from "#lib/components/solo/solo-adventure-eligibility.js";
import {
  dependencies,
  packageRef,
  referencePackageCache,
  startInput,
} from "./adventure-fixtures";

let capturedDownloadBlob: Blob | null = null;

vi.mock("#lib/utils/download.js", () => ({
  downloadBlob: vi.fn((blob: Blob) => {
    capturedDownloadBlob = blob;
  }),
  downloadText: vi.fn(),
}));

vi.mock("#lib/utils/idb.js", () => ({
  getDB: vi.fn().mockRejectedValue(new Error("no-idb-in-test")),
}));

function createMemoryDirectory(): FileSystemDirectoryHandle {
  const dirs = new Map<string, ReturnType<typeof createMemoryDirectory>>();
  const files = new Map<string, string>();
  const makeFile = (value: string) => ({
    size: value.length,
    lastModified: 0,
    text: async () => value,
    arrayBuffer: async () => new TextEncoder().encode(value).buffer,
  });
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
          return makeFile(files.get(name) ?? "");
        },
        async createWritable() {
          let buffer = "";
          return {
            async write(chunk: string | Blob) {
              buffer = typeof chunk === "string" ? chunk : await chunk.text();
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
      if (!files.has(name) && !dirs.has(name)) {
        throw new DOMException("missing", "NotFoundError");
      }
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
            getFile: async () => makeFile(value),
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

function proposalWith(
  narration: string,
  options: {
    secretText?: string;
    provisionalFact?: string;
    esserStrikes?: AdventureTurnProposal["kind"] extends never
      ? never
      : Array<{
          target: "player" | "npc";
          action: "strike" | "recover";
          reason: string;
          npcName?: string;
        }>;
    packageSceneId?: string;
    packageEvent?: {
      recordId: string;
      kind: "scene";
      to: "resolved";
      certainty: "confirmed";
      note: string;
    };
  } = {},
): AdventureTurnProposal {
  return {
    kind: "complete",
    narration,
    visiblePatch: {
      situation: { text: narration.slice(0, 48), source: "provisional" },
      ...(options.packageSceneId
        ? { packageSceneId: options.packageSceneId }
        : {}),
      objectives: { add: [], update: [], removeIds: [] },
      activeCharacters: { add: [], update: [], removeIds: [] },
      knownFacts: { add: [], update: [], removeIds: [] },
      relationships: { add: [], update: [], removeIds: [] },
    },
    hiddenPatch: {
      secrets: {
        add: options.secretText
          ? [{ text: options.secretText, status: "hidden" as const }]
          : [],
        update: [],
        removeIds: [],
      },
      gmThreads: { add: [], update: [], removeIds: [] },
    },
    revealSecretIds: [],
    provisionalFacts: options.provisionalFact
      ? [
          {
            kind: "clue" as const,
            name: options.provisionalFact,
            summary: options.provisionalFact,
            visibility: "player-visible" as const,
          },
        ]
      : [],
    sourceRecordIds: [],
    ...(options.esserStrikes ? { esserStrikes: options.esserStrikes } : {}),
    ...(options.packageEvent ? { packageEvents: [options.packageEvent] } : {}),
  } as AdventureTurnProposal;
}

function makeEsserCharacter(strikes = 0, max = 3): Entity {
  const fields: StatSheetField[] = [
    { id: "might", label: "Might", type: "number", value: 2 },
    { id: "skills", label: "Skills", type: "item-table", rows: [] },
    {
      id: "strikes",
      label: "Strikes",
      type: "counter",
      value: strikes,
      max,
    },
  ];
  return {
    id: "pc-1",
    vaultId: "vault-1",
    type: "character",
    title: "Mara",
    content: "Guide",
    statSheet: {
      templateId: ESSER_CHARACTER_TEMPLATE_ID,
      fields,
    },
  } as unknown as Entity;
}

function makeSeedSession(vaultId = "vault-1", id = "adv-1"): AdventureSession {
  const base = initialSession({
    ...startInput,
    vaultId,
    now: "2026-12-26T00:00:00.000Z",
    idGenerator: () => id,
  });
  const opening = applyCompletedTurn(
    base,
    proposalWith("Rain slicks the cobbles of the outer gate."),
    {
      turnId: "turn-open",
      inputId: "in-open",
      playerAction: "",
      now: "2026-12-26T00:01:00.000Z",
    },
  );
  if (!opening.ok) throw new Error("Failed to seed opening turn");
  return opening.value;
}

describe("Issue #6447: Latest-Turn Undo, Edit & Re-run, and Regenerate", () => {
  beforeEach(() => {
    capturedDownloadBlob = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("stores sidecars at OPFS root outside vaults/, validates paths & schemas, falls back to memory, and cleans up on deletes", async () => {
    const root = createMemoryDirectory();
    const store = createOpfsAdventureUndoStore({
      getRoot: async () => root,
      fallback: createMemoryAdventureUndoStore(),
    });
    const session = makeSeedSession("vault-1", "adv-1");
    const snapshot: AdventureUndoSnapshot = {
      version: 1,
      vaultId: "vault-1",
      targetSessionId: "adv-1",
      committedTurnId: "turn-2",
      playerAction: "Inspect the gate",
      preTurnSession: session,
      esserAppliedDeltas: [],
      createdAt: "2026-12-26T00:02:00.000Z",
    };

    await store.save(snapshot);
    const raw = await readFileAsText(root, [
      ADVENTURE_UNDO_DIR,
      "vault-1",
      "adv-1.json",
    ]);
    expect(JSON.parse(raw).committedTurnId).toBe("turn-2");
    expect(await store.load("vault-1", "adv-1")).toMatchObject({
      committedTurnId: "turn-2",
      playerAction: "Inspect the gate",
    });

    // Reject path traversal and unsafe session IDs before touching OPFS.
    await expect(
      store.save({ ...snapshot, vaultId: "../escape" }),
    ).rejects.toThrow();
    await expect(store.load("a/b", "adv-1")).rejects.toThrow();
    await expect(store.load("vault-1", "../adv-1")).rejects.toThrow();
    await expect(store.delete("..", "adv-1")).rejects.toThrow();
    await expect(store.deleteVault("vault/sub")).rejects.toThrow();

    // Corrupt or schema-invalid sidecar returns null without throwing.
    const undoVaultDir = await getDirHandle(
      root,
      [ADVENTURE_UNDO_DIR, "vault-1"],
      false,
    );
    const corruptFile = await undoVaultDir.getFileHandle("corrupt.json", {
      create: true,
    });
    const w = await corruptFile.createWritable();
    await w.write("{not-valid-json");
    await w.close();
    expect(await store.load("vault-1", "corrupt")).toBeNull();

    const mismatchFile = await undoVaultDir.getFileHandle("adv-mismatch.json", {
      create: true,
    });
    const w2 = await mismatchFile.createWritable();
    await w2.write(JSON.stringify({ ...snapshot, version: 99 }));
    await w2.close();
    expect(await store.load("vault-1", "adv-mismatch")).toBeNull();

    // Repository archive & backup scans ignore OPFS root sidecars; deleteArchived / deleteUnreadable / deleteVaultDir clean them up.
    vi.stubGlobal("navigator", {
      storage: { getDirectory: async () => root },
    });
    const repo = new AdventureSessionRepository(
      async (vaultId) => getDirHandle(root, [VAULTS_DIR, vaultId], true),
      { undoStore: store },
    );
    const archivedSession: AdventureSession = {
      ...session,
      status: "archived",
      revision: session.revision + 1,
    };
    await repo.save(null, archivedSession);
    // Re-save undo sidecar for adv-1, then verify zip export & repo scans exclude it.
    await store.save(snapshot);

    const listing = await repo.list("vault-1");
    expect(listing.entries.map((e) => e.id)).toEqual(["adv-1"]);
    const backupDocs = await repo.readAllForBackup("vault-1");
    expect(backupDocs).toHaveLength(1);

    const zipCount = await exportVaultToZip("vault-1", "Test Vault");
    expect(zipCount).toBe(1);
    expect(capturedDownloadBlob).not.toBeNull();
    const zipBytes = new Uint8Array(await capturedDownloadBlob!.arrayBuffer());
    const unzipped = unzipSync(zipBytes);
    const zipKeys = Object.keys(unzipped);
    expect(zipKeys.some((k) => k.includes("adventure-undo"))).toBe(false);
    expect(zipKeys.some((k) => k.includes("committedTurnId"))).toBe(false);
    const archivedInZip = strFromU8(
      unzipped["vault/.codex/adventures/adv-1.json"]!,
    );
    expect(archivedInZip).not.toContain("Inspect the gate");

    const delArchived = await repo.deleteArchived(
      "vault-1",
      "adv-1",
      archivedSession.revision,
    );
    expect(delArchived).toEqual({ ok: true });
    expect(await store.load("vault-1", "adv-1")).toBeNull();

    // deleteUnreadable also cleans up matching undo sidecar.
    const advDir = await getDirHandle(
      root,
      [VAULTS_DIR, "vault-1", ".codex", "adventures"],
      true,
    );
    const badFile = await advDir.getFileHandle("adv-bad.json", {
      create: true,
    });
    const w3 = await badFile.createWritable();
    await w3.write("{broken");
    await w3.close();
    await store.save({
      ...snapshot,
      targetSessionId: "adv-bad",
      preTurnSession: { ...session, id: "adv-bad" },
    });
    const delUnreadable = await repo.deleteUnreadable("vault-1", "adv-bad");
    expect(delUnreadable).toEqual({ ok: true });
    expect(await store.load("vault-1", "adv-bad")).toBeNull();

    // deleteVaultDir cleans up adventure-undo/<vaultId>.
    await store.save(snapshot);
    await deleteVaultDir(root, "vault-1");
    expect(await store.load("vault-1", "adv-1")).toBeNull();

    // Memory fallback when navigator.storage.getDirectory is absent.
    vi.stubGlobal("navigator", {});
    const memFallbackStore = createOpfsAdventureUndoStore();
    await memFallbackStore.save(snapshot);
    expect(await memFallbackStore.load("vault-1", "adv-1")).toMatchObject({
      committedTurnId: "turn-2",
    });
    await memFallbackStore.deleteVault("vault-1");
    expect(await memFallbackStore.load("vault-1", "adv-1")).toBeNull();
  });

  it("reports appliedDelta and reverses ESSER strikes relative to current sheet with clamping & write failure safety", async () => {
    let pc = makeEsserCharacter(1, 3);
    let failWrites = false;
    const service = new EsserCheckService({
      rollD20: () =>
        ({
          total: 12,
          parts: [{ type: "dice", sides: 20, rolls: [12], value: 12 }],
        }) as never,
      recordRoll: async () => {},
      vttEnabled: () => false,
      sendToVtt: () => {},
      notify: () => {},
    });
    const esser = createAdventureEsserPort({
      isActive: () => true,
      getPlayerEntity: () => pc,
      writeSheet: async (_id, sheet) => {
        if (failWrites) throw new Error("disk-error");
        pc = { ...pc, statSheet: sheet };
      },
      runCheck: (req, opts) => service.run(req, opts),
    });
    const session = makeSeedSession();

    const strikeRes = await esser.applyLedgerEntry(session, {
      id: "e-1",
      turnId: "turn-2",
      target: "player",
      action: "strike",
      reason: "Blade graze",
      source: "gm",
      status: "pending",
      createdAt: "2026-12-26T00:02:00.000Z",
    });
    expect(strikeRes.ok).toBe(true);
    if (strikeRes.ok) expect(strikeRes.appliedDelta).toBe(1);
    expect(pc.statSheet!.fields.find((f) => f.id === "strikes")?.value).toBe(2);

    // Clamped strike at capacity 3 returns appliedDelta: 0.
    pc = makeEsserCharacter(3, 3);
    const clampedRes = await esser.applyLedgerEntry(session, {
      id: "e-2",
      turnId: "turn-2",
      target: "player",
      action: "strike",
      reason: "Already out",
      source: "gm",
      status: "pending",
      createdAt: "2026-12-26T00:02:00.000Z",
    });
    expect(clampedRes.ok).toBe(true);
    if (clampedRes.ok) expect(clampedRes.appliedDelta).toBe(0);

    // Relative reversal preserves unrelated manual edits (3 -> 2 on undo of +1, not reset to 1).
    const rev1 = await esser.reverseStrikeDelta!(session, 1);
    expect(rev1).toEqual({ ok: true, appliedDelta: -1 });
    expect(pc.statSheet!.fields.find((f) => f.id === "strikes")?.value).toBe(2);

    // Failed write returns { ok: false, reason } and restores original sheet.
    failWrites = true;
    const revFail = await esser.reverseStrikeDelta!(session, 1);
    expect(revFail.ok).toBe(false);
    expect(pc.statSheet!.fields.find((f) => f.id === "strikes")?.value).toBe(2);
  });

  it("supports Solo <-> Full AI GM handoff, OOC revision drift & clamping, rolled-turn rewind, ESSER reversal, rest invalidation, and failure rollbacks", async () => {
    const root = createMemoryDirectory();
    vi.stubGlobal("navigator", {
      onLine: true,
      storage: { getDirectory: async () => root },
    });
    const memStorage = createMemoryStorage();
    memStorage.setItem(
      SOLO_SAVE_INDEX_KEY,
      JSON.stringify({ version: 1, vaultIds: ["vault-1"] }),
    );
    vi.stubGlobal("localStorage", memStorage);

    const undoStore = createOpfsAdventureUndoStore({
      getRoot: async () => root,
      fallback: createMemoryAdventureUndoStore(),
    });
    const repo = new AdventureSessionRepository(
      async (vaultId) => getDirHandle(root, [VAULTS_DIR, vaultId], true),
      { undoStore },
    );

    const seed = makeSeedSession("vault-1", "adv-contract");
    await repo.save(null, seed);

    let pc = makeEsserCharacter(0, 3);
    let failSheetWrite = false;
    const service = new EsserCheckService({
      rollD20: () =>
        ({
          total: 14,
          parts: [{ type: "dice", sides: 20, rolls: [14], value: 14 }],
        }) as never,
      recordRoll: async () => {},
      vttEnabled: () => false,
      sendToVtt: () => {},
      notify: () => {},
    });
    const esserPort = createAdventureEsserPort({
      isActive: () => true,
      getPlayerEntity: () => pc,
      writeSheet: async (_id, sheet) => {
        if (failSheetWrite) throw new Error("sheet-write-blocked");
        pc = { ...pc, statSheet: sheet };
      },
      runCheck: (req, opts) => service.run(req, opts),
    });

    const clearedInteractions: string[] = [];
    let turnCounter = 0;
    const db = createMemoryDb();
    const authority = new AdventureControlAuthority(db as never);
    const saveStore = new SoloAdventureSaveStore({
      repository: repo,
      storage: memStorage,
      durableIndex: null,
      createVault: async () => "vault-1",
      hasVault: async (id) => id === "vault-1",
      isGuest: () => false,
    });
    const settings: SoloAiSettingsPort = {
      apiKey: "sk-test",
      effectiveApiKey: "sk-test",
      modelName: "gemini-2.5-flash",
      connectionMode: "custom-key",
      setKey: async () => {},
      clearKey: async () => {},
    };

    const solo = new SoloAdventureSessionController({
      repository: repo,
      saveStore,
      authority,
      coordinator: new AdventureControlCoordinator(authority, () => null),
      policy: { aiDisabled: false, toggleAiDisabled() {} },
      settings,
      isGuest: () => false,
      isStorageAiEnabled: () => true,
      isOnline: () => true,
      requireApiKey: () => false,
      bootstrapStorage: async () => {},
      esser: esserPort,
      clearGenerationInteraction: async (sessionId) => {
        clearedInteractions.push(sessionId);
      },
      confirmGenerationInteraction: async () => {},
      summary: {
        async summarize(req: { throughSequence: number }) {
          return { text: "Notes.", throughSequence: req.throughSequence };
        },
      },
      generation: {
        async generate(req) {
          turnCounter += 1;
          if (req.phase === "roll-resolution") {
            return proposalWith(`Resolved roll turn ${turnCounter}`);
          }
          if (req.playerAction === "Force the iron latch") {
            return {
              kind: "roll-required",
              setupNarration: "The latch resists.",
              uncertainty: "Does the latch snap?",
              stakes: "Noise could alert the watch.",
              dice: {
                expression: "1d20",
                outcomeBands: [{ id: "ok", label: "Result" }],
              },
              sourceRecordIds: [],
            } as unknown as AdventureTurnProposal;
          }
          if (req.playerAction?.includes("Strike test")) {
            return proposalWith(`Combat beat ${turnCounter}`, {
              secretText: "GM secret trapdoor",
              provisionalFact: "Guard dropped a brass key",
              esserStrikes: [
                {
                  target: "player",
                  action: "strike",
                  reason: "Turn strike",
                },
              ],
            });
          }
          return proposalWith(
            `Turn narration ${turnCounter}: ${req.playerAction}`,
            {
              secretText: `Secret-${turnCounter}`,
              provisionalFact: `Fact-${turnCounter}`,
            },
          );
        },
      },
      ooc: {
        async ask(req) {
          return {
            kind: "ooc",
            answer: `OOC answer to: ${req.question}`,
            classification: "established",
            decisions: [],
          };
        },
      },
    });

    await solo.openSession("vault-1", "adv-contract");
    // Opening turn cannot be undone.
    expect(solo.manager.canRewindLatestTurn).toBe(false);

    // Commit a turn in Solo, ask an OOC question (advancing revision without invalidating Undo), then hand off to Full AI GM.
    await solo.submitPlayAction("Inspect the gatehouse");
    expect(solo.manager.session?.turns).toHaveLength(2);
    expect(solo.manager.canRewindLatestTurn).toBe(true);

    await solo.submitAskGm("Is the gatehouse locked?");
    expect(solo.manager.session?.oocExchanges).toHaveLength(1);
    expect(solo.manager.canRewindLatestTurn).toBe(true);

    // Export zip now — must NOT contain adventure-undo sidecar!
    const zipCountBeforeUndo = await exportVaultToZip("vault-1", "Solo Vault");
    expect(zipCountBeforeUndo).toBe(1);
    const zipBefore = unzipSync(
      new Uint8Array(await capturedDownloadBlob!.arrayBuffer()),
    );
    expect(
      Object.keys(zipBefore).some((k) => k.includes("adventure-undo")),
    ).toBe(false);

    let navigatedUrl = "";
    const switchResult = await solo.switchToFullAiGm((url) => {
      navigatedUrl = url;
    });
    expect(switchResult.ok).toBe(true);
    expect(navigatedUrl).toContain("adv-contract");
    await solo.destroy();

    // Open same adventure in Full AI GM AdventureManager.
    let leaseValid = true;
    const gmAuthority = new AdventureControlAuthority(db as never);
    const gmManager = new AdventureManager({
      ...(dependencies() as unknown as AdventureManagerDependencies),
      repository: repo,
      authority: gmAuthority,
      coordinator: new AdventureControlCoordinator(gmAuthority, () => null),
      undoStore,
      esser: esserPort,
      packages: referencePackageCache(),
      clearGenerationInteraction: async (sessionId) => {
        clearedInteractions.push(sessionId);
      },
      confirmGenerationInteraction: async () => {},
      summary: {
        async summarize(req: { throughSequence: number }) {
          return { text: "Notes.", throughSequence: req.throughSequence };
        },
      },
      generation: {
        async generate(req) {
          turnCounter += 1;
          if (req.phase === "roll-resolution") {
            return proposalWith(`Rolled outcome ${turnCounter}`);
          }
          return proposalWith(`GM beat ${turnCounter}: ${req.playerAction}`, {
            secretText: `GM-secret-${turnCounter}`,
            provisionalFact: `GM-fact-${turnCounter}`,
            esserStrikes: req.playerAction?.includes("Strike test")
              ? [{ target: "player", action: "strike", reason: "Lost clash" }]
              : undefined,
          });
        },
      },
    });

    await gmManager.open("vault-1", "adv-contract");
    expect(gmManager.canRewindLatestTurn).toBe(true);

    // Undo in Full AI GM clamps post-turn OOC, clears provisionalFacts & interaction ID.
    const undone = await gmManager.undoLatestTurn();
    expect(undone).toBe(true);
    expect(gmManager.session?.turns).toHaveLength(1);
    expect(gmManager.session?.oocExchanges ?? []).toHaveLength(0);
    expect(gmManager.session?.provisionalFacts).toHaveLength(0);
    expect(gmManager.draft).toBe("Inspect the gatehouse");
    expect(gmManager.canRewindLatestTurn).toBe(false);
    expect(clearedInteractions).toContain("adv-contract");

    // ESSER Strike add -> Undo -> Regenerate leaves exact Strike count 1 (not 2).
    await gmManager.submitAction("Strike test lunge", true);
    await gmManager.confirmEsserStrike(gmManager.session!.esserLedger![0]!.id);
    expect(pc.statSheet!.fields.find((f) => f.id === "strikes")?.value).toBe(1);
    expect(gmManager.canRewindLatestTurn).toBe(true);

    // If writeSheet fails during Undo, session and sidecar remain intact.
    failSheetWrite = true;
    const failedUndo = await gmManager.undoLatestTurn();
    expect(failedUndo).toBe(false);
    expect(gmManager.session?.turns).toHaveLength(2);
    expect(gmManager.errorMessage).toContain("sheet-write-blocked");
    failSheetWrite = false;

    // Real Undo reverses 1 -> 0, re-submitting adds 1, then Regenerate rewinds & re-runs leaving exact total 1 (never 2).
    expect(await gmManager.undoLatestTurn()).toBe(true);
    expect(pc.statSheet!.fields.find((f) => f.id === "strikes")?.value).toBe(0);
    await gmManager.submitAction("Strike test lunge", true);
    await gmManager.confirmEsserStrike(gmManager.session!.esserLedger![0]!.id);
    expect(pc.statSheet!.fields.find((f) => f.id === "strikes")?.value).toBe(1);
    expect(await gmManager.regenerateLatestTurn()).toBe(true);
    await gmManager.confirmEsserStrike(gmManager.session!.esserLedger![0]!.id);
    expect(pc.statSheet!.fields.find((f) => f.id === "strikes")?.value).toBe(1);

    // Manual rest invalidates sidecar.
    await gmManager.takeEsserRest();
    expect(pc.statSheet!.fields.find((f) => f.id === "strikes")?.value).toBe(0);
    expect(gmManager.canRewindLatestTurn).toBe(false);

    // Edit & Re-run + rolled turn rewind + compensating rollback on repository.save failure.
    await gmManager.submitAction("Strike test two", true);
    await gmManager.confirmEsserStrike(
      gmManager.session!.esserLedger!.at(-1)!.id,
    );
    expect(pc.statSheet!.fields.find((f) => f.id === "strikes")?.value).toBe(1);

    const originalSave = repo.save.bind(repo);
    vi.spyOn(repo, "save").mockResolvedValueOnce({
      ok: false,
      error: new Error("revision-conflict"),
    });
    expect(await gmManager.undoLatestTurn()).toBe(false);
    // Compensating rollback put Strike back to 1!
    expect(pc.statSheet!.fields.find((f) => f.id === "strikes")?.value).toBe(1);
    expect(gmManager.canRewindLatestTurn).toBe(true);
    vi.mocked(repo.save).mockRestore();
    void originalSave;

    // Edit & Re-run succeeds.
    expect(await gmManager.editAndRerunLatestTurn("Step softly")).toBe(true);
    expect(gmManager.session?.turns.at(-1)?.playerAction).toBe("Step softly");
    // Prior Strike from undone turn was reversed and not re-added.
    expect(pc.statSheet!.fields.find((f) => f.id === "strikes")?.value).toBe(0);

    // Rolled turn: stage on roll-required, hidden while pending, available after resolve, rewinds to pre-roll.
    const gmRollManager = new AdventureManager({
      ...(dependencies() as unknown as AdventureManagerDependencies),
      repository: repo,
      authority: {
        acquire: async (k: AdventureLeaseKey) => ({
          ok: true,
          lease: {
            ...k,
            ownerId: "o2",
            fencingToken: 2,
            expiresAt: Date.now() + 10_000,
          },
        }),
        verify: async () => leaseValid,
        renew: async (l: AdventureControlLease) => ({ ok: true, lease: l }),
        release: async () => {},
      } as unknown as AdventureControlAuthority,
      coordinator: new AdventureControlCoordinator(
        new AdventureControlAuthority(),
      ),
      undoStore,
      esser: esserPort,
      clearGenerationInteraction: async () => {},
      confirmGenerationInteraction: async () => {},
      summary: {
        async summarize(req: { throughSequence: number }) {
          return { text: "Notes.", throughSequence: req.throughSequence };
        },
      },
      generation: {
        async generate(req) {
          if (req.phase === "roll-resolution") {
            return proposalWith("The latch snaps open cleanly.");
          }
          return {
            kind: "roll-required",
            setupNarration: "The latch resists.",
            uncertainty: "Does it open?",
            stakes: "Alarm bells.",
            dice: {
              expression: "1d20",
              outcomeBands: [{ id: "ok", label: "Result" }],
            },
            sourceRecordIds: [],
          } as unknown as AdventureTurnProposal;
        },
      },
    });
    await gmManager.close();
    await gmRollManager.open("vault-1", "adv-contract");

    await gmRollManager.submitAction("Force the iron latch", true);
    expect(gmRollManager.session?.pendingRoll).not.toBeNull();
    expect(gmRollManager.canRewindLatestTurn).toBe(false);

    await gmRollManager.rollCodexDice();
    expect(gmRollManager.session?.pendingRoll).toBeNull();
    expect(gmRollManager.canRewindLatestTurn).toBe(true);

    // Lease fencing blocks Undo when lease is invalid.
    leaseValid = false;
    expect(await gmRollManager.undoLatestTurn()).toBe(false);
    expect(gmRollManager.session?.turns.at(-1)?.playerAction).toBe(
      "Force the iron latch",
    );

    leaseValid = true;
    expect(await gmRollManager.undoLatestTurn()).toBe(true);
    expect(gmRollManager.session?.pendingRoll).toBeNull();
    expect(gmRollManager.draft).toBe("Force the iron latch");

    // packageProgress restoration check: package events from undone turn are gone.
    const pkgSessionBase = initialSession({
      ...startInput,
      vaultId: "vault-1",
      sourcePackage: packageRef,
      now: "2026-12-26T00:00:00.000Z",
      idGenerator: () => "adv-pkg",
    });
    const pkgOpen = applyCompletedTurn(
      {
        ...pkgSessionBase,
        packageProgress: { sceneId: "ros-scene-1-landing" },
      },
      proposalWith("Arrival at the landing."),
      {
        turnId: "pkg-t0",
        inputId: "pkg-i0",
        playerAction: "",
        now: "2026-12-26T00:01:00.000Z",
      },
    );
    if (!pkgOpen.ok) throw new Error("pkg open failed");
    await repo.save(null, pkgOpen.value);

    const pkgManager = new AdventureManager({
      ...(dependencies() as unknown as AdventureManagerDependencies),
      repository: repo,
      packages: referencePackageCache(),
      undoStore,
      clearGenerationInteraction: async () => {},
      confirmGenerationInteraction: async () => {},
      summary: {
        async summarize(req: { throughSequence: number }) {
          return { text: "Notes.", throughSequence: req.throughSequence };
        },
      },
      generation: {
        async generate() {
          return proposalWith("You enter the yard.", {
            packageSceneId: "ros-scene-2-yard",
            packageEvent: {
              recordId: "ros-scene-1-landing",
              kind: "scene",
              to: "resolved",
              certainty: "confirmed",
              note: "Landing cleared.",
            },
          });
        },
      },
    });
    await pkgManager.open("vault-1", "adv-pkg");
    const preEventsCount =
      pkgManager.session?.packageProgress?.events?.length ?? 0;
    await pkgManager.submitAction("Walk into the yard", true);
    expect(pkgManager.session?.packageProgress?.sceneId).toBe(
      "ros-scene-2-yard",
    );
    expect(
      pkgManager.session?.packageProgress?.events?.length ?? 0,
    ).toBeGreaterThan(preEventsCount);
    expect(await pkgManager.undoLatestTurn()).toBe(true);
    expect(pkgManager.session?.packageProgress?.sceneId).toBe(
      "ros-scene-1-landing",
    );
    expect(pkgManager.session?.packageProgress?.events ?? []).toHaveLength(
      preEventsCount,
    );

    await gmRollManager.destroy();
    await pkgManager.destroy();
  });

  it("preserves earlier-turn confirmed ESSER strikes, guards offline/ineligible re-runs, and retains draft on failed re-run", async () => {
    const root = createMemoryDirectory();
    let online = true;
    vi.stubGlobal("navigator", {
      get onLine() {
        return online;
      },
      storage: { getDirectory: async () => root },
    });
    const memStorage = createMemoryStorage();
    memStorage.setItem(
      SOLO_SAVE_INDEX_KEY,
      JSON.stringify({ version: 1, vaultIds: ["vault-1"] }),
    );
    vi.stubGlobal("localStorage", memStorage);

    const undoStore = createOpfsAdventureUndoStore({
      getRoot: async () => root,
      fallback: createMemoryAdventureUndoStore(),
    });
    const repo = new AdventureSessionRepository(
      async (vaultId) => getDirHandle(root, [VAULTS_DIR, vaultId], true),
      { undoStore },
    );
    const seed = makeSeedSession("vault-1", "adv-edge");
    await repo.save(null, seed);

    let pc = makeEsserCharacter(0, 3);
    const service = new EsserCheckService({
      rollD20: () =>
        ({
          total: 10,
          parts: [{ type: "dice", sides: 20, rolls: [10], value: 10 }],
        }) as never,
      recordRoll: async () => {},
      vttEnabled: () => false,
      sendToVtt: () => {},
      notify: () => {},
    });
    const esserPort = createAdventureEsserPort({
      isActive: () => true,
      getPlayerEntity: () => pc,
      writeSheet: async (_id, sheet) => {
        pc = { ...pc, statSheet: sheet };
      },
      runCheck: (req, opts) => service.run(req, opts),
    });

    let failNextGen = false;
    let turnNum = 0;
    const manager = new AdventureManager({
      ...(dependencies() as unknown as AdventureManagerDependencies),
      repository: repo,
      undoStore,
      esser: esserPort,
      clearGenerationInteraction: async () => {},
      confirmGenerationInteraction: async () => {},
      summary: {
        async summarize(req: { throughSequence: number }) {
          return { text: "Notes.", throughSequence: req.throughSequence };
        },
      },
      generation: {
        async generate(req) {
          turnNum += 1;
          if (failNextGen) throw new Error("provider-down");
          if (turnNum === 1) {
            return proposalWith("Turn 1 hit", {
              esserStrikes: [
                { target: "player", action: "strike", reason: "Earlier hit" },
              ],
            });
          }
          return proposalWith(`Turn ${turnNum}: ${req.playerAction}`);
        },
      },
    });

    await manager.open("vault-1", "adv-edge");
    await manager.submitAction("First risky move", true);
    const earlierEntryId = manager.session!.esserLedger![0]!.id;
    expect(manager.session!.esserLedger![0]!.status).toBe("needs-confirmation");

    // Turn 2 commits while Turn 1's Strike is still unconfirmed.
    await manager.submitAction("Second move", true);
    expect(manager.session!.turns).toHaveLength(3);

    // Player confirms Turn 1's Strike *after* Turn 2 committed.
    await manager.confirmEsserStrike(earlierEntryId);
    expect(pc.statSheet!.fields.find((f) => f.id === "strikes")?.value).toBe(1);
    expect(manager.canRewindLatestTurn).toBe(true);

    // Offline guard blocks Edit & Re-run and Regenerate *before* rewinding.
    online = false;
    expect(await manager.editAndRerunLatestTurn("Should not run")).toBe(false);
    expect(manager.session!.turns).toHaveLength(3);
    expect(await manager.regenerateLatestTurn()).toBe(false);
    expect(manager.session!.turns).toHaveLength(3);
    online = true;

    // Undo Turn 2: Turn 1's Strike stays "applied" and sheet remains at 1.
    expect(await manager.undoLatestTurn()).toBe(true);
    expect(manager.session!.turns).toHaveLength(2);
    expect(
      manager.session!.esserLedger!.find((e) => e.id === earlierEntryId)
        ?.status,
    ).toBe("applied");
    expect(pc.statSheet!.fields.find((f) => f.id === "strikes")?.value).toBe(1);

    // Re-run failure keeps restored pre-turn state and edited draft intact.
    await manager.submitAction("Third move", true);
    failNextGen = true;
    await manager.editAndRerunLatestTurn("Edited third move");
    expect(manager.session!.turns).toHaveLength(2);
    expect(manager.draft).toBe("Edited third move");

    await manager.destroy();

    // Solo pre-flight eligibility check blocks Regenerate before rewinding.
    const soloDb = createMemoryDb();
    const soloAuth = new AdventureControlAuthority(soloDb as never);
    const solo = new SoloAdventureSessionController({
      repository: repo,
      saveStore: new SoloAdventureSaveStore({
        repository: repo,
        storage: memStorage,
        durableIndex: null,
        createVault: async () => "vault-1",
        hasVault: async (id) => id === "vault-1",
        isGuest: () => false,
      }),
      authority: soloAuth,
      coordinator: new AdventureControlCoordinator(soloAuth, () => null),
      policy: { aiDisabled: false, toggleAiDisabled() {} },
      settings: {
        apiKey: "sk-test",
        effectiveApiKey: "sk-test",
        modelName: "gemini-2.5-flash",
        connectionMode: "custom-key",
        setKey: async () => {},
        clearKey: async () => {},
      },
      isGuest: () => false,
      isStorageAiEnabled: () => true,
      isOnline: () => online,
      requireApiKey: () => false,
      bootstrapStorage: async () => {},
      clearGenerationInteraction: async () => {},
      confirmGenerationInteraction: async () => {},
      summary: {
        async summarize(req: { throughSequence: number }) {
          return { text: "Notes.", throughSequence: req.throughSequence };
        },
      },
      generation: {
        async generate(req) {
          return proposalWith(`Solo beat: ${req.playerAction}`);
        },
      },
    });
    await solo.openSession("vault-1", "adv-edge");
    await solo.submitPlayAction("Solo move");
    expect(solo.manager.session?.turns.length).toBe(3);
    online = false;
    expect(await solo.regenerateLatestTurn()).toBe(false);
    expect(solo.manager.session?.turns).toHaveLength(3);
    online = true;

    let switchUrl = "";
    expect(await solo.undoLatestTurn()).toBe(true);
    const sw = await solo.switchToFullAiGm((u) => {
      switchUrl = u;
    });
    expect(sw.ok).toBe(true);
    expect(switchUrl).not.toContain("skipAutoResumeRoll=1");
    await solo.destroy();
  });

  it("renders AdventureLatestTurnActions with inline edit, Escape cancel, blank guard, and disabled/hidden states", async () => {
    const onUndo = vi.fn();
    const onEditAndRerun = vi.fn();
    const onRegenerate = vi.fn();

    const { rerender } = render(AdventureLatestTurnActions, {
      props: {
        visible: false,
        busy: false,
        readOnly: false,
        playerAction: "Inspect the gate",
        testIdPrefix: "rewind",
        onUndo,
        onEditAndRerun,
        onRegenerate,
      },
    });
    expect(screen.queryByTestId("rewind-undo")).toBeNull();

    await rerender({
      visible: true,
      busy: false,
      readOnly: false,
      playerAction: "Inspect the gate",
      testIdPrefix: "rewind",
      onUndo,
      onEditAndRerun,
      onRegenerate,
    });

    await fireEvent.click(screen.getByTestId("rewind-undo"));
    expect(onUndo).toHaveBeenCalledOnce();

    await fireEvent.click(screen.getByTestId("rewind-regenerate"));
    expect(onRegenerate).toHaveBeenCalledOnce();

    await fireEvent.click(screen.getByTestId("rewind-edit"));
    const input = screen.getByTestId(
      "rewind-edit-input",
    ) as HTMLTextAreaElement;
    expect(input.value).toBe("Inspect the gate");

    // Blank text disables Re-run.
    await fireEvent.input(input, { target: { value: "   " } });
    expect(
      (screen.getByTestId("rewind-rerun") as HTMLButtonElement).disabled,
    ).toBe(true);

    // Escape cancels and returns to button row.
    await fireEvent.keyDown(input, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("rewind-edit-input")).toBeNull();
    });

    // Re-open, edit, and submit.
    await fireEvent.click(screen.getByTestId("rewind-edit"));
    const input2 = screen.getByTestId(
      "rewind-edit-input",
    ) as HTMLTextAreaElement;
    await fireEvent.input(input2, { target: { value: "Climb the wall" } });
    await fireEvent.click(screen.getByTestId("rewind-rerun"));
    expect(onEditAndRerun).toHaveBeenCalledWith("Climb the wall");

    // Busy/readOnly disable all controls.
    await rerender({
      visible: true,
      busy: true,
      readOnly: false,
      playerAction: "Climb the wall",
      testIdPrefix: "rewind",
      onUndo,
      onEditAndRerun,
      onRegenerate,
    });
    expect(
      (screen.getByTestId("rewind-undo") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByTestId("rewind-edit") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByTestId("rewind-regenerate") as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});
