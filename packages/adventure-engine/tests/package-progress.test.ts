import { describe, expect, it } from "vitest";
import {
  AdventureJsonV1Schema,
  adventureJsonGmOnlyReferenceIds,
  adventureJsonGmOnlyText,
  adventureJsonHiddenRecordIds,
  adventureJsonNonSecretRecordIds,
  adventureJsonPlayerVisibleRecordIds,
  applyCompletedTurn,
  detectPackageTextLeakage,
  guardAdventureOocReply,
  parseAdventureSession,
} from "../src";
import type { AdventureSession } from "../src";
import { meta, proposal, session } from "./reducer-fixtures";

const sceneIds = ["ros-scene-1-landing", "ros-scene-2-yard"];
const pin = {
  packageId: "reference-one-shot",
  version: "1.0.0",
  formatVersion: "adventure-json/v1",
  hash: "a".repeat(64),
};

function packageSession(): AdventureSession {
  return parseAdventureSession({
    ...session(),
    sourcePackage: pin,
    packageProgress: { sceneId: "ros-scene-1-landing" },
  });
}

function movedTo(sceneId: string) {
  const p = proposal();
  p.visiblePatch = { ...p.visiblePatch, packageSceneId: sceneId };
  return p;
}

function commit(
  s: AdventureSession,
  p = proposal(),
  packageSceneIds: readonly string[] = sceneIds,
) {
  const result = applyCompletedTurn(s, p, { ...meta, packageSceneIds });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.value;
}

