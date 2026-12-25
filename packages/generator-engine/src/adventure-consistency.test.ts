import { describe, expect, it } from "vitest";
import {
  type AdventureParts,
  CONSISTENCY_CHECKS,
  MAX_REVISION_LENGTH,
  adventureVocabulary,
  applyConsistencyRevisions,
  consistencyTask,
  isConsistencyReviewReply,
  readConsistencyReview,
} from "./adventure-consistency";

const PARTS: AdventureParts = {
  situation: {
    title: "The Tithe of Lantern Ford",
    summary: "A toll-house holds proof that a guild poisoned the ford.",
    throughline: "Oren Pell fouled the ford to seize the toll.",
    initialSituation:
      "The assay is split between the Weir Mill and the toll-house.",
    primaryObjective: "Recover the assay before the audit at dawn.",
  },
  cast: {
    keyLocations: [
      {
        name: "Weir Mill",
        description: "Wet stone.",
        dilemma: "Speed or stealth.",
      },
    ],
    npcs: [{ name: "Oren Pell", role: "Guildmaster", goal: "Keep the toll" }],
  },
  consequences: {
    threats: [
      {
        title: "Guild Bravos",
        text: "Thugs at dawn.",
        involves: ["Oren Pell"],
      },
    ],
    outcomes: [
      {
        title: "Guild Broken",
        text: "The guild falls.",
        involves: ["Oren Pell"],
      },
      {
        title: "Guild Triumphant",
        text: "The toll stays.",
        involves: ["Oren Pell"],
      },
    ],
  },
};

const VOCAB = adventureVocabulary(PARTS);

const failing = (...ids: string[]) =>
  Object.fromEntries(
    CONSISTENCY_CHECKS.map((id) => [
      id,
      ids.includes(id)
        ? { ok: false, problem: "broken" }
        : { ok: true, problem: "" },
    ]),
  );

const review = (
  revisions: unknown[],
  checks: Record<string, unknown> = failing("timeline", "resolution"),
) => readConsistencyReview({ checks, revisions }, PARTS, VOCAB);

