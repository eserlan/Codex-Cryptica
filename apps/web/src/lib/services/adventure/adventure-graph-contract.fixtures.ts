import { expect } from "vitest";
import { GuestExporter } from "@codex/vault-engine";
import {
  EntitySchema,
  isEntityVisible,
  isPlayerSafeEntity,
  type Entity,
} from "schema";
import {
  addConnection as addVaultConnectionRecord,
  createEntity as createVaultEntityRecord,
  updateEntity as updateVaultEntityRecord,
} from "#lib/stores/vault/entities.js";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import { parseMarkdown, stringifyEntity } from "#lib/utils/markdown.js";
import { createDefaultVaultGateway } from "./adventure-graph-materialiser-gateway.js";

/** An in-memory vault whose writes go through the real vault entity functions. */
export function createRealVault(
  initialEntities: Record<string, LocalEntity> = {},
  options: { onCreate?: (count: number) => void } = {},
) {
  let entities: Record<string, LocalEntity> = { ...initialEntities };
  let activeVaultId: string | null = "vault-contract";
  let createCalls = 0;

  const gateway = createDefaultVaultGateway({
    get activeVaultId() {
      return activeVaultId;
    },
    get entities() {
      return entities;
    },
    async createEntity(type, title, initialData = {}) {
      createCalls += 1;
      options.onCreate?.(createCalls);
      const created = createVaultEntityRecord(
        title,
        type,
        initialData,
        entities,
      );
      entities = { ...entities, [created.id]: created };
      return created.id;
    },
    async addConnection(sourceId, targetId, type, label, strength, opts) {
      const res = addVaultConnectionRecord(
        entities,
        sourceId,
        targetId,
        type,
        label,
        strength,
        opts,
      );
      entities = res.entities;
      return res.updatedSource !== null;
    },
    async updateEntity(id, updates) {
      const res = updateVaultEntityRecord(entities, id, updates);
      entities = res.entities;
      return res.updated !== null;
    },
    async bulkDelete(ids) {
      const next = { ...entities };
      for (const id of ids) delete next[id];
      entities = next;
      return { failedIds: [], cancelledIds: [] };
    },
    async deleteInVault(vaultId, ids) {
      if (vaultId !== "vault-contract") {
        return { failedIds: [...ids], cancelledIds: [] };
      }
      const next = { ...entities };
      for (const id of ids) delete next[id];
      entities = next;
      return { failedIds: [], cancelledIds: [] };
    },
    async flushPendingSaves() {},
  });

  return {
    gateway,
    getEntities: () => entities,
    setEntities: (next: Record<string, LocalEntity>) => {
      entities = next;
    },
    setActiveVaultId: (id: string | null) => {
      activeVaultId = id;
    },
  };
}

/** The adventure's entries with vault-generated IDs swapped for source IDs. */
export function normalizeGraphSnapshot(entities: Record<string, LocalEntity>) {
  const byId = new Map(Object.entries(entities));
  const nodes = Object.values(entities)
    .filter((e) => Boolean(e.adventureSource))
    .map((e) => {
      const parentSourceId = e.parent
        ? (byId.get(e.parent)?.adventureSource?.sourceId ?? `ext:${e.parent}`)
        : null;
      return {
        sourceId: e.adventureSource!.sourceId,
        type: e.type,
        kind: e.kind ?? null,
        title: e.title,
        parentSourceId,
        labels: [...e.labels].sort(),
        visibility: e.visibility,
        aliases: [...(e.aliases ?? [])].sort(),
        content: e.content,
        lore: e.lore ?? "",
        adventureSource: {
          packageId: e.adventureSource!.packageId,
          packageVersion: e.adventureSource!.packageVersion,
          packageHash: e.adventureSource!.packageHash,
          sourceFormat: e.adventureSource!.sourceFormat,
          sourceRole: e.adventureSource!.sourceRole,
          adventureLabel: e.adventureSource!.adventureLabel,
          order: e.adventureSource!.order ?? null,
        },
        edges: (e.connections ?? [])
          .map((c) => {
            const target = byId.get(c.target);
            return {
              targetRef: target?.adventureSource?.sourceId ?? `ext:${c.target}`,
              type: c.type,
              label: c.label ?? "",
              gmOnly: Boolean(c.gmOnly),
            };
          })
          .sort((a, b) =>
            `${a.targetRef}|${a.type}|${a.label}`.localeCompare(
              `${b.targetRef}|${b.type}|${b.label}`,
            ),
          ),
      };
    })
    .sort((a, b) => a.sourceId!.localeCompare(b.sourceId!));

  return nodes;
}

function assertEntitiesRoundTrip(entities: Record<string, LocalEntity>) {
  for (const entity of Object.values(entities)) {
    expect(EntitySchema.safeParse(entity).success).toBe(true);
    const md = stringifyEntity(entity as Entity);
    const parsed = parseMarkdown(md);
    const roundTrip = EntitySchema.safeParse({
      ...parsed.metadata,
      content: parsed.content,
    });
    expect(roundTrip.success).toBe(true);
    if (roundTrip.success && entity.adventureSource) {
      expect(roundTrip.data.adventureSource).toEqual(entity.adventureSource);
    }
  }
}

function assertGuestExporterSecrecy(
  entities: Record<string, LocalEntity>,
  rootEntityId: string,
  canaries: readonly string[],
) {
  // Even if the GM later reveals the root note, briefing/endings/secrets stay hidden
  const revealedList = Object.values(entities).map((e) =>
    e.id === rootEntityId
      ? {
          ...e,
          visibility: "visible" as const,
          labels: e.labels.filter((l) => l !== "hidden"),
        }
      : e,
  );
  for (const e of revealedList) {
    if (
      e.kind === "gm-briefing" ||
      e.kind === "ending" ||
      e.visibility === "hidden"
    ) {
      expect(
        isEntityVisible(e as Entity, {
          sharedMode: true,
          defaultVisibility: "visible",
        }),
      ).toBe(false);
      expect(isPlayerSafeEntity(e as Entity, "visible")).toBe(false);
    }
  }

  const bundle = GuestExporter.export({
    entities: revealedList as Entity[],
    defaultVisibility: "visible",
    activeTheme: { primaryColor: "#ffffff" },
    publishId: "pub-6809a",
    vaultTitle: "Contract Vault",
    publisherVersion: "1.0.0",
  });
  const serialized = JSON.stringify(bundle);
  for (const canary of canaries) {
    expect(serialized).not.toContain(canary);
  }
  for (const exported of bundle.entities) {
    expect(exported.adventureSource).toBeUndefined();
    expect(exported.lore).toBeUndefined();
  }
  return bundle;
}

export function assertAllEntitiesRoundTripAndExportSafe(
  entities: Record<string, LocalEntity>,
  rootEntityId: string,
  canaries: readonly string[],
) {
  assertEntitiesRoundTrip(entities);
  return assertGuestExporterSecrecy(entities, rootEntityId, canaries);
}
