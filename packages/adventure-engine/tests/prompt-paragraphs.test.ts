import { describe, expect, it } from "vitest";
import {
  buildAdventurePrompt,
  NARRATIVE_PARAGRAPH_INSTRUCTION,
  parseTurnProposal,
} from "../src";
import {
  emptyHiddenPatch,
  emptyVisiblePatch,
  session,
} from "./reducer-fixtures";

const MARKET_SQUARE_DIALOGUE = [
  '"Bring the petition to the west gate before dusk," the guard says, tapping the wax seal.',
  "He glances across the square at Ildra, who watches from beside the salt carts.",
  '"The sergeant signs the outer tally first. Without that mark, the ledger room stays shut."',
  '"And if the clerk is already inside?" the clerk calls back from the courthouse steps, ink-stained fingers hovering over a ribboned folio.',
].join("\n\n");

describe("narrative paragraph prompt instruction", () => {
  it.each(["opening", "action", "roll-resolution"] as const)(
    "includes NARRATIVE_PARAGRAPH_INSTRUCTION without conflicting paragraph counts on %s turns",
    (phase) => {
      const prompt = buildAdventurePrompt({
        session: session(),
        phase,
        playerAction:
          phase === "action" ? "Ask the guard about the petition" : undefined,
        rollResolution:
          phase === "roll-resolution"
            ? {
                rollId: "roll-1",
                outcome: { total: 14, label: "Partial success" },
              }
            : undefined,
        anchors: [],
        relevant: [],
      });

      expect(prompt.behavior).toContain(NARRATIVE_PARAGRAPH_INSTRUCTION);
      expect(prompt.behavior).not.toContain("2–3 short paragraphs");
      expect(prompt.behavior).toContain(
        "Narration up to 2,000 characters; all other text fields 600 or fewer.",
      );
      expect(prompt.behavior).toContain(
        "Return only the requested structured schema.",
      );
    },
  );
});

describe("parseTurnProposal paragraph preservation", () => {
  const baseComplete = () => ({
    kind: "complete" as const,
    visiblePatch: emptyVisiblePatch(),
    hiddenPatch: emptyHiddenPatch(),
    revealSecretIds: [],
    provisionalFacts: [],
    sourceRecordIds: [],
  });

  it("preserves a short single-paragraph reply", () => {
    const narration =
      '"The north gate closes at bell-fall," the guard replies.';
    const parsed = parseTurnProposal({ ...baseComplete(), narration });
    expect(parsed.kind).toBe("complete");
    if (parsed.kind === "complete") {
      expect(parsed.narration).toBe(narration);
    }
  });

  it("preserves blank-line paragraph breaks in a descriptive scene", () => {
    const narration = [
      "Rain slicks the cobbles of the market square, turning the salt stains around the carts into pale streaks.",
      "Under the awning, a copper lantern swings slowly in the wind, throwing sharp shadows across the petition board.",
    ].join("\n\n");
    const parsed = parseTurnProposal({ ...baseComplete(), narration });
    expect(parsed.kind).toBe("complete");
    if (parsed.kind === "complete") {
      expect(parsed.narration).toBe(narration);
      expect(parsed.narration.split("\n\n")).toHaveLength(2);
    }
  });

  it("preserves speaker and action paragraph breaks in a dialogue-heavy market square scene", () => {
    const parsed = parseTurnProposal({
      ...baseComplete(),
      narration: MARKET_SQUARE_DIALOGUE,
    });
    expect(parsed.kind).toBe("complete");
    if (parsed.kind === "complete") {
      expect(parsed.narration).toBe(MARKET_SQUARE_DIALOGUE);
      expect(parsed.narration.split("\n\n")).toHaveLength(4);
    }
  });

  it("preserves paragraph breaks in roll-required setupNarration", () => {
    const setupNarration = [
      "The clerk lowers the ledger and waits for your answer.",
      "Behind you, the guard steps closer to the awning, hand resting near his whistle.",
    ].join("\n\n");
    const parsed = parseTurnProposal({
      kind: "roll-required",
      setupNarration,
      uncertainty: "Can you convince the clerk to show the tally?",
      stakes: "The guard may ask you to leave the square.",
      sourceRecordIds: [],
    });
    expect(parsed.kind).toBe("roll-required");
    if (parsed.kind === "roll-required") {
      expect(parsed.setupNarration).toBe(setupNarration);
    }
  });

  it("rejects whitespace-only narration containing blank lines", () => {
    expect(() =>
      parseTurnProposal({ ...baseComplete(), narration: "\n\n   \n\n" }),
    ).toThrow();
  });

  it("rejects narration exceeding 2,000 characters", () => {
    const overlong = `${"A".repeat(1000)}\n\n${"B".repeat(1000)}`;
    expect(() =>
      parseTurnProposal({ ...baseComplete(), narration: overlong }),
    ).toThrow();
  });
});