describe("package scene progress", () => {
  it("moves to a scene that exists in the pinned package", () => {
    const next = commit(packageSession(), movedTo("ros-scene-2-yard"));
    expect(next.packageProgress).toEqual({ sceneId: "ros-scene-2-yard" });
    expect(next.turns[0]!.visiblePatch).not.toHaveProperty("packageSceneId");
    expect(() => parseAdventureSession(next)).not.toThrow();
  });

  it("commits but keeps the scene when the ID is not in the package", () => {
    const next = commit(packageSession(), movedTo("no-such-scene"));
    expect(next.packageProgress).toEqual({ sceneId: "ros-scene-1-landing" });
    expect(next.turns[0]!.dropped?.[0]).toMatch(/^packageSceneId/);
  });

  it("ignores a move when no package scene IDs are supplied", () => {
    const next = commit(packageSession(), movedTo("ros-scene-2-yard"), []);
    expect(next.packageProgress).toEqual({ sceneId: "ros-scene-1-landing" });
  });

  it("never creates progress on a session without a package", () => {
    const next = commit(session(), movedTo("ros-scene-2-yard"));
    expect(next.packageProgress).toBeUndefined();
    expect(next.turns[0]!.dropped?.[0]).toMatch(/^packageSceneId/);
  });

  it("leaves progress alone when the turn reports no scene", () => {
    const before = packageSession();
    const next = commit(before);
    expect(next.packageProgress).toEqual(before.packageProgress);
  });

  it("preserves revealed package secrets while writing scene progress", () => {
    const before = packageSession();
    const p = movedTo("ros-scene-2-yard");
    p.revealSecretIds = ["secret-ledger-lock"];
    const result = applyCompletedTurn(before, p, {
      ...meta,
      packageSceneIds: sceneIds,
      packageRecordKinds: {
        "ros-scene-1-landing": "scene",
        "ros-scene-2-yard": "scene",
        "secret-ledger-lock": "secret",
      },
      packageSecretTexts: {
        "secret-ledger-lock": "The ledger records a sluice-pin lock.",
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(result.value.packageProgress?.revealedSecretIds).toEqual([
      "secret-ledger-lock",
    ]);
    expect(() => parseAdventureSession(result.value)).not.toThrow();
  });

  it("rejects exact GM-only package text and hidden IDs in player output", () => {
    const secret = "The duke poisoned the well";
    const leakedText = proposal();
    leakedText.narration = `You learn that ${secret}.`;
    const textResult = applyCompletedTurn(packageSession(), leakedText, {
      ...meta,
      packageGmOnlyText: [secret],
    });
    expect(textResult).toMatchObject({
      ok: false,
      errors: [
        {
          code: "hidden-leakage",
          diagnostic: {
            guard: "package-text",
            field: "root.narration",
            sourceRef: "pinned-package-text",
          },
        },
      ],
    });
    expect(JSON.stringify(textResult)).not.toContain(secret);

    const leakedId = proposal();
    leakedId.narration = "A figure appears.";
    leakedId.suggestedActions = [
      "Ask about hidden-actor",
      "Look around the room",
      "Check the nearby doorway",
    ];
    const idResult = applyCompletedTurn(packageSession(), leakedId, {
      ...meta,
      packageRecordIds: ["hidden-actor"],
    });
    expect(idResult).toMatchObject({
      ok: false,
      errors: [
        {
          code: "hidden-leakage",
          diagnostic: {
            guard: "package-id",
            field: "root.suggestedActions[0]",
            sourceRef: "pinned-package-id",
          },
        },
      ],
    });
    expect(JSON.stringify(idResult)).not.toContain("hidden-actor");
  });

  it("classifies session secret leakage with opaque diagnostic metadata", () => {
    const secretText = "The mayor forged the harbor charter";
    const withSecret = {
      ...packageSession(),
      hiddenState: {
        ...packageSession().hiddenState,
        secrets: [
          {
            id: "secret-harbor-forged",
            text: secretText,
            status: "hidden" as const,
          },
        ],
      },
    };
    const leaked = proposal();
    leaked.narration = `Word spreads that ${secretText}.`;
    const result = applyCompletedTurn(withSecret, leaked, meta);
    expect(result).toMatchObject({
      ok: false,
      errors: [
        {
          code: "hidden-leakage",
          diagnostic: {
            guard: "scenario-secret",
            field: "root.narration",
            sourceRef: "session-secret",
          },
        },
      ],
    });
    expect(JSON.stringify(result)).not.toContain(secretText);
    expect(JSON.stringify(result)).not.toContain("secret-harbor-forged");
  });

  it("allows revealed package secret attribution, revealed secret text, and sceneTransition.sceneId while still blocking unrevealed IDs and raw IDs in prose", () => {
    const secretText =
      "The damp ledger records a lock fitted to the sluice pin.";
    const sessionWithSecrets = {
      ...packageSession(),
      hiddenState: {
        ...packageSession().hiddenState,
        secrets: [
          {
            id: "secret-ledger-lock",
            text: secretText,
            status: "hidden" as const,
          },
          {
            id: "secret-unrevealed",
            text: "Tobiah filed the pin.",
            status: "hidden" as const,
          },
        ],
      },
    };
    const baseMeta = {
      ...meta,
      packageSceneIds: ["scene-entry", "scene-secret-cellar"],
      packageRecordIds: [
        "secret-ledger-lock",
        "secret-unrevealed",
        "scene-secret-cellar",
      ],
      packageGmOnlyText: [secretText, "Tobiah filed the pin."],
      packageSecretTexts: {
        "secret-ledger-lock": secretText,
        "secret-unrevealed": "Tobiah filed the pin.",
      },
    };

    // Success path: revealed secret ID in sourceRecordId, revealed secret text in visiblePatch, and gm-only sceneId in sceneTransition.
    const validReveal = proposal();
    validReveal.revealSecretIds = ["secret-ledger-lock"];
    validReveal.sceneTransition = {
      sceneId: "scene-secret-cellar",
      title: "The Cellar",
    };
    validReveal.visiblePatch.situation = {
      text: `You read the entry: ${secretText}`,
      source: "revealed-secret",
      sourceRecordId: "secret-ledger-lock",
    };
    validReveal.visiblePatch.knownFacts.add = [
      {
        text: secretText,
        source: "revealed-secret",
        sourceRecordId: "secret-ledger-lock",
      },
    ];
    expect(
      applyCompletedTurn(sessionWithSecrets, validReveal, baseMeta).ok,
    ).toBe(true);

    // Negative path 1: unrevealed secret ID in sourceRecordId is still rejected.
    const unrevealedAttribution = proposal();
    unrevealedAttribution.visiblePatch.knownFacts.add = [
      {
        text: "A rumour about the pin.",
        source: "revealed-secret",
        sourceRecordId: "secret-unrevealed",
      },
    ];
    expect(
      applyCompletedTurn(sessionWithSecrets, unrevealedAttribution, baseMeta),
    ).toMatchObject({
      ok: false,
      errors: [
        {
          code: "hidden-leakage",
          diagnostic: {
            guard: "package-id",
            field: "root.visiblePatch.knownFacts.add[0].sourceRecordId",
          },
        },
      ],
    });

    // Negative path 2: raw revealed secret ID leaked into narration prose is still rejected.
    const rawIdInProse = proposal();
    rawIdInProse.revealSecretIds = ["secret-ledger-lock"];
    rawIdInProse.narration = "You uncover secret-ledger-lock on the page.";
    expect(
      applyCompletedTurn(sessionWithSecrets, rawIdInProse, baseMeta),
    ).toMatchObject({
      ok: false,
      errors: [
        {
          code: "hidden-leakage",
          diagnostic: {
            guard: "package-id",
            field: "root.narration",
          },
        },
      ],
    });

    // Negative path 3: non-scene hidden ID stuffed into sceneTransition.sceneId is still rejected.
    const nonSceneTransition = proposal();
    nonSceneTransition.sceneTransition = {
      sceneId: "secret-unrevealed",
      title: "Bogus",
    };
    expect(
      applyCompletedTurn(sessionWithSecrets, nonSceneTransition, baseMeta),
    ).toMatchObject({
      ok: false,
      errors: [
        {
          code: "hidden-leakage",
          diagnostic: {
            guard: "package-id",
            field: "root.sceneTransition.sceneId",
          },
        },
      ],
    });
  });

  it("rejects short exact package secrets without matching longer numbers", () => {
    const leaked = proposal();
    leaked.narration = "The code is 42.";
    expect(
      applyCompletedTurn(packageSession(), leaked, {
        ...meta,
        packageGmOnlyText: ["42"],
      }),
    ).toMatchObject({ ok: false, errors: [{ code: "hidden-leakage" }] });

    const unrelated = proposal();
    unrelated.narration = "The code is 1420.";
    expect(
      applyCompletedTurn(packageSession(), unrelated, {
        ...meta,
        packageGmOnlyText: ["42"],
      }).ok,
    ).toBe(true);
  });

  it("checks package IDs in one pass for large ID sets", () => {
    const ids = Array.from({ length: 10_000 }, (_, index) => `record-${index}`);
    const leaked = proposal();
    leaked.narration = "Someone whispers record-9999.";
    expect(
      applyCompletedTurn(packageSession(), leaked, {
        ...meta,
        packageRecordIds: ids,
      }),
    ).toMatchObject({ ok: false, errors: [{ code: "hidden-leakage" }] });
  });

  it("rejects a short non-word hidden ID when it appears in free-form narration", () => {
    const leaked = proposal();
    leaked.narration = "You spot s2 behind the curtain.";
    expect(
      applyCompletedTurn(packageSession(), leaked, {
        ...meta,
        packageRecordIds: ["s2"],
      }),
    ).toMatchObject({ ok: false, errors: [{ code: "hidden-leakage" }] });
  });

  it("allows ordinary prose containing a plain-word package ID such as gate", () => {
    const ordinary = proposal();
    ordinary.narration = "The watchman opens the iron gate to the courtyard.";
    expect(
      applyCompletedTurn(packageSession(), ordinary, {
        ...meta,
        packageRecordIds: ["gate", "the"],
      }).ok,
    ).toBe(true);
  });

  it("preserves overlong and whitespace-padded package scene IDs verbatim", () => {
    const longId = `scene-${"x".repeat(200)}`;
    const paddedId = "  scene-padded  ";
    for (const sceneId of [longId, paddedId]) {
      const parsed = parseAdventureSession({
        ...session(),
        sourcePackage: pin,
        packageProgress: { sceneId },
      });
      expect(parsed.packageProgress).toEqual({ sceneId });

      const moved = applyCompletedTurn(packageSession(), movedTo(sceneId), {
        ...meta,
        packageSceneIds: [...sceneIds, sceneId],
      });
      expect(moved.ok).toBe(true);
      if (moved.ok) {
        expect(moved.value.packageProgress).toEqual({ sceneId });
      }
    }
  });

  it("tracks revealed package secrets in packageProgress even for overlong IDs and long texts without seeding hiddenState", () => {
    const longSecretId = `secret-${"s".repeat(180)}`;
    const longSecretText =
      "The watch captain forged the harbour manifest to hide three smuggling barges. ".repeat(
        10,
      );
    const revealed = proposal();
    revealed.narration = `You uncover the truth: ${longSecretText}`;
    revealed.revealSecretIds = [longSecretId];

    const result = applyCompletedTurn(packageSession(), revealed, {
      ...meta,
      packageGmOnlyText: [longSecretText],
      packageSecretTexts: { [longSecretId]: longSecretText },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.hiddenState.secrets).toEqual([]);
      expect(result.value.packageProgress?.revealedSecretIds).toEqual([
        longSecretId,
      ]);
      const reparsed = parseAdventureSession(result.value);
      expect(reparsed.packageProgress?.revealedSecretIds).toEqual([
        longSecretId,
      ]);
    }
  });

  it("allows gm-only non-secret package sourceRecordId provenance on visiblePatch while blocking unrevealed secret sourceRecordIds and prose IDs", () => {
    const allowed = proposal();
    allowed.visiblePatch.activeCharacters.add = [
      {
        text: "A wolfhound growls beside Wick.",
        source: "canonical",
        sourceRecordId: "enc-wheel-room-wick",
      },
    ];
    allowed.visiblePatch.knownFacts.add = [
      {
        text: "A lock was fitted to the sluice pin.",
        source: "canonical",
        sourceRecordId: "clue-sluice-sabotage",
      },
      {
        text: "A rusted key sits inside the iron chest.",
        source: "canonical",
        sourceRecordId: "item-gm-chest-key",
      },
    ];
    const okResult = applyCompletedTurn(packageSession(), allowed, {
      ...meta,
      packageRecordIds: [
        "enc-wheel-room-wick",
        "clue-sluice-sabotage",
        "item-gm-chest-key",
        "secret-unrevealed",
      ],
      packageNonSecretRecordIds: [
        "enc-wheel-room-wick",
        "clue-sluice-sabotage",
        "item-gm-chest-key",
      ],
      packageRecordKinds: {
        "enc-wheel-room-wick": "encounter",
        "clue-sluice-sabotage": "clue",
        "secret-unrevealed": "secret",
      },
      packageSecretTexts: {
        "secret-unrevealed": "The bailiff forged the debt.",
      },
    });
    expect(okResult.ok).toBe(true);
    if (okResult.ok) {
      expect(okResult.value.visibleState.activeCharacters[0]).toMatchObject({
        source: "canonical",
        sourceRecordId: "enc-wheel-room-wick",
      });
      expect(okResult.value.visibleState.knownFacts[0]).toMatchObject({
        source: "canonical",
        sourceRecordId: "clue-sluice-sabotage",
      });
      expect(okResult.value.visibleState.knownFacts[1]).toMatchObject({
        source: "canonical",
        sourceRecordId: "item-gm-chest-key",
      });
    }

    const unknownKindRef = proposal();
    unknownKindRef.visiblePatch.knownFacts.add = [
      {
        text: "A hidden package record without kind metadata.",
        source: "provisional",
        sourceRecordId: "hidden-unknown-kind",
      },
    ];
    const unknownKindResult = applyCompletedTurn(
      packageSession(),
      unknownKindRef,
      {
        ...meta,
        packageRecordIds: ["hidden-unknown-kind"],
      },
    );
    expect(unknownKindResult).toMatchObject({
      ok: false,
      errors: [
        {
          code: "hidden-leakage",
          diagnostic: {
            guard: "package-id",
            field: "root.visiblePatch.knownFacts.add[0].sourceRecordId",
            sourceRef: "pinned-package-id",
          },
        },
      ],
    });

    const sessionWithEvent = {
      ...packageSession(),
      packageProgress: {
        version: 1 as const,
        records: [],
        events: [
          {
            id: "pkg-evt-1",
            turnId: "t-0",
            recordId: "clue-sluice-sabotage",
            kind: "clue" as const,
            status: "resolved" as const,
            note: "Found lock note",
            recordedAt: "2026-12-03T10:00:00Z",
          },
        ],
        actors: [],
        actorEvents: [],
        revealedSecretIds: [],
      },
    };
    const eventRef = proposal();
    eventRef.visiblePatch.knownFacts.add = [
      {
        text: "A provisional note citing an internal progress event ID.",
        source: "provisional",
        sourceRecordId: "pkg-evt-1",
      },
    ];
    const eventRefResult = applyCompletedTurn(sessionWithEvent, eventRef, {
      ...meta,
      packageRecordIds: ["pkg-evt-1"],
    });
    expect(eventRefResult).toMatchObject({
      ok: false,
      errors: [
        {
          code: "hidden-leakage",
          diagnostic: {
            guard: "package-id",
            field: "root.visiblePatch.knownFacts.add[0].sourceRecordId",
            sourceRef: "pinned-package-id",
          },
        },
      ],
    });

    const secretRef = proposal();
    secretRef.visiblePatch.knownFacts.add = [
      {
        text: "An old debt hangs over the mill.",
        source: "canonical",
        sourceRecordId: "secret-unrevealed",
      },
    ];
    const secretResult = applyCompletedTurn(packageSession(), secretRef, {
      ...meta,
      packageRecordIds: ["secret-unrevealed"],
      packageSecretTexts: {
        "secret-unrevealed": "The bailiff forged the debt.",
      },
    });
    expect(secretResult).toMatchObject({
      ok: false,
      errors: [
        {
          code: "hidden-leakage",
          diagnostic: {
            guard: "package-id",
            field: "root.visiblePatch.knownFacts.add[0].sourceRecordId",
            sourceRef: "pinned-package-id",
          },
        },
      ],
    });

    const proseLeak = proposal();
    proseLeak.visiblePatch.knownFacts.add = [
      {
        text: "See enc-wheel-room-wick for details.",
        source: "provisional",
      },
    ];
    const proseResult = applyCompletedTurn(packageSession(), proseLeak, {
      ...meta,
      packageRecordIds: ["enc-wheel-room-wick"],
    });
    expect(proseResult).toMatchObject({
      ok: false,
      errors: [
        {
          code: "hidden-leakage",
          diagnostic: {
            guard: "package-id",
            field: "root.visiblePatch.knownFacts.add[0].text",
            sourceRef: "pinned-package-id",
          },
        },
      ],
    });
  });

  it("blocks GM-only link IDs pointing to player-visible records across preview, turn, and OOC without blocking target names or plain-word prose", () => {
    const pkg = AdventureJsonV1Schema.parse({
      formatVersion: "adventure-json/v1",
      id: "link-guard-test",
      title: "Link Guard",
      version: "1.0.0",
      premise: { background: "Dockside", hook: "Investigate" },
      source: { title: "Link Guard" },
      locations: [
        {
          id: "loc-harbour",
          name: "Harbour District",
          summary: "Busy quay.",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
        {
          id: "hall",
          name: "Guild Hall",
          summary: "Stone hall.",
          parentLocationId: "loc-harbour",
          connections: [{ targetLocationId: "loc-cove", description: "Steps" }],
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: {
            parentLocationId: "gm-only",
            connections: "gm-only",
          },
        },
        {
          id: "loc-cove",
          name: "Low Cove",
          summary: "Muddy shore.",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      actors: [
        {
          id: "actor-kell",
          name: "Piermaster Kell",
          summary: "Runs the jetty.",
          factionId: "faction-smugglers",
          locationId: "hall",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: { factionId: "gm-only", locationId: "gm-only" },
        },
      ],
      factions: [
        {
          id: "faction-smugglers",
          name: "Smugglers' Guild",
          summary: "Syndicate on the water.",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      scenes: [
        {
          id: "s1",
          title: "Landing",
          summary: "Start.",
          locationId: "loc-harbour",
          branches: [{ targetSceneId: "s2", description: "Slip below" }],
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: { branches: "gm-only" },
        },
        {
          id: "s2",
          title: "Timber Vault",
          summary: "Lower storeroom.",
          locationId: "loc-cove",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      encounters: [],
      clues: [],
      rumours: [],
      items: [],
      secrets: [],
      endings: [],
      unresolved: [],
    });

    const guardMeta = {
      ...meta,
      packageSceneIds: ["s1", "s2"],
      packageRecordIds: [
        ...new Set([
          ...adventureJsonHiddenRecordIds(pkg),
          ...adventureJsonGmOnlyReferenceIds(pkg),
        ]),
      ],
      packageVisibleRecordIds: adventureJsonPlayerVisibleRecordIds(pkg),
      packageNonSecretRecordIds: adventureJsonNonSecretRecordIds(pkg),
      packageGmOnlyText: adventureJsonGmOnlyText(pkg),
    };

    // Streamed preview: GM-only link IDs (including short structured "s2") are blocked.
    for (const leakedId of [
      "faction-smugglers",
      "loc-harbour",
      "loc-cove",
      "s2",
    ]) {
      expect(
        detectPackageTextLeakage(`Revealed link: ${leakedId}`, guardMeta),
      ).toMatchObject([{ field: "root", secretId: "pinned-package-id" }]);
    }

    // Legitimate prose naming the visible target's human name or plain English word "hall" passes.
    expect(
      detectPackageTextLeakage(
        "Smugglers' Guild sailors walk through the Guild Hall toward Harbour District.",
        guardMeta,
      ),
    ).toEqual([]);

    // OOC guard blocks GM-only link IDs while allowing visible target names.
    const baseSession = {
      ...packageSession(),
      packageProgress: { sceneId: "s1" },
    };
    expect(
      guardAdventureOocReply(
        { kind: "ooc", answer: "Kell belongs to faction-smugglers." },
        baseSession,
        guardMeta,
      ).leaked,
    ).toBe(true);
    expect(
      guardAdventureOocReply(
        {
          kind: "ooc",
          answer: "You can ask around the Harbour District hall.",
        },
        baseSession,
        guardMeta,
      ).leaked,
    ).toBe(false);

    // Completed turn rejects leaked GM-only link ID in narration, but allows visible target name + valid sourceRecordId provenance.
    const leakedTurn = proposal();
    leakedTurn.narration = "A secret tunnel connects to loc-cove.";
    expect(
      applyCompletedTurn(baseSession, leakedTurn, guardMeta),
    ).toMatchObject({
      ok: false,
      errors: [
        {
          code: "hidden-leakage",
          diagnostic: {
            guard: "package-id",
            field: "root.narration",
            sourceRef: "pinned-package-id",
          },
        },
      ],
    });

    const safeTurn = proposal();
    safeTurn.narration =
      "The Smugglers' Guild pier sits quiet beside the stone hall in Harbour District.";
    safeTurn.visiblePatch.knownFacts.add = [
      {
        text: "Smugglers' Guild barges anchor near Harbour District.",
        source: "canonical",
        sourceRecordId: "faction-smugglers",
      },
    ];
    expect(applyCompletedTurn(baseSession, safeTurn, guardMeta).ok).toBe(true);
  });

  it("boundary-matches uncommon alphabetic GM-only link IDs in prose while keeping allowlisted plain words exact-only", () => {
    const pkg = AdventureJsonV1Schema.parse({
      formatVersion: "adventure-json/v1",
      id: "alphabetic-link-guard",
      title: "Alphabetic Link Guard",
      version: "1.0.0",
      premise: { background: "Harbour", hook: "Follow the ledger" },
      source: { title: "Alphabetic Link Guard" },
      locations: [
        {
          id: "vornak",
          name: "Ashwind Keep",
          summary: "Old river keep.",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
        {
          id: "hall",
          name: "Guild Hall",
          summary: "Stone hall.",
          parentLocationId: "vornak",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: { parentLocationId: "gm-only" },
        },
      ],
      actors: [
        {
          id: "xylarion",
          name: "Harbour Clerk",
          summary: "Sits beside the ledger.",
          locationId: "hall",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: { locationId: "gm-only" },
        },
      ],
      factions: [],
      scenes: [
        {
          id: "s1",
          title: "Quay",
          summary: "Start.",
          locationId: "hall",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      encounters: [],
      clues: [],
      rumours: [],
      items: [],
      secrets: [],
      endings: [],
      unresolved: [],
    });

    const guardMeta = {
      ...meta,
      packageSceneIds: ["s1"],
      packageRecordIds: [
        ...new Set([
          ...adventureJsonHiddenRecordIds(pkg),
          ...adventureJsonGmOnlyReferenceIds(pkg),
        ]),
      ],
      packageVisibleRecordIds: adventureJsonPlayerVisibleRecordIds(pkg),
      packageNonSecretRecordIds: adventureJsonNonSecretRecordIds(pkg),
      packageGmOnlyText: adventureJsonGmOnlyText(pkg),
    };
    const baseSession = {
      ...packageSession(),
      packageProgress: { sceneId: "s1" },
    };

    // Uncommon alphabetic-only ID ("vornak") masked via fieldVisibility is caught inside prose
    // across streamed preview, OOC reply, and completed turn narration (case-insensitively).
    expect(
      detectPackageTextLeakage("The ledger points to vornak.", guardMeta),
    ).toMatchObject([{ field: "root", secretId: "pinned-package-id" }]);
    expect(
      detectPackageTextLeakage(
        "The ledger points to Vornak's seal.",
        guardMeta,
      ),
    ).toMatchObject([{ field: "root", secretId: "pinned-package-id" }]);
    expect(
      guardAdventureOocReply(
        { kind: "ooc", answer: "The ledger points to vornak." },
        baseSession,
        guardMeta,
      ).leaked,
    ).toBe(true);

    const leakedTurn = proposal();
    leakedTurn.narration = "The ledger points to vornak.";
    expect(
      applyCompletedTurn(baseSession, leakedTurn, guardMeta),
    ).toMatchObject({
      ok: false,
      errors: [
        {
          code: "hidden-leakage",
          diagnostic: {
            guard: "package-id",
            field: "root.narration",
            sourceRef: "pinned-package-id",
          },
        },
      ],
    });

    // Respects word boundaries and visible target names without false positives.
    expect(
      detectPackageTextLeakage(
        "The clerk at Ashwind Keep studies vornakian runes in the hall.",
        guardMeta,
      ),
    ).toEqual([]);

    // Allowlisted plain word ("hall") does not false-positive in prose, but bare "hall" still matches.
    const proseHallTurn = proposal();
    proseHallTurn.narration = "Lanterns glow in the hall at Ashwind Keep.";
    expect(applyCompletedTurn(baseSession, proseHallTurn, guardMeta).ok).toBe(
      true,
    );
    expect(detectPackageTextLeakage("hall", guardMeta)).toMatchObject([
      { field: "root", secretId: "pinned-package-id" },
    ]);
    const bareHallTurn = proposal();
    bareHallTurn.narration = "hall";
    expect(
      applyCompletedTurn(baseSession, bareHallTurn, guardMeta),
    ).toMatchObject({
      ok: false,
      errors: [
        {
          code: "hidden-leakage",
          diagnostic: {
            guard: "package-id",
            field: "root.narration",
            sourceRef: "pinned-package-id",
          },
        },
      ],
    });
  });

  it("matches IDs and GM-only text case-insensitively under Turkish locale casing", () => {
    const original = String.prototype.toLocaleLowerCase;
    String.prototype.toLocaleLowerCase = function (this: string) {
      return original.call(this, "tr-TR");
    };
    try {
      expect(
        detectPackageTextLeakage("The ledger points to Izmir.", {
          packageRecordIds: ["izmir"],
        }),
      ).toMatchObject([{ field: "root", secretId: "pinned-package-id" }]);

      expect(
        detectPackageTextLeakage("The ledger points to izmir.", {
          packageRecordIds: ["Izmir"],
        }),
      ).toMatchObject([{ field: "root", secretId: "pinned-package-id" }]);

      expect(
        detectPackageTextLeakage("Walk quietly down the CITY street.", {
          packageRecordIds: ["city"],
        }),
      ).toEqual([]);
      expect(
        detectPackageTextLeakage("CITY", { packageRecordIds: ["city"] }),
      ).toMatchObject([{ field: "root", secretId: "pinned-package-id" }]);

      expect(
        detectPackageTextLeakage("Rumours whisper of Izmir Vault.", {
          packageGmOnlyText: ["izmir vault"],
        }),
      ).toMatchObject([{ field: "root", secretId: "pinned-package-text" }]);
    } finally {
      String.prototype.toLocaleLowerCase = original;
    }
  });

  it("compiles and reuses cached ID and text matchers once per immutable guard array across many streamed previews", () => {
    const rawIds = Array.from({ length: 5_000 }, (_, i) => `record-${i}`);
    let idElementReads = 0;
    const trackedIds = new Proxy(rawIds, {
      get(target, prop, receiver) {
        if (typeof prop === "string" && /^\d+$/.test(prop)) {
          idElementReads += 1;
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    const rawTexts = Array.from(
      { length: 1_000 },
      (_, i) => `secret phrase number ${i}`,
    );
    let textElementReads = 0;
    const trackedTexts = new Proxy(rawTexts, {
      get(target, prop, receiver) {
        if (typeof prop === "string" && /^\d+$/.test(prop)) {
          textElementReads += 1;
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    const guardMeta = {
      packageRecordIds: trackedIds,
      packageGmOnlyText: trackedTexts,
    };

    for (let i = 0; i < 200; i += 1) {
      expect(
        detectPackageTextLeakage(
          `Safe streamed delta ${i} along the misty river jetty.`,
          guardMeta,
        ),
      ).toEqual([]);
    }
    expect(idElementReads).toBe(rawIds.length);
    expect(textElementReads).toBe(rawTexts.length);

    expect(
      detectPackageTextLeakage(
        "The ferryman mentions record-4999 in passing.",
        guardMeta,
      ),
    ).toMatchObject([{ field: "root", secretId: "pinned-package-id" }]);
    expect(
      detectPackageTextLeakage(
        "You hear secret phrase number 999 nearby.",
        guardMeta,
      ),
    ).toMatchObject([{ field: "root", secretId: "pinned-package-text" }]);
    expect(idElementReads).toBe(rawIds.length);
    expect(textElementReads).toBe(rawTexts.length);
  });

  it("caches filtered GM-only text and stored progress guards when packageProgress holds revealed secrets and progress events", () => {
    const revealedSecretText =
      "The harbourmaster unlocked the river sluice before dusk";
    const unrevealedSecretText =
      "The bailiff bribed three dockhands behind the shed";
    const rawTexts = [
      revealedSecretText,
      unrevealedSecretText,
      ...Array.from({ length: 1_000 }, (_, i) => `hidden archive entry ${i}`),
    ];
    let textElementReads = 0;
    const trackedTexts = new Proxy(rawTexts, {
      get(target, prop, receiver) {
        if (typeof prop === "string" && /^\d+$/.test(prop)) {
          textElementReads += 1;
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    const rawEvents = [
      {
        id: "pkg-evt-cached-1",
        turnId: "t-1",
        recordId: "clue-sluice-sabotage",
        kind: "clue" as const,
        status: "resolved" as const,
        note: "Tobiah filed the sluice pin secretly",
        recordedAt: "2026-12-03T10:00:00Z",
      },
      ...Array.from({ length: 50 }, (_, i) => ({
        id: `pkg-evt-extra-${i}`,
        turnId: "t-1",
        recordId: "clue-sluice-sabotage",
        kind: "clue" as const,
        status: "resolved" as const,
        note: `Internal ledger entry note ${i}`,
        recordedAt: "2026-12-03T10:00:00Z",
      })),
    ];
    let eventReads = 0;
    const trackedEvents = new Proxy(rawEvents, {
      get(target, prop, receiver) {
        if (typeof prop === "string" && /^\d+$/.test(prop)) {
          eventReads += 1;
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    const sessionWithProgress: AdventureSession = {
      ...packageSession(),
      packageProgress: {
        version: 1,
        sceneId: "ros-scene-1-landing",
        records: [],
        events: trackedEvents,
        actors: [
          {
            actorId: "actor-maren-holt",
            status: "present",
            disposition: "wary",
            facts: ["Carries a forged bailiff writ in her boot"],
          },
        ],
        actorEvents: [
          {
            id: "actor-evt-cached-1",
            turnId: "t-1",
            actorId: "actor-maren-holt",
            status: "present",
            certainty: "confirmed",
            fact: "Stashed copper lantern behind the reeds",
            note: "Watched the ferryman unload crates",
          },
        ],
        revealedSecretIds: ["secret-revealed"],
      },
    };

    const guardMeta = {
      packageGmOnlyText: trackedTexts,
      packageSecretTexts: {
        "secret-revealed": revealedSecretText,
        "secret-unrevealed": unrevealedSecretText,
      },
    };

    // Repeated streamed deltas mentioning the REVEALED secret must succeed without recompiling guards.
    for (let i = 0; i < 200; i += 1) {
      expect(
        detectPackageTextLeakage(
          `Delta ${i}: ${revealedSecretText}.`,
          guardMeta,
          sessionWithProgress,
        ),
      ).toEqual([]);
    }
    expect(textElementReads).toBe(rawTexts.length);
    // Fingerprint reads `.at(-1)` once per delta (200) plus the single initial compile pass (51).
    expect(eventReads).toBe(rawEvents.length + 200);

    // Unrevealed package text and stored progress secrets/IDs are still caught without re-reading rawTexts.
    expect(
      detectPackageTextLeakage(
        `Someone admits ${unrevealedSecretText}.`,
        guardMeta,
        sessionWithProgress,
      ),
    ).toMatchObject([{ field: "root", secretId: "pinned-package-text" }]);
    expect(
      detectPackageTextLeakage(
        "They whisper Tobiah filed the sluice pin secretly.",
        guardMeta,
        sessionWithProgress,
      ),
    ).toMatchObject([{ field: "root", secretId: "pinned-package-text" }]);
    expect(
      detectPackageTextLeakage(
        "She carries a forged bailiff writ in her boot.",
        guardMeta,
        sessionWithProgress,
      ),
    ).toMatchObject([{ field: "root", secretId: "pinned-package-text" }]);
    expect(
      detectPackageTextLeakage(
        "Evidence cites pkg-evt-cached-1 and actor-evt-cached-1.",
        guardMeta,
        sessionWithProgress,
      ),
    ).toMatchObject([{ field: "root", secretId: "pinned-package-id" }]);
    expect(textElementReads).toBe(rawTexts.length);

    // Revealing a second secret cleanly invalidates the revealedKey cache once and exempts the new secret.
    const nextSession: AdventureSession = {
      ...sessionWithProgress,
      packageProgress: {
        ...sessionWithProgress.packageProgress!,
        revealedSecretIds: ["secret-revealed", "secret-unrevealed"],
      },
    };
    expect(
      detectPackageTextLeakage(
        `Both truths emerge: ${unrevealedSecretText}.`,
        guardMeta,
        nextSession,
      ),
    ).toEqual([]);
    expect(textElementReads).toBe(rawTexts.length * 2);
  });
});
