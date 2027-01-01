/** @vitest-environment jsdom */

import { describe, expect, it } from "vitest";
import { GuestExporter } from "@codex/vault-engine";
import { generateOneShotLocal } from "generator-engine";
import type { OneShotAdventure } from "generator-engine/one-shot-types";
import {
  EntitySchema,
  isEntityVisible,
  isPlayerSafeEntity,
  type Entity,
} from "schema";
import { createDefaultVaultGateway } from "#lib/services/adventure/adventure-graph-materialiser-gateway.js";
import {
  addConnection as addVaultConnectionRecord,
  createEntity as createVaultEntityRecord,
  updateEntity as updateVaultEntityRecord,
} from "#lib/stores/vault/entities.js";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import { parseMarkdown, stringifyEntity } from "#lib/utils/markdown.js";
import { materialiseOneShotToVault } from "./one-shot-materialise-save";

function createRealVault(initialEntities: Record<string, LocalEntity> = {}) {
  let entities: Record<string, LocalEntity> = { ...initialEntities };
  let activeVaultId: string | null = "vault-contract";

  const gateway = createDefaultVaultGateway({
    get activeVaultId() {
      return activeVaultId;
    },
    get entities() {
      return entities;
    },
    async createEntity(type, title, initialData = {}) {
      const created = createVaultEntityRecord(
        title,
        type,
        initialData,
        entities,
      );
      entities = { ...entities, [created.id]: created };
      return created.id;
    },
    async addConnection(sourceId, targetId, type, label, strength, options) {
      const res = addVaultConnectionRecord(
        entities,
        sourceId,
        targetId,
        type,
        label,
        strength,
        options,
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

function buildCanaryOneShot(): {
  adventure: OneShotAdventure;
  canaries: string[];
} {
  const out = generateOneShotLocal({
    genre: "Classic Fantasy",
    durationMinutes: 180,
  });
  const base = out.oneShot!;
  const secretCanary = "CANARY_6808A_BRIEFING_SECRET";
  const npcCanary = "CANARY_6808A_NPC_MOTIVE";
  const endingCanary = "CANARY_6808A_ENDING_CONSEQUENCE";
  return {
    canaries: [
      secretCanary,
      npcCanary,
      endingCanary,
      "CANARY_NPC_NAME",
      "CANARY_LOCATION_NAME",
      "adventure:grey-quay-mystery",
    ],
    adventure: {
      ...base,
      title: "Grey Quay Mystery",
      briefing: { ...base.briefing, secret: secretCanary },
      npcs: base.npcs.map((n, idx) =>
        idx === 1
          ? n
          : {
              ...n,
              name: `CANARY_NPC_NAME ${idx}`,
              ...(idx === 0 ? { motivation: npcCanary } : {}),
            },
      ),
      scenes: base.scenes.map((s, idx) => ({
        ...s,
        location: `CANARY_LOCATION_NAME ${idx}`,
      })),
      endings: base.endings.map((e, idx) =>
        idx === 0 ? { ...e, consequence: endingCanary } : e,
      ),
    },
  };
}

describe("one-shot-materialise-save cross-layer contract (#6808a)", () => {
  it("materialises through real vault/entities + AdventureGraphMaterialiser + Markdown round-trip + GuestExporter with zero secret leaks", async () => {
    const { adventure, canaries } = buildCanaryOneShot();
    const greyQuay = createVaultEntityRecord(
      "Grey Quay",
      "location",
      {
        id: "loc-grey-quay",
        labels: ["harbour"],
        parent: "world-region",
        content: "Fogbound timber pier.",
        lore: "EXISTING_SOURCE_LORE_CANARY",
        visibility: "visible",
        connections: [
          { target: "sea-lane", type: "related_to", label: "watches" },
        ],
      },
      {},
    );
    const existingNpc = createVaultEntityRecord(
      adventure.npcs[1]!.name,
      "character",
      {
        id: "char-reused",
        labels: ["ally"],
        parent: "faction-hall",
        content: "Existing ally summary.",
        lore: "EXISTING_REUSED_NPC_LORE",
        visibility: "visible",
        connections: [{ target: "loc-grey-quay", type: "located_in" }],
      },
      {},
    );
    const vault = createRealVault({
      [greyQuay.id]: greyQuay,
      [existingNpc.id]: existingNpc,
    });

    const outcome = await materialiseOneShotToVault(adventure, {
      vault: vault.gateway,
      source: { entityId: greyQuay.id, entityType: "location" },
      choices: {
        packageId: "one-shot-contract-1",
        confirmedReuse: { [adventure.npcs[1]!.id]: existingNpc.id },
        sourceTicked: true,
        sourceLabel: "set in",
      },
    });

    const entities = vault.getEntities();
    const root = entities[outcome.rootEntityId]!;
    expect(root.kind).toBe("adventure");
    expect(root.parent).toBe(greyQuay.id);
    expect(root.labels).toContain("one-shot");
    expect(root.labels).toContain("adventure:grey-quay-mystery");
    expect(root.adventureSource).toMatchObject({
      packageId: "one-shot-contract-1",
      packageHash: outcome.packageHash,
      sourceFormat: "one-shot/v1",
      sourceRole: "root",
      adventureLabel: "adventure:grey-quay-mystery",
    });
    expect(root.connections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          target: greyQuay.id,
          type: "located_in",
          label: "set in",
          hidden: true,
        }),
      ]),
    );

    // Reused NPC keeps its original parent/content/lore/connections and only gains adventureLabel
    const reused = entities[existingNpc.id]!;
    expect(reused.parent).toBe("faction-hall");
    expect(reused.content).toBe("Existing ally summary.");
    expect(reused.lore).toBe("EXISTING_REUSED_NPC_LORE");
    expect(reused.connections).toEqual([
      { target: "loc-grey-quay", type: "located_in" },
    ]);
    expect(reused.labels).toEqual(["ally", "adventure:grey-quay-mystery"]);

    // Every entity validates under EntitySchema and round-trips through Markdown frontmatter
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

    // Even if the GM later reveals the root note, briefing/endings/lore/secrets stay hidden from GuestExporter
    const revealedList = Object.values(entities).map((e) =>
      e.id === root.id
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
      publishId: "pub-6808a",
      vaultTitle: "Contract Vault",
      publisherVersion: "1.0.0",
    });
    const serialized = JSON.stringify(bundle);
    const created = Object.values(entities).filter((e) => e.adventureSource);
    expect(created.some((e) => e.type === "character")).toBe(true);
    expect(created.some((e) => e.type === "location")).toBe(true);
    // The reused entry is still shared; only its adventure label is private.
    expect(
      bundle.entities.find((e) => e.id === existingNpc.id)?.labels,
    ).toEqual(["ally"]);
    for (const canary of [
      ...canaries,
      "EXISTING_SOURCE_LORE_CANARY",
      "EXISTING_REUSED_NPC_LORE",
    ]) {
      expect(serialized).not.toContain(canary);
    }
    for (const exported of bundle.entities) {
      expect(exported.adventureSource).toBeUndefined();
      expect(exported.lore).toBeUndefined();
    }

    // Partial-leftover retry creates only the missing briefing and duplicates zero existing nodes
    const briefingEntry = Object.values(entities).find(
      (e) => e.kind === "gm-briefing",
    )!;
    const withoutBriefing = Object.fromEntries(
      Object.entries(entities).filter(([id]) => id !== briefingEntry.id),
    );
    vault.setEntities(withoutBriefing);
    const countBeforeRetry = Object.keys(entities).length;
    const retry = await materialiseOneShotToVault(adventure, {
      vault: vault.gateway,
      source: { entityId: greyQuay.id, entityType: "location" },
      choices: {
        packageId: "one-shot-contract-1",
        confirmedReuse: { [adventure.npcs[1]!.id]: existingNpc.id },
        sourceTicked: true,
        sourceLabel: "set in",
      },
    });
    expect(retry.rootEntityId).toBe(outcome.rootEntityId);
    expect(retry.createdCount).toBe(1);
    expect(Object.keys(vault.getEntities())).toHaveLength(countBeforeRetry);
  });

  it("rolls back created entities and added labels on reused entities when edge persistence fails", async () => {
    const { adventure } = buildCanaryOneShot();
    const existingNpc = createVaultEntityRecord(
      adventure.npcs[0]!.name,
      "character",
      { id: "char-keep", labels: ["ally"], content: "Kept" },
      {},
    );
    const vault = createRealVault({ [existingNpc.id]: existingNpc });
    const failingGateway = {
      ...vault.gateway,
      get activeVaultId() {
        return vault.gateway.activeVaultId;
      },
      get entities() {
        return vault.getEntities();
      },
      addConnectionsForSource: async () => false,
    };

    await expect(
      materialiseOneShotToVault(adventure, {
        vault: failingGateway,
        choices: {
          packageId: "one-shot-rollback-1",
          confirmedReuse: { [adventure.npcs[0]!.id]: existingNpc.id },
        },
      }),
    ).rejects.toThrow(/Failed to add/);

    const remaining = vault.getEntities();
    expect(Object.keys(remaining)).toEqual([existingNpc.id]);
    expect(remaining[existingNpc.id]?.labels).toEqual(["ally"]);
  });
});