describe("readConsistencyReview", () => {
  it("keeps a revision that fixes a failed check", () => {
    const r = review([
      {
        fixes: "timeline",
        target: "primaryObjective",
        text: "Recover the assay before the audit, three days from now.",
      },
      {
        fixes: "resolution",
        target: "outcomes[1]",
        text: "Oren Pell keeps the toll by bribing the audit.",
      },
      {
        fixes: "resolution",
        target: "npcs[0].goal",
        text: "Keep the toll until the audit passes",
      },
    ]);
    expect(r.flagged).toEqual(["resolution", "timeline"]);
    expect(r.revisions.map((x) => x.target)).toEqual([
      "primaryObjective",
      "outcomes[1]",
      "npcs[0].goal",
    ]);
    expect(r.dropped).toEqual([]);
  });

  it("finds nothing to do when every check passes", () => {
    const r = review([], failing());
    expect(r.flagged).toEqual([]);
    expect(r.revisions).toEqual([]);
  });

  it("drops a revision for a check that passed", () => {
    const r = review(
      [{ fixes: "agency", target: "summary", text: "A different summary." }],
      failing("timeline"),
    );
    expect(r.revisions).toEqual([]);
    expect(r.dropped[0]).toContain("does not fix a failed check");
  });

  it("drops an antagonist revision when check 1 passed", () => {
    const r = review(
      [
        {
          fixes: "antagonist",
          target: "npcs[0].goal",
          text: "Keep the toll and drive the party out.",
        },
      ],
      failing("timeline"),
    );
    expect(r.revisions).toEqual([]);
    expect(r.dropped[0]).toContain(
      'does not fix a failed check ("antagonist")',
    );
  });

  it("drops revisions to locked or missing fields", () => {
    const r = review([
      { fixes: "timeline", target: "title", text: "A New Title" },
      { fixes: "timeline", target: "npcs[0].name", text: "Someone" },
      { fixes: "timeline", target: "outcomes[5]", text: "Nowhere." },
      { fixes: "timeline", target: "threats[0].involves", text: "x" },
      { fixes: "timeline", target: "lore", text: "More history." },
    ]);
    expect(r.revisions).toEqual([]);
    expect(r.dropped).toHaveLength(5);
    expect(r.dropped.every((d) => d.includes("not a revisable field"))).toBe(
      true,
    );
  });

  it("drops a revision that invents a name", () => {
    const r = review([
      {
        fixes: "resolution",
        target: "outcomes[0]",
        text: "Saint Ivo returns and breaks the guild.",
      },
    ]);
    expect(r.revisions).toEqual([]);
    expect(r.dropped[0]).toContain("introduces new names: Saint Ivo");
  });

  it("does not accept a token from a longer established name", () => {
    const r = review([
      {
        fixes: "resolution",
        target: "outcomes[0]",
        text: "The mayor hires Ford.",
      },
    ]);
    expect(r.revisions).toEqual([]);
    expect(r.dropped[0]).toContain("introduces new names: Ford");
  });

  it("allows names the adventure already uses", () => {
    const r = review([
      {
        fixes: "resolution",
        target: "outcomes[0]",
        text: "The ferry folk take the Weir Mill from Oren Pell.",
      },
    ]);
    expect(r.revisions).toHaveLength(1);
  });

  // Counterexample table for the name heuristic (see patterns.md, Heuristic
  // Prose Checks). Re-run the whole table after any change to it.
  it.each([
    [
      "a new person mid-sentence",
      "The guild hires Saint Ivo to break it.",
      true,
    ],
    [
      "a new place in a list",
      "Thugs wait at the Weir Mill, Old Chapel and the ford.",
      true,
    ],
    ["a new name after a colon", "One witness remains: Captain Morrow.", true],
    ["a new name in quotes", 'The clerk mutters "Black Barge" and runs.', true],
    ["known names only", "Oren Pell holds the Weir Mill until dawn.", false],
    [
      "a sentence-start common word",
      "Meanwhile the guild waits. Nobody comes.",
      false,
    ],
    [
      "a known name after a sentence-start word",
      "When Oren Pell falls, the guild breaks.",
      false,
    ],
    ["a known name with 'the'", "The Weir Mill floods; the toll stays.", false],
  ])("%s: flagged=%s", (_label, revised, flagged) => {
    const r = review([
      { fixes: "resolution", target: "outcomes[0]", text: revised },
    ]);
    expect(r.revisions.length === 0).toBe(flagged);
    if (flagged) expect(r.dropped[0]).toContain("introduces new names");
  });

  it("cannot see new lore written in lower case (known limit)", () => {
    const r = review([
      {
        fixes: "resolution",
        target: "outcomes[0]",
        text: "A hidden tunnel under the ford lets the guild escape.",
      },
    ]);
    expect(r.revisions).toHaveLength(1);
  });

  it("drops empty, unchanged, repeated and overlong revisions", () => {
    const r = review([
      { fixes: "timeline", target: "summary", text: "" },
      {
        fixes: "timeline",
        target: "throughline",
        text: PARTS.situation.throughline,
      },
      {
        fixes: "timeline",
        target: "primaryObjective",
        text: "Recover it within the day.",
      },
      {
        fixes: "timeline",
        target: "primaryObjective",
        text: "Recover it by noon.",
      },
      {
        fixes: "timeline",
        target: "initialSituation",
        text: "x".repeat(MAX_REVISION_LENGTH + 1),
      },
    ]);
    expect(r.revisions.map((x) => x.text)).toEqual([
      "Recover it within the day.",
    ]);
    expect(r.dropped).toHaveLength(4);
  });

  it("keeps every valid revision, however many (#6267)", () => {
    const targets = [
      "summary",
      "throughline",
      "initialSituation",
      "primaryObjective",
      "threats[0]",
      "outcomes[0]",
      "outcomes[1]",
      "keyLocations[0].description",
      "npcs[0].role",
      "npcs[0].goal",
    ];
    const r = review(
      targets.map((target) => ({
        fixes: "timeline",
        target,
        text: `Revised ${target} text.`,
      })),
    );
    expect(r.revisions.map((x) => x.target)).toEqual(targets);
    expect(r.dropped).toEqual([]);
  });

  it.each([
    ["threats[0].text", "threats[0]"],
    ["consequences.threats[0].text", "threats[0]"],
    ["consequences.outcomes[1]", "outcomes[1]"],
    ["situation.summary", "summary"],
    ["cast.npcs[0].goal", "npcs[0].goal"],
  ])("reads %s as %s and applies it (#6265)", (target, canonical) => {
    const revised = "Oren Pell keeps the toll.";
    const r = review([{ fixes: "timeline", target, text: revised }]);
    expect(r.dropped).toEqual([]);
    expect(r.revisions.map((x) => x.target)).toEqual([canonical]);
    expect(
      JSON.stringify(applyConsistencyRevisions(PARTS, r.revisions)),
    ).toContain(revised);
  });

  it("counts two spellings of one field as the same field (#6265)", () => {
    const r = review([
      { fixes: "timeline", target: "threats[0]", text: "Thugs at noon." },
      { fixes: "timeline", target: "threats[0].text", text: "Thugs at dusk." },
    ]);
    expect(r.revisions.map((x) => x.text)).toEqual(["Thugs at noon."]);
    expect(r.dropped[0]).toContain("is revised more than once");
  });

  it.each([
    "cast.npcs[0].name",
    "situation.title",
    "consequences.threats[0].title",
    "npcs[0].text",
  ])("still locks %s (#6265)", (target) => {
    const r = review([{ fixes: "timeline", target, text: "Oren Pell." }]);
    expect(r.revisions).toEqual([]);
    expect(r.dropped[0]).toContain("is not a revisable field");
  });

  it("ignores fixes for wording, which is not a check (#6267)", () => {
    const r = review(
      ["repetition", "redundancy"].map((fixes, i) => ({
        fixes,
        target: `outcomes[${i}]`,
        text: "It ends.",
      })),
      {
        ...failing("continuity"),
        repetition: { ok: false },
        redundancy: { ok: false },
      },
    );
    expect(r.revisions).toEqual([]);
    expect(r.dropped).toHaveLength(2);
  });

  it("lets a threat's escalation be corrected (#6267)", () => {
    const parts = structuredClone(PARTS);
    (parts.consequences.threats as Record<string, unknown>[])[0]!.escalates =
      "They return at dusk.";
    const fix = {
      fixes: "timeline",
      target: "threats[0].escalates",
      text: "They return at noon.",
    };
    const r = readConsistencyReview(
      { checks: failing("timeline"), revisions: [fix] },
      parts,
      VOCAB,
    );
    const next = applyConsistencyRevisions(parts, r.revisions);
    expect((next.consequences.threats as unknown[])[0]).toMatchObject({
      text: "Thugs at dawn.",
      escalates: "They return at noon.",
    });
  });

  it.each(["threats[0].escalates", "keyLocations[0].leverage", "coldOpen"])(
    "does not fill in %s when it is empty (#6267)",
    (target) => {
      const r = review([{ fixes: "timeline", target, text: "New text." }]);
      expect(r.revisions).toEqual([]);
      expect(r.dropped[0]).toContain("has no text to correct");
    },
  );

  it.each([
    ["a first name", "The guild turns on Oren.", false],
    ["a surname", "The guild turns on Pell.", false],
    ["a known name after an opening verb", "Get Oren Pell to safety.", false],
    ["a short name after an opening verb", "Without Oren, it falls.", false],
    ["a new name after an opening verb", "Get Saint Ivo to safety.", true],
    ["a new first name", "The guild turns on Tomas.", true],
    ["a known surname on a new person", "Hire Tomas Pell.", true],
  ])("reads %s: flagged=%s (#6267)", (_label, revised, flagged) => {
    const r = review([
      { fixes: "resolution", target: "outcomes[0]", text: revised },
    ]);
    expect(r.revisions.length === 0).toBe(flagged);
  });

  it("requires all six boolean checks and a revisions array", () => {
    expect(isConsistencyReviewReply({ checks: failing(), revisions: [] })).toBe(
      true,
    );
    expect(isConsistencyReviewReply({})).toBe(false);
    expect(
      isConsistencyReviewReply({
        checks: { ...failing(), agency: { problem: "missing ok" } },
        revisions: [],
      }),
    ).toBe(false);
    expect(isConsistencyReviewReply({ checks: failing(), revisions: {} })).toBe(
      false,
    );
  });
});

