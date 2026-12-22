import { describe, expect, it } from "vitest";
import {
  partitionVisualCues,
  projectEnvironmentVisualCues,
} from "@codex/adventure-artwork-engine";
import {
  applyCompletedTurn,
  buildAdventurePrompt,
  buildAdventureRecap,
  isHere,
  MAX_PLACES,
  MAX_VISUAL_CUES,
  parseAdventureSession,
  parseTurnProposal,
  projectVisibleState,
  type AdventureSession,
  type CompletedTurnProposal,
} from "../src";
import { enrichPlaceCues } from "../src/place-visual-cues";
import { meta, proposal, session } from "./reducer-fixtures";

let counter = 0;
const nextId = () => `gen-${++counter}`;

const fact = (id: string, text: string, placeId?: string) => ({
  id,
  text,
  source: "provisional" as const,
  ...(placeId ? { placeId } : {}),
});

/** A session standing in the lower village with people and facts in two places. */
function placedSession(): AdventureSession {
  const s = session();
  s.places = [
    { id: "p-high", name: "Tiny village" },
    { id: "p-low", name: "Lower village", relation: "below Tiny village" },
  ];
  s.currentPlaceId = "p-low";
  s.visibleState.activeCharacters = [
    fact("c-orra", "Orra the keeper", "p-low"),
    fact("c-pell", "Pell the drinker", "p-low"),
    fact("c-mara", "Mara the traveller", "p-high"),
  ];
  s.visibleState.knownFacts = [
    fact("f-ale", "The alehouse is warm", "p-low"),
    fact("f-bake", "Sela bakes", "p-high"),
    fact("f-free", "It is autumn"),
  ];
  return s;
}

function turn(overrides: Partial<CompletedTurnProposal> = {}) {
  return { ...proposal(), ...overrides };
}

function commit(s: AdventureSession, p: CompletedTurnProposal) {
  const result = applyCompletedTurn(s, p, meta, meta.now, nextId);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.value;
}

