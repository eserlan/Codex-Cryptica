import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GuestExporter, KeyedTaskQueue } from "@codex/vault-engine";
import { buildSharedGraphPayload } from "#lib/cloud-bridge/p2p/p2p-helpers.js";
import {
  recoverVisibilityJournal,
  type VisibilityJournalEntry,
} from "../../stores/vault/connection-visibility-journal";
import {
  CIF_MAPPING_RULES,
  ImportEngine,
  SUPPORTED_CIF_VERSIONS,
  cifSourceRefBuilder,
  normalizeCifPackage,
  parseCifFile,
  setMatchDecision,
  setRelationshipRevealConfirmed,
} from "@codex/importer";
import type { Entity } from "schema";
import { createWebVaultWriter } from "./web-vault-writer";
import { EntityPersistenceService } from "../../stores/vault/entity-persistence";
import { EntityMutationService } from "../../stores/vault/entity-mutations";
import { EntityContentLoader } from "../../stores/vault/entity-content-loader.svelte";
import { EntityStore } from "../../stores/vault/entity-store.svelte";
import type { LocalEntity } from "../../stores/vault/types";

vi.hoisted(() => {
  (global as any).$state = (v: any) => v;
  (global as any).$state.raw = (v: any) => v;
  (global as any).$state.snapshot = (v: any) => v;
});

