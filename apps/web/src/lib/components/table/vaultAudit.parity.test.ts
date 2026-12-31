import { describe, expect, it } from "vitest";
import {
  auditVault,
  buildVaultConnectionIndex,
  computeVaultConnectionCounts,
  EntitySchema,
  hasEntityDescription,
  hasEntitySummary,
  type Entity,
} from "schema";
import { rebuildInboundMap } from "#lib/stores/vault/relationships.js";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import {
  computeConnectionCounts,
  countIncompleteEntities,
} from "../../../routes/(app)/table/table-data.js";
import {
  filterEntities,
  type EntityWithPreview,
} from "#lib/components/explorer/entityListFiltering.js";
import { computeVaultAuditCounts } from "./vaultAudit.js";

function makeEntity(
  id: string,
  overrides: Partial<Entity> = {},
): EntityWithPreview {
  return EntitySchema.parse({
    id,
    title: `Entity ${id}`,
    type: "character",
    content: "",
    labels: [],
    aliases: [],
    connections: [],
    status: "active",
    ...overrides,
  });
}

describe("vaultAudit cross-layer parity (apps/web Table/Explorer <-> schema core)", () => {
  const fixture: EntityWithPreview[] = [
    makeEntity("hero", {
      title: "Alaric",
      type: "character",
      content: "Veteran knight of the northern march.",
      image: "https://assets.codexcryptica.com/hero.webp",
      labels: ["Hero"],
      connections: [{ target: "citadel", type: "located_in" }],
    }),
    makeEntity("citadel", {
      title: "Iron Citadel",
      type: "location",
      content: "",
      lore: "Chronicle-only lore without summary or content.",
      image: "https://assets.codexcryptica.com/citadel.webp",
      labels: [],
    }),
    makeEntity("tavern", {
      title: "The Rusty Flagon",
      type: "location",
      content: "A noisy port tavern.",
      parent: "citadel",
      labels: ["Social"],
    }),
    makeEntity("ghost", {
      title: "Hidden Operative",
      type: "character",
      content: "Secret informant.",
      visibility: "hidden",
      connections: [{ target: "hero", type: "secret_advisor" }],
    }),
    makeEntity("draft-note", {
      title: "Scratchpad",
      type: "note",
      content: "",
      status: "draft",
    }),
  ];

  it("matches native rebuildInboundMap + table-data connection counts with schema computeVaultConnectionCounts", () => {
    const entityMap: Record<string, LocalEntity> = {};
    for (const e of fixture) {
      entityMap[e.id] = e as LocalEntity;
    }

    const inboundMap = rebuildInboundMap(entityMap);
    const tableCounts = computeConnectionCounts(fixture, inboundMap);
    const sharedCounts = computeVaultConnectionCounts(fixture);

    expect(sharedCounts).toEqual(tableCounts);

    // Native audit counts (excluding drafts) match between Table wrapper and schema core
    const tableAudit = computeVaultAuditCounts(fixture, tableCounts);
    const sharedAudit = computeVaultAuditCounts(fixture, sharedCounts);
    expect(sharedAudit).toEqual(tableAudit);
    expect(tableAudit.totalEntities).toBe(4);
    expect(tableAudit.missingDescriptions).toBe(0); // citadel has lore
    expect(tableAudit.zeroConnections).toBe(1); // tavern has parent only (containment off natively)

    // Incomplete count helper parity
    expect(countIncompleteEntities(fixture, tableCounts)).toBe(
      countIncompleteEntities(fixture, sharedCounts),
    );
  });

  it("preserves the distinction between missing summary (Table summaryMode) and missing description (Audit)", () => {
    const entityMap: Record<string, LocalEntity> = {};
    for (const e of fixture) entityMap[e.id] = e as LocalEntity;
    const counts = computeConnectionCounts(
      fixture,
      rebuildInboundMap(entityMap),
    );

    const citadel = fixture.find((e) => e.id === "citadel")!;
    expect(hasEntityDescription(citadel)).toBe(true);
    expect(hasEntitySummary(citadel)).toBe(false);

    // Table's missing_summary filter catches citadel (lore-only), whereas Vault Audit does not flag it as missing description
    const missingSummaryRows = filterEntities(fixture, {
      searchQuery: "",
      typeFilters: new Set(),
      labelFilters: new Set(),
      allowedTypes: null,
      showDraftsOnly: false,
      columnFilters: { summaryMode: "missing_summary" },
      connectionCounts: counts,
    });
    expect(missingSummaryRows.map((e) => e.id)).toEqual(["citadel"]);

    const audit = computeVaultAuditCounts(fixture, counts);
    expect(audit.missingDescriptions).toBe(0);
  });

  it("isolates hidden entities and supports containment in self-contained auditVault", () => {
    // Player-visible projection: hidden operative and its edge to hero are stripped
    const visibleAudit = auditVault(fixture, {
      visibility: { sharedMode: true, defaultVisibility: "visible" },
      ignoreDanglingTargets: true,
      includeContainment: true,
    });

    expect(visibleAudit.entities.map((e) => e.id)).toEqual([
      "hero",
      "citadel",
      "tavern",
    ]);
    // With containment enabled, tavern -> citadel counts, so zero orphans remain
    expect(visibleAudit.counts.zeroConnections).toBe(0);
    // Hero does NOT receive an inbound edge from hidden operative "ghost"
    expect(visibleAudit.connectionIndex.counts.hero).toEqual({
      inbound: 0,
      outbound: 1,
      total: 1,
    });

    // Without containment, tavern is unconnected
    const noContainment = buildVaultConnectionIndex(fixture, {
      draftPolicy: "exclude",
      visibility: { sharedMode: true, defaultVisibility: "visible" },
      ignoreDanglingTargets: true,
      includeContainment: false,
    });
    expect(noContainment.counts.tavern.total).toBe(0);
  });
});
