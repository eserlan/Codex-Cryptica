import { describe, expect, it } from "vitest";
import {
  findMetaTermProblems,
  withoutStatusLabels,
  withoutTrailingMetaTurnClauses,
} from "./adventure-status-labels";

const SITUATION = {
  assets: [{ name: "The First Crown", status: "essential" }],
};

describe("withoutStatusLabels (#6334)", () => {
  it("drops the label in front of an asset's name, at any depth", () => {
    expect(
      withoutStatusLabels(
        {
          climaxSetPieces: [
            { situation: "The party must deliver the Essential First Crown." },
          ],
          count: 1,
        },
        SITUATION,
      ),
    ).toEqual({
      climaxSetPieces: [
        { situation: "The party must deliver the First Crown." },
      ],
      count: 1,
    });
  });

  it("leaves ordinary words, other things and plots without assets alone", () => {
    const part = {
      a: "It is essential. The essential First Crown matters.",
      b: "The Essential Oils shop.",
    };
    expect(withoutStatusLabels(part, SITUATION)).toEqual(part);
    const labelled = { a: "The Essential First Crown." };
    expect(withoutStatusLabels(labelled, { assets: [] })).toEqual(labelled);
  });
});

describe("findMetaTermProblems", () => {
  it("flags meta-schema terms in diegetic prose fields", () => {
    const problems = findMetaTermProblems(
      {
        keyLocations: [
          {
            name: "Ninewell Concourse",
            slot: "n2",
            leverage: "Flood the valve; doing so triggers the midpoint turn.",
            visualCues: { mood: ["tense"] },
          },
        ],
        npcs: [
          {
            name: "Vesper",
            operatesAt: "Ninewell Concourse",
            opposes: "Hollis",
            tactic: "Protect the hidden truth and delay the cold open.",
          },
        ],
        discoveries: [
          {
            title: "Gauge Ledger",
            text: "Reveals the climax crucible and escalationBeat timing.",
          },
        ],
        escalationBeats: [
          {
            phase: "Act II: Midpoint Truth",
            trigger: "Alarm sounds",
            consequence: "Forces an escalation beat at the primaryObjective.",
          },
        ],
      },
      "staged",
    );
    expect(problems).toHaveLength(4);
    expect(problems.join("\n")).toContain("keyLocations[0].leverage");
    expect(problems.join("\n")).toContain("npcs[0].tactic");
    expect(problems.join("\n")).toContain("discoveries[0].text");
    expect(problems.join("\n")).toContain("escalationBeats[0].consequence");
  });

  it("ignores escalationBeats[].phase headings and canonical GM/opening fields", () => {
    const problems = findMetaTermProblems({
      coldOpen: "Before the cold open ends, alarms ring.",
      hiddenTruth: "The hiddenTruth is forged.",
      midpointTurn: "The midpointTurn floods the lower shaft.",
      villainMotive: "Revenge for the climax crucible collapse.",
      escalationBeats: [
        {
          phase: "Act II: Midpoint Turn",
          trigger: "The sluice gate breaks.",
          consequence: "Water surges through the lower concourse.",
        },
      ],
      climaxSetPieces: [
        {
          title: "Glasshouse Exchange",
          location: "Glasshouse Exchange",
          situation: "Pressure surges across every pipe.",
        },
      ],
    });
    expect(problems).toEqual([]);
  });
});

describe("withoutTrailingMetaTurnClauses", () => {
  it("strips only trailing midpoint-turn trigger clauses cleanly", () => {
    const cleaned = withoutTrailingMetaTurnClauses({
      keyLocations: [
        {
          leverage: "Cut the main valve; doing so triggers the midpoint turn.",
        },
        {
          leverage: "Ring the bell, which sets off midpointTurn!",
        },
      ],
      npcs: [
        {
          tactic: "Sabotage the gauge. This launches the midpoint turn.",
        },
      ],
      escalationBeats: [
        {
          phase: "Act II: Midpoint Turn",
          consequence: "Triggering the midpoint turn breaks the inner seal.",
        },
      ],
    });
    expect(cleaned).toEqual({
      keyLocations: [
        { leverage: "Cut the main valve." },
        { leverage: "Ring the bell!" },
      ],
      npcs: [{ tactic: "Sabotage the gauge." }],
      escalationBeats: [
        {
          phase: "Act II: Midpoint Turn",
          consequence: "Triggering the midpoint turn breaks the inner seal.",
        },
      ],
    });
  });
});
