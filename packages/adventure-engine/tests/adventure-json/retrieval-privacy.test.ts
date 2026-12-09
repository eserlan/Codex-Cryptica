import { describe, expect, it } from "vitest";
import {
  adventureJsonGmOnlyReferenceIds,
  adventureJsonGmOnlyText,
  adventureJsonHiddenRecordIds,
  adventureJsonPlayerVisibleRecordIds,
  adventureJsonRecordIds,
  authorisedPackageRevelationScope,
  createAdventureJsonHiddenIdMatcher,
} from "../../src/adventure-json/retrieval-privacy";
import { makePackage } from "./retrieval-fixtures";

describe("retrieval privacy inventory", () => {
  const pkg = makePackage({
    locations: [
      {
        id: "place",
        name: "Hall",
        summary: "",
        visibility: "player-visible",
        epistemicStatus: "explicit",
      },
    ],
    actors: [
      {
        id: "hidden-actor",
        name: "Spy",
        summary: "",
        visibility: "gm-only",
        epistemicStatus: "explicit",
        sourceRef: { textQuote: "Hidden quote" },
      },
    ],
    factions: [
      {
        id: "faction",
        name: "Society",
        summary: "",
        visibility: "gm-only",
        epistemicStatus: "explicit",
      },
    ],
    clues: [
      {
        id: "clue",
        text: "A public mark",
        reveals: "Spy",
        visibility: "player-visible",
        epistemicStatus: "explicit",
      },
    ],
    secrets: [
      {
        id: "secret",
        text: "Secret",
        visibility: "gm-only",
        epistemicStatus: "explicit",
      },
    ],
  });

  it("keeps record order and excludes public records from hidden IDs", () => {
    expect(adventureJsonRecordIds(pkg)).toEqual([
      "place",
      "hidden-actor",
      "faction",
      "clue",
      "secret",
    ]);
    expect(adventureJsonHiddenRecordIds(pkg)).toEqual([
      "hidden-actor",
      "faction",
      "secret",
    ]);
    expect(adventureJsonPlayerVisibleRecordIds(pkg)).toEqual(["place", "clue"]);
  });

  it("collects protected text once without public prose or empty strings", () => {
    expect(adventureJsonGmOnlyText(pkg)).toEqual([
      "Secret",
      "Spy",
      "Hidden quote",
      "Society",
    ]);
    expect(adventureJsonGmOnlyText(makePackage())).toEqual([]);
  });

  it("matches hidden IDs and uncommon alphabetic IDs at boundaries while excluding ordinary short/common words", () => {
    const matches = createAdventureJsonHiddenIdMatcher([
      "hidden-actor",
      "a",
      "hall",
      "s2",
      "vornak",
    ]);
    expect(matches("See (hidden-actor) and s2.")).toBe(true);
    expect(matches("The ledger points to Vornak.")).toBe(true);
    expect(matches("A hidden-actorish statue in the hall by a gate.")).toBe(
      false,
    );
    expect(matches("The vornakian seal is unbroken.")).toBe(false);
    expect(createAdventureJsonHiddenIdMatcher([])("anything")).toBe(false);
  });

  it("derives authorised readAloud scene IDs only from committed active/reached scenes", () => {
    const scope = authorisedPackageRevelationScope({
      sceneId: "scene-entry",
      records: [
        { id: "scene-entry", kind: "scene", status: "active" },
        { id: "scene-past", kind: "scene", status: "resolved" },
        { id: "scene-altered", kind: "scene", status: "altered" },
        { id: "scene-avail", kind: "scene", status: "available" },
        { id: "scene-skip", kind: "scene", status: "skipped" },
        { id: "scene-unvisited", kind: "scene", status: "unvisited" },
        { id: "enc-1", kind: "encounter", status: "active" },
      ],
    });
    expect([...(scope.revealedReadAloudSceneIds ?? [])].sort()).toEqual([
      "scene-altered",
      "scene-entry",
      "scene-past",
    ]);
    expect([
      ...(authorisedPackageRevelationScope(undefined)
        .revealedReadAloudSceneIds ?? []),
    ]).toEqual([]);
  });

  it("omits readAloud only for authorised gm-only scenes while keeping body, title, unreached scenes, and secrets guarded", () => {
    const withScenes = makePackage({
      scenes: [
        {
          id: "scene-gm-entry",
          title: "Secret Cellar Title",
          summary: "Cellar GM summary",
          readAloud: [
            "Cold air rises from the cellar steps.",
            "Lantern light catches wet slate.",
          ],
          body: "GM trap note: the third step triggers a dart.",
          visibility: "gm-only",
          epistemicStatus: "explicit",
          sourceRef: { textQuote: "Hidden cellar source quote" },
        },
        {
          id: "scene-gm-unreached",
          title: "Inner Sanctum",
          summary: "Sanctum summary",
          readAloud: "Obsidian pillars surround the silent altar.",
          body: "Sanctum GM body",
          visibility: "gm-only",
          epistemicStatus: "explicit",
        },
      ],
      clues: [
        {
          id: "clue-1",
          text: "Muddy bootprints",
          reveals: "The steward fled through the cellar",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      secrets: [
        {
          id: "secret-1",
          text: "The altar hides a false bottom",
          visibility: "gm-only",
          epistemicStatus: "explicit",
        },
      ],
    });

    const unrevealed = adventureJsonGmOnlyText(withScenes);
    expect(unrevealed).toContain("Cold air rises from the cellar steps.");
    expect(unrevealed).toContain("Lantern light catches wet slate.");

    const scope = authorisedPackageRevelationScope({
      sceneId: "scene-gm-entry",
    });
    const scoped = adventureJsonGmOnlyText(withScenes, scope);
    expect(scoped).not.toContain("Cold air rises from the cellar steps.");
    expect(scoped).not.toContain("Lantern light catches wet slate.");
    expect(scoped).toContain("Secret Cellar Title");
    expect(scoped).toContain("Cellar GM summary");
    expect(scoped).toContain("GM trap note: the third step triggers a dart.");
    expect(scoped).toContain("Hidden cellar source quote");
    expect(scoped).toContain("Obsidian pillars surround the silent altar.");
    expect(scoped).toContain("The altar hides a false bottom");
    expect(scoped).toContain("The steward fled through the cellar");
  });

  it("collects gm-only fields from player-visible records and endings in adventureJsonGmOnlyText", () => {
    const withFieldVis = makePackage({
      locations: [
        {
          id: "loc-dock",
          name: "Old Dock",
          summary: "Public dock",
          description: "Hidden smuggler trapdoor under plank 4",
          connections: [
            {
              targetLocationId: "loc-dock",
              description: "Hidden sea tunnel",
              travelConditions: ["At low tide"],
            },
          ],
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: {
            description: "gm-only",
            connections: "gm-only",
          },
        },
      ],
      actors: [
        {
          id: "actor-maren",
          name: "Maren",
          summary: "Ferry keeper",
          role: "Harbour informant",
          motivation: "Blackmailed by the cult",
          disposition: "Secretly desperate",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: {
            role: "gm-only",
            motivation: "gm-only",
            disposition: "gm-only",
          },
        },
      ],
      factions: [
        {
          id: "fac-1",
          name: "Lantern Guild",
          summary: "Public guild",
          goals: ["Capture the sluice"],
          dispositionTowardsParty: "Suspicious",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: {
            goals: "gm-only",
            dispositionTowardsParty: "gm-only",
          },
        },
      ],
      scenes: [
        {
          id: "scene-1",
          title: "Arrival",
          summary: "Mist on the river",
          readAloud: "The bell tolls once.",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: { readAloud: "gm-only" },
        },
      ],
      endings: [
        {
          id: "end-1",
          description: "The dam bursts at dawn",
          conditions: ["Sluice lever unpinned"],
          epistemicStatus: "explicit",
          fieldVisibility: { description: "gm-only", conditions: "gm-only" },
        },
      ],
    });

    const scope = authorisedPackageRevelationScope({ sceneId: "scene-1" });
    const protectedText = adventureJsonGmOnlyText(withFieldVis, scope);
    expect(protectedText).toEqual(
      expect.arrayContaining([
        "Hidden smuggler trapdoor under plank 4",
        "Hidden sea tunnel",
        "At low tide",
        "Harbour informant",
        "Blackmailed by the cult",
        "Secretly desperate",
        "Capture the sluice",
        "Suspicious",
        "The bell tolls once.",
        "The dam bursts at dawn",
        "Sluice lever unpinned",
      ]),
    );
    expect(protectedText).not.toContain("Old Dock");
    expect(protectedText).not.toContain("Public dock");
    expect(protectedText).not.toContain("Maren");
    expect(protectedText).not.toContain("Ferry keeper");
  });

  it("collects all schema-approved GM-only reference IDs from fieldVisibility without polluting hidden record IDs", () => {
    const withLinkVisibility = makePackage({
      locations: [
        {
          id: "loc-hub",
          name: "Harbour Hub",
          summary: "Central quay.",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
        {
          id: "loc-pier",
          name: "Timber Pier",
          summary: "Public pier.",
          parentLocationId: "loc-hub",
          connections: [
            {
              targetLocationId: "loc-cove",
              description: "Low-tide culvert",
            },
          ],
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: {
            parentLocationId: "gm-only",
            connections: "gm-only",
          },
        },
        {
          id: "loc-cove",
          name: "Smuggler Cove",
          summary: "Visible cove location.",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      factions: [
        {
          id: "fac-smugglers",
          name: "Smugglers' Guild",
          summary: "River syndicate.",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      actors: [
        {
          id: "actor-kell",
          name: "Piermaster Kell",
          summary: "Dock hand.",
          factionId: "fac-smugglers",
          locationId: "loc-pier",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: {
            factionId: "gm-only",
            locationId: "gm-only",
          },
        },
        {
          id: "actor-gm-only",
          name: "Hidden Watch",
          summary: "GM-only watcher without fieldVisibility override.",
          locationId: "loc-hub",
          visibility: "gm-only",
          epistemicStatus: "explicit",
        },
      ],
      scenes: [
        {
          id: "scene-1",
          title: "Dockside",
          summary: "Arrival.",
          locationId: "loc-hub",
          branches: [
            {
              targetSceneId: "scene-2",
              description: "Through the culvert",
            },
          ],
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: {
            locationId: "gm-only",
            branches: "gm-only",
          },
        },
        {
          id: "scene-2",
          title: "Cove Landing",
          summary: "Visible cave scene.",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      encounters: [
        {
          id: "enc-1",
          title: "Ambuscade",
          description: "Skiff approaches.",
          sceneId: "scene-1",
          locationId: "loc-cove",
          actorIds: ["actor-kell"],
          alternativeSolutions: [],
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: {
            sceneId: "gm-only",
            locationId: "gm-only",
            actorIds: "gm-only",
          },
        },
      ],
      clues: [
        {
          id: "clue-1",
          text: "Chalk tally mark.",
          leadTargetId: "fac-smugglers",
          placedLocationId: "loc-pier",
          placedActorId: "actor-kell",
          placedSceneId: "scene-1",
          alternativeSourceId: "loc-cove",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: {
            leadTargetId: "gm-only",
            placedLocationId: "gm-only",
            placedActorId: "gm-only",
            placedSceneId: "gm-only",
            alternativeSourceId: "gm-only",
          },
        },
      ],
      rumours: [
        {
          id: "rumour-1",
          text: "Word at the pier.",
          truth: "true",
          sourceActorId: "actor-kell",
          sourceLocationId: "loc-pier",
          targetEntityId: "fac-smugglers",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: {
            sourceActorId: "gm-only",
            sourceLocationId: "gm-only",
            targetEntityId: "gm-only",
          },
        },
      ],
      items: [
        {
          id: "item-1",
          name: "Signal Horn",
          summary: "Brass horn.",
          locationId: "loc-cove",
          actorId: "actor-kell",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: {
            locationId: "gm-only",
            actorId: "gm-only",
          },
        },
      ],
    });

    expect(adventureJsonHiddenRecordIds(withLinkVisibility)).toEqual([
      "actor-gm-only",
    ]);
    expect(
      new Set(adventureJsonGmOnlyReferenceIds(withLinkVisibility)),
    ).toEqual(
      new Set([
        "loc-hub",
        "loc-cove",
        "fac-smugglers",
        "loc-pier",
        "scene-2",
        "scene-1",
        "actor-kell",
      ]),
    );
  });
});
