import { describe, expect, it } from "vitest";
import {
  DIMENSION_STATUSES,
  EVALUATION_DIMENSION_IDS,
  MAGIC_EVALUATION_DIMENSIONS,
  WORKED_EXAMPLE,
  WORKSHEET_STORAGE_KEY,
  buildWorksheetMarkdown,
  clearWorksheetDraft,
  createBlankWorksheetDraft,
  hasWorksheetContent,
  loadWorksheetDraft,
  parseWorksheetDraft,
  saveWorksheetDraft,
  summarizeAssessmentStatuses,
  type WorksheetStorage,
} from "./magic-system-evaluation-worksheet";

const AMERICANISMS =
  /\b(?:organiz|recogniz|realiz|specializ|characteriz|apologiz|analyz|color|honor|behavior|rumor|favorite|neighbor|center|theater|catalog(?!ue)|gray|traveled|traveling|canceled|defense|offense|armor)\w*\b/i;

function createMemoryStorage(initial: Record<string, string> = {}): {
  storage: WorksheetStorage;
  data: Map<string, string>;
} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    storage: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        data.set(key, value);
      },
      removeItem: (key) => {
        data.delete(key);
      },
    },
  };
}

describe("MAGIC_EVALUATION_DIMENSIONS", () => {
  it("defines all ten dimensions in the canonical evaluation order", () => {
    expect(MAGIC_EVALUATION_DIMENSIONS).toHaveLength(10);
    expect(MAGIC_EVALUATION_DIMENSIONS.map((d) => d.title)).toEqual([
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
    expect(MAGIC_EVALUATION_DIMENSIONS.map((d) => d.number)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
    expect(MAGIC_EVALUATION_DIMENSIONS.map((d) => d.id)).toEqual([
      ...EVALUATION_DIMENSION_IDS,
    ]);
  });

  it("provides prompts, N/A guidance, and revision cues for every dimension using British English", () => {
    for (const dimension of MAGIC_EVALUATION_DIMENSIONS) {
      expect(dimension.coreQuestion.length).toBeGreaterThan(20);
      expect(dimension.evidencePrompt.length).toBeGreaterThan(20);
      expect(dimension.openQuestionsPrompt.length).toBeGreaterThan(20);
      expect(dimension.naGuidance.length).toBeGreaterThan(20);
      expect(dimension.revisionPrompt.length).toBeGreaterThan(20);
      expect(JSON.stringify(dimension)).not.toMatch(AMERICANISMS);
    }
  });
});

describe("WORKED_EXAMPLE", () => {
  it("provides an original British-English completed worksheet that is not Ash-Weaving or Harbour Cords", () => {
    const serialized = JSON.stringify(WORKED_EXAMPLE);
    expect(WORKED_EXAMPLE.title).toBe("Salt-Wick Oaths");
    expect(serialized).not.toMatch(/ash-weaving|harbour cords|harbor cords/i);
    expect(serialized).not.toMatch(AMERICANISMS);
  });

  it("populates all ten dimensions with concrete evidence, open questions, revision actions, and deliberate N/A usage", () => {
    const { draft } = WORKED_EXAMPLE;
    expect(draft.goals.intentMode).toBe("hybrid");
    expect(draft.goals.systemName).toBe("Salt-Wick Oaths");

    for (const id of EVALUATION_DIMENSION_IDS) {
      const entry = draft.dimensions[id];
      expect(DIMENSION_STATUSES).toContain(entry.status);
      expect(entry.evidence.trim().length).toBeGreaterThan(15);
      expect(entry.openQuestions.trim().length).toBeGreaterThan(0);
      expect(entry.revisionActions.trim().length).toBeGreaterThan(15);
    }

    const tally = summarizeAssessmentStatuses(draft);
    expect(tally.na).toBeGreaterThanOrEqual(1);
    expect(tally.fit).toBeGreaterThanOrEqual(1);
    expect(tally.needsRevision).toBeGreaterThanOrEqual(1);
    expect(tally.untested).toBeGreaterThanOrEqual(1);
    expect(tally.unassessed).toBe(0);
    expect(draft.dimensions.progression.status).toBe("na");
  });
});

describe("createBlankWorksheetDraft and status tally", () => {
  it("creates an unassessed blank draft with no universal pass score", () => {
    const blank = createBlankWorksheetDraft();
    expect(hasWorksheetContent(blank)).toBe(false);
    expect(summarizeAssessmentStatuses(blank)).toEqual({
      fit: 0,
      needsRevision: 0,
      untested: 0,
      na: 0,
      unassessed: 10,
    });
  });

  it("counts every status bucket accurately", () => {
    const draft = createBlankWorksheetDraft();
    draft.dimensions.identity.status = "fit";
    draft.dimensions.consistency.status = "needs-revision";
    draft.dimensions.cost.status = "na";
    draft.dimensions.clarity.status = "untested";

    expect(hasWorksheetContent(draft)).toBe(true);
    expect(summarizeAssessmentStatuses(draft)).toEqual({
      fit: 1,
      needsRevision: 1,
      untested: 1,
      na: 1,
      unassessed: 6,
    });
  });
});

describe("buildWorksheetMarkdown", () => {
  it("renders a clean blank template with unchecked boxes and no-score reminder", () => {
    const markdown = buildWorksheetMarkdown(createBlankWorksheetDraft());

    expect(markdown).toContain("# Magic System Evaluation Worksheet");
    expect(markdown).toContain("no universal pass score");
    expect(markdown).toContain(
      "- **Design intent:** [ ] Hard  [ ] Soft  [ ] Hybrid",
    );
    expect(markdown).toContain(
      "- **Status (fit against goals):** [ ] Fit  [ ] Needs revision  [ ] Untested  [ ] N/A",
    );
    for (const dimension of MAGIC_EVALUATION_DIMENSIONS) {
      expect(markdown).toContain(`### ${dimension.number}. ${dimension.title}`);
    }
    expect(markdown).toContain("## Revision Priorities");
  });

  it("omits prompt cues when includePrompts is false", () => {
    const markdown = buildWorksheetMarkdown(createBlankWorksheetDraft(), {
      includePrompts: false,
    });
    expect(markdown).not.toContain("_Working name of your magic system_");
    expect(markdown).toContain("- **Evidence:**");
  });

  it("reflects user goals, selected statuses, and multi-line revision priorities", () => {
    const draft = createBlankWorksheetDraft();
    draft.goals.systemName = "Lantern\n  Ink";
    draft.goals.intentMode = "soft";
    draft.dimensions.cost.status = "na";
    draft.dimensions.cost.evidence =
      "Soft dream-omen magic; explicit mana accounting breaks the tone.";
    draft.priorities.highestLeverageFixes =
      "1) Cut the tavern duel\r\n2) Clarify dawn fading";

    const markdown = buildWorksheetMarkdown(draft);

    expect(markdown).toContain(
      "# Magic System Evaluation Worksheet: Lantern Ink",
    );
    expect(markdown).toContain(
      "- **Design intent:** [ ] Hard  [x] Soft  [ ] Hybrid",
    );
    expect(markdown).toContain(
      "- **Status (fit against goals):** [ ] Fit  [ ] Needs revision  [ ] Untested  [x] N/A",
    );
    expect(markdown).toContain(
      "- **Evidence:** Soft dream-omen magic; explicit mana accounting breaks the tone.",
    );
    expect(markdown).toContain(
      "- **Highest-leverage fixes:**\n  1) Cut the tavern duel\n  2) Clarify dawn fading",
    );
  });

  it("formats the completed worked example cleanly", () => {
    const markdown = buildWorksheetMarkdown(WORKED_EXAMPLE.draft, {
      includePrompts: false,
    });
    expect(markdown).toContain(
      "# Magic System Evaluation Worksheet: Salt-Wick Oaths",
    );
    expect(markdown).toContain(
      "- **Design intent:** [ ] Hard  [ ] Soft  [x] Hybrid",
    );
    expect(markdown).toContain(
      "### 7. Progression\n\n*How does capability change over time: deeper mastery, narrower specialisation, or mounting wear?*\n\n- **Status (fit against goals):** [ ] Fit  [ ] Needs revision  [ ] Untested  [x] N/A",
    );
  });
});

describe("local draft persistence and bad-input validation", () => {
  it("falls back to a blank draft for malformed inputs", () => {
    const blank = createBlankWorksheetDraft();
    for (const badInput of [
      null,
      undefined,
      [],
      "not an object",
      42,
      {},
      {
        goals: {
          systemName: 123,
          intentMode: "ultra-hard",
        },
        dimensions: {
          identity: { status: "perfect", evidence: ["bad"] },
          unknown: { status: "fit" },
        },
        priorities: "invalid",
      },
    ]) {
      expect(parseWorksheetDraft(badInput)).toEqual(blank);
    }
  });

  it("round-trips valid drafts through storage and removes storage when cleared or blank", () => {
    const { storage, data } = createMemoryStorage();
    const draft = createBlankWorksheetDraft();
    draft.goals.systemName = "Clockwork Liturgy";
    draft.goals.intentMode = "hard";
    draft.dimensions.exploits.status = "needs-revision";
    draft.dimensions.exploits.evidence =
      "Repeated chime loops stack indefinitely.";

    expect(saveWorksheetDraft(draft, storage)).toBe(true);
    expect(data.has(WORKSHEET_STORAGE_KEY)).toBe(true);

    const loaded = loadWorksheetDraft(storage);
    expect(loaded).toEqual(draft);

    expect(saveWorksheetDraft(createBlankWorksheetDraft(), storage)).toBe(true);
    expect(data.has(WORKSHEET_STORAGE_KEY)).toBe(false);

    saveWorksheetDraft(draft, storage);
    expect(clearWorksheetDraft(storage)).toBe(true);
    expect(data.has(WORKSHEET_STORAGE_KEY)).toBe(false);
  });

  it("handles corrupt JSON and throwing storage safely", () => {
    const { storage: corruptStorage } = createMemoryStorage({
      [WORKSHEET_STORAGE_KEY]: "{not valid json",
    });
    expect(loadWorksheetDraft(corruptStorage)).toEqual(
      createBlankWorksheetDraft(),
    );

    const throwingStorage: WorksheetStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    const draft = createBlankWorksheetDraft();
    draft.goals.systemName = "Test";
    expect(loadWorksheetDraft(throwingStorage)).toEqual(
      createBlankWorksheetDraft(),
    );
    expect(saveWorksheetDraft(draft, throwingStorage)).toBe(false);
    expect(clearWorksheetDraft(throwingStorage)).toBe(false);
  });
});
