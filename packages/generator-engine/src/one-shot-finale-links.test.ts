import { describe, expect, it } from "vitest";
import {
  checkDecisionsIntroduced,
  checkTurnDecides,
  checkVillainMet,
} from "./one-shot-finale-links";
import { parseOneShotAdventure } from "./one-shot-parse";
import { checkPlayability } from "./one-shot-playability";
import {
  applyOneShotRepair,
  buildOneShotRepairPrompt,
} from "./one-shot-repair";
import { finalePrompt, scenePrompt } from "./one-shot-stage-prompts";
import type { OneShotAdventure } from "./one-shot-types";
import {
  buildOneShotRegenPrompt,
  generateOneShotLocal,
  renderGmSheet,
  resolveOneShot,
} from "./public-one-shot";

function seeded(seed = 7) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const MYSTERY = "Investigation / mystery";
const local = (seed = 7, emphasis = MYSTERY, durationHours = 3) =>
  generateOneShotLocal(
    { durationHours, genre: "Horror", emphasis },
    seeded(seed),
  ).oneShot as OneShotAdventure;

const messages = (gaps: { message: string }[]) => gaps.map((g) => g.message);
const early = (a: OneShotAdventure) =>
  a.scenes.filter((s) => s.essential && s.kind !== "climax");

/** The villain is only in the finale. */
const offstage = (a: OneShotAdventure): OneShotAdventure => ({
  ...a,
  scenes: a.scenes.map((s) =>
    s.kind === "climax"
      ? s
      : { ...s, npcIds: s.npcIds.filter((id) => id !== "npc-2") },
  ),
});

describe("template one-shots", () => {
  it("link the finale to what came before, for every seed and length", () => {
    for (let seed = 1; seed <= 30; seed++) {
      for (const hours of [2, 3, 5]) {
        for (const emphasis of [MYSTERY, "Action"]) {
          const a = local(seed, emphasis, hours);
          expect([
            ...checkTurnDecides(a),
            ...checkDecisionsIntroduced(a),
            ...checkVillainMet(a),
          ]).toEqual([]);
        }
      }
    }
  });

  it("put the turn's question on the cheat sheet", () => {
    const a = local();
    const decision = a.decisions!.find((d) => d.fromTurn)!;
    expect(decision.introducedIn).toBe(a.turn!.sceneId);
    expect(renderGmSheet(a)).toContain(
      `- The finale asks: ${decision.question}`,
    );
  });
});

describe("the villain before the finale", () => {
  it("is asked for in a mystery, and only there", () => {
    const a = offstage(local());
    expect(messages(checkVillainMet(a))).toEqual([
      expect.stringMatching(/never meets .* before the finale/),
    ]);
    expect(messages(checkPlayability(a))).toContainEqual(
      expect.stringMatching(/never meets/),
    );
    expect(checkVillainMet({ ...a, emphasis: "Action" })).toEqual([]);
  });

  it.each([
    ["free", true],
    ["here", true],
    ["hiding", false],
    ["hostile", false],
    ["missing", false],
  ] as const)("counts as met when %s: %s", (state, met) => {
    const a = local();
    const scenes = a.scenes.map((s) =>
      s.kind === "climax"
        ? s
        : {
            ...s,
            whereabouts: s.whereabouts?.map((w) =>
              w.who === "npc-2" ? { ...w, state } : w,
            ),
          },
    );
    expect(checkVillainMet({ ...a, scenes })).toHaveLength(met ? 0 : 1);
  });

  it("remembers that they are hiding when a later scene doesn't say", () => {
    const a = local();
    const [first, ...rest] = a.scenes;
    const hiding = { who: "npc-2", kind: "npc", state: "hiding" } as const;
    const scenes = [
      { ...first, whereabouts: [hiding] },
      ...rest.map((s) => ({ ...s, whereabouts: undefined })),
    ];
    expect(checkVillainMet({ ...a, scenes })).toHaveLength(1);
  });

  it("does not count a scene the party can skip", () => {
    const a = local();
    const scenes = a.scenes.map((s) =>
      s.npcIds.includes("npc-2") && s.kind !== "climax"
        ? { ...s, essential: false }
        : s,
    );
    expect(checkVillainMet({ ...a, scenes })).toHaveLength(1);
  });

  it("can be brought in by the review", () => {
    const a = offstage(local());
    const scene = early(a).at(-1)!;
    const fixed = applyOneShotRepair(
      a,
      JSON.stringify({
        scenes: [
          {
            id: scene.id,
            addNpcIds: ["npc-2"],
            whereabouts: [
              {
                who: "npc-2",
                kind: "npc",
                state: "free",
                where: scene.location,
              },
            ],
          },
        ],
      }),
    );
    expect(checkVillainMet(fixed)).toEqual([]);
  });
});

