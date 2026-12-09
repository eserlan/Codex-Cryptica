import { describe, expect, it } from "vitest";
import { indexSingleDoc, removeDocFromIndex } from "./vault-tool-search-index";
import { getOrCreateIncrementalState } from "./vault-tool-search-state";
import { makeEntity, makeVault } from "./vault-tools.test-fixtures";

describe("vault search document index", () => {
  it("tracks term frequencies and shared postings while removing only one document", () => {
    const first = makeEntity({
      id: "first",
      title: "Silver Castle",
      content: "silver silver",
      aliases: ["Moonhome"],
    });
    const second = makeEntity({
      id: "second",
      title: "Silver Tower",
      content: "silver",
    });
    const deps = {
      vault: makeVault([first, second]),
      secrecyPolicy: "player-visible" as const,
    };
    const state = getOrCreateIncrementalState(deps.vault.allEntities!, deps);
    expect(
      indexSingleDoc(state, 0, first, deps).tokenizedChars,
    ).toBeGreaterThan(0);
    indexSingleDoc(state, 1, second, deps);
    expect(state.docs[0]?.contentTf.get("silver")).toBe(2);
    expect(state.postings.get("silver")).toEqual(new Set([0, 1]));
    expect(state.df.get("silver")).toBe(2);
    expect(state.titleAliasVocab.has("moonhome")).toBe(true);
    const secondLength = state.docs[1]!.contentTokens.length;
    removeDocFromIndex(state, state.docs[0]!);
    expect(state.includedCount).toBe(1);
    expect(state.totalContentTokens).toBe(secondLength);
    expect(state.df.get("silver")).toBe(1);
    expect(state.postings.get("silver")).toEqual(new Set([1]));
    expect(state.postings.has("moonhome")).toBe(false);
    expect(state.titleAliasVocab.has("moonhome")).toBe(false);
    expect(state.idToSlot.has("first")).toBe(false);
    removeDocFromIndex(state, state.docs[1]!);
    expect(state.includedCount).toBe(0);
    expect(state.totalContentTokens).toBe(0);
    expect(state.df.size).toBe(0);
  });

  it("stamps disallowed records without tokenising their private content", () => {
    const hidden = makeEntity({ visibility: "hidden", content: "Private" });
    const deps = {
      vault: makeVault([hidden]),
      secrecyPolicy: "player-visible" as const,
    };
    const state = getOrCreateIncrementalState([hidden], deps);
    expect(indexSingleDoc(state, 0, hidden, deps)).toEqual({
      tokenizedChars: 0,
    });
    expect(state.docs[0]).toMatchObject({
      allowed: false,
      contentTokens: [],
      titleTokens: [],
    });
    expect(state.includedCount).toBe(0);
    expect(state.postings.size).toBe(0);
    removeDocFromIndex(state, state.docs[0]!);
    expect(state.idToSlot.size).toBe(0);
  });
});
