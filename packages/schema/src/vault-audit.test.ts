import { describe, expect, it } from "bun:test";
import {
  auditVault,
  buildVaultConnectionIndex,
  computeConnectionCountsFromInbound,
  computeVaultAuditCounts,
  computeVaultConnectionCounts,
  countIncompleteEntities,
  evaluateEntityMissingFields,
  getConnectionTotal,
  getEffectiveEntityLabels,
  hasEntityDescription,
  hasEntityImage,
  hasEntitySummary,
  isEntityUnlabelled,
  matchesConnectionPredicate,
  matchesDraftPolicy,
  projectAuditableEntities,
  type AuditableEntity,
} from "./vault-audit";

function entity(
  id: string,
  overrides: Partial<AuditableEntity> = {},
): AuditableEntity {
  return {
    id,
    title: `Entity ${id}`,
    type: "character",
    status: "active",
    labels: [],
    content: "",
    connections: [],
    ...overrides,
  };
}

describe("vault-audit predicates", () => {
  it("detects genuine images and rejects empty, placeholder, and silhouette values", () => {
    expect(
      hasEntityImage({ image: "https://assets.example/knight.webp" }),
    ).toBe(true);
    expect(hasEntityImage({ image: "images/hero.png" })).toBe(true);
    expect(hasEntityImage({ image: undefined })).toBe(false);
    expect(hasEntityImage({ image: "   " })).toBe(false);
    expect(hasEntityImage({ image: "placeholder" })).toBe(false);
    expect(hasEntityImage({ image: "silhouette:character/rogue" })).toBe(false);
    expect(
      hasEntityImage({
        image: "https://www.scabard.com/images/cross_categories/character.png",
      }),
    ).toBe(false);
  });

  it("distinguishes hasEntityDescription (includes lore) from hasEntitySummary (excludes lore)", () => {
    const loreOnly = entity("lore-only", {
      summary: "   ",
      contentPreview: "",
      content: "",
      lore: "Secret chronicle notes.",
    });
    expect(hasEntityDescription(loreOnly)).toBe(true);
    expect(hasEntitySummary(loreOnly)).toBe(false);

    const contentOnly = entity("content-only", { content: "A brief bio." });
    expect(hasEntityDescription(contentOnly)).toBe(true);
    expect(hasEntitySummary(contentOnly)).toBe(true);

    const empty = entity("empty", {
      summary: "",
      contentPreview: "  ",
      content: "\n",
      lore: "\t",
    });
    expect(hasEntityDescription(empty)).toBe(false);
    expect(hasEntitySummary(empty)).toBe(false);
  });

  it("resolves effective labels with legacy tags fallback", () => {
    expect(
      getEffectiveEntityLabels({ labels: ["Hero"], tags: ["Old"] }),
    ).toEqual(["Hero"]);
    expect(getEffectiveEntityLabels({ labels: [], tags: ["Legacy"] })).toEqual([
      "Legacy",
    ]);
    expect(isEntityUnlabelled({ labels: [], tags: ["Legacy"] })).toBe(false);
    expect(isEntityUnlabelled({ labels: [], tags: [] })).toBe(true);
    expect(isEntityUnlabelled({})).toBe(true);
  });

  it("evaluates missing fields and marks incomplete only when description or connections are missing", () => {
    const complete = entity("c", {
      content: "Desc",
      image: "images/c.webp",
      labels: ["Ally"],
    });
    expect(
      evaluateEntityMissingFields(complete, {
        inbound: 1,
        outbound: 0,
        total: 1,
      }),
    ).toEqual({
      summary: false,
      labels: false,
      connections: false,
      image: false,
      isIncomplete: false,
    });

    // Missing image + labels alone is NOT incomplete.
    const noImageNoLabels = entity("ok", { content: "Desc" });
    expect(evaluateEntityMissingFields(noImageNoLabels, { total: 1 })).toEqual({
      summary: false,
      labels: true,
      connections: false,
      image: true,
      isIncomplete: false,
    });

    // Lore-only counts as having description, so with a connection it is not incomplete.
    const loreConnected = entity("lore", { lore: "Hidden note" });
    expect(
      evaluateEntityMissingFields(loreConnected, { inbound: 0, outbound: 1 }),
    ).toEqual({
      summary: false,
      labels: true,
      connections: false,
      image: true,
      isIncomplete: false,
    });

    // Missing connection summary defaults total to 0 -> incomplete.
    expect(getConnectionTotal(undefined)).toBe(0);
    expect(evaluateEntityMissingFields(complete, undefined).isIncomplete).toBe(
      true,
    );
  });

  it("matches draft policies accurately", () => {
    const active = entity("a", { status: "active" });
    const draft = entity("d", { status: "draft" });
    expect(matchesDraftPolicy(active, "exclude")).toBe(true);
    expect(matchesDraftPolicy(draft, "exclude")).toBe(false);
    expect(matchesDraftPolicy(draft, "include")).toBe(true);
    expect(matchesDraftPolicy(active, "only")).toBe(false);
    expect(matchesDraftPolicy(draft, "only")).toBe(true);
  });
});

