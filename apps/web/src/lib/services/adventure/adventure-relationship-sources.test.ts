import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CALENDAR } from "chronology-engine";
import { resolveRelationshipExcerpts } from "./adventure-relationship-sources";
import { collectSessionEntityRoots } from "./adventure-relationship-retrieval";
import {
  contextEntity,
  contextRecord,
  contextResolver,
  contextSession,
  contextWorldEntry,
} from "./adventure-context-fixtures";

describe("relationship source hydration", () => {
  const session = contextSession({
    playerCharacter: { kind: "canonical", recordId: "pc", name: "Mara" },
    worldEntry: contextWorldEntry({
      location: { kind: "canonical", recordId: "city", name: "City" },
    }),
  });
  const entities = [
    contextEntity("city", {
      connections: [
        { target: "capital", type: "capital", strength: 1 },
        { target: "ford", type: "near", strength: 1 },
        { target: "pc", type: "home", strength: 1 },
        { target: "searched", type: "near", strength: 1 },
      ],
    }),
    contextEntity("capital"),
    contextEntity("ford"),
    contextEntity("pc", { type: "character" }),
    contextEntity("searched"),
  ];

  it("reuses the name index for sparse no-match session text", () => {
    let aliasReads = 0;
    const largeSnapshot = Array.from({ length: 500 }, (_, index) => {
      const entity = contextEntity(`record-${index}`);
      Object.defineProperty(entity, "aliases", {
        get() {
          aliasReads += 1;
          return [`alternate-${index}`];
        },
      });
      return entity;
    });
    const sparseSession = contextSession({
      places: [],
      visibleState: {
        situation: {
          id: "situation",
          text: "No names from the world index appear here.",
          source: "provisional",
        },
        objectives: [],
        activeCharacters: [],
        knownFacts: [],
        relationships: [],
      },
    });

    expect(
      collectSessionEntityRoots(largeSnapshot, sparseSession, true),
    ).toEqual([]);
    expect(aliasReads).toBe(largeSnapshot.length);
    expect(
      collectSessionEntityRoots(largeSnapshot, sparseSession, true),
    ).toEqual([]);
    expect(aliasReads).toBe(largeSnapshot.length);
    largeSnapshot[0] = contextEntity("updated", { title: "world" });
    expect(
      collectSessionEntityRoots(largeSnapshot, sparseSession, true),
    ).toEqual(["updated"]);
  });

  it("puts query matches ahead of supplemental neighbors and excludes existing sources", async () => {
    const getById = vi.fn(async (_vault: string, id: string) =>
      contextRecord(id),
    );
    const resolver = contextResolver({
      getById,
      getWorldSnapshot: async () => ({ entities, calendar: DEFAULT_CALENDAR }),
    });
    const result = await resolveRelationshipExcerpts(
      resolver,
      session,
      "capital",
      ["searched"],
      null,
      true,
      8,
    );
    expect(result.prioritized.map(({ recordId }) => recordId)).toEqual([
      "capital",
    ]);
    expect(result.supplemental.map(({ recordId }) => recordId)).toEqual([
      "ford",
    ]);
    expect(getById.mock.calls.map(([, id]) => id)).toEqual(["capital", "ford"]);
    const bounded = await resolveRelationshipExcerpts(
      resolver,
      session,
      "capital",
      [],
      null,
      true,
      1,
    );
    expect(bounded.prioritized).toHaveLength(1);
    expect(bounded.supplemental).toEqual([]);
  });

  it("reuses bodies loaded during player-safe traversal", async () => {
    const getById = vi.fn(async (_vault: string, id: string) =>
      contextRecord(id),
    );
    const result = await resolveRelationshipExcerpts(
      contextResolver({
        getById,
        getWorldSnapshot: async () => ({
          entities: entities.slice(0, 2),
          calendar: DEFAULT_CALENDAR,
        }),
      }),
      session,
      "capital",
      [],
      null,
      false,
      6,
    );
    expect(result.prioritized.map(({ recordId }) => recordId)).toEqual([
      "capital",
    ]);
    expect(getById.mock.calls.map(([, id]) => id)).toEqual(["city", "capital"]);
  });

  it.each(["missing", "hidden", "future"] as const)(
    "does not traverse through a %s intermediary or reload its cached outcome",
    async (kind) => {
      const getById = vi.fn(async (_vault: string, id: string) =>
        id === "city"
          ? contextRecord(id)
          : kind === "missing"
            ? null
            : contextRecord(
                id,
                kind === "hidden" ? { visibility: "hidden" } : {},
              ),
      );
      const result = await resolveRelationshipExcerpts(
        contextResolver({
          getById,
          getWorldSnapshot: async () => ({
            calendar: DEFAULT_CALENDAR,
            entities: [
              contextEntity("city", {
                connections: [
                  { target: "intermediary", type: "near", strength: 1 },
                ],
              }),
              contextEntity("intermediary", {
                connections: [{ target: "envoy", type: "near", strength: 1 }],
              }),
              contextEntity("envoy"),
            ],
          }),
        }),
        session,
        "envoy",
        [],
        {
          classify: (record) =>
            record.id === "city" ? "established" : "future",
        },
        false,
        6,
      );
      expect(result).toEqual({ prioritized: [], supplemental: [] });
      expect(getById.mock.calls.map(([, id]) => id)).toEqual([
        "city",
        "intermediary",
      ]);
    },
  );

  it("returns no relationships without a snapshot or budget and propagates hydration errors", async () => {
    const getWorldSnapshot = vi.fn(async () => ({
      entities,
      calendar: DEFAULT_CALENDAR,
    }));
    await expect(
      resolveRelationshipExcerpts(
        contextResolver(),
        session,
        "capital",
        [],
        null,
        true,
        6,
      ),
    ).resolves.toEqual({ prioritized: [], supplemental: [] });
    await expect(
      resolveRelationshipExcerpts(
        contextResolver({ getWorldSnapshot }),
        session,
        "capital",
        [],
        null,
        true,
        0,
      ),
    ).resolves.toEqual({ prioritized: [], supplemental: [] });
    expect(getWorldSnapshot).not.toHaveBeenCalled();
    await expect(
      resolveRelationshipExcerpts(
        contextResolver({
          getWorldSnapshot,
          getById: async () => {
            throw new Error("read-failed");
          },
        }),
        session,
        "capital",
        [],
        null,
        true,
        6,
      ),
    ).rejects.toThrow("read-failed");
  });

  it("climbs parent ancestry and ranks typed edges ahead of noisy search hubs", async () => {
    const noiseIds = Array.from({ length: 16 }, (_, i) => `noise-${i}`);
    const hubNeighbors = Array.from({ length: 30 }, (_, i) => `hub-leaf-${i}`);
    const graphEntities = [
      contextEntity("weigh-house", { parent: "karszek" }),
      contextEntity("karszek", { parent: "pagen" }),
      contextEntity("pagen", {
        title: "Kingdom of Pagen",
        connections: [
          ...noiseIds.map((target) => ({ target, type: "near", strength: 1 })),
          { target: "royal-seat", type: "capital", strength: 1 },
        ],
      }),
      contextEntity("royal-seat", { title: "Szentvár" }),
      ...noiseIds.map((id) => contextEntity(id)),
      contextEntity("search-hub", {
        connections: hubNeighbors.map((target) => ({
          target,
          type: "near",
          strength: 1,
        })),
      }),
      ...hubNeighbors.map((id) => contextEntity(id)),
    ];
    const nestedSession = contextSession({
      visibleState: {
        ...session.visibleState,
        location: {
          id: "location-weigh-house",
          text: "Old weigh-house",
          source: "canonical",
          sourceRecordId: "weigh-house",
        },
      },
    });
    const result = await resolveRelationshipExcerpts(
      contextResolver({
        getById: async (_v, id) => contextRecord(id),
        getWorldSnapshot: async () => ({
          entities: graphEntities,
          calendar: DEFAULT_CALENDAR,
        }),
      }),
      nestedSession,
      "what is name of capital",
      ["search-hub"],
      null,
      true,
      6,
    );
    expect(result.prioritized.map((r) => r.recordId)).toContain("royal-seat");
  });

  it("seeds established session polity names when parent links are absent and skips hidden entities in OOC", async () => {
    const unlinkedEntities = [
      contextEntity("weigh-house"),
      contextEntity("pagen", {
        title: "Pagen",
        connections: [{ target: "royal-seat", type: "capital", strength: 1 }],
      }),
      contextEntity("royal-seat", { title: "Szentvár" }),
      contextEntity("secret-realm", {
        title: "Shadow Realm",
        visibility: "hidden",
        connections: [{ target: "secret-cap", type: "capital", strength: 1 }],
      }),
      contextEntity("secret-cap"),
    ];
    const unlinkedSession = contextSession({
      visibleState: {
        ...session.visibleState,
        location: {
          id: "location-weigh-house",
          text: "Old weigh-house",
          source: "canonical",
          sourceRecordId: "weigh-house",
        },
        knownFacts: [
          {
            id: "f-country",
            text: "You are in the Kingdom of Pagen and Shadow Realm.",
            source: "provisional",
          },
        ],
      },
    });
    const result = await resolveRelationshipExcerpts(
      contextResolver({
        getById: async (_v, id) =>
          id === "secret-realm"
            ? contextRecord(id, { visibility: "hidden" })
            : contextRecord(id),
        getWorldSnapshot: async () => ({
          entities: unlinkedEntities,
          calendar: DEFAULT_CALENDAR,
        }),
      }),
      unlinkedSession,
      "What is its capital?",
      [],
      null,
      false,
      6,
    );
    const ids = result.prioritized.map((r) => r.recordId);
    expect(ids).toEqual(["royal-seat", "pagen"]);
    expect(ids).not.toContain("secret-realm");
    expect(ids).not.toContain("secret-cap");
  });
});