describe("the finale's decisions", () => {
  const without = (key: "fromTurn" | "introducedIn") => {
    const a = local();
    return {
      ...a,
      decisions: a.decisions!.map((d) => ({ ...d, [key]: undefined })),
    };
  };

  it("must include one the turn left open, and an ending must depend on it", () => {
    expect(messages(checkTurnDecides(without("fromTurn")))).toEqual([
      expect.stringContaining("does not depend on the turn"),
    ]);
    const a = local();
    const id = a.decisions!.find((d) => d.fromTurn)!.id;
    const endings = a.endings.map((e) => {
      const { [id]: _gone, ...requires } = e.requires ?? {};
      return { ...e, requires };
    });
    expect(messages(checkTurnDecides({ ...a, endings }))).toEqual([
      expect.stringContaining("No ending depends on the turn's question"),
    ]);
  });

  it("must be about something met in an essential scene before the finale", () => {
    const a = local();
    expect(checkDecisionsIntroduced(without("introducedIn"))).toHaveLength(2);
    for (const introducedIn of [a.scenes.at(-1)!.id, "scene-99"]) {
      const decisions = [{ ...a.decisions![0], introducedIn }];
      expect(checkDecisionsIntroduced({ ...a, decisions })).toHaveLength(1);
    }
  });

  it("are not taken for an ending's own when the id is a built-in name", () => {
    const a = local();
    const decisions = [
      ...a.decisions!.map((d) => ({ ...d, fromTurn: undefined })),
      { id: "constructor", question: "Free it?", fromTurn: true },
    ];
    expect(checkTurnDecides({ ...a, decisions })).toHaveLength(1);
  });

  it("follow a scene whose id the plan named differently", () => {
    const a = local();
    const json = JSON.stringify(a).replaceAll('"scene-1"', '"warehouse"');
    const parsed = parseOneShotAdventure(
      json,
      resolveOneShot({ genre: "Horror", emphasis: MYSTERY }),
    );
    expect(parsed.decisions![0].introducedIn).toBe("scene-1");
    expect(checkDecisionsIntroduced(parsed)).toEqual([]);
  });

  it("are not questioned in one-shots saved before turns were planned", () => {
    const old = { ...without("introducedIn"), turn: undefined };
    expect(checkDecisionsIntroduced(old)).toEqual([]);
    expect(checkTurnDecides(old)).toEqual([]);
  });

  it("keep their links when a review rewrites only the question", () => {
    const a = local();
    const reply = a.decisions!.map((d) => ({ id: d.id, question: "New?" }));
    const fixed = applyOneShotRepair(a, JSON.stringify({ decisions: reply }));
    expect(fixed.decisions).toMatchObject(
      a.decisions!.map((d) => ({
        id: d.id,
        question: "New?",
        introducedIn: d.introducedIn,
      })),
    );
    expect(checkTurnDecides(fixed)).toEqual([]);
  });

  it("ignore links of the wrong type", () => {
    const a = without("fromTurn");
    const reply = a.decisions.map((d) => ({ ...d, fromTurn: "yes" }));
    const fixed = applyOneShotRepair(a, JSON.stringify({ decisions: reply }));
    expect(checkTurnDecides(fixed)).toHaveLength(1);
  });
});

describe("prompts", () => {
  const resolved = resolveOneShot({ genre: "Horror", emphasis: MYSTERY });
  const brief = (over: object) => ({
    scene: { id: "scene-2", kind: "middle" },
    clues: [],
    threads: [],
    npcs: [{ id: "npc-2", name: "Vane" }],
    isOpening: false,
    isFinale: false,
    ...over,
  });
  const text = (over: object, r = resolved) =>
    scenePrompt(r, { core: {}, structure: {}, finale: {} }, brief(over))
      .userMessage;

  it("tell a scene what it introduces, and only then", () => {
    expect(text({ introduces: ["Is the bell freed?"] })).toContain(
      'The finale will ask: "Is the bell freed?"',
    );
    expect(text({})).not.toContain("The finale will ask");
  });

  it("have the culprit met as an ordinary person in a mystery's earlier scenes", () => {
    const met = "meets the antagonist";
    expect(text({})).toContain(met);
    expect(text({ npcs: [{ id: "npc-1" }] })).not.toContain(met);
    expect(text({ isFinale: true })).not.toContain(met);
    const action = resolveOneShot({ genre: "Horror", emphasis: "Action" });
    expect(text({}, action)).not.toContain(met);
  });

  it("ask the finale and the review for the links", () => {
    for (const p of [
      finalePrompt({}, {}),
      buildOneShotRepairPrompt(local(), []),
    ]) {
      expect(p.userMessage).toContain('"introducedIn"');
      expect(p.userMessage).toContain('"fromTurn"');
    }
  });

  it("keep what a rewritten scene has to introduce", () => {
    const a = local();
    const { question, introducedIn } = a.decisions!.find((d) => d.fromTurn)!;
    const regen = (id: string) =>
      buildOneShotRegenPrompt(a, { kind: "scene", id }, "").userMessage;
    expect(regen(introducedIn!)).toContain(question);
    expect(regen(introducedIn!)).toContain("The finale will ask");
    expect(regen(a.scenes.at(-1)!.id)).not.toContain("The finale will ask");
  });
});
