import { describe, expect, it } from "vitest";
import { generateOneShotLocal } from "./public-one-shot";
import { buildOneShotEntityIndex, buildOneShotSavePlan } from "./one-shot-save";
import type { OneShotAdventure } from "./one-shot-types";

function seeded(seed = 17) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function makeAdventure(): OneShotAdventure {
  const base = generateOneShotLocal(
    {
      durationHours: 3,
      genre: "Gothic Horror",
      emphasis: "Investigation / mystery",
      premise: "A winter fog traps travellers at the relay.",
    },
    seeded(),
  ).oneShot!;
  return {
    ...base,
    title: "The Frost Relay",
    briefing: {
      ...base.briefing,
      premise: "A winter fog traps travellers at the relay.",
      secret: "GM_SECRET_TRUTH: The warden broke the beacon.",
      hook: "The bell rings for the Iron Watch.",
    },
    epilogueHook: "Emissaries of Ash keep asking questions.",
    npcs: base.npcs.map((npc, idx) =>
      idx === 1
        ? {
            ...npc,
            name: "Vesper Thorne",
            backstory: "GM_SECRET_BACKSTORY",
            knows: "GM_SECRET_KNOWS",
            stopIf: "GM_SECRET_STOP_IF",
            limits: "GM_SECRET_LIMITS",
          }
        : npc,
    ),
    antagonistId: base.npcs[1]?.id,
  };
}

