import { describe, expect, it } from "vitest";
import {
  deriveThreadTitle,
  isLowSignalThreadTitle,
  refineThreadTitle,
} from "../src/emergent-thread-titles";
import type { ProvisionalFact } from "../src/types";
import { thread, turn } from "./emergent-thread-fixtures";
import { scenario, session } from "./reducer-fixtures";

const clue: ProvisionalFact = {
  id: "fact-seal",
  kind: "clue",
  name: "Water seal",
  summary: "Broken last night.",
  visibility: "player-visible",
};

describe("emergent thread titles", () => {
  it.each([
    "",
    "Improvised investigation",
    "Inspect the gate",
    "You see water",
    "Standing near the gate",
    "The rain falls",
    "Water…",
    "Water...",
    "Water for",
  ])("recognises a low-signal title: %s", (title) =>
    expect(isLowSignalThreadTitle(title)).toBe(true),
  );

  it("derives a visible clue title and strips imperative prefixes only as a fallback", () => {
    expect(deriveThreadTitle(session(), turn(), [clue], [])).toBe(
      "Water seal: Broken last night.",
    );
    expect(deriveThreadTitle(session(), turn(), [], [])).toBe("water compact.");
    expect(
      deriveThreadTitle(session(), turn({ playerAction: "  " }), [], []),
    ).toBe("Improvised investigation");
  });

  it("uses objectives, clean situations and recurring facts without exposing hidden clues", () => {
    const s = session();
    s.visibleState.objectives = [
      { id: "obj", text: "Water access", source: "provisional" },
    ];
    const hidden = { ...clue, visibility: "gm-only" as const };
    expect(deriveThreadTitle(s, turn(), [hidden], ["water"])).toBe(
      "Water access",
    );
    s.visibleState.objectives = [];
    s.visibleState.situation = {
      id: "situation",
      text: "Water crisis",
      source: "provisional",
    };
    expect(deriveThreadTitle(s, turn(), [], ["water"])).toBe("Water crisis");
    s.visibleState.situation.text = "You see water";
    s.visibleState.knownFacts = [
      { id: "known", text: "Water compact broken", source: "provisional" },
    ];
    expect(deriveThreadTitle(s, turn(), [], ["water", "compact"])).toBe(
      "Water compact broken",
    );
    expect(deriveThreadTitle(s, turn(), [hidden], ["water"])).toBe(
      "water compact.",
    );
  });

  it("refines low-signal titles using goals before heard scenario leads and linked facts", () => {
    const s = session();
    s.scenarioCollection = {
      version: 1,
      focusedScenarioId: null,
      items: [{ ...scenario(), knowledge: "heard" }],
    };
    s.provisionalFacts = [clue];
    const low = thread({
      title: "Inspect the gate",
      linkedScenarioId: "scenario-1",
      linkedFactIds: [clue.id],
    });
    expect(
      refineThreadTitle(
        { ...low, goal: "Restore water access" },
        s,
        turn(),
        [],
      ),
    ).toBe("Restore water access");
    expect(refineThreadTitle(low, s, turn(), [])).toBe("The old mill");
    s.scenarioCollection.items[0]!.knowledge = "unheard";
    expect(refineThreadTitle(low, s, turn(), [])).toBe(
      "Water seal: Broken last night.",
    );
  });

  it("preserves edited and meaningful titles and rejects low-signal refinements", () => {
    const s = session();
    s.provisionalFacts = [clue];
    expect(
      refineThreadTitle(
        thread({ userEditedTitle: true, title: "Inspect my case" }),
        s,
        turn(),
        ["water"],
      ),
    ).toBe("Inspect my case");
    expect(refineThreadTitle(thread(), s, turn(), ["water"])).toBe(
      "Water compact",
    );
    const low = thread({ title: "Inspect the gate", goal: "Ask the clerk" });
    expect(refineThreadTitle(low, s, turn(), [])).toBe(low.title);
    expect(isLowSignalThreadTitle("Water compact")).toBe(false);
  });

  it("clips long titles at a word boundary and keeps long unbroken words bounded", () => {
    const long = { ...clue, summary: "water ".repeat(40) };
    const title = deriveThreadTitle(session(), turn(), [long], []);
    expect(title.length).toBeLessThanOrEqual(120);
    expect(title.endsWith("water…")).toBe(true);
    expect(
      deriveThreadTitle(
        session(),
        turn({ playerAction: "x".repeat(150) }),
        [],
        [],
      ),
    ).toBe(`${"x".repeat(119)}…`);
  });
});
