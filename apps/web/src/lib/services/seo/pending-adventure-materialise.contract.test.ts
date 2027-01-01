/** @vitest-environment jsdom */

import { describe, expect, it } from "vitest";
import { GuestExporter } from "@codex/vault-engine";
import { generateAdventureLocal, generateOneShotLocal } from "generator-engine";
import type { OneShotAdventure } from "generator-engine/one-shot-types";
import {
  EntitySchema,
  isEntityVisible,
  isPlayerSafeEntity,
  type Entity,
} from "schema";
import { createDefaultVaultGateway } from "#lib/services/adventure/adventure-graph-materialiser-gateway.js";
import { materialiseOneShotToVault } from "#lib/services/generators/one-shot-materialise-save.js";
import {
  addConnection as addVaultConnectionRecord,
  createEntity as createVaultEntityRecord,
  updateEntity as updateVaultEntityRecord,
} from "#lib/stores/vault/entities.js";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import { parseMarkdown, stringifyEntity } from "#lib/utils/markdown.js";
import {
  createPendingAdventureEnvelope,
  MAX_PENDING_ADVENTURE_BYTES,
  parsePendingAdventureEnvelope,
  PENDING_ADVENTURE_ENVELOPE_KIND,
  type PendingAdventureEnvelope,
} from "./pending-adventure-handoff.js";
import {
  buildPendingAdventurePlan,
  materialisePendingAdventure,
} from "./pending-adventure-materialise.js";