describe("buildVaultConnectionIndex and connection counting", () => {
  it.each([{ hidden: true }, { gmOnly: true }])(
    "leaves a private link out when hidden links are excluded (%j)",
    (flag) => {
      const entities = [
        entity("a", {
          connections: [{ target: "b", type: "knows", ...flag }],
        }),
        entity("b", {}),
      ];
      expect(buildVaultConnectionIndex(entities).counts.a!.total).toBe(1);
      expect(
        buildVaultConnectionIndex(entities, {
          includeHiddenConnections: false,
        }).counts.a!.total,
      ).toBe(0);
    },
  );

  it("counts directed edges, parallel edges, self-loops, and dangling targets with native defaults", () => {
    const entities = [
      entity("a", {
        connections: [
          { target: "b", type: "knows" },
          { target: "b", type: "friendly" }, // parallel edge
          { target: "a", type: "related_to" }, // self-loop
          { target: "missing", type: "enemy" }, // dangling target
          { target: "", type: "neutral" }, // invalid empty target
        ],
      }),
      entity("b", {
        connections: [{ target: "c", type: "part_of", hidden: true }],
      }),
      entity("c", { parent: "b" }),
    ];

    const nativeIndex = buildVaultConnectionIndex(entities);
    expect(nativeIndex.counts).toEqual({
      a: { inbound: 1, outbound: 4, total: 5 },
      b: { inbound: 2, outbound: 1, total: 3 },
      c: { inbound: 1, outbound: 0, total: 1 },
    });

    // Distinct neighbor mode with strict hygiene (no self-loops, no dangling, no hidden, include containment)
    const strictIndex = buildVaultConnectionIndex(entities, {
      countMode: "neighbors",
      ignoreSelfLoops: true,
      ignoreDanglingTargets: true,
      includeHiddenConnections: false,
      includeContainment: true,
    });
    // a -> b (parallel collapsed to 1 neighbor); c -> b via containment parent
    expect(strictIndex.counts).toEqual({
      a: { inbound: 0, outbound: 1, total: 1 },
      b: { inbound: 2, outbound: 0, total: 2 },
      c: { inbound: 0, outbound: 1, total: 1 },
    });
  });

  it("handles containment-only nodes when includeContainment is toggled", () => {
    const entities = [
      entity("city", { type: "location" }),
      entity("tavern", { type: "location", parent: "city" }),
      entity("orphan", { type: "location" }),
    ];

    const withoutContainment = computeVaultConnectionCounts(entities, {
      includeContainment: false,
    });
    expect(withoutContainment.city.total).toBe(0);
    expect(withoutContainment.tavern.total).toBe(0);
    expect(withoutContainment.orphan.total).toBe(0);

    const withContainment = computeVaultConnectionCounts(entities, {
      includeContainment: true,
      ignoreDanglingTargets: true,
    });
    expect(withContainment.city).toEqual({ inbound: 1, outbound: 0, total: 1 });
    expect(withContainment.tavern).toEqual({
      inbound: 0,
      outbound: 1,
      total: 1,
    });
    expect(withContainment.orphan).toEqual({
      inbound: 0,
      outbound: 0,
      total: 0,
    });
  });

  it("prevents hidden entities and edges to/from them from leaking under visibility settings", () => {
    const entities = [
      entity("public-hero", {
        content: "Hero",
        connections: [{ target: "gm-secret", type: "secret_advisor" }],
      }),
      entity("gm-secret", {
        content: "Secret",
        visibility: "hidden",
        connections: [{ target: "public-hero", type: "knows" }],
      }),
      entity("hidden-by-label", {
        content: "Tagged hidden",
        labels: ["hidden"],
        parent: "public-hero",
      }),
    ];

    const projected = projectAuditableEntities(entities, {
      visibility: { sharedMode: true, defaultVisibility: "visible" },
    });
    expect(projected.map((e) => e.id)).toEqual(["public-hero"]);

    const index = buildVaultConnectionIndex(entities, {
      visibility: { sharedMode: true, defaultVisibility: "visible" },
      ignoreDanglingTargets: true,
      includeContainment: true,
    });
    expect(Object.keys(index.counts)).toEqual(["public-hero"]);
    expect(index.counts["public-hero"]).toEqual({
      inbound: 0,
      outbound: 0,
      total: 0,
    });
    expect(index.edges).toHaveLength(0);
  });

  it("computes counts from a pre-built inbound map identically to native table-data", () => {
    const entities = [
      entity("a", { connections: [{ target: "b" }, { target: "" }] }),
      entity("b"),
    ];
    expect(
      computeConnectionCountsFromInbound(entities, { a: [{ source: "b" }] }),
    ).toEqual({
      a: { inbound: 1, outbound: 1, total: 2 },
      b: { inbound: 0, outbound: 0, total: 0 },
    });
    expect(computeConnectionCountsFromInbound([])).toEqual({});
  });

  it("ignores malformed connection entries and defaults non-string types to neutral without throwing", () => {
    const malformed = [
      null,
      undefined,
      42,
      { target: "" },
      { target: 123 },
      { target: "valid", type: 99 },
    ] as unknown as NonNullable<AuditableEntity["connections"]>;
    const entities = [
      entity("source", { connections: malformed }),
      entity("valid"),
    ];

    const index = buildVaultConnectionIndex(entities);
    expect(index.edges).toEqual([
      {
        sourceId: "source",
        targetId: "valid",
        type: "neutral",
        kind: "connection",
        hidden: false,
      },
    ]);
    expect(index.counts).toEqual({
      source: { inbound: 0, outbound: 1, total: 1 },
      valid: { inbound: 1, outbound: 0, total: 1 },
    });

    expect(computeConnectionCountsFromInbound(entities, {})).toEqual({
      source: { inbound: 0, outbound: 1, total: 1 },
      valid: { inbound: 0, outbound: 0, total: 0 },
    });
  });

  it("preserves own enumerable count keys when an entity ID is __proto__", () => {
    const entities = [
      entity("__proto__", { connections: [{ target: "peer", type: "knows" }] }),
      entity("peer", { connections: [{ target: "__proto__", type: "knows" }] }),
      entity("hasOwnProperty"),
    ];

    const expectedProtoSummary = { inbound: 1, outbound: 1, total: 2 };
    const expectedPeerSummary = { inbound: 1, outbound: 1, total: 2 };

    const index = buildVaultConnectionIndex(entities);
    expect(Object.hasOwn(index.counts, "__proto__")).toBe(true);
    expect(
      Object.getOwnPropertyDescriptor(index.counts, "__proto__")?.enumerable,
    ).toBe(true);
    expect(index.counts["__proto__"]).toEqual(expectedProtoSummary);
    expect(index.counts.peer).toEqual(expectedPeerSummary);

    const directCounts = computeVaultConnectionCounts(entities);
    expect(Object.hasOwn(directCounts, "__proto__")).toBe(true);
    expect(
      Object.getOwnPropertyDescriptor(directCounts, "__proto__")?.enumerable,
    ).toBe(true);
    expect(directCounts["__proto__"]).toEqual(expectedProtoSummary);

    const inboundMap: Record<string, unknown[]> = Object.create(null);
    inboundMap["__proto__"] = [{ source: "peer" }];
    inboundMap.peer = [{ source: "__proto__" }];
    const fromInbound = computeConnectionCountsFromInbound(
      entities,
      inboundMap,
    );
    expect(Object.hasOwn(fromInbound, "__proto__")).toBe(true);
    expect(
      Object.getOwnPropertyDescriptor(fromInbound, "__proto__")?.enumerable,
    ).toBe(true);
    expect(fromInbound["__proto__"]).toEqual(expectedProtoSummary);
    expect(fromInbound.peer).toEqual(expectedPeerSummary);

    // Plain object inboundConnections without own keys must not read Object.prototype properties
    const fromEmptyPlainInbound = computeConnectionCountsFromInbound(
      entities,
      {},
    );
    expect(Object.hasOwn(fromEmptyPlainInbound, "__proto__")).toBe(true);
    expect(fromEmptyPlainInbound["__proto__"]).toEqual({
      inbound: 0,
      outbound: 1,
      total: 1,
    });
    expect(fromEmptyPlainInbound.hasOwnProperty).toEqual({
      inbound: 0,
      outbound: 0,
      total: 0,
    });
  });
});

