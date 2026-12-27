import { describe, expect, it } from "vitest";
import { ProposerDraftStore, proposerDraft } from "./proposer-draft.svelte.js";

describe("ProposerDraftStore", () => {
  it("starts with no draft entity", () => {
    const store = new ProposerDraftStore();
    expect(store.draftEntity).toBeNull();
    expect(proposerDraft.draftEntity).toBeNull();
  });

  it("sets and clears a draft entity", () => {
    const store = new ProposerDraftStore();
    store.setDraftEntity({
      title: "The Red Ledger",
      content: "Found beneath the watchtower.",
      type: "item",
    });

    expect(store.draftEntity).toEqual({
      title: "The Red Ledger",
      content: "Found beneath the watchtower.",
      type: "item",
    });

    store.clearDraftEntity();
    expect(store.draftEntity).toBeNull();
  });

  it("promotes content to a rumor draft and supports clearing via setDraftEntity(null)", () => {
    const store = new ProposerDraftStore();
    store.promoteToRumor("The harbor master bribes the smugglers.");

    expect(store.draftEntity).toEqual({
      title: "New Rumor",
      content: "The harbor master bribes the smugglers.",
      type: "rumor",
    });

    store.setDraftEntity(null);
    expect(store.draftEntity).toBeNull();
  });

  it("keeps instances isolated from the shared singleton", () => {
    const local = new ProposerDraftStore();
    local.promoteToRumor("Isolated rumor");
    expect(proposerDraft.draftEntity).toBeNull();
  });
});
