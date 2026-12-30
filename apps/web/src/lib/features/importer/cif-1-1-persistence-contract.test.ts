import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GuestExporter, KeyedTaskQueue } from "@codex/vault-engine";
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
  beforeWrite: () => Promise<unknown> = async () => {},
) {
  const disk: Record<string, Entity> = structuredClone(initial);
  const onBatchUpdate = vi.fn();
  const onEntityUpdate = vi.fn();

  const queue = new KeyedTaskQueue();
  const repository: any = {
    entities: structuredClone(initial),
    pendingSaveCount: 0,
    enqueueSave: (id: string, task: () => Promise<any>) =>
      queue.enqueue(id, task),
    waitForAllSaves: async () => {},
    saveToDisk: vi.fn(
      async (_handle: unknown, _vaultId: string, entity: LocalEntity) => {
        if (failDiskIds.has(entity.id)) {
          throw new Error(`OPFS write failed for ${entity.id}`);
        }
        const saved = structuredClone(entity);
        await beforeWrite();
        disk[entity.id] = saved;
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
  return { store, disk, onBatchUpdate, onEntityUpdate };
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
        () => new Promise((done) => setTimeout(done, 50)),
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
});
