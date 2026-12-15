import { describe, expect, it } from "vitest";
import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
import {
  selectPresentNpcPortrait,
  type ArtworkNpcSession,
} from "./npc-portrait-selection";
import { summarizeArtworkCues } from "./artwork-cue-summary";

const locationAsset = {
  id: "loc-fantasy-river-01",
  version: 1,
  type: "location",
  genres: ["fantasy"],
  primaryCues: ["river"],
  settingCues: [],
  moodCues: [],
  timeCues: [],
  excludes: [],
  alt: "River crossing",
  variants: { display: { sha256: "a".repeat(64) } },
  provenance: { attribution: "Artist" },
  review: { status: "approved" },
} as unknown as ArtworkAsset;

describe("summarizeArtworkCues", () => {
  it("omits visible entity names from unmapped telemetry cues", () => {
    const summary = summarizeArtworkCues(
      {
        vaultId: "v1",
        currentPlaceId: "p1",
        places: [
          { id: "p1", name: "Kettleford", cues: ["Kettleford", "salt garden"] },
        ],
        visibleState: {
          activeCharacters: [
            {
              id: "npc-1",
              text: "Mira Vale, a wary traveller.",
              cues: ["Mira Vale", "ledger-keeper"],
              source: "provisional",
              placeId: "p1",
            },
          ],
        },
      },
      "v1",
      {},
      true,
      "fantasy",
      [],
    );

    expect(summary?.place?.unmappedCues).toEqual(["salt garden"]);
    expect(summary?.npcs[0]?.unmappedCues).toEqual([]);
    expect(summary?.npcs[0]?.cues).toEqual(["ledger-keeper", "traveller"]);
  });

  it("omits a name cue embedded in a longer visible fact", () => {
    const summary = summarizeArtworkCues(
      {
        vaultId: "v1",
        visibleState: {
          activeCharacters: [
            {
              id: "npc-1",
              text: "Mira Vale is waiting by the old mill",
              cues: ["Mira Vale", "old mill", "ledger-keeper"],
              source: "provisional",
            },
          ],
        },
      },
      "v1",
      {},
      true,
      "fantasy",
      [],
    );

    expect(summary?.npcs[0]?.unmappedCues).toEqual([]);
    expect(summary?.npcs[0]?.cues).toEqual(["ledger-keeper"]);
  });

  it("reports place and NPC cues with their catalogue match or missing status", () => {
    const summary = summarizeArtworkCues(
      {
        vaultId: "v1",
        currentPlaceId: "p1",
        places: [
          {
            id: "p1",
            name: "Kettleford",
            sourceRecordId: "kettleford",
            cues: ["village", "river", "busy"],
          },
        ],
        visibleState: {
          activeCharacters: [
            {
              id: "npc-1",
              text: "Mill apprentice, a wary worker and human.",
              source: "provisional",
              placeId: "p1",
            },
          ],
        },
      },
      "v1",
      {},
      true,
      "fantasy",
      [locationAsset],
    );

    expect(summary).toMatchObject({
      genre: "fantasy",
      atmosphere: {
        cues: expect.arrayContaining(["busy"]),
        unmappedCues: [],
        match: null,
      },
      place: {
        name: "Kettleford",
        cues: ["river", "village", "busy"],
        unmappedCues: [],
        match: null,
        candidateId: "loc-fantasy-river-01",
        reason: "missing-source",
        subjectKey: "entity:kettleford",
      },
      npcs: [
        {
          name: "Mill apprentice",
          cues: ["worker", "human"],
          unmappedCues: [],
          demographicCues: [],
          match: null,
          candidateId: null,
          reason: "no-match",
          subjectKey: "person:npc-1",
        },
      ],
    });
  });

  it("returns null outside the active vault", () => {
    expect(
      summarizeArtworkCues(
        { vaultId: "v1", places: [] },
        "v2",
        {},
        true,
        "fantasy",
        [locationAsset],
      ),
    ).toBeNull();
  });

  it("passes the active theme to currentPlaceSelection when automatic is absent", () => {
    const neutralAsset = {
      ...locationAsset,
      id: "loc-neutral-river-01",
      genres: ["neutral"],
    } as unknown as ArtworkAsset;

    const summary = summarizeArtworkCues(
      {
        vaultId: "v1",
        currentPlaceId: "p1",
        places: [{ id: "p1", name: "Riverford", cues: ["river"] }],
      },
      "v1",
      {},
      true,
      "fantasy",
      [neutralAsset, locationAsset],
    );

    expect(summary?.place?.match).toBe("loc-fantasy-river-01");
  });

  it("summarizes scene, atmosphere, and Creature/monster entries separately from NPCs", () => {
    const summary = summarizeArtworkCues(
      {
        vaultId: "v1",
        currentPlaceId: "p1",
        places: [
          {
            id: "p1",
            name: "Flooded Crypt",
            cues: ["ruins", "ominous", "night"],
          },
        ],
        visibleState: {
          situation: {
            id: "situation-1",
            text: "Exploring dark ruins at night in the rain.",
            source: "provisional",
            cues: ["ominous", "night", "rain"],
          },
          activeCharacters: [
            {
              id: "m1",
              text: "Salt Stalker, a blind reef aberration.",
              source: "canonical",
              sourceRecordId: "ent-monster-1",
              cues: ["monster", "salt-stalker"],
            },
            {
              id: "c1",
              text: "Ivenna Surr, human scholar.",
              source: "provisional",
              cues: ["human", "scholar"],
            },
          ],
        },
      },
      "v1",
      {
        "ent-monster-1": {
          id: "ent-monster-1",
          type: "creature",
          title: "Salt Stalker",
          aliases: ["Salt-Stalker"],
        },
      },
      true,
      "fantasy",
      [locationAsset],
    );

    expect(summary?.atmosphere).toMatchObject({
      cues: expect.arrayContaining(["ominous", "night", "rain"]),
      unmappedCues: [],
      match: null,
    });
    expect(summary?.scene?.cues).toContain("ruins");
    expect(summary?.scene?.cues).toContain("night");
    expect(summary?.npcs.map((n) => n.name)).toEqual(["Ivenna Surr"]);
    expect(summary?.monsters).toMatchObject([
      {
        name: "Salt Stalker",
        cues: ["creature"],
        unmappedCues: [],
        match: null,
      },
    ]);
    expect(summary?.monsters?.[0]?.unmappedCues).not.toContain("salt stalker");
    expect(summary?.monsters?.[0]?.unmappedCues).not.toContain("salt-stalker");
  });
});

