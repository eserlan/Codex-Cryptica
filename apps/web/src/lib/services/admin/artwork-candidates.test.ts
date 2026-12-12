import { describe, expect, it } from "vitest";
import { CANDIDATE_FACET_IDS, vocabularySnippet } from "./artwork-candidates";

describe("vocabularySnippet", () => {
  it("names the file, every collection to extend and the release checklist", () => {
    const snippet = vocabularySnippet("scarred", "role")!;
    expect(snippet.file).toContain("cues.ts");
    expect(snippet.text).toContain('Add "scarred" to ARTWORK_CUES');
    expect(snippet.text).toContain('Add "scarred" to NPC_PERSON_CUES');
    expect(snippet.text).toContain("ARTWORK_MATCHER_VERSION");
    expect(snippet.text).toContain("Deploy the Worker before the client");
  });

  it("lists time cues for weather and time", () => {
    for (const facet of ["weather", "time"] as const)
      expect(vocabularySnippet("misty", facet)!.text).toContain("TIME_CUES");
  });

  it("targets the creature file for creature facets", () => {
    const snippet = vocabularySnippet("horned", "creature-form")!;
    expect(snippet.file).toContain("creature-cues.ts");
    expect(snippet.text).toContain("CREATURE_VISUAL_FACETS.form");
  });

  it("writes a synonym entry and requires a distinct base cue", () => {
    expect(vocabularySnippet("grizzled", "synonym-of", "aged")!.text).toContain(
      '"grizzled": "aged",',
    );
    expect(vocabularySnippet("grizzled", "synonym-of")).toBeNull();
    expect(vocabularySnippet("grizzled", "synonym-of", "grizzled")).toBeNull();
  });

  it("gives issue text, not a code change, when there is no facet yet", () => {
    const snippet = vocabularySnippet("hooded", "no-facet-yet")!;
    expect(snippet.file).toBe("");
    expect(snippet.text).toContain("has no facet yet");
  });

  it("refuses a word that could not have been collected", () => {
    expect(vocabularySnippet("Two Words", "role")).toBeNull();
    expect(vocabularySnippet("x1y", "role")).toBeNull();
  });

  it("produces a snippet for every facet", () => {
    for (const facet of CANDIDATE_FACET_IDS)
      expect(vocabularySnippet("scarred", facet, "aged")).not.toBeNull();
  });
});