describe("moving between places", () => {
  it("records a new place, makes it current and tags facts added in the move turn", () => {
    const next = turn({
      moveTo: { name: "Tiny village", relation: "up the track" },
    });
    next.visiblePatch.knownFacts.add = [
      {
        text: "A child carries kindling",
        source: "provisional",
        placeId: "p-high",
      },
    ];
    const after = commit(session(), next);
    const place = after.places?.at(-1);
    expect(place).toMatchObject({
      name: "Tiny village",
      relation: "up the track",
    });
    expect(after.currentPlaceId).toBe(place?.id);
    expect(after.visibleState.knownFacts[0]?.placeId).toBe(place?.id);
  });

  it("reuses a known place by id and by name regardless of case and spacing", () => {
    const byId = commit(
      placedSession(),
      turn({ moveTo: { placeId: "p-high" } }),
    );
    expect(byId.currentPlaceId).toBe("p-high");
    expect(byId.places).toHaveLength(2);
    const byName = commit(
      placedSession(),
      turn({ moveTo: { name: "  tiny   VILLAGE " } }),
    );
    expect(byName.currentPlaceId).toBe("p-high");
    expect(byName.places).toHaveLength(2);
  });

  it("ignores an unknown place id instead of failing the turn", () => {
    const before = placedSession();
    const after = commit(before, turn({ moveTo: { placeId: "nowhere" } }));
    expect(after.currentPlaceId).toBe("p-low");
    expect(after.places).toEqual(before.places);
    expect(after.turns).toHaveLength(1);
  });

  it("falls back to the name when the place id is unknown", () => {
    const known = commit(
      placedSession(),
      turn({ moveTo: { placeId: "nowhere", name: "Tiny village" } }),
    );
    expect(known.currentPlaceId).toBe("p-high");
    expect(known.places).toHaveLength(2);
    const fresh = commit(
      placedSession(),
      turn({ moveTo: { placeId: "nowhere", name: "The mill" } }),
    );
    expect(fresh.places?.at(-1)?.name).toBe("The mill");
    expect(fresh.currentPlaceId).toBe(fresh.places?.at(-1)?.id);
  });

  it("does not fail when the id is another record's id, such as a fact", () => {
    const after = commit(
      placedSession(),
      turn({ moveTo: { placeId: "f-ale" } }),
    );
    expect(after.currentPlaceId).toBe("p-low");
  });

  it("leaves people not mentioned in the move turn at the place left behind", () => {
    const next = turn({ moveTo: { placeId: "p-high" } });
    next.visiblePatch.activeCharacters.update = [
      fact("c-pell", "Pell the drinker, now walking with you", "p-low"),
    ];
    const after = commit(placedSession(), next);
    const byId = Object.fromEntries(
      after.visibleState.activeCharacters.map((c) => [c.id, c.placeId]),
    );
    expect(byId).toEqual({
      "c-orra": "p-low",
      "c-pell": "p-high",
      "c-mara": "p-high",
    });
  });

  it("parks unplaced people at the place left behind", () => {
    const s = placedSession();
    s.visibleState.activeCharacters.push(fact("c-old", "Old hand"));
    const after = commit(s, turn({ moveTo: { placeId: "p-high" } }));
    expect(
      after.visibleState.activeCharacters.find((c) => c.id === "c-old")
        ?.placeId,
    ).toBe("p-low");
  });

  it("keeps an updated fact's place when the player has not moved", () => {
    const next = turn();
    next.visiblePatch.knownFacts.update = [
      fact("f-bake", "Sela bakes rye", "p-low"),
    ];
    const after = commit(placedSession(), next);
    expect(
      after.visibleState.knownFacts.find((f) => f.id === "f-bake")?.placeId,
    ).toBe("p-high");
  });

  it("tags new facts with the current place when no move happens", () => {
    const next = turn();
    next.visiblePatch.activeCharacters.add = [
      { text: "A stranger", source: "provisional" },
    ];
    const after = commit(placedSession(), next);
    expect(after.visibleState.activeCharacters.at(-1)?.placeId).toBe("p-low");
  });

  it("does not fail the turn when the place registry is full", () => {
    const s = placedSession();
    s.places = Array.from({ length: MAX_PLACES }, (_, i) => ({
      id: `p-${i}`,
      name: `Place ${i}`,
    }));
    s.currentPlaceId = "p-0";
    const next = turn({ moveTo: { name: "One place too many" } });
    next.visiblePatch.knownFacts.add = [
      { text: "A fact", source: "provisional" },
    ];
    const after = commit(s, next);
    expect(after.places).toHaveLength(MAX_PLACES);
    expect(after.currentPlaceId).toBeUndefined();
    expect(after.visibleState.knownFacts.at(-1)?.placeId).toBeUndefined();
  });

  it("keeps place-tagged state scoped when the player is unplaced at capacity", () => {
    const s = placedSession();
    s.places = Array.from({ length: MAX_PLACES }, (_, i) => ({
      id: `p-${i}`,
      name: `Place ${i}`,
    }));
    delete s.currentPlaceId;
    s.visibleState.activeCharacters = [
      fact("c-away", "A person elsewhere", "p-0"),
      fact("c-global", "A person everywhere"),
    ];
    s.visibleState.knownFacts = [
      fact("f-away", "A fact elsewhere", "p-1"),
      fact("f-global", "A fact everywhere"),
    ];

    const promptState = projectVisibleState(s) as Record<string, any>;
    expect(
      promptState.activeCharacters.map((person: any) => person.id),
    ).toEqual(["c-global"]);
    expect(promptState.knownFacts.map((item: any) => item.id)).toEqual([
      "f-global",
    ]);
    expect(promptState).not.toHaveProperty("currentPlace");
    expect(promptState.elsewhere).toEqual([
      {
        id: "p-0",
        name: "Place 0",
        people: ["A person elsewhere"],
        facts: [],
      },
      {
        id: "p-1",
        name: "Place 1",
        people: [],
        facts: ["A fact elsewhere"],
      },
    ]);

    const recap = buildAdventureRecap(s);
    expect(recap.activeCharacters.map((person) => person.id)).toEqual([
      "c-global",
    ]);
    expect(recap.knownFacts.map((item) => item.id)).toEqual(["f-global"]);
  });

  it("treats a longer variant of a known name as the same place and remembers it", () => {
    const after = commit(
      placedSession(),
      turn({ moveTo: { name: "Tiny village in the high slopes of Nombe" } }),
    );
    expect(after.currentPlaceId).toBe("p-high");
    expect(after.places).toHaveLength(2);
    expect(after.places?.[0]?.aliases).toEqual([
      "Tiny village in the high slopes of Nombe",
    ]);
    const second = applyCompletedTurn(
      after,
      turn({
        moveTo: { name: "the tiny village in the high slopes of nombe" },
      }),
      { ...meta, turnId: "turn-2", inputId: "input-2" },
      meta.now,
      nextId,
    );
    if (!second.ok) throw new Error("Expected turn");
    const again = second.value;
    expect(again.places).toHaveLength(2);
  });

  it("never reuses an existing place id for a new place", () => {
    const ids = ["p-high", "p-fresh"];
    const result = applyCompletedTurn(
      placedSession(),
      turn({ moveTo: { name: "The mill" } }),
      meta,
      meta.now,
      () => ids.shift() ?? "late",
    );
    if (!result.ok) throw new Error("Expected turn");
    expect(result.value.places?.map((place) => place.id)).toEqual([
      "p-high",
      "p-low",
      "p-fresh",
    ]);
    expect(result.value.currentPlaceId).toBe("p-fresh");
  });
});

