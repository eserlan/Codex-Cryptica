import { describe, expect, it } from "vitest";
import {
  MAGIC_DIMENSIONS,
  MAGIC_DIMENSION_IDS,
  MAGIC_LIMITS,
  createEmptyMagicEvaluation,
  hasMagicEvaluationContent,
  movePriorityItem,
  normalizePinnedPriorities,
  normalizePriorityOrder,
  parseMagicEvaluationDraft,
} from "./model";

describe("magic-evaluator model", () => {
  it("defines the canonical 10 dimensions in order", () => {
    expect(MAGIC_DIMENSIONS.map((d) => d.title)).toEqual([
      "Identity",
      "Consistency",
      "Limits",
      "Cost",
      "Exploits",
      "Access",
      "Progression",
      "World consequences",
      "Narrative purpose",
      "Clarity",
    ]);
    expect(MAGIC_DIMENSIONS.map((d) => d.id)).toEqual([...MAGIC_DIMENSION_IDS]);
  });

  it("validates a sound draft and normalises partial priorityOrder/pinnedPriorities", () => {
    const empty = createEmptyMagicEvaluation();
    const parsed = parseMagicEvaluationDraft({
      ...empty,
      profile: {
        ...empty.profile,
        name: "Bell-Foundry Tuning",
        intent: "hard",
      },
      priorityOrder: ["exploits", "limits", "exploits", "unknown-id"],
      pinnedPriorities: ["clarity", "clarity", "bogus"],
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.profile.name).toBe("Bell-Foundry Tuning");
    expect(parsed?.priorityOrder.slice(0, 2)).toEqual(["exploits", "limits"]);
    expect(parsed?.priorityOrder).toHaveLength(10);
    expect(new Set(parsed?.priorityOrder).size).toBe(10);
    expect(parsed?.pinnedPriorities).toEqual(["clarity"]);
  });

  it("rejects null, arrays, wrong version, bad statuses, and oversized strings", () => {
    const empty = createEmptyMagicEvaluation();
    const cases: unknown[] = [
      null,
      undefined,
      [],
      "invalid",
      {},
      { ...empty, version: 2 },
      {
        ...empty,
        profile: { ...empty.profile, intent: "cosmic" },
      },
      {
        ...empty,
        profile: {
          ...empty.profile,
          name: "x".repeat(MAGIC_LIMITS.name + 1),
        },
      },
      {
        ...empty,
        dimensions: {
          ...empty.dimensions,
          identity: { status: "passed-100%" },
        },
      },
    ];

    for (const bad of cases) {
      expect(parseMagicEvaluationDraft(bad)).toBeNull();
    }
  });

  it("ignores prototype-polluting keys in dimensions without crashing", () => {
    const empty = createEmptyMagicEvaluation();
    const withProto = JSON.parse(
      JSON.stringify({
        ...empty,
        dimensions: {
          ...empty.dimensions,
          __proto__: { status: "fit" },
          constructor: { status: "fit" },
        },
      }),
    ) as unknown;

    const parsed = parseMagicEvaluationDraft(withProto);
    expect(parsed).not.toBeNull();
    expect(Object.keys(parsed?.dimensions ?? {})).toEqual([
      ...MAGIC_DIMENSION_IDS,
    ]);
  });

  it("moves priority items up and down within the visible subset", () => {
    const order = [...MAGIC_DIMENSION_IDS];
    // Visible queue skips "consistency"
    const visible = ["identity", "limits", "exploits"] as const;

    const movedUp = movePriorityItem(order, "limits", "up", visible);
    expect(movedUp.filter((id) => visible.includes(id as never))).toEqual([
      "limits",
      "identity",
      "exploits",
    ]);

    const movedDown = movePriorityItem(movedUp, "limits", "down", visible);
    expect(movedDown.filter((id) => visible.includes(id as never))).toEqual([
      "identity",
      "limits",
      "exploits",
    ]);

    // Boundary no-ops
    expect(movePriorityItem(order, "identity", "up", visible)).toEqual(order);
    expect(movePriorityItem(order, "exploits", "down", visible)).toEqual(order);
    expect(movePriorityItem(order, "access", "up", visible)).toEqual(order);
  });

  it("normalises priority helpers safely", () => {
    expect(normalizePriorityOrder(undefined)).toEqual([...MAGIC_DIMENSION_IDS]);
    expect(normalizePinnedPriorities(["limits", "limits", "nope"])).toEqual([
      "limits",
    ]);
  });

  it("tracks whether the user has entered any content", () => {
    const draft = createEmptyMagicEvaluation();
    expect(hasMagicEvaluationContent(draft)).toBe(false);

    draft.dimensions.cost.status = "na";
    expect(hasMagicEvaluationContent(draft)).toBe(true);

    const textOnly = createEmptyMagicEvaluation();
    textOnly.profile.name = "  Ashless Ink  ";
    expect(hasMagicEvaluationContent(textOnly)).toBe(true);
  });
});