describe("computeVaultAuditCounts and countIncompleteEntities", () => {
  it("excludes drafts by default and accepts either precomputed counts or projection options", () => {
    const entities = [
      entity("hero", {
        content: "A veteran warrior.",
        image: "https://example.com/hero.webp",
        labels: ["Hero"],
        connections: [{ target: "town", type: "located_in" }],
      }),
      entity("town", {
        type: "location",
        lore: "Only lore text.",
        image: "https://example.com/town.webp",
        labels: [],
      }),
      entity("orphan-draft", {
        status: "draft",
        content: "",
        connections: [{ target: "hero", type: "knows" }],
      }),
    ];

    // Self-contained audit (drafts excluded by default)
    const audit = computeVaultAuditCounts(entities, undefined, {
      ignoreDanglingTargets: true,
    });
    expect(audit).toEqual({
      totalEntities: 2,
      missingImages: 0,
      missingDescriptions: 0,
      zeroConnections: 0,
      unlabelled: 1,
      incomplete: 0,
    });
    expect(
      auditVault(entities, { ignoreDanglingTargets: true }).counts,
    ).toEqual(audit);

    // Explicit draftPolicy: "include"
    const auditWithDrafts = computeVaultAuditCounts(entities, undefined, {
      draftPolicy: "include",
      ignoreDanglingTargets: true,
    });
    expect(auditWithDrafts.totalEntities).toBe(3);
    expect(auditWithDrafts.missingDescriptions).toBe(1);
    expect(auditWithDrafts.incomplete).toBe(1);

    // countIncompleteEntities preserves native behaviour (does not drop drafts)
    const counts = computeVaultConnectionCounts(entities);
    expect(countIncompleteEntities(entities, counts)).toBe(1);
  });

  it("handles empty vault cleanly", () => {
    expect(computeVaultAuditCounts([])).toEqual({
      totalEntities: 0,
      missingImages: 0,
      missingDescriptions: 0,
      zeroConnections: 0,
      unlabelled: 0,
      incomplete: 0,
    });
  });
});