describe("sessions from before places existed", () => {
  it("parses and commits with no places, and no place data is invented", () => {
    const legacy = session();
    expect(legacy.places).toBeUndefined();
    const after = commit(legacy, turn());
    expect(after.places).toBeUndefined();
    expect(after.currentPlaceId).toBeUndefined();
    expect(after.schemaVersion).toBe(3);
  });

  it("seeds the first place from the world entry when the first move happens", () => {
    const s = session();
    s.worldEntry = {
      version: 1,
      location: { kind: "canonical", recordId: "rec-1", name: "Nombe" },
      intent: "explore",
    };
    const after = commit(s, turn({ moveTo: { name: "Tiny village" } }));
    expect(after.places?.[0]).toMatchObject({
      name: "Nombe",
      sourceRecordId: "rec-1",
    });
    expect(after.places).toHaveLength(2);
  });

  it("seeds from the current location text when there is no world entry", () => {
    const s = session();
    s.visibleState.location = fact("loc", "A crossroads inn");
    s.visibleState.activeCharacters = [fact("c-host", "The host")];
    const after = commit(s, turn({ moveTo: { name: "The market" } }));
    expect(after.places?.[0]?.name).toBe("A crossroads inn");
    expect(
      after.visibleState.activeCharacters.find((c) => c.id === "c-host")
        ?.placeId,
    ).toBe(after.places?.[0]?.id);
  });

  it("round-trips places through a saved session", () => {
    const saved = JSON.parse(JSON.stringify(placedSession()));
    expect(parseAdventureSession(saved).places).toHaveLength(2);
  });
});

describe("move proposal validation", () => {
  const base = () => JSON.parse(JSON.stringify(proposal()));

  it.each([
    ["no placeId or name", {}],
    ["an empty name", { name: "   " }],
    ["an over-long name", { name: "x".repeat(121) }],
    ["an unknown field", { name: "A", extra: true }],
  ])("rejects a move with %s", (_label, moveTo) => {
    expect(() => parseTurnProposal({ ...base(), moveTo })).toThrow();
  });

  it("accepts a move by id or by name", () => {
    expect(() =>
      parseTurnProposal({ ...base(), moveTo: { placeId: "p-1" } }),
    ).not.toThrow();
    expect(() =>
      parseTurnProposal({ ...base(), moveTo: { name: "The mill" } }),
    ).not.toThrow();
  });
});

