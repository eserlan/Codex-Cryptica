import { describe, expect, it } from "vitest";
import { extractGuestQueryTokens } from "./context-retrieval-search";
import { indexSingleDoc } from "./vault-tool-search-index";
import {
  scanSingleCharMatches,
  scoreQueryCandidates,
} from "./vault-tool-search-ranking";
import { getOrCreateIncrementalState } from "./vault-tool-search-state";
import { makeEntity, makeVault } from "./vault-tools.test-fixtures";

describe("vault search ranking", () => {
  it("ranks title matches above content and alias matches and supports partial aliases", () => {
    const entities = [
      makeEntity({ id: "body", title: "Abbey", content: "moonstone" }),
      makeEntity({ id: "title", title: "Moonstone", content: "" }),
      makeEntity({
        id: "alias",
        title: "Citadel",
        aliases: ["Moonstone"],
        content: "",
      }),
    ];
    const deps = { vault: makeVault(entities) };
    const state = getOrCreateIncrementalState(entities, deps);
    entities.forEach((entity, slot) =>
      indexSingleDoc(state, slot, entity, deps),
    );
    const matches = scoreQueryCandidates(
      state,
      extractGuestQueryTokens("moonstone"),
      3,
    );
    expect(matches.map(({ id }) => id)).toEqual(["title", "alias", "body"]);
    expect(
      scoreQueryCandidates(state, ["stone"], 3).map(({ id }) => id),
    ).toEqual(["title", "alias"]);
    expect(scoreQueryCandidates(state, ["moons", "missing"], 3)).toEqual([]);
    expect(scoreQueryCandidates(state, ["zz"], 3)).toEqual([]);
    expect(() =>
      scoreQueryCandidates(state, ["moonstone"], 3, AbortSignal.abort()),
    ).toThrowError(expect.objectContaining({ name: "AbortError" }));
  });

  it("bounds single-character fallback scans and projects live content", () => {
    const entities = [
      makeEntity({ id: "first", title: "First", content: "Nothing" }),
      makeEntity({ id: "second", title: "Xanadu" }),
    ];
    const deps = { vault: makeVault(entities) };
    const state = getOrCreateIncrementalState(entities, deps);
    entities.forEach((entity, slot) =>
      indexSingleDoc(state, slot, entity, deps),
    );
    state.indexedCursor = entities.length;
    expect(
      scanSingleCharMatches(state, "x", 5, {
        ...deps,
        maxSearchEntitiesToExamine: 1,
      }),
    ).toEqual([]);
    expect(scanSingleCharMatches(state, "x", 5, deps)).toEqual([entities[1]]);
    const updated = { ...entities[0], title: "Xylophone" };
    deps.vault.entities.first = updated;
    expect(scanSingleCharMatches(state, "x", 1, deps)).toEqual([updated]);
    expect(() =>
      scanSingleCharMatches(state, "x", 5, {
        ...deps,
        signal: AbortSignal.abort(),
      }),
    ).toThrowError(expect.objectContaining({ name: "AbortError" }));
  });
});
