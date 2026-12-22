import { describe, expect, it } from "vitest";
import type { TurnArtworkReveal } from "#lib/services/adventure/artwork/turn-artwork-reveals.js";
import { projectArtworkByTurn } from "./solo-player-artwork.js";
import {
  playerSession,
  playerTurn,
  playerGuard,
} from "./solo-player-test-fixtures.js";

describe("player artwork", () => {
  it("projects known characters, sanitizes metadata and ignores unknown turns and people", () => {
    const session = playerSession();
    session.turns = [playerTurn()];
    const selection = {
      kind: "vault" as const,
      name: "Hidden alias",
      image: "orin.png",
      alt: "Secret Dock",
      subjectKey: "person:orin",
      description: "Private details",
    };
    const reveal: TurnArtworkReveal = {
      npcs: [
        { id: "orin", name: "Orin", reason: "entered", selection },
        { id: "unknown", name: "Stranger", reason: "entered", selection },
      ],
    };
    const people = [
      {
        id: "orin",
        name: "Orin",
        aliases: [],
        linkedFactIds: [],
        presentHere: true,
      },
    ];
    const projected = projectArtworkByTurn(
      session,
      new Map([
        [1, reveal],
        [99, reveal],
      ]),
      people,
      [],
      (text) => text.includes("Secret Dock"),
      playerGuard(),
    );
    expect(Object.keys(projected)).toEqual(["1"]);
    expect(projected[1].npcs).toEqual([
      {
        id: "orin",
        kind: "npc",
        name: "Orin",
        alt: "Orin",
        title: "Orin",
        selection: {
          kind: "vault",
          name: "Orin",
          image: "orin.png",
          alt: "Orin",
          subjectKey: "person:orin",
        },
      },
    ]);
    expect(selection.description).toBe("Private details");
  });
  it("does not emit empty or uncommitted artwork", () => {
    const session = playerSession();
    expect(
      projectArtworkByTurn(session, null, [], [], () => false, playerGuard()),
    ).toEqual({});
    session.turns = [playerTurn()];
    expect(
      projectArtworkByTurn(
        session,
        new Map([[1, { npcs: [] }]]),
        [],
        [],
        () => false,
        playerGuard(),
      ),
    ).toEqual({});
  });
});