describe("what the model and the player see", () => {
  it("marks linked places canonical and lists their other names", () => {
    const s = placedSession();
    s.places![0] = {
      ...s.places![0]!,
      sourceRecordId: "r-1",
      aliases: ["The high village"],
    };
    const view = projectVisibleState(s) as Record<string, any>;
    expect(view.knownPlaces[0]).toMatchObject({
      canonical: true,
      aliases: ["The high village"],
    });
    expect(view.knownPlaces[1]).not.toHaveProperty("canonical");
  });

  it("sends here-and-unplaced items in full and the rest as short notes by place", () => {
    const view = projectVisibleState(placedSession()) as Record<string, any>;
    expect(view.activeCharacters.map((c: any) => c.id)).toEqual([
      "c-orra",
      "c-pell",
    ]);
    expect(view.knownFacts.map((f: any) => f.id)).toEqual(["f-ale", "f-free"]);
    expect(view.activeCharacters[0]).not.toHaveProperty("placeId");
    expect(view.currentPlace).toEqual({
      id: "p-low",
      name: "Lower village",
      relation: "below Tiny village",
    });
    expect(view.knownPlaces).toHaveLength(2);
    expect(view.elsewhere).toEqual([
      {
        id: "p-high",
        name: "Tiny village",
        people: ["Mara the traveller"],
        facts: ["Sela bakes"],
      },
    ]);
  });

  it("limits other places to 5 short notes of 120 characters each", () => {
    const s = placedSession();
    s.visibleState.knownFacts = Array.from({ length: 9 }, (_, i) =>
      fact(`f-${i}`, `${"x".repeat(200)}${i}`, "p-high"),
    );
    const view = projectVisibleState(s) as Record<string, any>;
    const notes = view.elsewhere[0].facts as string[];
    expect(notes).toHaveLength(5);
    expect(notes.every((n) => n.length <= 120)).toBe(true);
  });

  it("sends a legacy session with no place registry unchanged", () => {
    const legacy = session();
    expect(projectVisibleState(legacy)).toBe(legacy.visibleState);
  });

  it("puts the projection and the move rule in the prompt", () => {
    const prompt = buildAdventurePrompt({
      session: placedSession(),
      phase: "action",
      playerAction: "Look around",
      anchors: [],
      relevant: [],
    });
    expect(prompt.state).toContain('"currentPlace"');
    expect(prompt.state).not.toContain('Mara the traveller","source');
    expect(prompt.behavior).toContain("set moveTo");
    expect(prompt.behavior).toContain("copied from knownPlaces");
    expect(prompt.behavior).toContain("marked canonical");
    expect(prompt.behavior).toContain(
      "playerCharacter's personality, traits, and situation",
    );
    expect(prompt.behavior).toContain("Present NPCs:");
  });

  it("limits the player's who-is-here list to the current place", () => {
    const recap = buildAdventureRecap(placedSession());
    expect(recap.activeCharacters.map((c) => c.id)).toEqual([
      "c-orra",
      "c-pell",
    ]);
    expect(recap.knownFacts.map((f) => f.id)).toEqual(["f-ale", "f-free"]);
  });

  it("treats unplaced and legacy facts as present everywhere", () => {
    expect(isHere({}, placedSession())).toBe(true);
    expect(isHere({ placeId: "p-high" }, session())).toBe(true);
    expect(isHere({ placeId: "p-high" }, placedSession())).toBe(false);
    const unplaced = placedSession();
    delete unplaced.currentPlaceId;
    expect(isHere({ placeId: "p-high" }, unplaced)).toBe(false);
  });

  it("persists moveTo.cues and placeCues onto Place.cues without overwriting existing cues", () => {
    const start = placedSession();
    const moved = commit(
      start,
      turn({
        moveTo: {
          name: "Oslo Docks",
          cues: ["harbour", "city"],
        },
      }),
    );
    const created = moved.places?.find((p) => p.name === "Oslo Docks");
    expect(created?.cues).toEqual(["harbour", "city"]);

    const withoutOverwriteResult = applyCompletedTurn(
      moved,
      turn({ placeCues: ["ruins", "forest"] }),
      { turnId: "turn-2", inputId: "input-2", now: meta.now },
      meta.now,
      nextId,
    );
    expect(withoutOverwriteResult.ok).toBe(true);
    if (!withoutOverwriteResult.ok) return;
    expect(
      withoutOverwriteResult.value.places?.find((p) => p.id === created?.id)
        ?.cues,
    ).toEqual(["harbour", "city", "ruins", "forest"]);

    const untaggedCurrent = commit(
      start,
      turn({ placeCues: ["village", "valley"] }),
    );
    expect(untaggedCurrent.places?.find((p) => p.id === "p-low")?.cues).toEqual(
      ["village", "valley"],
    );
  });

  it("enriches durable place cues while updating transient context separately across turns", () => {
    const entered = commit(
      placedSession(),
      turn({
        moveTo: {
          name: "Greenwood",
          cues: ["forest", "fog", "dawn", "ambush"],
        },
      }),
    );
    const placeId = entered.currentPlaceId;
    const originalLocation = entered.visibleState.location!;
    expect(entered.places?.find((p) => p.id === placeId)?.cues).toEqual([
      "forest",
    ]);
    expect(originalLocation.cues).toEqual(["fog", "dawn"]);
    expect(entered.turns.at(-1)?.visiblePatch.location?.cues).toEqual([
      "fog",
      "dawn",
    ]);

    const update = applyCompletedTurn(
      entered,
      turn({
        placeCues: ["forests", "wilderness", "night"],
      }),
      { ...meta, turnId: "turn-2", inputId: "input-2" },
      meta.now,
      nextId,
    );
    expect(update.ok).toBe(true);
    if (!update.ok) return;
    const saved = parseAdventureSession(
      JSON.parse(JSON.stringify(update.value)),
    );
    expect(saved.currentPlaceId).toBe(placeId);
    expect(saved.places?.find((p) => p.id === placeId)?.cues).toEqual([
      "forest",
      "wilderness",
    ]);
    expect(saved.visibleState.location).toMatchObject({
      id: originalLocation.id,
      cues: ["night"],
    });
    expect(saved.turns.at(-1)?.visiblePatch.location?.cues).toEqual(["night"]);
    expect(entered.visibleState.location?.cues).toEqual(["fog", "dawn"]);
    expect(projectVisibleState(saved)).toMatchObject({
      currentPlace: { id: placeId, cues: ["forest", "wilderness"] },
    });

    const departed = applyCompletedTurn(
      saved,
      turn({ moveTo: { name: "The Docks", cues: ["harbour"] } }),
      { ...meta, turnId: "turn-3", inputId: "input-3" },
      meta.now,
      nextId,
    );
    expect(departed.ok).toBe(true);
    if (departed.ok)
      expect(departed.value.visibleState.location?.cues).toBeUndefined();
  });

  it("keeps an explicit scene patch and clears context when requested", () => {
    const p = turn({ moveTo: { name: "Greenwood", cues: ["forest", "fog"] } });
    p.visiblePatch.situation = {
      text: "A clearing at dawn where a camp begins.",
      source: "provisional",
      sceneEvent: "camp",
      cues: ["day", "hopeful", "camp"],
    };
    const first = commit(placedSession(), p);
    expect(first.visibleState.situation).toMatchObject({
      cues: ["day", "hopeful", "camp"],
      sceneEvent: "camp",
    });
    expect(first.turns.at(-1)).toMatchObject({
      visiblePatch: { situation: { sceneEvent: "camp" } },
    });
    expect(first.visibleState.location?.cues).toBeUndefined();
    const refresh = turn();
    refresh.visiblePatch.situation = {
      text: "The trail widens",
      source: "provisional",
    };
    const second = applyCompletedTurn(
      first,
      refresh,
      { ...meta, turnId: "turn-2", inputId: "input-2" },
      meta.now,
      nextId,
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.value.visibleState.situation).not.toHaveProperty(
      "sceneEvent",
    );
    expect(second.value.visibleState.situation).toMatchObject({
      cues: ["day", "hopeful"],
    });
    const clear = turn();
    clear.visiblePatch.situation = {
      text: "The trail widens",
      source: "provisional",
      cues: [],
    };
    const third = applyCompletedTurn(
      second.value,
      clear,
      { ...meta, turnId: "turn-3", inputId: "input-3" },
      meta.now,
      nextId,
    );
    expect(third.ok).toBe(true);
    if (third.ok) expect(third.value.visibleState.situation?.cues).toEqual([]);
  });

  it("rejects invalid placeCues or moveTo.cues in turn proposals", () => {
    const base = JSON.parse(JSON.stringify(proposal()));
    expect(() => parseTurnProposal({ ...base, placeCues: ["   "] })).toThrow();
    expect(() =>
      parseTurnProposal({
        ...base,
        moveTo: {
          name: "Too Many Cues",
          cues: Array.from({ length: 17 }, (_, i) => `cue-${i}`),
        },
      }),
    ).toThrow();
  });

  it("synthesises visibleState.location and clears stale situation on moveTo without location/situation patches (#5187)", () => {
    const start = placedSession();
    start.places = [
      { id: "p-lane", name: "The cobbled lane" },
      {
        id: "p-weigh",
        name: "Old weigh-house",
        relation: "by the canal",
        sourceRecordId: "vault-weigh-1",
      },
    ];
    start.currentPlaceId = "p-lane";
    start.visibleState.location = fact(
      "loc-lane",
      "In the cobbled lane",
      "p-lane",
    );
    start.visibleState.situation = fact(
      "sit-lane",
      "Shadows gather near the lane's crooked shutters.",
    );

    const after = commit(
      start,
      turn({
        moveTo: { placeId: "p-weigh" },
        narration: "You slip out of the lane and reach the old weigh-house.",
      }),
    );

    expect(after.currentPlaceId).toBe("p-weigh");
    expect(after.visibleState.location).toMatchObject({
      text: "Old weigh-house (by the canal)",
      source: "canonical",
      sourceRecordId: "vault-weigh-1",
      placeId: "p-weigh",
    });
    expect(after.visibleState.situation).toBeUndefined();
    expect(after.turns[0]?.visiblePatch.location).toEqual(
      after.visibleState.location,
    );
    expect(after.turns[0]?.visiblePatch.situation).toBeNull();
  });

  it("replaces a stale visiblePatch.location pointing to the old place, but retains a consistent richer description", () => {
    const start = placedSession();
    start.visibleState.location = fact("loc-low", "Lower village", "p-low");

    const stalePatchTurn = turn({
      moveTo: { placeId: "p-high" },
    });
    stalePatchTurn.visiblePatch.location = {
      text: "Lower village",
      source: "provisional",
    };
    const replaced = commit(start, stalePatchTurn);
    expect(replaced.currentPlaceId).toBe("p-high");
    expect(replaced.visibleState.location?.text).toBe("Tiny village");
    expect(replaced.visibleState.location?.placeId).toBe("p-high");

    const richPatchTurn = turn({
      moveTo: { placeId: "p-high" },
    });
    richPatchTurn.visiblePatch.location = {
      text: "Tiny village, smoke curling from stone chimneys",
      source: "provisional",
    };
    richPatchTurn.visiblePatch.situation = {
      text: "Villagers pause to watch your arrival.",
      source: "provisional",
    };
    const retained = commit(start, richPatchTurn);
    expect(retained.currentPlaceId).toBe("p-high");
    expect(retained.visibleState.location?.text).toBe(
      "Tiny village, smoke curling from stone chimneys",
    );
    expect(retained.visibleState.location?.placeId).toBe("p-high");
    expect(retained.turns[0]?.visiblePatch.location).toEqual(
      retained.visibleState.location,
    );
    expect(retained.turns[0]?.visiblePatch.location?.placeId).toBe("p-high");
    expect(retained.visibleState.situation?.text).toBe(
      "Villagers pause to watch your arrival.",
    );
  });

  it("does not overwrite visibleState.location or situation on an invalid moveTo or no-move turn", () => {
    const start = placedSession();
    start.visibleState.location = fact("loc-low", "Lower village", "p-low");
    start.visibleState.situation = fact("sit-low", "Rain patters on slate.");

    const invalid = commit(start, turn({ moveTo: { placeId: "unknown-id" } }));
    expect(invalid.currentPlaceId).toBe("p-low");
    expect(invalid.visibleState.location?.text).toBe("Lower village");
    expect(invalid.visibleState.situation?.text).toBe("Rain patters on slate.");

    const noMove = commit(start, turn());
    expect(noMove.currentPlaceId).toBe("p-low");
    expect(noMove.visibleState.location?.text).toBe("Lower village");
    expect(noMove.visibleState.situation?.text).toBe("Rain patters on slate.");
  });

  it("moves escort companions without duplicating identity and keeps recap/projection coherent", () => {
    const start = placedSession();
    start.places = [
      { id: "p-lane", name: "The cobbled lane" },
      { id: "p-weigh", name: "Old weigh-house" },
    ];
    start.currentPlaceId = "p-lane";
    start.people = [
      {
        id: "person-witness",
        name: "Corin",
        aliases: [],
        firstSeenTurnId: "t-0",
      },
    ];
    start.visibleState.location = fact(
      "loc-lane",
      "The cobbled lane",
      "p-lane",
    );
    start.visibleState.activeCharacters = [
      {
        id: "c-witness",
        text: "Corin the witness, clutching his ledger",
        source: "provisional",
        personId: "person-witness",
        placeId: "p-lane",
      },
    ];

    const result = applyCompletedTurn(
      start,
      turn({
        moveTo: { placeId: "p-weigh" },
        narration:
          "Corin the witness walks with you out of the lane and into the old weigh-house.",
      }),
      {
        ...meta,
        playerAction:
          "Leave the lane and take the witness Corin to the old weigh-house.",
      },
      meta.now,
      nextId,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected turn to commit");
    const after = result.value;

    expect(after.currentPlaceId).toBe("p-weigh");
    expect(after.visibleState.location?.text).toBe("Old weigh-house");
    expect(after.visibleState.activeCharacters).toHaveLength(1);
    expect(after.visibleState.activeCharacters[0]?.placeId).toBe("p-weigh");

    const recap = buildAdventureRecap(after);
    expect(recap.location?.text).toBe("Old weigh-house");
    expect(recap.activeCharacters.map((c) => c.personId)).toEqual([
      "person-witness",
    ]);
  });

  it("reuses place registry ID when returning to a previously visited place and preserves legacy sessions", () => {
    const start = placedSession();
    start.visibleState.location = fact("loc-low", "Lower village", "p-low");

    const atHigh = commit(start, turn({ moveTo: { placeId: "p-high" } }));
    expect(atHigh.currentPlaceId).toBe("p-high");
    expect(atHigh.visibleState.location?.text).toBe("Tiny village");

    const backResult = applyCompletedTurn(
      atHigh,
      turn({ moveTo: { name: "Lower village" } }),
      { turnId: "turn-2", inputId: "input-2", now: meta.now },
      meta.now,
      nextId,
    );
    expect(backResult.ok).toBe(true);
    if (!backResult.ok) throw new Error("Expected return turn");
    expect(backResult.value.currentPlaceId).toBe("p-low");
    expect(backResult.value.places).toHaveLength(2);
    expect(backResult.value.visibleState.location?.text).toBe(
      "Lower village (below Tiny village)",
    );
  });

  it("enriches places with non-overlapping durable cues, preserves hybrid interior+exterior, and caps at MAX_VISUAL_CUES", () => {
    const refined = enrichPlaceCues(
      { id: "p-post", name: "Post-house", cues: ["post-house"] },
      ["bridge", "arch", "post-house", "ambush", "fog"],
    );
    expect(refined.cues).toEqual(["post-house", "bridge", "arch"]);

    const hybridSameCall = enrichPlaceCues(
      { id: "p-yard", name: "Covered Yard" },
      ["courtyard", "interior", "exterior"],
    );
    expect(hybridSameCall.cues).toEqual(["courtyard", "interior", "exterior"]);

    const hybridAddedLater = enrichPlaceCues(
      { id: "p-bridge", name: "Covered Bridge", cues: ["bridge", "interior"] },
      ["exterior", "river"],
    );
    expect(hybridAddedLater.cues).toEqual([
      "bridge",
      "interior",
      "exterior",
      "river",
    ]);

    const capped = enrichPlaceCues(
      { id: "p-cap", name: "Sprawling Ruins", cues: ["ruins"] },
      Array.from({ length: 20 }, (_, i) => `feature-${i}`),
    );
    expect(capped.cues).toHaveLength(MAX_VISUAL_CUES);
  });

  it("projects multi-word refined place cues and merged atmosphere cues across adventure-engine and adventure-artwork-engine", () => {
    const turn1 = commit(
      placedSession(),
      turn({
        moveTo: {
          name: "Old Post-House",
          cues: ["stone bridge", "interior"],
        },
      }),
    );
    const placeId = turn1.currentPlaceId!;

    const refineProposal = turn({
      placeCues: ["exterior", "covered-arch", "ambush"],
    });
    refineProposal.visiblePatch.location = {
      text: "Old Post-House, by the stone bridge",
      source: "provisional",
      cues: ["dusk"],
    };
    refineProposal.visiblePatch.situation = {
      text: "Mist rises off the canal.",
      source: "provisional",
      cues: ["mist"],
    };
    const turn2 = applyCompletedTurn(
      turn1,
      refineProposal,
      { ...meta, turnId: "turn-2", inputId: "input-2" },
      meta.now,
      nextId,
    );
    expect(turn2.ok).toBe(true);
    if (!turn2.ok) return;

    const currentPlace =
      turn2.value.places?.find((p) => p.id === placeId) ?? null;
    expect(currentPlace?.cues).toEqual([
      "stone bridge",
      "interior",
      "exterior",
      "covered-arch",
    ]);

    const env = projectEnvironmentVisualCues(
      currentPlace,
      turn2.value.visibleState,
    );
    expect(env.atmosphere).toMatchObject({
      rawCues: ["mist", "dusk"],
      cues: {
        timeCues: ["fog", "dusk"],
        settingCues: ["interior", "exterior"],
      },
    });
    const locationCues = partitionVisualCues(
      "location",
      currentPlace?.cues ?? [],
    );
    expect(locationCues.primaryCues).toEqual(["stone-bridge", "covered-arch"]);
    expect(locationCues.settingCues).toEqual(["interior", "exterior"]);
  });
});