describe("applyConsistencyRevisions", () => {
  it("replaces only the revised text and leaves the input untouched", () => {
    const next = applyConsistencyRevisions(PARTS, [
      {
        fixes: "timeline",
        target: "primaryObjective",
        text: "Recover it by noon.",
      },
      {
        fixes: "resolution",
        target: "outcomes[1]",
        text: "Oren Pell bribes the audit.",
      },
      {
        fixes: "agency",
        target: "keyLocations[0].dilemma",
        text: "Speed, stealth or a bargain.",
      },
    ]);
    expect(next.situation.primaryObjective).toBe("Recover it by noon.");
    expect(next.situation.title).toBe("The Tithe of Lantern Ford");
    const outcome = (
      next.consequences.outcomes as Record<string, unknown>[]
    )[1];
    expect(outcome).toEqual({
      title: "Guild Triumphant",
      text: "Oren Pell bribes the audit.",
      involves: ["Oren Pell"],
    });
    const mill = (next.cast.keyLocations as Record<string, unknown>[])[0];
    expect(mill.name).toBe("Weir Mill");
    expect(mill.dilemma).toBe("Speed, stealth or a bargain.");
    expect(PARTS.situation.primaryObjective).toBe(
      "Recover the assay before the audit at dawn.",
    );
  });

  it("skips a revision whose target does not exist", () => {
    const next = applyConsistencyRevisions(PARTS, [
      { fixes: "timeline", target: "outcomes[9]", text: "Nothing." },
    ]);
    expect(next).toEqual(PARTS);
  });
});

