import { describe, expect, it } from "vitest";
import {
  actorLines,
  clueLines,
  encounterLines,
  itemLines,
  locationLines,
  premiseLines,
  rumourLines,
  sceneLines,
  secretLines,
  systemLines,
} from "../../src/adventure-json/retrieval-record-lines";
import { buildText } from "../../src/adventure-json/retrieval-text";

const metadata = {
  visibility: "player-visible" as const,
  epistemicStatus: "explicit" as const,
};

describe("retrieval record line projections", () => {
  it("projects scene branches and read-aloud arrays in source order", () => {
    const lines = [
      ...sceneLines({
        ...metadata,
        id: "scene",
        title: "Arrival",
        summary: "At the gate",
        readAloud: ["First", "Second"],
        branches: [
          {
            targetSceneId: "next",
            description: "Proceed",
            condition: "If open",
          },
          { targetSceneId: "last", description: "Wait" },
        ],
      }),
    ];
    expect(buildText(lines, 1000)).toBe(
      "Title: Arrival\nSummary: At the gate\nRead aloud: First; Second\nBranch target: next\nBranch: Proceed; If open\nBranch target: last\nBranch: Wait",
    );
    expect(lines).toContainEqual([
      "Branch target",
      "next",
      undefined,
      ["next"],
    ]);
  });

  it("preserves connection references and missing connection descriptions", () => {
    const lines = [
      ...locationLines({
        ...metadata,
        id: "hall",
        name: "Hall",
        summary: "",
        connections: [
          { targetLocationId: "tower", travelConditions: ["Daylight"] },
          { targetLocationId: "yard" },
        ],
      }),
    ];
    expect(lines).toContainEqual([
      "Connection target",
      "tower",
      undefined,
      ["tower"],
    ]);
    expect(buildText(lines, 1000)).toBe(
      "Name: Hall\nSummary: \nConnection target: tower\nConnection: Daylight\nConnection target: yard",
    );
  });

  it("formats overview lines and partial party ranges without inventing bounds", () => {
    expect(
      buildText(
        premiseLines({
          background: "Before",
          hook: "Now",
          theme: ["Mystery"],
          tone: "Quiet",
        }),
        1000,
      ),
    ).toBe("Background: Before\nHook: Now\nTheme: Mystery\nTone: Quiet");
    expect(
      buildText(
        systemLines({ name: "Game", targetParty: { sizeMin: 2, levelMax: 5 } }),
        1000,
      ),
    ).toBe("Name: Game\nParty size: 2-?\nParty level: ?-5");
    expect(buildText(systemLines({ name: "Game" }), 1000)).toBe("Name: Game");
  });

  it("projects encounter actors and alternative solutions", () => {
    const lines = [
      ...encounterLines({
        ...metadata,
        id: "meeting",
        title: "Meeting",
        description: "Talk",
        sceneId: "scene",
        actorIds: ["actor"],
        alternativeSolutions: [
          { method: "Negotiate", description: "Offer help" },
        ],
      }),
    ];
    expect(lines).toContainEqual(["Actors", ["actor"], undefined, ["actor"]]);
    expect(buildText(lines, 1000)).toBe(
      "Title: Meeting\nScene: scene\nDescription: Talk\nActors: actor\nAlternative solution: Negotiate; Offer help",
    );
  });

  it("marks protected clue and rumour fields while retaining structured links", () => {
    const clue = clueLines({
      ...metadata,
      id: "clue",
      text: "Tracks",
      reveals: "A spy",
      placedActorId: "actor",
      leadTargetId: "tower",
    });
    expect([...clue]).toContainEqual(["Reveals", "A spy", true]);
    const rumour = rumourLines({
      ...metadata,
      id: "rumour",
      text: "A tale",
      truth: "false",
      targetEntityId: "tower",
    });
    expect([...rumour]).toContainEqual(["Truth", "false", true]);
    expect(
      buildText(
        actorLines({
          ...metadata,
          id: "actor",
          name: "Guard",
          summary: "On watch",
          factionId: "watch",
          locationId: "hall",
        }),
        1000,
      ),
    ).toBe("Name: Guard\nSummary: On watch\nFaction: watch\nLocation: hall");
    expect(
      buildText(
        itemLines({
          ...metadata,
          id: "item",
          name: "Key",
          summary: "A key",
          actorId: "actor",
        }),
        1000,
      ),
    ).toBe("Name: Key\nSummary: A key\nActor: actor");
    expect([
      ...secretLines({
        id: "secret",
        text: "A secret",
        relatedEntityIds: ["scene"],
        visibility: "gm-only",
        epistemicStatus: "explicit",
      }),
    ]).toEqual([
      ["Text", "A secret"],
      ["Related", ["scene"], undefined, ["scene"]],
    ]);
  });

  it("does not read nested scene data once bounded text fills", () => {
    const scene = {
      ...metadata,
      id: "scene",
      title: "x".repeat(100),
      summary: "Summary",
      get branches(): never {
        throw new Error("Late branches were read");
      },
    };
    expect(buildText(sceneLines(scene), 10)).toHaveLength(11);
  });

  it("marks lines secret when fieldVisibility designates fields gm-only", () => {
    const scene = [
      ...sceneLines({
        ...metadata,
        id: "s1",
        title: "Public Title",
        summary: "Public Summary",
        body: "Hidden GM body",
        locationId: "loc-1",
        branches: [{ targetSceneId: "s2", description: "Hidden path" }],
        fieldVisibility: {
          body: "gm-only",
          locationId: "gm-only",
          branches: "gm-only",
        },
      }),
    ];
    expect(scene).toContainEqual(["Title", "Public Title", undefined]);
    expect(scene).toContainEqual(["Body", "Hidden GM body", true]);
    expect(scene).toContainEqual(["Location", "loc-1", true, ["loc-1"]]);
    expect(scene).toContainEqual(["Branch target", "s2", true, ["s2"]]);
    expect(scene).toContainEqual(["Branch", ["Hidden path"], true]);

    const actor = actorLines({
      ...metadata,
      id: "a1",
      name: "Alice",
      summary: "Shopkeeper",
      motivation: "Smuggling ring",
      factionId: "f1",
      fieldVisibility: { motivation: "gm-only", factionId: "gm-only" },
    });
    expect(actor).toContainEqual(["Summary", "Shopkeeper", undefined]);
    expect(actor).toContainEqual(["Motivation", "Smuggling ring", true]);
    expect(actor).toContainEqual(["Faction", "f1", true, ["f1"]]);
  });
});