describe("buildOneShotSavePlan", () => {
  it("defaults the adventure note to GM-only hidden visibility with player-safe content and full GM lore", () => {
    const adventure = makeAdventure();
    const plan = buildOneShotSavePlan(adventure, { existingEntities: [] });

    expect(plan.note.type).toBe("note");
    expect(plan.note.kind).toBe("one-shot");
    expect(plan.note.title).toBe("The Frost Relay");
    expect(plan.note.gmOnly).toBe(true);
    expect(plan.note.visibility).toBe("hidden");
    expect(plan.note.labels).toContain("hidden");
    expect(plan.note.labels).toContain("one-shot");
    expect(plan.note.content).toBe(
      "A winter fog traps travellers at the relay.",
    );
    expect(plan.note.content).not.toContain("GM_SECRET_TRUTH");
    expect(plan.note.content).not.toContain("GM_SECRET_BACKSTORY");
    expect(plan.note.content).not.toContain("GM Cheat Sheet");
    expect(plan.note.lore).toContain("GM_SECRET_TRUTH");
    expect(plan.note.lore).toContain("GM Cheat Sheet");
  });

  it("allows disabling GM-only default visibility", () => {
    const adventure = makeAdventure();
    const plan = buildOneShotSavePlan(adventure, {
      existingEntities: [],
      gmOnlyDefault: false,
    });

    expect(plan.note.gmOnly).toBe(false);
    expect(plan.note.visibility).toBe("visible");
    expect(plan.note.labels).not.toContain("hidden");
    const antagonist = plan.npcs.find(
      (n) => n.itemId === adventure.antagonistId,
    );
    expect(antagonist?.kind).toBe("create");
    if (antagonist?.kind === "create") {
      expect(antagonist.draft.visibility).toBe("visible");
      expect(antagonist.draft.labels).not.toContain("hidden");
    }
  });

  it("detects note title collisions by exact case-insensitive trimmed title or alias without colliding with non-notes", () => {
    const adventure = makeAdventure();
    const withoutNoteCollision = buildOneShotSavePlan(adventure, {
      existingEntities: [
        { id: "loc-relay", title: "The Frost Relay", type: "location" },
      ],
    });
    expect(withoutNoteCollision.note.collision).toBeUndefined();

    const withTitleCollision = buildOneShotSavePlan(adventure, {
      existingEntities: [
        { id: "note-1", title: "  the frost relay ", type: "note" },
      ],
    });
    expect(withTitleCollision.note.collision).toBe("note-1");

    const withAliasCollision = buildOneShotSavePlan(adventure, {
      existingEntities: [
        {
          id: "note-2",
          title: "Relay Incident",
          type: "note",
          aliases: ["THE FROST RELAY"],
        },
      ],
    });
    expect(withAliasCollision.note.collision).toBe("note-2");
  });

  it("includes a ticked source link when generated via Generate Related and omits it otherwise", () => {
    const adventure = makeAdventure();
    expect(
      buildOneShotSavePlan(adventure, { existingEntities: [] }).source,
    ).toBeUndefined();

    const withSource = buildOneShotSavePlan(adventure, {
      existingEntities: [],
      source: { entityId: "src-loc-1", entityType: "location" },
    });
    expect(withSource.source).toEqual({
      entityId: "src-loc-1",
      entityType: "location",
      labelOptions: [
        "related",
        "set in",
        "involves",
        "triggered by",
        "features",
      ],
      label: "related",
      ticked: true,
    });
  });

  it("matches existing NPCs and unique scene locations by exact title or alias as Link existing, leaving unmatched entities unticked", () => {
    const adventure = makeAdventure();
    const patron = adventure.npcs[0]!;
    const sceneLoc0 = adventure.scenes[0]!.location;
    const sharedLocAdventure: OneShotAdventure = {
      ...adventure,
      scenes: adventure.scenes.map((s, i) =>
        i < 2 ? { ...s, location: sceneLoc0 } : s,
      ),
    };

    const plan = buildOneShotSavePlan(sharedLocAdventure, {
      existingEntities: [
        { id: "note-dup", title: patron.name, type: "note" },
        {
          id: "char-patron",
          title: "Patron Alias Target",
          type: "character",
          aliases: [` ${patron.name.toLowerCase()} `],
        },
        {
          id: "loc-0",
          title: sceneLoc0.toUpperCase(),
          type: "location",
        },
      ],
    });

    const patronItem = plan.npcs.find((n) => n.itemId === patron.id);
    expect(patronItem).toMatchObject({
      kind: "match",
      entityId: "char-patron",
      action: "link",
      relationLabel: "features",
    });

    const antagonistItem = plan.npcs.find(
      (n) => n.itemId === sharedLocAdventure.antagonistId,
    );
    expect(antagonistItem?.kind).toBe("create");
    if (antagonistItem?.kind === "create") {
      expect(antagonistItem.ticked).toBe(false);
      expect(antagonistItem.entityType).toBe("character");
      expect(antagonistItem.draft.visibility).toBe("hidden");
      expect(antagonistItem.draft.labels).toContain("hidden");
      expect(antagonistItem.draft.content).not.toContain("GM_SECRET_BACKSTORY");
      expect(antagonistItem.draft.content).not.toContain("GM_SECRET_KNOWS");
      expect(antagonistItem.draft.content).not.toContain("GM_SECRET_STOP_IF");
      expect(antagonistItem.draft.lore).toContain("GM_SECRET_BACKSTORY");
      expect(antagonistItem.draft.lore).toContain("GM_SECRET_KNOWS");
      expect(antagonistItem.draft.lore).toContain("GM_SECRET_STOP_IF");
      expect(antagonistItem.draft.lore).toContain("GM_SECRET_LIMITS");
    }

    // Repeated scene locations are deduplicated.
    expect(plan.locations.length).toBeLessThan(
      sharedLocAdventure.scenes.length,
    );
    const matchedLoc = plan.locations[0];
    expect(matchedLoc).toMatchObject({
      kind: "match",
      entityId: "loc-0",
      action: "link",
      relationLabel: "set in",
    });
    const unmatchedLoc = plan.locations.find((l) => l.kind === "create");
    expect(unmatchedLoc?.kind).toBe("create");
    if (unmatchedLoc?.kind === "create") {
      expect(unmatchedLoc.ticked).toBe(false);
      expect(unmatchedLoc.entityType).toBe("location");
    }
  });

  it("offers whole-word prose-mentioned characters, locations, and factions as optional links without duplicating matched or source entities", () => {
    const adventure = makeAdventure();
    const patron = adventure.npcs[0]!;
    const plan = buildOneShotSavePlan(adventure, {
      source: { entityId: "src-1", entityType: "faction" },
      existingEntities: [
        { id: "src-1", title: "Winter Fog", type: "faction" },
        { id: "char-patron", title: patron.name, type: "character" },
        { id: "fac-iron", title: "iron watch", type: "faction" },
        {
          id: "char-emissary",
          title: "Kaelen Vance",
          type: "character",
          aliases: ["Ash"],
        },
        // Partial substring only ("relay" vs "relays" or "ash" inside "wash"):
        { id: "loc-sub", title: "Ques", type: "location" },
        // Non-character/location/faction note should not appear in mentions:
        { id: "note-bell", title: "Bell", type: "note" },
      ],
    });

    const mentionIds = plan.mentions.map((m) => m.entityId);
    expect(mentionIds).toContain("fac-iron");
    expect(mentionIds).toContain("char-emissary");
    expect(mentionIds).not.toContain("src-1");
    expect(mentionIds).not.toContain("char-patron");
    expect(mentionIds).not.toContain("loc-sub");
    expect(mentionIds).not.toContain("note-bell");

    const ironMention = plan.mentions.find((m) => m.entityId === "fac-iron");
    expect(ironMention).toMatchObject({
      kind: "match",
      action: "link",
      relationLabel: "involves",
    });
  });

  it("never cross-links NPCs or scene locations to incompatible entity types with the same name", () => {
    const adventure = makeAdventure();
    const patron = adventure.npcs[0]!;
    const sceneLoc0 = adventure.scenes[0]!.location;

    const plan = buildOneShotSavePlan(adventure, {
      existingEntities: [
        { id: "loc-same-as-npc", title: patron.name, type: "location" },
        { id: "char-same-as-loc", title: sceneLoc0, type: "character" },
      ],
    });

    const patronItem = plan.npcs.find((n) => n.itemId === patron.id);
    expect(patronItem).toMatchObject({
      kind: "create",
      entityType: "character",
      ticked: false,
    });

    const locItem = plan.locations[0];
    expect(locItem).toMatchObject({
      kind: "create",
      entityType: "location",
      ticked: false,
    });
  });

  it("carries matched entity aliases onto matched items for rename validation", () => {
    const adventure = makeAdventure();
    const patron = adventure.npcs[0]!;
    const plan = buildOneShotSavePlan(adventure, {
      existingEntities: [
        {
          id: "char-patron",
          title: patron.name,
          type: "character",
          aliases: ["Grey Captain", "Harbour Watch"],
        },
      ],
    });
    const patronItem = plan.npcs.find((n) => n.itemId === patron.id);
    expect(patronItem).toMatchObject({
      kind: "match",
      entityId: "char-patron",
      entityAliases: ["Grey Captain", "Harbour Watch"],
    });
  });

  it("reuses a prebuilt entityIndex for multi-word mention lookup with word boundaries and handles 2,000 entities quickly", () => {
    const adventure = makeAdventure();
    adventure.briefing.hook =
      "Meet the Order of the Silver Lantern near the Iron Watch. Watchman tales ignore Ques and wash.";
    const existingEntities = Array.from({ length: 2000 }, (_, i) => ({
      id: `ent-${i}`,
      title: `Unrelated Guild Entry ${i}`,
      type: i % 3 === 0 ? "faction" : i % 3 === 1 ? "location" : "character",
      aliases: [`Alias Token ${i}`],
    }));
    existingEntities.push(
      {
        id: "fac-lantern",
        title: "Order of the Silver Lantern",
        type: "faction",
        aliases: [],
      },
      {
        id: "fac-iron",
        title: "Iron Watch",
        type: "faction",
        aliases: [],
      },
      {
        id: "fac-partial",
        title: "Watch",
        type: "faction",
        aliases: [],
      },
      {
        id: "loc-ash",
        title: "Ash",
        type: "location",
        aliases: [],
      },
      {
        id: "loc-too-long",
        title: "One Two Three Four Five Six Seven",
        type: "location",
        aliases: [],
      },
    );

    const entityIndex = buildOneShotEntityIndex(existingEntities);
    const start = performance.now();
    const plan = buildOneShotSavePlan(adventure, {
      existingEntities,
      entityIndex,
    });
    const elapsedMs = performance.now() - start;

    const mentionIds = plan.mentions.map((m) => m.entityId);
    expect(mentionIds).toContain("fac-lantern");
    expect(mentionIds).toContain("fac-iron");
    expect(mentionIds).not.toContain("loc-too-long");
    expect(elapsedMs).toBeLessThan(1000);
  });

  it("derives stable location itemIds from normalized location names so replacing scene 2 location B with C gives C a distinct itemId", () => {
    const base = makeAdventure();
    const firstSceneLoc = base.scenes[0]!.location;
    const adventureB: OneShotAdventure = {
      ...base,
      scenes: base.scenes.map((scene, index) =>
        index === 1 ? { ...scene, location: "Harbour Vault" } : scene,
      ),
    };
    const adventureC: OneShotAdventure = {
      ...base,
      scenes: base.scenes.map((scene, index) =>
        index === 1 ? { ...scene, location: "Sunken Observatory" } : scene,
      ),
    };

    const planB = buildOneShotSavePlan(adventureB, { existingEntities: [] });
    const planC = buildOneShotSavePlan(adventureC, { existingEntities: [] });

    const loc0B = planB.locations.find(
      (loc) => loc.kind === "create" && loc.draft.title === firstSceneLoc,
    );
    const loc0C = planC.locations.find(
      (loc) => loc.kind === "create" && loc.draft.title === firstSceneLoc,
    );
    const locB = planB.locations.find(
      (loc) => loc.kind === "create" && loc.draft.title === "Harbour Vault",
    );
    const locC = planC.locations.find(
      (loc) =>
        loc.kind === "create" && loc.draft.title === "Sunken Observatory",
    );

    expect(loc0B?.itemId).toBeDefined();
    expect(loc0C?.itemId).toBe(loc0B?.itemId);
    expect(locB?.itemId).toBe("loc:harbour vault");
    expect(locC?.itemId).toBe("loc:sunken observatory");
    expect(locC?.itemId).not.toBe(locB?.itemId);
  });

  it("preserves intra-word hyphens and apostrophes so A-Team does not match 'a team of scouts' while 'the A-Team arrives' matches", () => {
    const base = makeAdventure();
    const existingEntities = [
      { id: "fac-ateam", title: "A-Team", type: "faction" },
      { id: "char-omalley", title: "O'Malley", type: "character" },
    ];

    const falsePositiveAdventure: OneShotAdventure = {
      ...base,
      briefing: {
        ...base.briefing,
        hook: "A team of scouts crosses the frost bridge.",
      },
    };
    const falsePlan = buildOneShotSavePlan(falsePositiveAdventure, {
      existingEntities,
    });
    expect(falsePlan.mentions.map((m) => m.entityId)).not.toContain(
      "fac-ateam",
    );

    const positiveAdventure: OneShotAdventure = {
      ...base,
      briefing: {
        ...base.briefing,
        hook: "Word spreads that the A-Team arrives before O'Malley.",
      },
    };
    const positivePlan = buildOneShotSavePlan(positiveAdventure, {
      existingEntities,
    });
    expect(positivePlan.mentions.map((m) => m.entityId)).toEqual(
      expect.arrayContaining(["fac-ateam", "char-omalley"]),
    );
  });

  it("retains all colliding mention entities sharing a normalized title across eligible types", () => {
    const base = makeAdventure();
    const adventure: OneShotAdventure = {
      ...base,
      briefing: {
        ...base.briefing,
        hook: "Rumours whisper of Blackwater along the canal.",
      },
    };

    const plan = buildOneShotSavePlan(adventure, {
      existingEntities: [
        { id: "char-blackwater", title: "Blackwater", type: "character" },
        { id: "fac-blackwater", title: "Blackwater", type: "faction" },
      ],
    });

    const mentionIds = plan.mentions.map((m) => m.entityId);
    expect(mentionIds).toContain("char-blackwater");
    expect(mentionIds).toContain("fac-blackwater");
  });

  it("preserves Unicode en-dash and em-dash tokens so A–Team and A—Team do not split into 'a team', while matching exact dashed mentions", () => {
    const base = makeAdventure();
    const existingEntities = [
      { id: "fac-endash", title: "A–Team", type: "faction" },
      { id: "fac-emdash", title: "A—Team", type: "faction" },
    ];

    const falsePositiveAdventure: OneShotAdventure = {
      ...base,
      briefing: {
        ...base.briefing,
        hook: "A team of rangers guards the pass.",
      },
    };
    const falsePlan = buildOneShotSavePlan(falsePositiveAdventure, {
      existingEntities,
    });
    expect(falsePlan.mentions.map((m) => m.entityId)).not.toContain(
      "fac-endash",
    );
    expect(falsePlan.mentions.map((m) => m.entityId)).not.toContain(
      "fac-emdash",
    );

    const positiveAdventure: OneShotAdventure = {
      ...base,
      briefing: {
        ...base.briefing,
        hook: "Both the A–Team and the A—Team meet at dawn.",
      },
    };
    const positivePlan = buildOneShotSavePlan(positiveAdventure, {
      existingEntities,
    });
    expect(positivePlan.mentions.map((m) => m.entityId)).toEqual(
      expect.arrayContaining(["fac-endash", "fac-emdash"]),
    );
  });

  it("matches possessive 's and ’s forms cleanly without stripping 's from entity names", () => {
    const base = makeAdventure();
    const existingEntities = [
      { id: "loc-blackwater", title: "Blackwater", type: "location" },
      { id: "fac-iron", title: "Iron Watch", type: "faction" },
      { id: "fac-endash", title: "A–Team", type: "faction" },
      { id: "char-omalley", title: "O'Malley", type: "character" },
      { id: "loc-kings", title: "King's Landing", type: "location" },
    ];

    const possessiveProse: OneShotAdventure = {
      ...base,
      briefing: {
        ...base.briefing,
        hook: "Blackwater's gate and Blackwater’s pier guard the Iron Watch’s docks alongside O'Malley's crew and the A–Team's scouts.",
      },
    };
    const positivePlan = buildOneShotSavePlan(possessiveProse, {
      existingEntities,
    });
    expect(positivePlan.mentions.map((m) => m.entityId)).toEqual(
      expect.arrayContaining([
        "loc-blackwater",
        "fac-iron",
        "fac-endash",
        "char-omalley",
      ]),
    );
    expect(positivePlan.mentions.map((m) => m.entityId)).not.toContain(
      "loc-kings",
    );

    const nonPossessiveNegative: OneShotAdventure = {
      ...base,
      briefing: {
        ...base.briefing,
        hook: "The king landing a skiff ignores the pier.",
      },
    };
    const negativePlan = buildOneShotSavePlan(nonPossessiveNegative, {
      existingEntities,
    });
    expect(negativePlan.mentions.map((m) => m.entityId)).not.toContain(
      "loc-kings",
    );
  });

  it("deduplicates and indexes 2,000 entities sharing the same title in O(N) time", () => {
    const sharedEntities = Array.from({ length: 2000 }, (_, i) => ({
      id: `shared-${i}`,
      title: "Shared Guild",
      type: "faction",
      aliases: ["Shared Guild"],
    }));

    const start = performance.now();
    const index = buildOneShotEntityIndex(sharedEntities);
    const elapsedMs = performance.now() - start;

    const bucket = index.mentionByNormalizedTerm.get("shared guild");
    expect(bucket).toHaveLength(2000);
    expect(elapsedMs).toBeLessThan(1000);
  });
});