describe("consistencyTask", () => {
  it("asks about clock units, climax staging and the setup's own history", () => {
    const task = consistencyTask(PARTS);
    expect(task).toContain("count or duration the GM can track");
    expect(task).toContain(
      "the climax is set at a place where the primary objective cannot be achieved",
    );
    expect(task).toContain("a ship both missing and already docked");
  });

  it("checks every threat against who the hidden truth blames (#6265)", () => {
    expect(consistencyTask(PARTS)).toContain(
      "check every threat against hiddenTruth",
    );
  });

  it("asks about a turn that wins early, a clue that misleads and a clock with no cause (#6309, #6310, #6311)", () => {
    const task = consistencyTask(PARTS);
    expect(task).toContain("already does what the primary objective asks for");
    expect(task).toContain("says the midpoint act is safe or prevents");
    expect(task).toContain("whose only cause is its own step");
  });

  it("asks about steps already done at the start and a truth that denies its cause (#6302)", () => {
    const task = consistencyTask(PARTS);
    expect(task).toContain(
      "Fail a step that coldOpen or initialSituation already shows as done",
    );
    expect(task).toContain("hiddenTruth denies its own cause");
  });

  it("asks about an open ending, a misplaced opening and a turn off the map (#6327)", () => {
    const task = consistencyTask(PARTS);
    expect(task).toContain("the magic decides the child's fate");
    expect(task).toContain(
      'coldOpen happens somewhere other than the key location with "isEntry" true',
    );
    expect(task).toContain('even an unnamed one ("the old causeway")');
    // What the user wrote is never rewritten or removed.
    expect(task).toContain("GIVEN SITUATION itself starts the party");
    expect(task).toContain("if the GIVEN SITUATION does not name it");
  });

  it("names all six checks and the no-new-lore rule", () => {
    const task = consistencyTask(PARTS);
    for (const id of [
      "antagonist",
      "causality",
      "resolution",
      "timeline",
      "agency",
      "continuity",
    ]) {
      expect(task).toContain(`"${id}"`);
    }
    expect(task).toContain(
      "Only revise material with an identifiable contradiction",
    );
    expect(task).toContain("do not add new places, people, objects or history");
    expect(task).toContain("Recover the assay before the audit at dawn.");
    expect(task).toContain(
      "why would the antagonist stop the party at the climax",
    );
    expect(task).toContain(
      "completing the primary objective also gives the antagonist what they want, mark this check failed",
    );
  });
});