describe("shared resolution", () => {
  const npcAsset = {
    ...locationAsset,
    id: "npc-scholar",
    type: "npc",
    primaryCues: ["scholar"],
  } as ArtworkAsset;
  const session: ArtworkNpcSession = {
    vaultId: "v1",
    currentPlaceId: "p1",
    places: [{ id: "p1", name: "River", cues: ["river"] }],
    people: [
      {
        id: "person-1",
        name: "Mira",
        aliases: ["The Scribe"],
        linkedFactIds: ["one", "two"],
        sourceRecordId: "private-entity",
      },
    ],
    visibleState: {
      activeCharacters: [
        {
          id: "one",
          text: "Mira waits.",
          source: "canonical",
          personId: "person-1",
          placeId: "p1",
        },
        {
          id: "two",
          text: "The Scribe speaks.",
          source: "canonical",
          personId: "person-1",
          placeId: "p1",
        },
        {
          id: "remote",
          text: "Mira is a wizard.",
          source: "provisional",
          placeId: "elsewhere",
        },
      ],
      knownFacts: [
        {
          id: "known",
          text: "Mira is a human.",
          source: "provisional",
          personId: "person-1",
          placeId: "p1",
        },
        {
          id: "hidden",
          text: "Mira is a witch.",
          source: "provisional",
          placeId: "elsewhere",
        },
      ],
    },
  };
  const entities = {
    "private-entity": {
      id: "private-entity",
      title: "Mira",
      labels: ["scholar"],
      image: "private/mira.webp",
    },
  };

  it("aggregates one visible subject and reports the effective private choice, not its candidate", () => {
    const portrait = selectPresentNpcPortrait(
      session,
      "v1",
      entities,
      true,
      "fantasy",
      [npcAsset],
    );
    const summary = summarizeArtworkCues(
      session,
      "v1",
      entities,
      true,
      "fantasy",
      [npcAsset],
    );
    expect(portrait?.kind).toBe("vault");
    expect(summary?.npcs).toHaveLength(1);
    expect(summary?.npcs[0]).toMatchObject({
      subjectKey: portrait?.subjectKey,
      cues: expect.arrayContaining(["scholar", "human"]),
      candidateId: npcAsset.id,
      match: "vault:custom",
      reason: "vault-image",
    });
    expect(summary?.npcs[0]?.cues).not.toContain("witch");
    expect(summary?.npcs[0]?.cues).not.toContain("wizard");
    expect(JSON.stringify(summary)).not.toContain("private/mira.webp");
  });

  it("distinguishes stale and missing sources and disabled artwork from true gaps", () => {
    const missing = summarizeArtworkCues(session, "v1", {}, true, "fantasy", [
      npcAsset,
    ]);
    expect(missing?.npcs[0]).toMatchObject({
      reason: "missing-source",
      match: null,
    });
    const stale = summarizeArtworkCues(
      session,
      "v1",
      { "private-entity": { id: "other", ...{ labels: ["scholar"] } } },
      true,
      "fantasy",
      [npcAsset],
    );
    expect(stale?.npcs[0]).toMatchObject({
      reason: "invalid-source",
      match: null,
      candidateId: null,
    });
    const disabled = summarizeArtworkCues(
      session,
      "v1",
      entities,
      false,
      "fantasy",
      [npcAsset, locationAsset],
    );
    expect(disabled).toMatchObject({
      reportingDisabled: true,
      place: { reason: "disabled", match: null },
      npcs: [{ reason: "disabled", match: null }],
    });
  });
});

it("does not mix explicitly identified people who share a name", () => {
  const session: ArtworkNpcSession = {
    vaultId: "v1",
    people: [
      {
        id: "first",
        name: "Morgan",
        aliases: [],
        linkedFactIds: [],
        sourceRecordId: "record-first",
      },
      { id: "second", name: "Morgan", aliases: [], linkedFactIds: [] },
    ],
    visibleState: {
      activeCharacters: [
        {
          id: "one",
          personId: "first",
          text: "Morgan, smith",
          source: "canonical",
          cues: ["secret-alias"],
        },
        {
          id: "two",
          personId: "second",
          text: "Morgan, wizard",
          source: "provisional",
        },
      ],
    },
  };
  const summary = summarizeArtworkCues(
    session,
    "v1",
    { "record-first": { id: "record-first", aliases: ["Secret Alias"] } },
    true,
    "fantasy",
    [],
  );
  expect(summary?.npcs).toHaveLength(2);
  expect(summary?.npcs[0]?.cues).toContain("smith");
  expect(summary?.npcs[0]?.cues).not.toContain("wizard");
  expect(summary?.npcs[0]?.unmappedCues).not.toContain("secret-alias");
  expect(summary?.npcs[1]?.cues).toContain("wizard");
  expect(summary?.npcs[1]?.cues).not.toContain("smith");
});
