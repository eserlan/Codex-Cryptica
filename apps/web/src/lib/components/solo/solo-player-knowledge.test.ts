import { describe, expect, it } from "vitest";
import {
  buildCommittedCorpus,
  projectProvisionalFacts,
  projectKnownPeople,
  collectAllowedPlaceIds,
  projectKnownPlaces,
  projectStateFacts,
  collectBlockedTerms,
} from "./solo-player-knowledge.js";
import { createTokenMatcher } from "./solo-player-text.js";
import { playerSession, playerGuard } from "./solo-player-test-fixtures.js";

describe("player knowledge", () => {
  it("includes visible facts and safe state text while excluding hidden and superseded facts", () => {
    const session = playerSession();
    session.provisionalFacts = [
      {
        id: "visible",
        kind: "clue",
        name: "Bell",
        summary: "A brass bell",
        visibility: "player-visible",
      },
      {
        id: "hidden",
        kind: "clue",
        name: "Secret bell",
        summary: "Hidden chamber",
        visibility: "gm-only",
      },
      {
        id: "old",
        kind: "clue",
        name: "Old bell",
        summary: "Replaced",
        visibility: "player-visible",
        supersededById: "visible",
      },
    ];
    session.visibleState.knownFacts = [
      { id: "safe", text: "A ferry arrives", source: "provisional" },
      { id: "secret", text: "Hidden destination", source: "provisional" },
    ];
    const facts = projectProvisionalFacts(session, playerGuard());
    expect(facts.map((fact) => fact.id)).toEqual(["visible"]);
    expect(
      projectStateFacts(session.visibleState.knownFacts, playerGuard()),
    ).toEqual([{ id: "safe", text: "A ferry arrives" }]);
    const corpus = buildCommittedCorpus(
      "the quay",
      session,
      facts,
      playerGuard(),
    );
    expect(corpus).toContain("the quay");
    expect(corpus).toContain("a brass bell");
    expect(corpus).toContain("a ferry arrives");
    expect(corpus).not.toContain("hidden");
    expect(corpus).not.toContain("replaced");
  });
  it("requires knowledge of people, places and aliases and collects unrevealed terms", () => {
    const session = playerSession();
    session.people = [
      {
        id: "orin",
        name: "Orin",
        aliases: ["Ferryman", "Night Broker"],
        linkedFactIds: ["visible", "hidden"],
      },
      {
        id: "stranger",
        name: "Stranger",
        aliases: [],
        linkedFactIds: ["hidden"],
      },
    ];
    session.places = [
      { id: "quay", name: "Stone Quay", aliases: ["Old Pier", "Secret Dock"] },
      { id: "vault", name: "Future Vault", aliases: [] },
    ];
    session.currentPlaceId = "quay";
    const mentions = createTokenMatcher("orin the ferryman visits old pier");
    const people = projectKnownPeople(
      session,
      new Set(["visible"]),
      [],
      mentions,
      playerGuard(),
    );
    expect(people).toEqual([
      {
        id: "orin",
        name: "Orin",
        aliases: ["Ferryman"],
        linkedFactIds: ["visible"],
        presentHere: false,
      },
    ]);
    const allowed = collectAllowedPlaceIds(session, mentions);
    expect([...allowed]).toEqual(["quay"]);
    expect(
      projectKnownPlaces(session, allowed, mentions, playerGuard()),
    ).toEqual([
      {
        id: "quay",
        name: "Stone Quay",
        aliases: ["Old Pier"],
        isCurrent: true,
      },
    ]);
    expect(collectBlockedTerms(session, allowed, mentions)).toEqual(
      expect.arrayContaining(["secret dock", "future vault", "night broker"]),
    );
  });
});