describe("Phase 1 consistency targets and graph-link locking", () => {
  const PHASE1_PARTS: AdventureParts = {
    situation: {
      ...PARTS.situation,
      coldOpen: "Ash falls over the Weir Mill as alarm bells ring.",
      hiddenTruth: "Oren Pell forged the assay himself.",
      midpointTurn: "The ferry folk blockade the ford.",
    },
    cast: {
      keyLocations: [
        {
          name: "Weir Mill",
          isEntry: true,
          connectsTo: ["Lantern Toll-House"],
          gatedBy: "",
          description: "Wet stone.",
          hazard: "Slick millrace catwalks.",
          dilemma: "Speed or stealth.",
        },
      ],
      npcs: [
        {
          name: "Oren Pell",
          operatesAt: "Weir Mill",
          opposes: "Mira Tallow",
          role: "Guildmaster",
          agenda: "Hold the ford toll",
          tactic: "Bribes the watch captain",
          goal: "Keep the toll",
        },
      ],
    },
    consequences: {
      ...PARTS.consequences,
      escalationBeats: [
        {
          phase: "Act I",
          trigger: "Bell tolls",
          consequence: "Gates lock.",
          involves: ["Weir Mill"],
        },
      ],
      climaxSetPieces: [
        {
          title: "Sluice Gate Standoff",
          location: "Weir Mill",
          situation: "Water surges through the mill.",
          dynamicElements: "Rising floodwater.",
          stakes: "Who holds the assay.",
          involves: ["Weir Mill", "Oren Pell"],
        },
      ],
    },
  };

  const PHASE1_VOCAB = adventureVocabulary(PHASE1_PARTS);

  it("bumps MAX_REVISION_LENGTH to 900", () => {
    expect(MAX_REVISION_LENGTH).toBe(900);
  });

  it("accepts revisions to new Phase 1 prose fields and rejects graph-link fields", () => {
    const r = readConsistencyReview(
      {
        checks: failing("antagonist", "causality", "agency"),
        revisions: [
          {
            fixes: "agency",
            target: "coldOpen",
            text: "Smoke pours from Weir Mill as bells ring.",
          },
          {
            fixes: "causality",
            target: "hiddenTruth",
            text: "Oren Pell burned the original deed.",
          },
          {
            fixes: "causality",
            target: "midpointTurn",
            text: "The toll-house floods at dusk.",
          },
          {
            fixes: "agency",
            target: "keyLocations[0].hazard",
            text: "Rotting sluice planks buckle underfoot.",
          },
          {
            fixes: "antagonist",
            target: "npcs[0].agenda",
            text: "Monopolize every crossing on the ford.",
          },
          {
            fixes: "antagonist",
            target: "npcs[0].tactic",
            text: "Deploys armed ferrymen to Weir Mill.",
          },
          {
            fixes: "causality",
            target: "escalationBeats[0]",
            text: "The millrace floods before dawn.",
          },
          {
            fixes: "agency",
            target: "climaxSetPieces[0]",
            text: "Oren Pell corners the party above the sluice.",
          },
          // Locked graph topology fields must be dropped
          {
            fixes: "causality",
            target: "keyLocations[0].connectsTo",
            text: "Nowhere",
          },
          {
            fixes: "causality",
            target: "keyLocations[0].gatedBy",
            text: "New Lock",
          },
          {
            fixes: "antagonist",
            target: "npcs[0].operatesAt",
            text: "Elsewhere",
          },
          { fixes: "antagonist", target: "npcs[0].opposes", text: "Nobody" },
          {
            fixes: "agency",
            target: "climaxSetPieces[0].location",
            text: "Other Place",
          },
        ],
      },
      PHASE1_PARTS,
      PHASE1_VOCAB,
    );

    expect(r.revisions.map((x) => x.target)).toEqual([
      "coldOpen",
      "hiddenTruth",
      "midpointTurn",
      "keyLocations[0].hazard",
      "npcs[0].agenda",
      "npcs[0].tactic",
      "escalationBeats[0]",
      "climaxSetPieces[0]",
    ]);
    expect(
      r.dropped.some((d) => d.includes("keyLocations[0].connectsTo")),
    ).toBe(true);
    expect(r.dropped.some((d) => d.includes("npcs[0].opposes"))).toBe(true);
    expect(
      r.dropped.some((d) => d.includes("climaxSetPieces[0].location")),
    ).toBe(true);

    const applied = applyConsistencyRevisions(PHASE1_PARTS, r.revisions);
    expect(applied.situation.coldOpen).toBe(
      "Smoke pours from Weir Mill as bells ring.",
    );
    expect((applied.cast.npcs as Record<string, unknown>[])[0].tactic).toBe(
      "Deploys armed ferrymen to Weir Mill.",
    );

    const beatCheck = readConsistencyReview(
      {
        checks: failing("causality", "agency"),
        revisions: [
          {
            fixes: "causality",
            target: "escalationBeats[0]",
            text: "The millrace floods before dawn.",
          },
          {
            fixes: "agency",
            target: "climaxSetPieces[0]",
            text: "Oren Pell corners the party above the sluice.",
          },
        ],
      },
      PHASE1_PARTS,
      PHASE1_VOCAB,
    );
    expect(beatCheck.revisions.map((x) => x.target)).toEqual([
      "escalationBeats[0]",
      "climaxSetPieces[0]",
    ]);
    const beatApplied = applyConsistencyRevisions(
      PHASE1_PARTS,
      beatCheck.revisions,
    );
    expect(
      (beatApplied.consequences.escalationBeats as Record<string, unknown>[])[0]
        .consequence,
    ).toBe("The millrace floods before dawn.");
    expect(
      (beatApplied.consequences.climaxSetPieces as Record<string, unknown>[])[0]
        .situation,
    ).toBe("Oren Pell corners the party above the sluice.");
  });
});

