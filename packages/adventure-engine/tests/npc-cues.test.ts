import { describe, expect, it } from "bun:test";
import { visiblePatchSchema } from "../src/schemas";
import {
  applyCompletedTurn,
  detectHiddenLeakage,
  parseAdventureSession,
} from "../src";
import { meta, proposal, session } from "./reducer-fixtures";

describe("NPC visual cues", () => {
  const patch = (cues: string[]) => {
    const empty = { add: [], update: [], removeIds: [] };
    return {
      objectives: empty,
      activeCharacters: {
        ...empty,
        add: [{ text: "An official", source: "provisional", cues }],
      },
      knownFacts: empty,
      relationships: empty,
    };
  };

  it("preserves sixteen descriptive cues and rejects a seventeenth", () => {
    const cues = [
      "human",
      "official",
      "female",
      "adult",
      "uniform",
      "silver hair",
      "scar",
      "glasses",
      "tall",
      "stern",
      "satchel",
      "space-station",
      "corridor",
      "fluorescent",
      "tense",
      "night",
    ];
    const result = visiblePatchSchema.parse(patch(cues));
    expect(result.activeCharacters.add[0]?.cues).toEqual(cues);
    expect(
      visiblePatchSchema.safeParse(patch([...cues, "boots"])).success,
    ).toBe(false);
  });
});

it("round-trips twelve cues across categories through a committed turn and preserves them on an omitted update", () => {
  const cues = [
    "elf",
    "ranger",
    "female",
    "adult",
    "scarred",
    "hooded",
    "silver hair",
    "uniform",
    "bow",
    "woodland",
    "misty",
    "dusk",
  ];
  const p = proposal();
  p.visiblePatch.activeCharacters.add = [
    { text: "Ari, an elven ranger.", source: "provisional", cues },
  ];
  let sequence = 0;
  const id = () => `generated-${++sequence}`;
  const first = applyCompletedTurn(session(), p, meta, meta.now, id);
  expect(first.ok).toBe(true);
  if (!first.ok) return;
  const saved = parseAdventureSession(JSON.parse(JSON.stringify(first.value)));
  const fact = saved.visibleState.activeCharacters[0]!;
  expect(fact.cues).toEqual(cues);
  expect(saved.turns[0]?.visiblePatch.activeCharacters.add[0]?.cues).toEqual(
    cues,
  );
  const update = proposal();
  update.visiblePatch.activeCharacters.update = [
    { id: fact.id, text: "Ari waits.", source: "provisional" },
  ];
  const next = applyCompletedTurn(
    saved,
    update,
    { ...meta, turnId: "turn-2", inputId: "input-2" },
    meta.now,
    id,
  );
  expect(next.ok).toBe(true);
  if (next.ok) {
    expect(next.value.visibleState.activeCharacters[0]?.cues).toEqual(cues);
    expect(
      next.value.turns.at(-1)?.visiblePatch.activeCharacters.update[0]?.cues,
    ).toEqual(cues);
  }
});

it("does not allow a hidden secret in a visible cue", () => {
  const s = session();
  const secret = "The violet crown is stolen";
  s.hiddenState.secrets = [{ id: "secret-1", text: secret, status: "hidden" }];
  const p = proposal();
  p.visiblePatch.activeCharacters.add = [
    { text: "Ari", source: "provisional", cues: [secret] },
  ];
  expect(detectHiddenLeakage(s, p).length).toBeGreaterThan(0);
  expect(applyCompletedTurn(s, p, meta).ok).toBe(false);
});

it("round-trips explicit creature artwork type and eight bounded visible cues", () => {
  const cues = [
    "spider",
    "giant",
    "many-legged",
    "cave",
    "armoured",
    "beast",
    "black hair",
    "web-spinner",
  ];
  const p = proposal();
  p.visiblePatch.activeCharacters.add = [
    {
      text: "A giant spider",
      source: "provisional",
      visualSubject: "monster",
      cues,
    },
  ];
  expect(visiblePatchSchema.safeParse(p.visiblePatch).success).toBe(true);
  expect(
    visiblePatchSchema.safeParse({
      ...p.visiblePatch,
      activeCharacters: {
        ...p.visiblePatch.activeCharacters,
        add: [
          {
            ...p.visiblePatch.activeCharacters.add[0],
            visualSubject: "secret",
          },
        ],
      },
    }).success,
  ).toBe(false);
  let n = 0;
  const id = () => `creature-${++n}`;
  const first = applyCompletedTurn(session(), p, meta, meta.now, id);
  expect(first.ok).toBe(true);
  if (!first.ok) return;
  const saved = parseAdventureSession(JSON.parse(JSON.stringify(first.value)));
  const f = saved.visibleState.activeCharacters[0]!;
  expect(f).toMatchObject({ visualSubject: "monster", cues });
  expect(saved.turns[0]?.visiblePatch.activeCharacters.add[0]).toMatchObject({
    visualSubject: "monster",
    cues,
  });
  const update = proposal();
  update.visiblePatch.activeCharacters.update = [
    { id: f.id, text: "It watches", source: "provisional" },
  ];
  const next = applyCompletedTurn(
    saved,
    update,
    { ...meta, turnId: "turn-2", inputId: "input-2" },
    meta.now,
    id,
  );
  expect(next.ok).toBe(true);
  if (next.ok)
    expect(next.value.visibleState.activeCharacters[0]).toMatchObject({
      visualSubject: "monster",
      cues,
    });
});
