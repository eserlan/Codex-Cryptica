import { describe, expect, it } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import type { StateFact } from "@codex/adventure-engine";
import { summarizeArtworkCues } from "./artwork-cue-summary";
import {
  selectPresentNpcPortrait,
  type ArtworkNpcEntity,
} from "./npc-portrait-selection";

const fact = (text: string, props: Partial<StateFact> = {}): StateFact => ({
  id: text,
  text,
  source: "provisional",
  ...props,
});
const summarize = (
  facts: StateFact[],
  entities: Record<string, ArtworkNpcEntity> = {},
  knownFacts: StateFact[] = [],
) =>
  summarizeArtworkCues(
    {
      vaultId: "v",
      currentPlaceId: "here",
      places: [
        { id: "here", name: "Forest" },
        { id: "away", name: "Town" },
      ],
      visibleState: { activeCharacters: facts, knownFacts },
    },
    "v",
    entities,
    true,
    "fantasy",
    seedArtwork,
  )!;

describe("present creature artwork demand", () => {
  it.each([
    ["A wolf stands before you", ["wolf"]],
    ["A giant spider blocks the door", ["spider", "giant"]],
    ["An ooze rises", ["ooze"]],
    ["A skeleton rattles forward", ["skeleton"]],
    ["A dragon circles overhead", ["dragon"]],
  ])("detects %s independently of hostility or a name", (text, cues) => {
    const summary = summarize([fact(text)]);
    expect(summary.npcs).toEqual([]);
    expect(summary.monsters).toHaveLength(1);
    expect(summary.monsters?.[0]).toMatchObject({ cues, match: null });
  });
  it("keeps humanoid NPCs and references to monsters separate", () => {
    const summary = summarize([
      fact("Orel, a goblin merchant", { cues: ["goblin", "merchant"] }),
      fact("An orc scholar studies a dragon", { cues: ["orc", "scholar"] }),
    ]);
    expect(summary.npcs).toHaveLength(2);
    expect(summary.monsters).toBeUndefined();
  });
  it("does not emit demand for rumours or absent and negated subjects", () => {
    const summary = summarize(
      [
        fact("A wolf is not here", { cues: ["wolf"] }),
        fact("A rumour of a dragon", { cues: ["dragon"] }),
        fact("No spider is present", { cues: ["spider"] }),
        fact("An ooze appears", { cues: ["ooze"], placeId: "away" }),
      ],
      {},
      [fact("A skeleton hides in the crypt", { cues: ["skeleton"] })],
    );
    expect(summary.monsters).toBeUndefined();
    expect(summary.npcs).toHaveLength(0);
  });
  it("deduplicates canonical creature facts and uses reviewed metadata for an unknown visible name", () => {
    const summary = summarize(
      [
        fact("Fang", { id: "a", source: "canonical", sourceRecordId: "r" }),
        fact("Fang snarls", {
          id: "b",
          source: "canonical",
          sourceRecordId: "r",
        }),
      ],
      {
        r: {
          id: "r",
          type: "creature",
          labels: ["wolf", "beast", "SecretCampaignName"],
        },
      },
    );
    expect(summary.monsters).toHaveLength(1);
    expect(summary.monsters?.[0]?.cues).toEqual(["wolf", "beast"]);
    expect(summary.npcs).toEqual([]);
  });
  it("does not pass creatures to the NPC catalogue even if a role cue is accidentally present", () => {
    const selection = selectPresentNpcPortrait(
      {
        vaultId: "v",
        visibleState: {
          activeCharacters: [
            fact("A wolf stands here", { cues: ["wolf", "guard"] }),
          ],
        },
      },
      "v",
      {},
      true,
      "fantasy",
      seedArtwork,
    );
    expect(selection).toBeNull();
  });
});

it("keeps a visible unknown creature generic and does not read hidden or encounter records", () => {
  const summary = summarizeArtworkCues(
    {
      vaultId: "v",
      visibleState: {
        activeCharacters: [
          fact("A Nameless-Veil", {
            visualSubject: "monster",
            cues: ["nameless-veil", "huge", "cave"],
          }),
        ],
      },
      hiddenState: { secrets: [{ text: "The creature is a dragon" }] },
    } as Parameters<typeof summarizeArtworkCues>[0],
    "v",
    {
      unrelated: { id: "unrelated", type: "creature", labels: ["dragon"] },
    },
    true,
    "fantasy",
    seedArtwork,
  )!;
  expect(summary.monsters).toHaveLength(1);
  expect(summary.monsters?.[0]?.cues).toEqual(["creature", "huge", "cave"]);
});

it("preserves a linked visible creature's custom image but never selects an NPC catalogue asset for it", () => {
  const visible = fact("Fang, a wolf", {
    source: "canonical",
    sourceRecordId: "wolf",
  });
  const entities = {
    wolf: { id: "wolf", type: "creature", image: "images/private-wolf.webp" },
  };
  const summary = summarize([visible], entities);
  expect(summary.npcs).toEqual([]);
  expect(summary.monsters?.[0]).toMatchObject({
    cues: ["wolf"],
    match: "vault:custom",
    reason: "vault-image",
  });
  const selection = selectPresentNpcPortrait(
    {
      vaultId: "v",
      visibleState: {
        activeCharacters: [
          visible,
          fact("A human guard", { cues: ["human", "guard"] }),
        ],
      },
    },
    "v",
    entities,
    true,
    "fantasy",
    seedArtwork,
  );
  expect(selection).toMatchObject({
    kind: "vault",
    image: "images/private-wolf.webp",
  });
});