describe("continuity check (#6080)", () => {
  it("asks for contradictions only, and to keep the details (#6267)", () => {
    const task = consistencyTask(PARTS);
    expect(task).toContain("6. continuity:");
    expect(task).toContain("the hooks contradict the cold open");
    expect(task).toContain("Repeated words or facts are not contradictions");
    expect(task).toContain("keep its names, numbers and concrete details");
    expect(task).not.toMatch(/"repetition"|"redundancy"/);
  });

  it("accepts a continuity fix like any other failed check", () => {
    const r = readConsistencyReview(
      {
        checks: failing("continuity"),
        revisions: [
          {
            fixes: "continuity",
            target: "summary",
            text: "A toll-house holds proof that Oren Pell poisoned the ford.",
          },
        ],
      },
      PARTS,
      VOCAB,
    );
    expect(r.revisions).toHaveLength(1);
  });

  it("includes route/clock continuity guidance and optional routeHint in consistencyTask (#6301)", () => {
    const plain = consistencyTask(PARTS);
    expect(plain).toContain("missing from the map");
    expect(plain).toContain("before the clock runs out");
    expect(plain).toContain("slower than an already open unopposed route");

    const hinted = consistencyTask(
      PARTS,
      " These route claims clash with the fixed map or clock: midpointTurn claims a route.",
    );
    expect(hinted).toContain(
      "These route claims clash with the fixed map or clock: midpointTurn claims a route.",
    );
  });

  it("accepts prose fixes to midpointTurn, escalationBeats and discoveries while rejecting link mutations (#6301)", () => {
    const parts: AdventureParts = {
      situation: {
        ...PARTS.situation,
        midpointTurn:
          "Lighting the brazier at Weir Mill reveals a hidden route through Lantern Toll-House.",
      },
      cast: {
        keyLocations: [
          {
            name: "Weir Mill",
            connectsTo: ["Lantern Toll-House"],
            gatedBy: "",
            description: "Wet stone.",
            dilemma: "Speed or stealth.",
          },
        ],
        npcs: PARTS.cast.npcs,
      },
      consequences: {
        ...PARTS.consequences,
        discoveries: [
          {
            title: "Sluice Ledger",
            text: "A route runs from Weir Mill to Lantern Toll-House.",
            involves: ["Weir Mill"],
          },
        ],
        escalationBeats: [
          {
            phase: "Act II",
            trigger: "Floodgates groan",
            consequence: "Oren Pell blocks the passage from Weir Mill.",
            involves: ["Weir Mill"],
          },
        ],
      },
    };
    const vocab = adventureVocabulary(parts);
    const r = readConsistencyReview(
      {
        checks: failing("continuity", "timeline"),
        revisions: [
          {
            fixes: "continuity",
            target: "midpointTurn",
            text: "Lighting the brazier at Weir Mill draws Oren Pell onto the catwalks.",
          },
          {
            fixes: "continuity",
            target: "escalationBeats[0]",
            text: "Oren Pell bars the sluice gate at Weir Mill.",
          },
          {
            fixes: "continuity",
            target: "discoveries[0]",
            text: "The ledger names Oren Pell's debt at Weir Mill.",
          },
          {
            fixes: "continuity",
            target: "keyLocations[0].connectsTo",
            text: "Lantern Toll-House",
          },
          {
            fixes: "continuity",
            target: "keyLocations[0].gatedBy",
            text: "Sluice Key",
          },
        ],
      },
      parts,
      vocab,
    );
    expect(r.revisions.map((x) => x.target)).toEqual([
      "midpointTurn",
      "escalationBeats[0]",
      "discoveries[0]",
    ]);
    expect(
      r.dropped.some((d) => d.includes("keyLocations[0].connectsTo")),
    ).toBe(true);
    expect(r.dropped.some((d) => d.includes("keyLocations[0].gatedBy"))).toBe(
      true,
    );

    const applied = applyConsistencyRevisions(parts, r.revisions);
    expect(applied.situation.midpointTurn).toBe(
      "Lighting the brazier at Weir Mill draws Oren Pell onto the catwalks.",
    );
  });
});
