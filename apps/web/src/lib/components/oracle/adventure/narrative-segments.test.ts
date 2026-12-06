import { describe, expect, it } from "vitest";
import { splitNarrativeSegments } from "./narrative-segments.js";

describe("splitNarrativeSegments", () => {
  it("returns an empty array for empty or whitespace-only narration", () => {
    expect(splitNarrativeSegments("")).toEqual([]);
    expect(splitNarrativeSegments("   \n\n  ")).toEqual([]);
  });

  it("separates narrative prose from quoted and speaker-led NPC dialogue", () => {
    const narration = [
      "The lantern sways in the damp draft.",
      '"Keep your boots off the moss," Maren whispers.',
      'Maren: "One slip and we lose the pack."',
      "Ahead, the tunnel narrows.",
    ].join("\n\n");

    expect(splitNarrativeSegments(narration)).toEqual([
      { kind: "prose", text: "The lantern sways in the damp draft." },
      {
        kind: "dialogue",
        text: '"Keep your boots off the moss," Maren whispers.',
      },
      {
        kind: "dialogue",
        speaker: "Maren",
        text: '"One slip and we lose the pack."',
      },
      { kind: "prose", text: "Ahead, the tunnel narrows." },
    ]);
  });

  it("handles curly quotes, guillemets, and markdown-bold speaker labels", () => {
    const narration = [
      "“Step lightly.”",
      "**Captain Vane**: «Hold the line.»",
    ].join("\n\n");

    expect(splitNarrativeSegments(narration)).toEqual([
      { kind: "dialogue", text: "“Step lightly.”" },
      {
        kind: "dialogue",
        speaker: "Captain Vane",
        text: "«Hold the line.»",
      },
    ]);
  });

  it("keeps unclosed quotes and empty quotes as prose", () => {
    expect(splitNarrativeSegments('"An unclosed streaming line')).toEqual([
      { kind: "prose", text: '"An unclosed streaming line' },
    ]);
    expect(splitNarrativeSegments('""')).toEqual([
      { kind: "prose", text: '""' },
    ]);
  });
});