describe("matchesConnectionPredicate", () => {
  const entities = [
    entity("alice", {
      connections: [
        { target: "bob", type: "friendly" },
        { target: "guild", type: "part_of" },
      ],
    }),
    entity("bob", {
      connections: [{ target: "guild", type: "enemy" }],
    }),
    entity("guild"),
    entity("hermit"),
  ];
  const index = buildVaultConnectionIndex(entities, {
    ignoreDanglingTargets: true,
  });

  it("filters by minConnections, maxConnections, direction, connectionTypes, and connectedTo", () => {
    // Orphans (maxConnections: 0)
    expect(
      matchesConnectionPredicate("hermit", index, { maxConnections: 0 }),
    ).toBe(true);
    expect(
      matchesConnectionPredicate("alice", index, { maxConnections: 0 }),
    ).toBe(false);

    // Directional degree: guild has 2 inbound, 0 outbound
    expect(
      matchesConnectionPredicate("guild", index, {
        minConnections: 2,
        connectionDirection: "incoming",
      }),
    ).toBe(true);
    expect(
      matchesConnectionPredicate("guild", index, {
        minConnections: 1,
        connectionDirection: "outgoing",
      }),
    ).toBe(false);

    // Type + target composition
    expect(
      matchesConnectionPredicate("alice", index, {
        connectedTo: "guild",
        connectionTypes: ["part_of"],
        connectionDirection: "outgoing",
      }),
    ).toBe(true);
    expect(
      matchesConnectionPredicate("bob", index, {
        connectedTo: "guild",
        connectionTypes: ["part_of"],
        connectionDirection: "outgoing",
      }),
    ).toBe(false);
    expect(
      matchesConnectionPredicate("guild", index, {
        connectedTo: "bob",
        connectionTypes: ["enemy"],
        connectionDirection: "incoming",
      }),
    ).toBe(true);
  });

  it("returns false for unknown entity IDs, NaN bounds, or impossible bounds (min > max)", () => {
    expect(
      matchesConnectionPredicate("nonexistent", index, { maxConnections: 0 }),
    ).toBe(false);
    expect(
      matchesConnectionPredicate("alice", index, {
        minConnections: 5,
        maxConnections: 1,
      }),
    ).toBe(false);
    expect(
      matchesConnectionPredicate("alice", index, {
        minConnections: Number.NaN,
      }),
    ).toBe(false);
    expect(
      matchesConnectionPredicate("alice", index, {
        maxConnections: Number.NaN,
      }),
    ).toBe(false);
  });
});
