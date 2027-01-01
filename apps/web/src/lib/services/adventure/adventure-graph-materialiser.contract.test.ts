/** @vitest-environment jsdom */

import { describe, it, expect } from "vitest";
import { GuestExporter } from "@codex/vault-engine";
import {
  EntitySchema,
  MAX_ENTITY_LABEL_CHARS,
  isEntityVisible,
  isPlayerSafeEntity,
  normalizeEntityLabel,
  type Entity,
} from "schema";
import { generateAdventureLocal, generateOneShotLocal } from "generator-engine";
import type { OneShotAdventure } from "generator-engine/one-shot-types";
import type { AdventureScenarioDocument } from "generator-engine/adventure/adventure-scenario-types";
import type { AdventureCompileInput } from "@codex/adventure-engine";
import {
  createAdventureMaterialisationPlan,
  MAX_ENTITY_LABEL_CHARS as MATERIALISER_MAX_LABEL_CHARS,
  normalizeEntityLabel as materialiserNormalizeLabel,
  type AdventureJsonV1,
  type MaterialisableOneShotInput,
} from "@codex/adventure-engine/materialiser";
import {
  addConnection as addVaultConnectionRecord,
  createEntity as createVaultEntityRecord,
  updateEntity as updateVaultEntityRecord,
} from "#lib/stores/vault/entities.js";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import { parseMarkdown, stringifyEntity } from "#lib/utils/markdown.js";
import {
  applyAdventureMaterialisationPlan,
  type AdventureMaterialiserVaultGateway,
} from "./adventure-graph-materialiser";

// Compile-time structural assignability checks (verified by svelte-check --tsgo)
type _AssertOneShotAssignable =
  OneShotAdventure extends MaterialisableOneShotInput ? true : never;
type _AssertScenarioAssignable =
  AdventureScenarioDocument extends NonNullable<
    AdventureCompileInput["scenario"]
  >
    ? true
    : never;
const _compileTimeParity: [
  _AssertOneShotAssignable,
  _AssertScenarioAssignable,
] = [true, true];

function createRealVaultGateway(
  initialEntities: Record<string, LocalEntity> = {},
) {
  let entities: Record<string, LocalEntity> = { ...initialEntities };
  const gateway: AdventureMaterialiserVaultGateway = {
    activeVaultId: "vault-contract",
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
  };

  return {
    gateway,
    getEntities: () => entities,
  };
}

function assertEntityMarkdownRoundTrip(entity: LocalEntity): void {
  const directParse = EntitySchema.safeParse(entity);
  expect(directParse.success).toBe(true);

  const markdown = stringifyEntity(entity as Entity);
  const { metadata, content } = parseMarkdown(markdown);
  const roundTrip = EntitySchema.safeParse({ ...metadata, content });
  expect(roundTrip.success).toBe(true);
  if (roundTrip.success && entity.adventureSource) {
    expect(roundTrip.data.adventureSource).toEqual(entity.adventureSource);
  }
  if (roundTrip.success && entity.parent) {
    expect(roundTrip.data.parent).toBe(entity.parent);
  }
}

function assertHiddenEntitiesStayHidden(
  entities: readonly LocalEntity[],
): void {
  for (const entity of entities) {
    const mustStayHidden =
      entity.kind === "gm-briefing" ||
      entity.kind === "ending" ||
      entity.visibility === "hidden";
    if (!mustStayHidden) continue;
    expect(
      isEntityVisible(entity as Entity, {
        sharedMode: true,
        defaultVisibility: "visible",
      }),
    ).toBe(false);
    expect(isPlayerSafeEntity(entity as Entity, "visible")).toBe(false);
  }
}

function assertGuestBundleHasNoLeaks(
  entities: readonly LocalEntity[],
  gmCanaries: readonly string[],
  hiddenEdgeLabels: readonly string[],
): void {
  const bundle = GuestExporter.export({
    entities: entities as Entity[],
    defaultVisibility: "visible",
    activeTheme: { primaryColor: "#ffffff" },
    publishId: "pub-contract-6807b",
    vaultTitle: "Contract Vault",
    publisherVersion: "1.0.0",
  });

  for (const exported of bundle.entities) {
    expect(exported.adventureSource).toBeUndefined();
    expect(exported.lore).toBeUndefined();
    for (const conn of exported.connections ?? []) {
      expect(conn.hidden).not.toBe(true);
      expect(conn.gmOnly).not.toBe(true);
    }
  }

  const serialized = JSON.stringify(bundle);
  for (const canary of gmCanaries) expect(serialized).not.toContain(canary);
  for (const label of hiddenEdgeLabels) expect(serialized).not.toContain(label);
}

