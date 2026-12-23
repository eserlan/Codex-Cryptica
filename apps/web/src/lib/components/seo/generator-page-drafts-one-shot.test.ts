// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  renderGmSheet,
  renderOneShotMarkdown,
} from "generator-engine/public-one-shot";
import { oneShotDrafts } from "./generator-page-drafts-one-shot";
import { oneShotDraftScenes } from "./generator-page-drafts-one-shot-scenes";

describe("one-shot adventure draft", () => {
  const draft = oneShotDrafts["one-shot-adventure-generator"];
  const adventure = draft.oneShot;

  it("composes the original scenes with the adventure and GM reference", () => {
    expect(Object.keys(oneShotDrafts)).toEqual([
      "one-shot-adventure-generator",
    ]);
    expect(adventure.scenes).toBe(oneShotDraftScenes);
    expect(draft.title).toBe(adventure.title);
    expect(draft.content).toContain("## Scenes");
    expect(draft.lore).toContain("GM Cheat Sheet");
    expect(
      adventure.npcs.find((npc) => npc.id === adventure.antagonistId)?.name,
    ).toBe("Daxthas");
  });

  it("shows exactly what its data renders to, with nothing left for the GM to decide", () => {
    expect(draft.content).toBe(renderOneShotMarkdown(adventure));
    expect(draft.lore).toBe(renderGmSheet(adventure));
    expect(draft.content).toContain("**The turn:**");
    expect(draft.content).not.toContain("## Before You Run It");
  });

  it("keeps all clue, NPC and solution references inside this scenario", () => {
    const sceneIds = adventure.scenes.map((scene) => scene.id);
    const npcIds = adventure.npcs.map((npc) => npc.id);
    const clueIds = adventure.clues.map((clue) => clue.id);
    for (const scene of adventure.scenes) {
      for (const id of scene.npcIds) expect(npcIds).toContain(id);
      for (const id of scene.clueIds) expect(clueIds).toContain(id);
    }
    for (const clue of adventure.clues) {
      for (const route of clue.routes)
        expect(sceneIds).toContain(route.sceneId);
    }
    for (const requirement of adventure.solution!.requirements) {
      for (const id of requirement.sceneIds) expect(sceneIds).toContain(id);
    }
  });

  it("retains failure and compromised endings when the party cannot win cleanly", () => {
    expect(
      adventure.endings.find((ending) => ending.id === "end-2")?.requires,
    ).toEqual({ stopped: true, clean: false });
    expect(
      adventure.endings.find((ending) => ending.id === "end-3")?.requires,
    ).toEqual({ stopped: false });
    expect(adventure.solution!.mistakes).toHaveLength(2);
    expect(adventure.timeBudget.runningLate).toHaveLength(4);
  });
});
