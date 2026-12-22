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
  it("shares sanitization across locations and monsters without changing safe metadata", () => {
    const session = playerSession();
    session.turns = [
      { ...playerTurn(), narration: "Orin watches Stone Quay." },
    ];
    const selection = {
      kind: "vault" as const,
      name: "Stone Quay",
      image: "quay.png",
      alt: "Hidden location",
      subjectKey: "place:quay",
    };
    const reveal: TurnArtworkReveal = {
      location: { name: "Stone Quay", selection },
      npcs: [],
      monsters: [
        {
          id: "orin",
          name: "Orin",
          reason: "entered",
          selection: { ...selection, name: "Orin", alt: "Portrait of Orin" },
        },
      ],
    };
    const output = projectArtworkByTurn(
      session,
      new Map([[1, reveal]]),
      [],
      [],
      () => false,
      playerGuard(),
    );
    expect(output[1].location).toEqual({
      id: "location:1",
      kind: "location",
      name: "Stone Quay",
      alt: "Stone Quay",
      title: "Stone Quay",
      selection: { ...selection, alt: "Stone Quay" },
    });
    expect(output[1].monsters[0]).toMatchObject({
      id: "orin",
      kind: "monster",
      name: "Orin",
      alt: "Portrait of Orin",
      selection: { alt: "Portrait of Orin" },
    });
  });
  it("retains public catalogue scene, atmosphere, and location reveals without leaking blocked names", () => {
    const session = playerSession();
    session.turns = [
      { ...playerTurn(), narration: "Mist settles over the stone bridge." },
    ];
    const makeCatalogueSelection = (
      type: "scene" | "atmosphere" | "location",
      id: string,
      alt: string,
    ) =>
      ({
        kind: "catalogue" as const,
        subjectKey: `${type}:${id}`,
        alt,
        asset: {
          id,
          type,
          genre: "fantasy",
          tags: [],
          review: { status: "approved" },
          provenance: { attribution: "Codex" },
        },
      }) as unknown as NonNullable<TurnArtworkReveal["location"]>["selection"];

    const output = projectArtworkByTurn(
      session,
      new Map([
        [
          1,
          {
            location: {
              name: "Scene illustration",
              selection: makeCatalogueSelection(
                "scene",
                "scene-1",
                "Misty ritual",
              ),
            },
            npcs: [],
          },
        ],
      ]),
      [],
      [],
      () => false,
      playerGuard(),
    );
    expect(output[1].location).toMatchObject({
      kind: "location",
      name: "Scene illustration",
      alt: "Misty ritual",
    });

    const blockedLocation = projectArtworkByTurn(
      session,
      new Map([
        [
          1,
          {
            location: {
              name: "Secret Vault",
              selection: makeCatalogueSelection(
                "location",
                "loc-1",
                "Secret Vault",
              ),
            },
            npcs: [],
          },
        ],
      ]),
      [],
      [],
      (text) => text.includes("Secret Vault"),
      playerGuard(),
    );
    expect(blockedLocation[1].location).toMatchObject({
      kind: "location",
      name: "Location illustration",
      alt: "Location illustration",
    });

    const atmosphere = projectArtworkByTurn(
      session,
      new Map([
        [
          1,
          {
            location: {
              name: "Atmosphere illustration",
              selection: makeCatalogueSelection("atmosphere", "atmo-1", "Mist"),
            },
            npcs: [],
          },
        ],
      ]),
      [],
      [],
      () => false,
      playerGuard(),
    );
    expect(atmosphere[1].location).toMatchObject({
      kind: "location",
      name: "Atmosphere illustration",
      alt: "Mist",
    });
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
