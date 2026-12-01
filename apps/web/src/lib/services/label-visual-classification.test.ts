import { describe, expect, it } from "vitest";
import type { Entity } from "schema";
import {
  classifyVisualLabelSuggestions,
  visualLabelIdentity,
} from "./label-visual-classification";

const entry = (patch: Partial<Entity> = {}): Entity => ({
  id: "entry",
  title: "Borbála",
  type: "character",
  content: "A barkeep who tends a dimly lit tavern.",
  labels: [],
  aliases: [],
  connections: [],
  status: "active",
  ...patch,
});

describe("shared visual classification for labels", () => {
  it("reuses the actual reviewed NPC classifier to recognise synonymous occupations", () => {
    expect(classifyVisualLabelSuggestions(entry(), ["tavern keeper"])).toEqual([
      {
        label: "tavern keeper",
        existing: true,
        evidence: "Entity identity classification",
      },
    ]);
    expect(classifyVisualLabelSuggestions(entry(), [])).toEqual([
      {
        label: "innkeeper",
        existing: false,
        evidence: "Entity identity classification",
      },
    ]);
  });

  it("does not propose a canonical synonym when an equivalent existing label is applied", () => {
    expect(
      classifyVisualLabelSuggestions(entry({ labels: ["barkeep"] }), [
        "innkeeper",
      ]),
    ).toEqual([]);
  });

  it("does not treat distinct official occupations as equivalent labels", () => {
    expect(
      classifyVisualLabelSuggestions(
        entry({ content: "A respected judge reviews disputes." }),
        ["guildmaster"],
      ),
    ).toEqual([
      {
        label: "official",
        existing: false,
        evidence: "Entity identity classification",
      },
    ]);
    const identity = visualLabelIdentity("character");
    expect(identity("judge")).not.toBe(identity("guildmaster"));
  });

  it("does not infer a factual label from a question-mark title", () => {
    expect(
      classifyVisualLabelSuggestions(entry({ title: "Wizard?", content: "" }), [
        "wizard",
      ]),
    ).toEqual([]);
  });

  it.each([
    "His brother is a wizard.",
    "A wizard?",
    "She is not a wizard.",
    "Rumours say she is a wizard.",
  ])("does not transfer unsafe prose cues: %s", (content) => {
    expect(
      classifyVisualLabelSuggestions(entry({ content }), ["wizard"]),
    ).toEqual([]);
  });

  it("reuses creature species cues, but not generic category, weather, size or mood", () => {
    expect(
      classifyVisualLabelSuggestions(
        entry({
          type: "creature",
          title: "Night stalker",
          content: "A huge wolf in a dark forest.",
        }),
        ["wolves", "creature", "dark", "huge"],
      ),
    ).toEqual([
      {
        label: "wolves",
        existing: true,
        evidence: "Entity identity classification",
      },
    ]);
  });

  it("does not apply NPC identity heuristics to unrelated categories", () => {
    expect(
      classifyVisualLabelSuggestions(
        entry({
          type: "location",
          content: "A wizard stands in an old tavern.",
        }),
        ["wizard"],
      ),
    ).toEqual([]);
  });
});