function seededRng(seed = 42): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createRealVault(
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

function buildCanaryOneShot(): {
  adventure: OneShotAdventure;
  canaries: string[];
} {
  const out = generateOneShotLocal(
    { genre: "Classic Fantasy", durationMinutes: 180 },
    seededRng(101),
  );
  const base = out.oneShot!;
  const secretCanary = "CANARY_6809A_BRIEFING_SECRET";
  const npcCanary = "CANARY_6809A_NPC_MOTIVE";
  const endingCanary = "CANARY_6809A_ENDING_CONSEQUENCE";
  return {
    canaries: [secretCanary, npcCanary, endingCanary],
    adventure: {
      ...base,
      title: "Grey Quay Mystery",
      briefing: { ...base.briefing, secret: secretCanary },
      npcs: base.npcs.map((n, idx) =>
        idx === 0 ? { ...n, motivation: npcCanary } : n,
      ),
      endings: base.endings.map((e, idx) =>
        idx === 0 ? { ...e, consequence: endingCanary } : e,
      ),
    },
  };
}

function normalizeGraphSnapshot(entities: Record<string, LocalEntity>) {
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
        adventureSource: {
          packageId: e.adventureSource!.packageId,
          packageVersion: e.adventureSource!.packageVersion,
          packageHash: e.adventureSource!.packageHash,
          sourceFormat: e.adventureSource!.sourceFormat,
          sourceRole: e.adventureSource!.sourceRole,
          adventureLabel: e.adventureSource!.adventureLabel,
        },
        edges: (e.connections ?? [])
          .map((c) => {
            const target = byId.get(c.target);
            return {
              targetRef: target?.adventureSource?.sourceId ?? `ext:${c.target}`,
              type: c.type,
              label: c.label ?? "",
              hidden: Boolean(c.hidden),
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

function assertAllEntitiesRoundTripAndExportSafe(
  entities: Record<string, LocalEntity>,
  rootEntityId: string,
  canaries: readonly string[],
) {
  assertEntitiesRoundTrip(entities);
  return assertGuestExporterSecrecy(entities, rootEntityId, canaries);
}

describe("pending-adventure-materialise cross-layer contract (#6809a)", () => {
  it("produces an identical graph and GuestExporter redaction to materialiseOneShotToVault", async () => {
    const { adventure, canaries } = buildCanaryOneShot();
    const makeFixtures = () => {
      const folder = createVaultEntityRecord(
        "Campaign Folder",
        "location",
        {
          id: "loc-parent",
          labels: ["region"],
          content: "Coastal region.",
          lore: "EXISTING_PARENT_LORE_CANARY",
          visibility: "visible",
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
          connections: [{ target: "loc-parent", type: "located_in" }],
        },
        {},
      );
      return {
        folder,
        existingNpc,
        initial: { [folder.id]: folder, [existingNpc.id]: existingNpc },
      };
    };

    const leftFixtures = makeFixtures();
    const rightFixtures = makeFixtures();
    const vaultPublic = createRealVault(leftFixtures.initial);
    const vaultInApp = createRealVault(rightFixtures.initial);

    const envelope = createPendingAdventureEnvelope({
      packageId: "one-shot-equiv-1",
      sourceGeneratorType: "one-shot-adventure-generator",
      adventureKind: "one-shot",
      data: adventure as unknown as Record<string, unknown>,
    });
    const parsed = parsePendingAdventureEnvelope(JSON.stringify(envelope));
    expect(parsed.status).toBe("ok");
    if (parsed.status !== "ok") return;

    const choices = {
      parentId: leftFixtures.folder.id,
      gmOnly: true,
      confirmedReuse: {
        [adventure.npcs[1]!.id]: leftFixtures.existingNpc.id,
      },
    };

    const publicOutcome = await materialisePendingAdventure(parsed.envelope, {
      vault: vaultPublic.gateway,
      choices,
    });
    const inAppOutcome = await materialiseOneShotToVault(adventure, {
      vault: vaultInApp.gateway,
      choices: {
        packageId: "one-shot-equiv-1",
        ...choices,
      },
    });

    expect(publicOutcome.rootTitle).toBe(inAppOutcome.rootTitle);
    expect(publicOutcome.adventureLabel).toBe(inAppOutcome.adventureLabel);
    expect(publicOutcome.packageId).toBe(inAppOutcome.packageId);
    expect(publicOutcome.packageHash).toBe(inAppOutcome.packageHash);
    expect(publicOutcome.createdCount).toBe(inAppOutcome.createdCount);
    expect(publicOutcome.reusedCount).toBe(inAppOutcome.reusedCount);
    expect(publicOutcome.edgesCreated).toBe(inAppOutcome.edgesCreated);
    expect(publicOutcome.edgesSkipped).toBe(inAppOutcome.edgesSkipped);
    expect(publicOutcome.hiddenCount).toBe(inAppOutcome.hiddenCount);
    expect(publicOutcome.addedLabels).toEqual(inAppOutcome.addedLabels);
    expect(publicOutcome.addedLabels).toEqual([
      {
        entityId: leftFixtures.existingNpc.id,
        labels: [publicOutcome.adventureLabel],
      },
    ]);

    expect(normalizeGraphSnapshot(vaultPublic.getEntities())).toEqual(
      normalizeGraphSnapshot(vaultInApp.getEntities()),
    );

    // Reused NPC keeps original parent/content/lore/connections and only gains adventureLabel
    const reused = vaultPublic.getEntities()[leftFixtures.existingNpc.id]!;
    expect(reused.parent).toBe("faction-hall");
    expect(reused.content).toBe("Existing ally summary.");
    expect(reused.lore).toBe("EXISTING_REUSED_NPC_LORE");
    expect(reused.connections).toEqual([
      { target: "loc-parent", type: "located_in" },
    ]);
    expect(reused.labels).toEqual(["ally", publicOutcome.adventureLabel]);

    const bundlePublic = assertAllEntitiesRoundTripAndExportSafe(
      vaultPublic.getEntities(),
      publicOutcome.rootEntityId,
      [...canaries, "EXISTING_PARENT_LORE_CANARY", "EXISTING_REUSED_NPC_LORE"],
    );
    const bundleInApp = assertAllEntitiesRoundTripAndExportSafe(
      vaultInApp.getEntities(),
      inAppOutcome.rootEntityId,
      [...canaries, "EXISTING_PARENT_LORE_CANARY", "EXISTING_REUSED_NPC_LORE"],
    );
    expect(bundlePublic.entities.map((e) => e.title).sort()).toEqual(
      bundleInApp.entities.map((e) => e.title).sort(),
    );
  });

  it.each([
    { prepMode: "full" as const, scale: "Single Session" },
    { prepMode: "horizon" as const, scale: "Short Arc (2-3 Sessions)" },
  ])(
    "materialises adventure-scenario ($prepMode) with noteTitle override, Markdown round-trip, and GuestExporter secrecy",
    async ({ prepMode, scale }) => {
      const out = generateAdventureLocal(
        { prepMode, scale, genre: "Classic Fantasy" },
        seededRng(prepMode === "full" ? 7 : 19),
      );
      const secretCanary = `CANARY_SCENARIO_SECRET_${prepMode.toUpperCase()}`;
      const scenario = {
        ...out.adventureScenario!,
        lockedTruth: {
          ...out.adventureScenario!.lockedTruth,
          hiddenTruth: secretCanary,
        },
      };
      const envelope = createPendingAdventureEnvelope({
        packageId: `scenario-${prepMode}-1`,
        sourceGeneratorType: "adventure-generator",
        adventureKind: "adventure-scenario",
        data: scenario as unknown as Record<string, unknown>,
      });

      const vault = createRealVault();
      const outcome = await materialisePendingAdventure(envelope, {
        vault: vault.gateway,
        choices: {
          noteTitle: `Renamed ${prepMode} Adventure`,
          gmOnly: true,
        },
      });

      const entities = vault.getEntities();
      const root = entities[outcome.rootEntityId]!;
      expect(root.title).toBe(`Renamed ${prepMode} Adventure`);
      expect(root.kind).toBe("adventure");
      expect(outcome.createdCount).toBeGreaterThan(5);
      expect(outcome.edgesCreated).toBeGreaterThan(5);
      expect(
        Object.values(entities).some((e) => e.kind === "gm-briefing"),
      ).toBe(true);

      assertAllEntitiesRoundTripAndExportSafe(entities, outcome.rootEntityId, [
        secretCanary,
      ]);
    },
  );

  it("applies noteTitle override across output and canvas adventure-scenario wrapper shapes", async () => {
    const out = generateAdventureLocal(
      { prepMode: "full", scale: "Single Session", genre: "Classic Fantasy" },
      seededRng(23),
    );
    const scenario = out.adventureScenario!;

    // 1. { output: { title, adventureScenario } } wrapper
    const outputWrappedScenarioEnvelope = createPendingAdventureEnvelope({
      packageId: "wrapper-output-scenario-1",
      sourceGeneratorType: "adventure-generator",
      adventureKind: "adventure-scenario",
      data: {
        output: {
          title: "Original Output Title",
          content: "Markdown summary",
          adventureScenario: scenario,
        },
      },
    });
    const vaultOutputScenario = createRealVault();
    const resOutputScenario = await materialisePendingAdventure(
      outputWrappedScenarioEnvelope,
      {
        vault: vaultOutputScenario.gateway,
        choices: { noteTitle: "Overridden Output Scenario Title" },
      },
    );
    expect(resOutputScenario.rootTitle).toBe(
      "Overridden Output Scenario Title",
    );
    expect(
      vaultOutputScenario.getEntities()[resOutputScenario.rootEntityId]?.title,
    ).toBe("Overridden Output Scenario Title");

    // 2. { output: { title, content } } markdown wrapper
    const outputMarkdownEnvelope = createPendingAdventureEnvelope({
      packageId: "wrapper-output-md-1",
      sourceGeneratorType: "adventure-generator",
      adventureKind: "adventure-scenario",
      data: {
        output: {
          title: "Original Markdown Title",
          content: [
            "## Initial Situation",
            "**Cold Open:** Fog settles over the harbour.",
            "## Primary Objective",
            "Find the missing harbourmaster.",
            "## Key Locations",
            "- **Old Pier**: Weathered timber dock.",
          ].join("\n"),
        },
      },
    });
    const vaultOutputMd = createRealVault();
    const resOutputMd = await materialisePendingAdventure(
      outputMarkdownEnvelope,
      {
        vault: vaultOutputMd.gateway,
        choices: { noteTitle: "Overridden Output Markdown Title" },
      },
    );
    expect(resOutputMd.rootTitle).toBe("Overridden Output Markdown Title");
    expect(vaultOutputMd.getEntities()[resOutputMd.rootEntityId]?.title).toBe(
      "Overridden Output Markdown Title",
    );

    // 3. { canvas: { name, nodes (with situation node), edges } } wrapper
    const canvasNodesEnvelope = createPendingAdventureEnvelope({
      packageId: "wrapper-canvas-nodes-1",
      sourceGeneratorType: "adventure-generator",
      adventureKind: "adventure-scenario",
      data: {
        canvas: {
          name: "Original Canvas Name",
          nodes: [
            {
              id: "sit-1",
              type: "situation",
              data: {
                title: "Original Situation Title",
                summary: "Bandits block the mountain pass.",
              },
            },
            {
              id: "loc-1",
              type: "location",
              data: {
                title: "High Pass Gate",
                description: "A stone tollgate.",
              },
            },
          ],
          edges: [{ source: "sit-1", target: "loc-1", type: "leads_to" }],
        },
      },
    });
    const vaultCanvasNodes = createRealVault();
    const resCanvasNodes = await materialisePendingAdventure(
      canvasNodesEnvelope,
      {
        vault: vaultCanvasNodes.gateway,
        choices: { noteTitle: "Overridden Canvas Nodes Title" },
      },
    );
    expect(resCanvasNodes.rootTitle).toBe("Overridden Canvas Nodes Title");
    expect(
      vaultCanvasNodes.getEntities()[resCanvasNodes.rootEntityId]?.title,
    ).toBe("Overridden Canvas Nodes Title");

    // 4. { canvas: { metadata: { adventureScenario }, nodes: [situation overlay] } } wrapper
    const canvasOverlayEnvelope = createPendingAdventureEnvelope({
      packageId: "wrapper-canvas-overlay-1",
      sourceGeneratorType: "adventure-generator",
      adventureKind: "adventure-scenario",
      data: {
        canvas: {
          name: "Overlay Canvas Name",
          nodes: [
            {
              id: "situation",
              type: "situation",
              data: { label: "Overlay Situation Label" },
            },
          ],
          edges: [],
          metadata: { adventureScenario: scenario },
        },
      },
    });
    const vaultCanvasOverlay = createRealVault();
    const resCanvasOverlay = await materialisePendingAdventure(
      canvasOverlayEnvelope,
      {
        vault: vaultCanvasOverlay.gateway,
        choices: { noteTitle: "Overridden Canvas Overlay Title" },
      },
    );
    expect(resCanvasOverlay.rootTitle).toBe("Overridden Canvas Overlay Title");
    expect(
      vaultCanvasOverlay.getEntities()[resCanvasOverlay.rootEntityId]?.title,
    ).toBe("Overridden Canvas Overlay Title");
  });

  it("materialises adventure-json-v1 with noteTitle override, Markdown round-trip, and GuestExporter secrecy", async () => {
    const secretCanary = "CANARY_V1_SECRET_KEEP_HIDDEN";
    const v1 = {
      formatVersion: "adventure-json/v1",
      id: "watchtower-v1",
      title: "The Silent Watchtower",
      version: "1.0.0",
      premise: {
        background: "A hillside watchtower has gone dark.",
        hook: "The Reeve asks the party to relight the beacon.",
      },
      source: { title: "The Silent Watchtower", license: "CC0-1.0" },
      locations: [
        {
          id: "loc-watchtower",
          name: "Ridge Watchtower",
          summary: "A stone signal tower.",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      actors: [
        {
          id: "actor-reeve",
          name: "Reeve Tomas",
          kind: "character",
          summary: "Worried village official.",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      factions: [],
      scenes: [
        {
          id: "scene-beacon",
          title: "The Cold Beacon",
          summary: "The oil brazier is unlit.",
          locationId: "loc-watchtower",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      encounters: [],
      clues: [],
      rumours: [],
      items: [],
      secrets: [
        {
          id: "sec-1",
          text: secretCanary,
          visibility: "gm-only",
          epistemicStatus: "explicit",
        },
      ],
      endings: [
        {
          id: "end-1",
          title: "Beacon Relit",
          description: "The winter caravan passes safely.",
          epistemicStatus: "explicit",
        },
      ],
      unresolved: [],
    };
    const envelope = createPendingAdventureEnvelope({
      packageId: "v1-pkg-1",
      sourceGeneratorType: "adventure-generator",
      adventureKind: "adventure-json-v1",
      data: v1,
    });

    const vault = createRealVault();
    const outcome = await materialisePendingAdventure(envelope, {
      vault: vault.gateway,
      choices: { noteTitle: "Beacon on the Ridge", gmOnly: true },
    });

    const root = vault.getEntities()[outcome.rootEntityId]!;
    expect(root.title).toBe("Beacon on the Ridge");
    expect(root.adventureSource?.sourceFormat).toBe("adventure-json/v1");
    assertAllEntitiesRoundTripAndExportSafe(
      vault.getEntities(),
      outcome.rootEntityId,
      [secretCanary],
    );
  });

  it("supports idempotent retry on partial leftovers with pinned packageId and rolls back on edge failure", async () => {
    const { adventure } = buildCanaryOneShot();
    const existingNpc = createVaultEntityRecord(
      adventure.npcs[0]!.name,
      "character",
      { id: "char-keep", labels: ["ally"], content: "Kept" },
      {},
    );
    const vault = createRealVault({ [existingNpc.id]: existingNpc });
    const envelope = createPendingAdventureEnvelope({
      packageId: "pinned-retry-1",
      sourceGeneratorType: "one-shot-adventure-generator",
      adventureKind: "one-shot",
      data: adventure as unknown as Record<string, unknown>,
    });

    const first = await materialisePendingAdventure(envelope, {
      vault: vault.gateway,
      choices: { confirmedReuse: { [adventure.npcs[0]!.id]: existingNpc.id } },
    });
    const fullCount = Object.keys(vault.getEntities()).length;
    const briefing = Object.values(vault.getEntities()).find(
      (e) => e.kind === "gm-briefing",
    )!;
    vault.setEntities(
      Object.fromEntries(
        Object.entries(vault.getEntities()).filter(
          ([id]) => id !== briefing.id,
        ),
      ),
    );

    const retry = await materialisePendingAdventure(envelope, {
      vault: vault.gateway,
      choices: { confirmedReuse: { [adventure.npcs[0]!.id]: existingNpc.id } },
    });
    expect(retry.rootEntityId).toBe(first.rootEntityId);
    expect(retry.createdCount).toBe(1);
    expect(Object.keys(vault.getEntities())).toHaveLength(fullCount);

    // Atomic rollback on mid-write edge persistence failure
    const rollbackVault = createRealVault({ [existingNpc.id]: existingNpc });
    const failingGateway = {
      ...rollbackVault.gateway,
      get activeVaultId() {
        return rollbackVault.gateway.activeVaultId;
      },
      get entities() {
        return rollbackVault.getEntities();
      },
      addConnectionsForSource: async () => false,
    };
    await expect(
      materialisePendingAdventure(envelope, {
        vault: failingGateway,
        choices: {
          confirmedReuse: { [adventure.npcs[0]!.id]: existingNpc.id },
        },
      }),
    ).rejects.toThrow(/Failed to add/);
    expect(Object.keys(rollbackVault.getEntities())).toEqual([existingNpc.id]);
    expect(rollbackVault.getEntities()[existingNpc.id]?.labels).toEqual([
      "ally",
    ]);
  });

  it("rejects oversized payloads, unsafe prototype keys, invalid parentId, mid-write vault switch, and AbortSignal cancellation", async () => {
    const { adventure } = buildCanaryOneShot();
    const validEnvelope = createPendingAdventureEnvelope({
      packageId: "neg-pkg-1",
      sourceGeneratorType: "one-shot-adventure-generator",
      adventureKind: "one-shot",
      data: adventure as unknown as Record<string, unknown>,
    });

    // Invalid parentId
    const invalidParent = await buildPendingAdventurePlan(validEnvelope, {
      existingEntities: [],
      choices: { parentId: "missing-parent-id" },
    });
    expect(invalidParent.ok).toBe(false);
    if (!invalidParent.ok) {
      expect(invalidParent.errors[0]?.code).toBe("INVALID_PARENT");
    }

    // Unsafe key in envelope.data
    const unsafeEnvelope: PendingAdventureEnvelope = {
      kind: PENDING_ADVENTURE_ENVELOPE_KIND,
      version: 1,
      packageId: "neg-unsafe",
      sourceGeneratorType: "one-shot-adventure-generator",
      adventureKind: "one-shot",
      data: JSON.parse(
        JSON.stringify({ ...adventure, __proto__: { polluted: true } }).replace(
          /^{/,
          '{"__proto__":{"polluted":true},',
        ),
      ),
    };
    const unsafePlan = await buildPendingAdventurePlan(unsafeEnvelope, {
      existingEntities: [],
    });
    expect(unsafePlan.ok).toBe(false);
    if (!unsafePlan.ok) {
      expect(unsafePlan.errors[0]?.code).toBe("UNSAFE_KEY");
    }

    // Oversized envelope
    const oversizedEnvelope: PendingAdventureEnvelope = {
      ...validEnvelope,
      data: {
        ...validEnvelope.data,
        huge: "x".repeat(MAX_PENDING_ADVENTURE_BYTES + 100),
      },
    };
    const oversizedPlan = await buildPendingAdventurePlan(oversizedEnvelope, {
      existingEntities: [],
    });
    expect(oversizedPlan.ok).toBe(false);
    if (!oversizedPlan.ok) {
      expect(oversizedPlan.errors[0]?.code).toBe("PAYLOAD_TOO_LARGE");
    }

    // Pre-aborted signal
    const preAborted = new AbortController();
    preAborted.abort(new DOMException("Cancelled by user", "AbortError"));
    const abortVault = createRealVault();
    await expect(
      materialisePendingAdventure(validEnvelope, {
        vault: abortVault.gateway,
        choices: { signal: preAborted.signal },
      }),
    ).rejects.toThrow(/Cancelled by user/);
    expect(Object.keys(abortVault.getEntities())).toHaveLength(0);

    // Mid-write AbortSignal rolls back created entities
    const midAbort = new AbortController();
    const midAbortVault = createRealVault(
      {},
      {
        onCreate: (count) => {
          if (count === 2) {
            midAbort.abort(new DOMException("Aborted mid-write", "AbortError"));
          }
        },
      },
    );
    await expect(
      materialisePendingAdventure(validEnvelope, {
        vault: midAbortVault.gateway,
        choices: { signal: midAbort.signal },
      }),
    ).rejects.toThrow(/Aborted mid-write/);
    expect(Object.keys(midAbortVault.getEntities())).toHaveLength(0);

    // Mid-write vault switch rolls back created entities inside original vault
    const switchedVault = createRealVault(
      {},
      {
        onCreate: (count) => {
          if (count === 2) {
            switchedVault.setActiveVaultId("vault-other");
          }
        },
      },
    );
    await expect(
      materialisePendingAdventure(validEnvelope, {
        vault: switchedVault.gateway,
        choices: { requestVaultId: "vault-contract" },
      }),
    ).rejects.toThrow(/Active vault changed/);
    expect(Object.keys(switchedVault.getEntities())).toHaveLength(0);
  });
});
