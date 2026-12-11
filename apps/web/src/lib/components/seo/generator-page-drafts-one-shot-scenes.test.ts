// @vitest-environment node
import { describe, expect, it } from "vitest";
import { oneShotDraftScenes } from "./generator-page-drafts-one-shot-scenes";

describe("one-shot draft scenes", () => {
  it("preserves the opening's alternate routes and the optional scene", () => {
    expect(oneShotDraftScenes.map((scene) => scene.id)).toEqual([
      "scene-1",
      "scene-2",
      "scene-3",
      "scene-4",
    ]);
    expect(oneShotDraftScenes[0].routes?.map((route) => route.to)).toEqual([
      "scene-2",
      "scene-3",
    ]);
    expect(oneShotDraftScenes[1].essential).toBe(false);
    expect(oneShotDraftScenes[1].skip).toContain(oneShotDraftScenes[0].title);
  });

  it("keeps each scene's mutable challenges and outcomes independent", () => {
    for (const [index, scene] of oneShotDraftScenes.entries()) {
      expect(scene.challenge.failForward).toBeTruthy();
      for (const other of oneShotDraftScenes.slice(index + 1)) {
        expect(scene.outcomes).not.toBe(other.outcomes);
        expect(scene.challenge).not.toBe(other.challenge);
        expect(scene.challenge.otherApproaches).not.toBe(
          other.challenge.otherApproaches,
        );
      }
    }
  });

  it("ends at the finale without a dangling exit", () => {
    const finale = oneShotDraftScenes.at(-1)!;
    expect(finale.kind).toBe("climax");
    expect(finale.next).toEqual([]);
    expect(finale.clueIds).toEqual([]);
    const ids = oneShotDraftScenes.map((scene) => scene.id);
    for (const scene of oneShotDraftScenes) {
      for (const next of scene.next) expect(ids).toContain(next);
    }
  });
});
