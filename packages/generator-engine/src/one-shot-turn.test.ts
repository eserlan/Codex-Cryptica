import { describe, expect, it } from "vitest";
import { parseOneShotAdventure } from "./one-shot-parse";
import { checkPlayability } from "./one-shot-playability";
import {
  applyOneShotRepair,
  buildOneShotRepairPrompt,
} from "./one-shot-repair";
import { structurePrompt } from "./one-shot-stage-prompts";
import { checkTurn, parseTurn, turnScenes } from "./one-shot-turn";
import type { OneShotAdventure } from "./one-shot-types";
import {
  buildOneShotPrompt,
  buildOneShotRegenPrompt,
  generateOneShotLocal,
  renderGmSheet,
  renderOneShotMarkdown,
  resolveOneShot,
} from "./public-one-shot";

function seeded(seed = 7) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const local = (seed = 7, durationHours = 4): OneShotAdventure =>
  generateOneShotLocal(
    { genre: "Horror", emphasis: "Intrigue", durationHours },
    seeded(seed),
  ).oneShot!;

const turn = {
  sceneId: "scene-3",
  trigger: "The party opens the sealed ledger.",
  change: "The harbour master paid for the wreck.",
  after: "They must choose between the crew and the town.",
};

describe("the turn in the middle", () => {
  it("gives every local one-shot a turn in an essential middle scene", () => {
    for (let seed = 1; seed <= 30; seed++) {
      for (const hours of [1, 3, 6]) {
        const a = local(seed, hours);
        const scene = a.scenes.find((s) => s.id === a.turn?.sceneId);
        expect(scene).toMatchObject({ kind: "middle", essential: true });
        expect(checkPlayability(a)).toEqual([]);
      }
    }
  });

  it("shows it in its scene and on the cheat sheet", () => {
    const a = { ...local(), turn };
    const view = renderOneShotMarkdown(a);
    const scene = a.scenes.find((s) => s.id === "scene-3")!;
    const after = view.slice(view.indexOf(`### 3. ${scene.title}`));
    expect(after.indexOf("**The turn:**")).toBeLessThan(
      after.indexOf("### 4."),
    );
    expect(view.split("**The turn:**")).toHaveLength(2);
    expect(renderGmSheet(a)).toContain(
      `## The Turn\n- Set off by: ${turn.trigger} _(${scene.title})_`,
    );
  });

  it("keeps the trigger and the change apart when they lack full stops", () => {
    const a = {
      ...local(),
      turn: { ...turn, trigger: "They ask Vane", change: "“He was forced.”" },
    };
    expect(renderOneShotMarkdown(a)).toContain(
      "**The turn:** They ask Vane. “He was forced.”\n",
    );
  });

  it("still renders an adventure saved without one", () => {
    const { turn: _turn, ...saved } = local();
    expect(renderOneShotMarkdown(saved)).not.toContain("**The turn:**");
    expect(renderGmSheet(saved)).not.toContain("## The Turn");
  });

  it("reports a missing turn, a turn in the wrong scene and one with no aftermath", () => {
    const a = local();
    expect(checkTurn({ ...a, turn: undefined })[0].message).toMatch(
      /Nothing changes the adventure halfway/,
    );
    const optional = a.scenes.find((s) => !s.essential)!.id;
    for (const sceneId of ["scene-1", a.scenes.at(-1)!.id, optional, ""]) {
      expect(checkTurn({ ...a, turn: { ...turn, sceneId } })).toMatchObject([
        { message: expect.stringMatching(/Move the turn to/) },
      ]);
    }
    expect(checkTurn({ ...a, turn: { ...turn, after: "" } })).toHaveLength(1);
    expect(checkTurn({ ...a, turn })).toEqual([]);
  });

  it("allows an optional middle scene only when no middle scene is essential", () => {
    const scenes = local().scenes.map((s) =>
      s.kind === "middle" ? { ...s, essential: false } : s,
    );
    expect(turnScenes(scenes).every((s) => s.kind === "middle")).toBe(true);
    expect(turnScenes(scenes)).not.toHaveLength(0);
  });

  it("makes the turn's scene essential when the plan left every middle scene optional", () => {
    const a = local();
    const optional = {
      ...a,
      turn: undefined,
      scenes: a.scenes.map((s) =>
        s.kind === "middle" ? { ...s, essential: false, skip: "Skip it." } : s,
      ),
    };
    const resolved = resolveOneShot({ genre: "Horror", emphasis: "Intrigue" });
    const parsed = parseOneShotAdventure(
      JSON.stringify({ ...optional, turn }),
      resolved,
    );
    const repaired = applyOneShotRepair(optional, JSON.stringify({ turn }));
    for (const { scenes } of [parsed, repaired]) {
      const middle = scenes.filter((s) => s.kind === "middle");
      expect(middle.filter((s) => s.essential)).toMatchObject([
        { id: turn.sceneId, skip: undefined },
      ]);
    }
    // A plan that already has an essential middle scene is left alone.
    const other = a.scenes.find((s) => s.kind === "middle" && !s.essential)!;
    const moved = applyOneShotRepair(
      a,
      JSON.stringify({ turn: { ...turn, sceneId: other.id } }),
    );
    expect(moved.scenes.map((s) => s.essential)).toEqual(
      a.scenes.map((s) => s.essential),
    );
  });

  it("reads a turn from an AI reply, and drops one that says nothing", () => {
    const known = (id: string) => (id === "s3" ? "scene-3" : undefined);
    expect(parseTurn({ ...turn, sceneId: "s3" }, known)).toEqual(turn);
    expect(parseTurn({ ...turn, sceneId: "nowhere" }, known)?.sceneId).toBe("");
    expect(parseTurn({ sceneId: "s3", trigger: "They ask." }, known)).toBe(
      undefined,
    );
    const a = local();
    const resolved = resolveOneShot({ genre: "Horror", emphasis: "Intrigue" });
    const reply = JSON.stringify({ ...a, turn });
    expect(parseOneShotAdventure(reply, resolved).turn).toEqual(turn);
  });

  it("lets the review add or move the turn, and keeps it otherwise", () => {
    const a = { ...local(), turn: undefined };
    const fixed = applyOneShotRepair(a, JSON.stringify({ turn }));
    expect(fixed.turn).toEqual(turn);
    const kept = applyOneShotRepair(
      fixed,
      JSON.stringify({ turn: { sceneId: "scene-2" }, briefing: { prep: "x" } }),
    );
    expect(kept.turn).toEqual(turn);
  });

  it("asks for it in the plan, the single-call prompt and the review", () => {
    const resolved = resolveOneShot({ genre: "Horror" }, seeded());
    for (const text of [
      structurePrompt(resolved, {}).userMessage,
      buildOneShotPrompt({ genre: "Horror" }, "", seeded()).userMessage,
      buildOneShotRepairPrompt(local(), []).userMessage,
    ]) {
      expect(text).toContain('"turn" is the one moment in the middle');
      expect(text).toContain('"turn": { "sceneId"');
    }
  });

  it("keeps the turn when the GM rewrites its scene, and only that scene", () => {
    const a = { ...local(), turn };
    const ask = (id: string) =>
      buildOneShotRegenPrompt(a, { kind: "scene", id }).userMessage;
    expect(ask("scene-3")).toContain(turn.change);
    expect(ask("scene-2")).not.toContain(turn.change);
  });
});
