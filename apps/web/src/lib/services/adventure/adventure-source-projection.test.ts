import { describe, expect, it } from "vitest";
import { DEFAULT_CALENDAR } from "chronology-engine";
import {
  createPeriodPolicy,
  hydrateEntity,
  isEligibleForPurpose,
  sourceExcerpt,
  toTurnExcerpt,
} from "./adventure-source-projection";
import {
  contextEntity,
  contextRecord,
  contextResolver,
  contextSession,
  contextWorldEntry,
} from "./adventure-context-fixtures";

describe("source projection", () => {
  it("restores explicitly cleared metadata while retaining indexed connections", () => {
    const entity = contextEntity("bridge", {
      visibility: "hidden",
      start_date: { year: 600 },
      connections: [{ target: "ferry", type: "near", strength: 1 }],
    });
    const hydrated = hydrateEntity(
      entity,
      contextRecord("bridge", { visibility: undefined, lore: "restored lore" }),
    );
    expect(hydrated).toMatchObject({
      content: "bridge body",
      lore: "restored lore",
      start_date: { year: 600 },
      connections: entity.connections,
    });
    expect(hydrated.visibility).toBeUndefined();
    expect(entity.visibility).toBe("hidden");
  });

  it("uses restored dates for both indexed records and records absent from the index", async () => {
    const session = contextSession({
      worldEntry: contextWorldEntry({ at: { year: 618 } }),
    });
    const policy = await createPeriodPolicy(
      contextResolver({
        getWorldSnapshot: async () => ({
          calendar: DEFAULT_CALENDAR,
          entities: [contextEntity("king", { start_date: { year: 600 } })],
        }),
      }),
      session,
    );
    expect(
      policy?.classify(contextRecord("king", { start_date: { year: 620 } })),
    ).toBe("future");
    expect(
      policy?.classify(contextRecord("ferry", { start_date: { year: 600 } })),
    ).toBe("established");
    expect(policy?.classify(contextRecord("unknown"))).toBe("uncertain");
  });

  it("needs no world adapter when undated, but rejects a dated session without one", async () => {
    const resolver = contextResolver();
    await expect(
      createPeriodPolicy(resolver, contextSession()),
    ).resolves.toBeNull();
    await expect(
      createPeriodPolicy(
        resolver,
        contextSession({
          worldEntry: contextWorldEntry({ at: { year: 618 } }),
        }),
      ),
    ).rejects.toThrow("temporal-world-not-configured");
  });

  it("preserves undated lore and bounds dated content and lore separately", () => {
    const record = contextRecord("bridge", {
      text: "x".repeat(80),
      lore: "y".repeat(90),
    });
    expect(sourceExcerpt(record, null, 20)).toEqual({
      content: "x".repeat(20),
      lore: record.lore,
    });
    const dated = sourceExcerpt(record, { classify: () => "future" }, 50);
    expect(dated.content).toContain("Period applicability: future");
    expect(dated.content.length).toBeLessThanOrEqual(50);
    expect(dated.lore).toHaveLength(50);
    expect(
      sourceExcerpt(contextRecord("empty", { lore: "" }), null, 20),
    ).toEqual({ content: "empty body" });
  });

  it("keeps hidden identities and prose in bounded GM lore", () => {
    const record = contextRecord("spy", {
      visibility: "hidden",
      lore: "secret plans",
    });
    const excerpt = sourceExcerpt(record, { classify: () => "uncertain" }, 300);
    expect(excerpt.content).toContain(
      "existence and identity are not player knowledge",
    );
    expect(excerpt.content).toContain("Period applicability: uncertain");
    expect(excerpt.content).not.toContain("spy");
    expect(excerpt.lore).toContain("spy body");
    expect(excerpt.lore).toContain("secret plans");
    expect(sourceExcerpt(record, null, 12).lore).toHaveLength(12);
  });

  it.each([
    "established",
    "historical",
    "future",
    "uncertain",
    "contradictory",
  ] as const)(
    "filters %s records for player questions while preserving play retrieval",
    (applicability) => {
      const record = contextRecord("bridge");
      const policy = { classify: () => applicability };
      expect(isEligibleForPurpose(record, policy, false)).toBe(
        ["established", "historical"].includes(applicability),
      );
      expect(isEligibleForPurpose(record, policy, true)).toBe(true);
    },
  );

  it("filters hidden records even without a date and creates the same turn-source envelope", () => {
    const record = contextRecord("bridge", { text: "x".repeat(4_100) });
    expect(
      isEligibleForPurpose({ ...record, visibility: "hidden" }, null, false),
    ).toBe(false);
    expect(isEligibleForPurpose(record, null, false)).toBe(true);
    expect(toTurnExcerpt(record, null)).toEqual({
      recordId: "bridge",
      displayName: "bridge",
      content: "x".repeat(4_000),
      lore: undefined,
      role: "turn-source",
    });
  });

  it("treats entities with a hidden label as GM-only", () => {
    const record = contextRecord("blackglass", {
      text: "Secret AI.",
      labels: [" Hidden "],
    });
    expect(isEligibleForPurpose(record, null, false)).toBe(false);
    expect(isEligibleForPurpose(record, null, true)).toBe(true);
    expect(sourceExcerpt(record, null, 500)).toEqual({
      content:
        "[GM-only source: existence and identity are not player knowledge]",
      lore: "blackglass\nSecret AI.",
    });
  });
});