vi.mock("../../stores/debug.svelte", () => ({
  debugStore: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("#lib/stores/ui/session-mode.svelte.js", () => ({
  sessionModeStore: { isDemoMode: false, isGuestMode: false },
}));
vi.mock("../../services/cache.svelte", () => ({
  cacheService: {
    set: vi.fn(async () => true),
    getEntityContent: vi.fn(async () => null),
    invalidatePreload: vi.fn(),
  },
}));
vi.mock("../../stores/vault/registry", () => ({
  updateLastInternalChange: vi.fn(async () => {}),
}));
vi.mock("../../stores/vault/events.svelte", () => ({
  vaultEventBus: { emit: vi.fn(), subscribe: vi.fn(() => () => {}) },
}));

function buildPersistedVaultStore(
  initial: Record<string, LocalEntity>,
  failDiskIds: Set<string>,
  options: {
    failRollbackIds?: Set<string>;
    beforeWrite?: (entity: LocalEntity) => Promise<unknown>;
    onDiskWrite?: (entity: LocalEntity) => void;
  } = {},
) {
  const disk: Record<string, Entity> = structuredClone(initial);
  const changedConnections = new Set<string>();
  let journalEntries: VisibilityJournalEntry[] = [];
  const onBatchUpdate = vi.fn();
  const onEntityUpdate = vi.fn();

  const queue = new KeyedTaskQueue();
  const visibilityJournal = {
    read: vi.fn(async () => structuredClone(journalEntries)),
    write: vi.fn(async (_vaultId: string, next: VisibilityJournalEntry[]) => {
      journalEntries = structuredClone(next);
    }),
  };
  const repository: any = {
    entities: structuredClone(initial),
    pendingSaveCount: 0,
    enqueueSave: (id: string, task: () => Promise<any>) =>
      queue.enqueue(id, task),
    waitForAllSaves: async () => {},
    saveToDisk: vi.fn(
      async (_handle: unknown, _vaultId: string, entity: LocalEntity) => {
        const previousHidden = Boolean(
          disk[entity.id]?.connections?.[0]?.hidden,
        );
        const nextHidden = Boolean(entity.connections?.[0]?.hidden);
        const isVisibilityWrite = previousHidden !== nextHidden;
        if (
          failDiskIds.has(entity.id) ||
          (isVisibilityWrite &&
            changedConnections.has(entity.id) &&
            options.failRollbackIds?.has(entity.id))
        ) {
          throw new Error(`OPFS write failed for ${entity.id}`);
        }
        const saved = structuredClone(entity);
        await options.beforeWrite?.(entity);
        if (isVisibilityWrite) {
          changedConnections.add(entity.id);
        }
        disk[entity.id] = saved;
        options.onDiskWrite?.(entity);
      },
    ),
  };

  const loader = new EntityContentLoader({
    repository,
    activeVaultId: () => "vault-1",
    isGuest: () => false,
    getActiveVaultHandle: async () => ({}) as any,
    getActiveFolderHandle: async () => undefined,
  });
  for (const id of Object.keys(initial)) {
    loader.markContentLoaded(id);
  }

  const persistence = new EntityPersistenceService({
    repository,
    activeVaultId: () => "vault-1",
    isGuest: () => false,
    getSpecificVaultHandle: async () => ({}) as any,
    setStatus: vi.fn(),
    status: () => "idle",
    setErrorMessage: vi.fn(),
    onEntityUpdate,
    isContentLoaded: (id) => loader.isContentLoaded(id),
    loadContent: (id) => loader.internalLoadContent(id),
    markContentLoaded: (id) => loader.markContentLoaded(id),
    visibilityJournal,
  });

  const mutations = new EntityMutationService({
    repository,
    persistence,
    loader,
    activeVaultId: () => "vault-1",
    isGuest: () => false,
    getActiveVaultHandle: async () => ({}) as any,
    getActiveFolderHandle: async () => undefined,
    getServices: () => null,
    onBatchUpdate,
    updateEntityCount: async () => {},
  });

  const store = new EntityStore(repository, loader, persistence, mutations);
  return {
    store,
    disk,
    onBatchUpdate,
    onEntityUpdate,
    visibilityJournal,
    getJournalEntries: () => journalEntries,
  };
}

function makeCharacter(
  id: string,
  title: string,
  source: string,
  connections: NonNullable<Entity["connections"]>,
): LocalEntity {
  return {
    id,
    title,
    type: "character",
    content: `${title} bio`,
    lore: "",
    labels: [],
    aliases: [],
    connections,
    metadata: {},
    visibility: "visible",
    discoverySource: source,
    contentLoaded: true,
    status: "active",
    createdAt: 1,
    updatedAt: 1,
    modifiedAt: 1,
  } as LocalEntity;
}

const EXAMPLE_MANIFEST_PATH = resolve(
  import.meta.dirname,
  "../../../../../../schemas/cif/1.1/examples/valid-gm-only.cif.json",
);

async function runCifLinkImport(
  store: EntityStore,
  visibility: "visible" | "hidden",
  confirmReveals: boolean,
) {
  const manifest = JSON.parse(readFileSync(EXAMPLE_MANIFEST_PATH, "utf-8"));
  manifest.source = { system: "codex-cryptica", worldKey: "world" };
  manifest.entities = manifest.entities.filter(
    (e: { key: string }) => e.key === "tobin-reed" || e.key === "odile-marsh",
  );
  manifest.relationships = [
    {
      from: "tobin-reed",
      to: "odile-marsh",
      kind: "parent_of",
      label: "Mother",
      visibility,
    },
  ];

  const text = JSON.stringify(manifest);
  const parsed = await parseCifFile({
    fileName: "family.cif.json",
    size: text.length,
    text: async () => text,
  });
  if (!parsed.ok) {
    throw new Error(`Invalid test manifest: ${JSON.stringify(parsed.errors)}`);
  }

  const writer = createWebVaultWriter(store as never, { titleFallback: false });
  const engine = new ImportEngine(
    { writer },
    {
      mappingRules: CIF_MAPPING_RULES,
      sourceRefBuilder: cifSourceRefBuilder,
      updatePolicy: "cif",
      acceptedVersions: [...SUPPORTED_CIF_VERSIONS],
    },
  );

  let session = await engine.prepare(normalizeCifPackage(parsed.manifest).pkg);
  for (const item of session.items) {
    session = setMatchDecision(session, item.draft.sourceId!, "update");
  }
  if (confirmReveals) {
    session.relationships.forEach(({ reveals }, index) => {
      if (reveals)
        session = setRelationshipRevealConfirmed(session, index, true);
    });
  }
  return engine.commit(session);
}

const exportGuestJson = (entities: Entity[]) =>
  JSON.stringify(
    GuestExporter.export({
      entities,
      defaultVisibility: "visible",
      publishId: "pub-1",
      vaultTitle: "World",
      publisherVersion: "1",
    }),
  );

describe("CIF 1.1 connection visibility persistence contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("leaves no visible copy in memory or persisted guest export when one family-link save fails during reveal", async () => {
    const initial = {
      tobin: makeCharacter(
        "tobin",
        "Tobin Reed",
        "cif:entity:codex-cryptica:world:tobin-reed",
        [
          {
            target: "odile",
            type: "parent_of",
            label: "Mother",
            strength: 1,
            hidden: true,
          },
        ],
      ),
      odile: makeCharacter(
        "odile",
        "Odile Marsh",
        "cif:entity:codex-cryptica:world:odile-marsh",
        [
          {
            target: "tobin",
            type: "child_of",
            label: "Daughter",
            strength: 1,
            hidden: true,
          },
        ],
      ),
    };

    const { store, disk, onBatchUpdate, onEntityUpdate } =
      buildPersistedVaultStore(initial, new Set(["odile"]));

    const report = await runCifLinkImport(store, "visible", true);

    expect(report.failures).toHaveLength(1);
    expect(report.relationshipsUpdated).toBe(0);
    expect(store.entities.tobin.connections[0].hidden).toBe(true);
    expect(store.entities.odile.connections[0].hidden).toBe(true);
    expect(disk.tobin.connections?.[0].hidden).toBe(true);
    expect(disk.odile.connections?.[0].hidden).toBe(true);
    expect(onBatchUpdate).not.toHaveBeenCalled();
    for (const [entity] of onEntityUpdate.mock.calls) {
      expect(entity.connections?.[0]?.hidden).toBe(true);
    }

    const guestAfterFailedBatch = exportGuestJson(Object.values(disk));
    expect(guestAfterFailedBatch).not.toContain("Mother");
    expect(guestAfterFailedBatch).not.toContain("Daughter");
  });

  it("reports failure and keeps store state consistent when one family-link save fails during hide", async () => {
    const initial = {
      tobin: makeCharacter(
        "tobin",
        "Tobin Reed",
        "cif:entity:codex-cryptica:world:tobin-reed",
        [{ target: "odile", type: "parent_of", label: "Mother", strength: 1 }],
      ),
      odile: makeCharacter(
        "odile",
        "Odile Marsh",
        "cif:entity:codex-cryptica:world:odile-marsh",
        [{ target: "tobin", type: "child_of", label: "Daughter", strength: 1 }],
      ),
    };

    const { store, disk, onBatchUpdate, onEntityUpdate } =
      buildPersistedVaultStore(initial, new Set(["odile"]));

    const report = await runCifLinkImport(store, "hidden", false);

    expect(report.failures).toHaveLength(1);
    expect(report.relationshipsUpdated).toBe(0);
    expect(store.entities.tobin.connections[0].hidden).toBeUndefined();
    expect(store.entities.odile.connections[0].hidden).toBeUndefined();
    expect(disk.tobin.connections?.[0].hidden).toBeUndefined();
    expect(disk.odile.connections?.[0].hidden).toBeUndefined();
    expect(onBatchUpdate).not.toHaveBeenCalled();
    for (const [entity] of onEntityUpdate.mock.calls) {
      expect(entity.connections?.[0]?.hidden).toBeUndefined();
    }
  });

  it("keeps a link hidden on disk when an earlier edit is still waiting to be saved", async () => {
    vi.useFakeTimers();
    try {
      const { store, disk } = buildPersistedVaultStore(
        {
          tobin: makeCharacter("tobin", "Tobin Reed", "", [
            { target: "odile", type: "parent_of", strength: 1 },
          ]),
          odile: makeCharacter("odile", "Odile Marsh", "", []),
        },
        new Set(),
        { beforeWrite: () => new Promise((done) => setTimeout(done, 50)) },
      );
      const added = store.addConnection("tobin", "odile", "knows");
      // The edit's own save comes due while the hidden link is being written.
      await vi.advanceTimersByTimeAsync(380);
      const hid = store.setConnectionHidden(
        "tobin",
        "odile",
        "parent_of",
        true,
      );
      await vi.advanceTimersByTimeAsync(2000);
      await Promise.all([added, hid]);

      expect(store.entities.tobin.connections[0].hidden).toBe(true);
      expect(disk.tobin.connections).toEqual(store.entities.tobin.connections);
      expect(disk.tobin.connections).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("handles duplicate-heavy connections in linear time via the real store batch path", async () => {
    const total = 1000;
    let targetReads = 0;
    const duplicateLinks = Array.from({ length: total }, () => ({
      get target() {
        targetReads++;
        return "odile";
      },
      type: "parent_of",
      label: "Mother",
      strength: 1,
    }));
    const initial = {
      tobin: makeCharacter(
        "tobin",
        "Tobin Reed",
        "cif:entity:codex-cryptica:world:tobin-reed",
        duplicateLinks as any,
      ),
      odile: makeCharacter(
        "odile",
        "Odile Marsh",
        "cif:entity:codex-cryptica:world:odile-marsh",
        [{ target: "tobin", type: "child_of", label: "Daughter", strength: 1 }],
      ),
    };

    const { store, disk } = buildPersistedVaultStore(initial, new Set());
    const writer = createWebVaultWriter(store as never, {
      titleFallback: false,
    });

    await writer.setConnectionHidden(
      "tobin",
      { target: "odile", type: "parent_of", label: "Mother" },
      true,
    );

    expect(targetReads).toBeLessThan(total * 6);
    expect(disk.tobin.connections?.every((c) => c.hidden === true)).toBe(true);
    expect(disk.odile.connections?.every((c) => c.hidden === true)).toBe(true);
    const guestAfterHide = exportGuestJson(Object.values(disk));
    expect(guestAfterHide).not.toContain("Mother");
    expect(guestAfterHide).not.toContain("Daughter");
  });

  it("handles thousands of repeated same-target links across both preview and commit via the real store", async () => {
    const total = 2500;
    let targetReads = 0;
    const initialLinks = Array.from({ length: total }, (_, i) => ({
      get target() {
        targetReads++;
        return "odile";
      },
      type: "knows",
      label: i === 0 ? "Mother" : `alias-${i % 25}`,
      strength: 1,
      hidden: i === 0,
    }));
    const initial = {
      tobin: makeCharacter(
        "tobin",
        "Tobin Reed",
        "cif:entity:codex-cryptica:world:tobin-reed",
        initialLinks as any,
      ),
      odile: makeCharacter(
        "odile",
        "Odile Marsh",
        "cif:entity:codex-cryptica:world:odile-marsh",
        [],
      ),
    };

    const { store, disk } = buildPersistedVaultStore(initial, new Set());
    const writer = createWebVaultWriter(store as never, {
      titleFallback: false,
    });
    const engine = new ImportEngine(
      { writer },
      {
        mappingRules: CIF_MAPPING_RULES,
        sourceRefBuilder: cifSourceRefBuilder,
        updatePolicy: "cif",
        acceptedVersions: [...SUPPORTED_CIF_VERSIONS],
      },
    );

    const relationships = Array.from({ length: total }, (_, i) => ({
      fromRef: "cif:entity:codex-cryptica:world:tobin-reed",
      toRef: "cif:entity:codex-cryptica:world:odile-marsh",
      type: "knows",
      label: i === 0 ? "Mother" : `alias-${i % 25}`,
      visibility: i === 0 ? ("visible" as const) : undefined,
    }));

    const session = await engine.prepare({
      version: "1.1",
      sourceSystem: "codex-cryptica",
      sourceLabel: "Scale Preview & Commit",
      entityDrafts: [
        {
          sourceId: "tobin-reed",
          title: "Tobin Reed",
          content: "",
          labels: [],
        },
        {
          sourceId: "odile-marsh",
          title: "Odile Marsh",
          content: "",
          labels: [],
        },
      ],
      relationshipDrafts: relationships,
      assetDrafts: [],
      warnings: [],
    });

    expect(session.relationships[0]).toMatchObject({
      reveals: true,
      storedHidden: true,
    });
    let updatedSession = setMatchDecision(session, "tobin-reed", "update");
    updatedSession = setRelationshipRevealConfirmed(updatedSession, 0, true);

    const report = await engine.commit(updatedSession);

    expect(report.failures).toEqual([]);
    expect(report.relationshipsUpdated).toBe(1);
    expect(targetReads).toBeLessThan(total * 10);
    expect(disk.tobin.connections?.[0].hidden).toBeUndefined();
    expect(exportGuestJson(Object.values(disk))).toContain("Mother");
  });

  it.each([
    ["hide", "hidden" as const, false, undefined],
    ["reveal", "visible" as const, true, true],
  ])(
    "never leaks a family link through GuestExporter, live payloads, or reload recovery when both write and rollback fail during %s",
    async (_mode, targetVisibility, confirmReveals, initialHidden) => {
      const connExtra = initialHidden ? { hidden: true as const } : {};
      const initial = {
        tobin: makeCharacter(
          "tobin",
          "Tobin Reed",
          "cif:entity:codex-cryptica:world:tobin-reed",
          [
            {
              target: "odile",
              type: "parent_of",
              label: "Mother",
              strength: 1,
              ...connExtra,
            },
          ],
        ),
        odile: makeCharacter(
          "odile",
          "Odile Marsh",
          "cif:entity:codex-cryptica:world:odile-marsh",
          [
            {
              target: "tobin",
              type: "child_of",
              label: "Daughter",
              strength: 1,
              ...connExtra,
            },
          ],
        ),
      };

      const { store, disk, visibilityJournal, getJournalEntries } =
        buildPersistedVaultStore(initial, new Set(["odile"]), {
          failRollbackIds: new Set(["tobin"]),
        });

      const report = await runCifLinkImport(
        store,
        targetVisibility,
        confirmReveals,
      );

      expect(report.failures).toHaveLength(1);
      expect(report.relationshipsUpdated).toBe(0);
      expect(getJournalEntries()).toHaveLength(1);

      // Disk genuinely ended up asymmetric because rollback failed on `tobin`.
      expect(disk.tobin.connections?.[0].hidden).toBe(
        targetVisibility === "hidden" ? true : undefined,
      );
      expect(disk.odile.connections?.[0].hidden).toBe(
        initialHidden ? true : undefined,
      );

      // Guest export and live P2P payload both stay fail-closed.
      const diskMap = structuredClone(disk);
      expect(exportGuestJson(Object.values(disk))).not.toMatch(
        /Mother|Daughter/,
      );
      expect(
        JSON.stringify(buildSharedGraphPayload(diskMap, "visible", "t")),
      ).not.toMatch(/Mother|Daughter/);
      expect(exportGuestJson(Object.values(store.entities))).not.toMatch(
        /Mother|Daughter/,
      );
      expect(
        JSON.stringify(buildSharedGraphPayload(store.entities, "visible", "t")),
      ).not.toMatch(/Mother|Daughter/);

      // Reloading from disk replays the journal fail-closed and heals both files.
      const reloaded = structuredClone(disk) as Record<string, LocalEntity>;
      const recovery = await recoverVisibilityJournal({
        vaultId: "vault-1",
        adapter: visibilityJournal,
        entities: reloaded,
        persistEntity: async (entity) => {
          disk[entity.id] = structuredClone(entity);
        },
      });
      expect(recovery.recoveredCount).toBe(1);
      expect(recovery.remainingCount).toBe(0);
      expect(getJournalEntries()).toHaveLength(0);
      expect(disk.tobin.connections?.[0].hidden).toBe(true);
      expect(disk.odile.connections?.[0].hidden).toBe(true);
      expect(exportGuestJson(Object.values(disk))).not.toMatch(
        /Mother|Daughter/,
      );
    },
  );

  it.each([
    ["hide", true, undefined],
    ["reveal", false, true],
  ] as const)(
    "recovers fail-closed after reload when the page closes between the two saves during %s",
    async (_mode, nextHidden, initialHidden) => {
      const connExtra = initialHidden ? { hidden: true as const } : {};
      const initial = {
        tobin: makeCharacter(
          "tobin",
          "Tobin Reed",
          "cif:entity:codex-cryptica:world:tobin-reed",
          [
            {
              target: "odile",
              type: "parent_of",
              label: "Mother",
              strength: 1,
              ...connExtra,
            },
          ],
        ),
        odile: makeCharacter(
          "odile",
          "Odile Marsh",
          "cif:entity:codex-cryptica:world:odile-marsh",
          [
            {
              target: "tobin",
              type: "child_of",
              label: "Daughter",
              strength: 1,
              ...connExtra,
            },
          ],
        ),
      };

      let markTobinWritten!: () => void;
      const tobinWritten = new Promise<void>((resolve) => {
        markTobinWritten = resolve;
      });
      let markOdileStarted!: () => void;
      const odileStarted = new Promise<void>((resolve) => {
        markOdileStarted = resolve;
      });
      let releaseOdile!: () => void;
      const odileBlocked = new Promise<void>((resolve) => {
        releaseOdile = resolve;
      });

      const { store, disk, visibilityJournal, getJournalEntries } =
        buildPersistedVaultStore(initial, new Set(), {
          beforeWrite: async (entity) => {
            if (entity.id === "odile") {
              markOdileStarted();
              await odileBlocked;
            }
          },
          onDiskWrite: (entity) => {
            if (entity.id === "tobin") markTobinWritten();
          },
        });

      const inFlight = store.setConnectionsHidden([
        {
          sourceId: "tobin",
          targetId: "odile",
          type: "parent_of",
          label: "Mother",
          hidden: nextHidden,
        },
        {
          sourceId: "odile",
          targetId: "tobin",
          type: "child_of",
          label: "Daughter",
          hidden: nextHidden,
        },
      ]);

      try {
        await Promise.all([tobinWritten, odileStarted]);
        // Simulate tab close right after `tobin` persisted and before `odile` writes.
        expect(getJournalEntries()).toHaveLength(1);
        expect(disk.tobin.connections?.[0].hidden).toBe(
          nextHidden ? true : undefined,
        );
        expect(disk.odile.connections?.[0].hidden).toBe(
          initialHidden ? true : undefined,
        );
        expect(exportGuestJson(Object.values(disk))).not.toMatch(
          /Mother|Daughter/,
        );

        const reloaded = structuredClone(disk) as Record<string, LocalEntity>;
        const recovery = await recoverVisibilityJournal({
          vaultId: "vault-1",
          adapter: visibilityJournal,
          entities: reloaded,
          persistEntity: async (entity) => {
            disk[entity.id] = structuredClone(entity);
          },
        });

        expect(recovery.recoveredCount).toBe(1);
        expect(recovery.remainingCount).toBe(0);
        expect(getJournalEntries()).toHaveLength(0);
        expect(disk.tobin.connections?.[0].hidden).toBe(true);
        expect(disk.odile.connections?.[0].hidden).toBe(true);
        expect(exportGuestJson(Object.values(disk))).not.toMatch(
          /Mother|Daughter/,
        );
      } finally {
        releaseOdile();
        await inFlight;
      }
    },
  );
});
