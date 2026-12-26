import { describe, expect, it } from "vitest";
import {
  applyRollRequest,
  buildAdventurePrompt,
  recordPendingRollOutcome,
  resolveRecordedRoll,
} from "../src";
import {
  enrichOutcomeWithMatchedBand,
  formatOutcomeBandRange,
  matchOutcomeBand,
} from "../src/roll-outcome-bands";
import type { OutcomeBand, RollRequiredProposal } from "../src/types";
import {
  emptyHiddenPatch,
  emptyVisiblePatch,
  meta,
  proposal,
  session,
} from "./reducer-fixtures";

const STANDARD_BANDS: OutcomeBand[] = [
  { id: "fail", label: "Failure", maximum: 6 },
  { id: "partial", label: "Partial success", minimum: 7, maximum: 9 },
  { id: "full", label: "Full success", minimum: 10 },
];

describe("roll outcome bands", () => {
  it("formats inclusive, open-ended, and unbounded ranges cleanly", () => {
    expect(formatOutcomeBandRange({ minimum: 1, maximum: 9 })).toBe("1–9");
    expect(formatOutcomeBandRange({ minimum: 10 })).toBe("10+");
    expect(formatOutcomeBandRange({ maximum: 6 })).toBe("≤6");
    expect(formatOutcomeBandRange({})).toBe("Any");
  });

  it("matches numeric totals inclusively across bounded, open-ended, and fallback bands", () => {
    expect(
      matchOutcomeBand(STANDARD_BANDS, { kind: "numeric", value: 6 }),
    ).toEqual({
      id: "fail",
      label: "Failure",
      range: "≤6",
    });
    expect(
      matchOutcomeBand(STANDARD_BANDS, { kind: "numeric", value: 7 }),
    ).toEqual({
      id: "partial",
      label: "Partial success",
      range: "7–9",
    });
    expect(
      matchOutcomeBand(STANDARD_BANDS, { kind: "numeric", value: 9 }),
    ).toEqual({
      id: "partial",
      label: "Partial success",
      range: "7–9",
    });
    expect(
      matchOutcomeBand(STANDARD_BANDS, { kind: "numeric", value: 10 }),
    ).toEqual({
      id: "full",
      label: "Full success",
      range: "10+",
    });

    const cappedBands: OutcomeBand[] = [
      { id: "low", label: "Miss", minimum: 1, maximum: 3 },
      { id: "high", label: "Hit", minimum: 4, maximum: 6 },
    ];
    expect(
      matchOutcomeBand(cappedBands, { kind: "numeric", value: 8 }),
    ).toBeUndefined();
    expect(
      matchOutcomeBand(STANDARD_BANDS, { kind: "narrative", value: "Success" }),
    ).toBeUndefined();
    expect(
      matchOutcomeBand(STANDARD_BANDS, { kind: "numeric", value: Number.NaN }),
    ).toBeUndefined();

    const withUnboundedFallback: OutcomeBand[] = [
      { id: "any", label: "Catch-all" },
      { id: "hit", label: "Hit", minimum: 10 },
    ];
    expect(
      matchOutcomeBand(withUnboundedFallback, { kind: "numeric", value: 12 }),
    ).toEqual({ id: "hit", label: "Hit", range: "10+" });
    expect(
      matchOutcomeBand(withUnboundedFallback, { kind: "numeric", value: 5 }),
    ).toEqual({ id: "any", label: "Catch-all", range: "Any" });
  });

  it("enriches existing numeric outcome labels idempotently without changing value or parts", () => {
    const parts = [
      { type: "dice" as const, value: 8, sides: 6, rolls: [3, 5] },
    ];
    const first = enrichOutcomeWithMatchedBand(STANDARD_BANDS, {
      kind: "numeric",
      value: 8,
      label: "2d6 = 8",
      parts,
    });
    expect(first.matchedBand).toEqual({
      id: "partial",
      label: "Partial success",
      range: "7–9",
    });
    expect(first.outcome).toEqual({
      kind: "numeric",
      value: 8,
      label: "2d6 = 8 — Partial success",
      parts,
    });

    const second = enrichOutcomeWithMatchedBand(STANDARD_BANDS, first.outcome);
    expect(second.outcome.label).toBe("2d6 = 8 — Partial success");

    const exact = enrichOutcomeWithMatchedBand(STANDARD_BANDS, {
      kind: "numeric",
      value: 11,
      label: "Full success",
    });
    expect(exact.outcome.label).toBe("Full success");

    const unlabeled = enrichOutcomeWithMatchedBand(STANDARD_BANDS, {
      kind: "numeric",
      value: 8,
      parts,
    });
    expect(unlabeled.matchedBand?.id).toBe("partial");
    expect(unlabeled.outcome.label).toBeUndefined();
  });

  it("records matched band labels in recordPendingRollOutcome and injects matchedBand into roll-resolution prompts", () => {
    const rollReq: RollRequiredProposal = {
      kind: "roll-required",
      uncertainty: "Can Mara cross the slick roof?",
      stakes: "A loud fall alerts the guards.",
      dice: {
        expression: "2d6",
        outcomeBands: STANDARD_BANDS,
      },
      sourceRecordIds: [],
    };
    const pending = applyRollRequest(session(), rollReq, meta);
    if (!pending.ok) throw new Error("Expected pending roll");

    const recorded = recordPendingRollOutcome(
      pending.value,
      meta.inputId,
      {
        kind: "numeric",
        value: 5,
        label: "2d6 = 5",
        parts: [{ type: "dice", value: 5, sides: 6, rolls: [2, 3] }],
      },
      meta,
    );
    if (!recorded.ok) throw new Error("Expected recorded outcome");
    expect(recorded.value.pendingRoll?.suppliedOutcome?.label).toBe(
      "2d6 = 5 — Failure",
    );

    const prompt = buildAdventurePrompt({
      session: recorded.value,
      phase: "roll-resolution",
      playerAction: "Cross the roof",
      rollResolution: recorded.value.pendingRoll?.suppliedOutcome,
      anchors: [],
      relevant: [],
    });
    const parsed = JSON.parse(prompt.serialized);
    expect(parsed.input.matchedBand).toEqual({
      id: "fail",
      label: "Failure",
      range: "≤6",
    });
    expect(prompt.behavior).toContain("matched outcome band is authoritative");
  });

  it("preserves packageSceneMoved, placeMoved, and locationChanged in resolveRecordedRoll", () => {
    const base = session();
    base.sourcePackage = {
      packageId: "pkg-1",
      version: "1.0.0",
      formatVersion: "adventure-json/v1",
      hash: "a".repeat(64),
    };
    base.packageProgress = { sceneId: "scene-1" };
    base.places = [{ id: "place-1", name: "Old Quay" }];
    base.currentPlaceId = "place-1";
    base.visibleState.location = {
      id: "loc-fact-1",
      text: "Old Quay",
      source: "provisional",
    };

    const rollReq: RollRequiredProposal = {
      kind: "roll-required",
      uncertainty: "Can Mara slip through the sluice gate?",
      stakes: "The watch may spot her.",
      dice: { expression: "2d6", outcomeBands: STANDARD_BANDS },
      sourceRecordIds: [],
    };
    const pending = applyRollRequest(base, rollReq, meta);
    if (!pending.ok) throw new Error("Expected pending roll");
    const recorded = recordPendingRollOutcome(
      pending.value,
      meta.inputId,
      { kind: "numeric", value: 11, label: "2d6 = 11" },
      meta,
    );
    if (!recorded.ok) throw new Error("Expected recorded roll");

    const moveProposal = {
      ...proposal(),
      narration: "You slip through the gate into the mill cellar.",
      moveTo: { name: "Mill Cellar", relation: "below Old Quay" },
      visiblePatch: {
        ...emptyVisiblePatch(),
        packageSceneId: "scene-2",
        location: { text: "Mill Cellar", source: "provisional" as const },
      },
      hiddenPatch: emptyHiddenPatch(),
    };
    const resolved = resolveRecordedRoll(recorded.value, moveProposal, {
      ...meta,
      turnId: "turn-2",
      packageSceneIds: ["scene-1", "scene-2"],
      generation: {
        transport: "stateless",
        threadMode: "new",
      },
    });
    if (!resolved.ok) throw new Error("Expected resolved turn");
    expect(resolved.value.packageProgress?.sceneId).toBe("scene-2");
    expect(resolved.value.currentPlaceId).not.toBe("place-1");
    expect(resolved.value.turns.at(-1)?.generation?.actionResolution).toEqual({
      outcome: "resolved",
      validation: "accepted",
      evidenceCategory: "roll-resolved",
      resolvedRoll: true,
    });
  });
});