function assertRoundTripsAndSecrecy(
  entities: Record<string, LocalEntity>,
  rootId: string,
  gmCanaries: readonly string[],
  hiddenEdgeLabels: readonly string[] = [],
) {
  const list = Object.values(entities);
  expect(list.length).toBeGreaterThanOrEqual(2);
  for (const entity of list) assertEntityMarkdownRoundTrip(entity);

  // Simulate GM revealing only the root note: briefing, endings & hidden nodes must stay hidden.
  const withRevealedRoot = list.map((entity) =>
    entity.id === rootId
      ? {
          ...entity,
          visibility: "visible" as const,
          labels: entity.labels.filter((l) => l !== "hidden"),
        }
      : entity,
  );
  assertHiddenEntitiesStayHidden(withRevealedRoot);
  assertGuestBundleHasNoLeaks(withRevealedRoot, gmCanaries, hiddenEdgeLabels);
}

describe("AdventureGraphMaterialiser cross-layer contract (#6807b)", () => {
  it("maintains label normalisation parity with schema", () => {
    expect(_compileTimeParity).toEqual([true, true]);
    expect(MATERIALISER_MAX_LABEL_CHARS).toBe(MAX_ENTITY_LABEL_CHARS);

    const samples = [
      "  Adventure:The-Cold-Beacon ",
      "UPPERCASE-LABEL",
      "",
      "   ",
      "bad\nline",
      "bad\0null",
      "x".repeat(MAX_ENTITY_LABEL_CHARS),
      "x".repeat(MAX_ENTITY_LABEL_CHARS + 1),
    ];
    for (const sample of samples) {
      expect(materialiserNormalizeLabel(sample)).toBe(
        normalizeEntityLabel(sample),
      );
    }
  });

  it("materialises generateOneShotLocal through schema round-trip and GuestExporter with zero secret leaks", async () => {
    const out = generateOneShotLocal({
      genre: "fantasy",
      durationMinutes: 180,
    });
    expect(out.oneShot).toBeDefined();

    const secretCanary = "CANARY_ONESHOT_BRIEFING_SECRET_410";
    const npcCanary = "CANARY_ONESHOT_NPC_MOTIVE_912";
    const endingCanary = "CANARY_ONESHOT_ENDING_CONSEQUENCE_774";
    const oneShot: OneShotAdventure = {
      ...out.oneShot!,
      briefing: { ...out.oneShot!.briefing, secret: secretCanary },
      npcs: out.oneShot!.npcs.map((n, idx) =>
        idx === 0 ? { ...n, motivation: npcCanary } : n,
      ),
      endings: out.oneShot!.endings.map((e, idx) =>
        idx === 0 ? { ...e, consequence: endingCanary } : e,
      ),
    };

    const planned = await createAdventureMaterialisationPlan({
      kind: "one-shot",
      data: oneShot,
    });
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;

    const { gateway, getEntities } = createRealVaultGateway();
    const applied = await applyAdventureMaterialisationPlan(planned.plan, {
      vault: gateway,
    });

    const entities = getEntities();
    expect(applied.createdEntityIds.length).toBe(planned.plan.nodes.length);
    expect(entities[applied.rootEntityId]?.adventureSource?.sourceFormat).toBe(
      "one-shot/v1",
    );

    assertRoundTripsAndSecrecy(entities, applied.rootEntityId, [
      secretCanary,
      npcCanary,
      endingCanary,
    ]);
  });

  it("materialises generateAdventureLocal scenario through schema round-trip and GuestExporter with zero secret leaks", async () => {
    const out = generateAdventureLocal({
      genre: "fantasy",
      tone: "mystery",
      seed: "Glass Fen Spire",
    });
    expect(out.adventureScenario).toBeDefined();

    const truthCanary = "CANARY_SCENARIO_LOCKED_TRUTH_821";
    const npcSecretCanary = "CANARY_SCENARIO_NPC_SECRET_339";
    const scenario: AdventureScenarioDocument = {
      ...out.adventureScenario!,
      lockedTruth: {
        ...out.adventureScenario!.lockedTruth,
        hiddenTruth: truthCanary,
      },
      npcs: out.adventureScenario!.npcs.map((n, idx) =>
        idx === 0 ? { ...n, secret: npcSecretCanary } : n,
      ),
    };

    const planned = await createAdventureMaterialisationPlan({
      kind: "adventure-scenario",
      data: { scenario },
    });
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;

    const { gateway, getEntities } = createRealVaultGateway();
    const applied = await applyAdventureMaterialisationPlan(planned.plan, {
      vault: gateway,
    });

    const entities = getEntities();
    expect(entities[applied.rootEntityId]?.adventureSource?.sourceFormat).toBe(
      "adventure-scenario/v1",
    );
    assertRoundTripsAndSecrecy(entities, applied.rootEntityId, [
      truthCanary,
      npcSecretCanary,
    ]);
  });

  it("materialises AdventureJsonV1 with nested locations, reused entity preservation, and GuestExporter isolation", async () => {
    const reusedKeep = createVaultEntityRecord(
      "Greywater Bend",
      "location",
      {
        labels: ["world-region"],
        parent: "world-root",
        content: "Existing world settlement lore.",
        lore: "EXISTING_REUSED_LORE_CANARY",
        visibility: "visible",
        connections: [
          { target: "world-other", type: "related_to", label: "trade route" },
        ],
      },
      {},
    );
    const { gateway, getEntities } = createRealVaultGateway({
      [reusedKeep.id]: reusedKeep,
    });

    const secretNpcCanary = "CANARY_V1_GM_ACTOR_445";
    const hiddenClueText = "CANARY_V1_CLUE_FORGED_MANIFEST";
    const v1: AdventureJsonV1 = {
      formatVersion: "adventure-json/v1",
      id: "contract-v1-pkg",
      version: "1.0.0",
      title: "Greywater Reckoning",
      source: { title: "Greywater Reckoning", license: "CC BY 4.0" },
      premise: {
        hook: "A river barge arrives without its crew.",
        background: "Smugglers operate under the watchtower.",
      },
      locations: [
        {
          id: "loc-keep",
          name: "Greywater Bend",
          summary: "River bend settlement.",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
        {
          id: "loc-outer",
          name: "Outer Pier",
          summary: "Timber pier over black water.",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
        {
          id: "loc-inner",
          name: "Sunken Cellar",
          parentLocationId: "loc-outer",
          summary: "Flooded stone vault beneath the pier.",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      actors: [
        {
          id: "act-culprit",
          name: "Harbour Reeve",
          kind: "character",
          summary: "Inspects incoming river barges.",
          motivation: secretNpcCanary,
          visibility: "gm-only",
          epistemicStatus: "explicit",
        },
      ],
      factions: [],
      items: [],
      encounters: [
        {
          id: "enc-1",
          title: "Dock Inspection",
          description: "Patrol questions visitors.",
          sceneId: "sc-1",
          actorIds: ["act-culprit"],
          alternativeSolutions: [
            {
              method: "Bribe the dock clerk",
              description: "Pay 10 silver to bypass inspection.",
              socialBypassOfCombat: true,
            },
          ],
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      clues: [
        {
          id: "cl-1",
          text: hiddenClueText,
          reveals: "The reeve forged the cargo manifest.",
          placedSceneId: "sc-1",
          placedLocationId: "loc-inner",
          visibility: "gm-only",
          epistemicStatus: "explicit",
        },
      ],
      scenes: [
        {
          id: "sc-1",
          title: "Arrival at the Pier",
          summary: "Lanterns sway over empty decks.",
          locationId: "loc-outer",
          branches: [],
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      endings: [
        {
          id: "end-1",
          title: "Barge Exposed",
          description: "CANARY_V1_ENDING_SECRET_662",
          epistemicStatus: "explicit",
        },
      ],
      secrets: [
        {
          id: "sec-1",
          text: "CANARY_V1_BRIEFING_SECRET_993",
          visibility: "gm-only",
          epistemicStatus: "explicit",
        },
      ],
      rumours: [],
      unresolved: [],
    };

    const planned = await createAdventureMaterialisationPlan(
      { kind: "adventure-json-v1", data: v1 },
      {
        existingEntities: [
          {
            id: reusedKeep.id,
            type: reusedKeep.type,
            title: reusedKeep.title,
            labels: reusedKeep.labels,
            parent: reusedKeep.parent,
            connections: reusedKeep.connections,
          },
        ],
        confirmedReuse: { "loc-keep": reusedKeep.id },
      },
    );
    if (!planned.ok) {
      throw new Error(
        `Expected valid AdventureJsonV1 plan, got: ${JSON.stringify(planned.errors)}`,
      );
    }

    const applied = await applyAdventureMaterialisationPlan(planned.plan, {
      vault: gateway,
    });
    const entities = getEntities();

    const outerLocId = applied.nodeIdMap["location:loc-outer"]!;
    const innerLocId = applied.nodeIdMap["location:loc-inner"]!;
    expect(entities[outerLocId]?.parent).toBe(applied.rootEntityId);
    expect(entities[innerLocId]?.parent).toBe(outerLocId);

    // Reused entity stays untouched except for adventureLabel
    expect(entities[reusedKeep.id]?.parent).toBe("world-root");
    expect(entities[reusedKeep.id]?.content).toBe(
      "Existing world settlement lore.",
    );
    expect(entities[reusedKeep.id]?.lore).toBe("EXISTING_REUSED_LORE_CANARY");
    expect(entities[reusedKeep.id]?.labels).toEqual([
      "world-region",
      "adventure:greywater-reckoning",
    ]);
    expect(entities[reusedKeep.id]?.connections).toEqual([
      { target: "world-other", type: "related_to", label: "trade route" },
    ]);

    assertRoundTripsAndSecrecy(
      entities,
      applied.rootEntityId,
      [
        secretNpcCanary,
        hiddenClueText,
        "CANARY_V1_ENDING_SECRET_662",
        "CANARY_V1_BRIEFING_SECRET_993",
        "EXISTING_REUSED_LORE_CANARY",
      ],
      [`holds clue: ${hiddenClueText}`],
    );
  });
});
