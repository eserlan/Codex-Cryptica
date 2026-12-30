import { describe, expect, it } from "vitest";
import {
  applyCompletedTurn,
  classifyHiddenLeakageFinding,
  detectHiddenLeakage,
  detectHiddenTextLeakage,
  detectPackageLeakage,
  detectPackageTextLeakage,
  type CommitMetadata,
} from "../src";
import { meta, proposal, session } from "./reducer-fixtures";

const hiddenCreditor = "Dorje secretly holds the village debts";
const hiddenRinger = "The missing ringer lives beneath the shrine";

describe("GM-only improv secrecy at the commit boundary", () => {
  it("checks narration from a partial proposal without requiring a hidden patch", () => {
    const current = session();
    current.hiddenState.secrets.push({
      id: "secret-1",
      text: hiddenCreditor,
      status: "hidden",
    });

    expect(
      detectHiddenLeakage(current, {
        kind: "complete",
        narration: hiddenCreditor,
        revealSecretIds: [],
      } as never),
    ).toContainEqual({ field: "root.narration", secretId: "secret-1" });
  });

  it("rejects a same-turn leak of a newly proposed secret", () => {
    const draft = proposal();
    draft.narration = hiddenCreditor;
    draft.hiddenPatch.secrets.add.push({
      text: hiddenCreditor,
      status: "hidden",
    });

    expect(detectHiddenLeakage(session(), draft)).toContainEqual({
      field: "root.narration",
      secretId: "proposed-secret-0",
    });
    const committed = applyCompletedTurn(session(), draft, meta);
    expect(committed.ok).toBe(false);
    if (!committed.ok) {
      expect(committed.errors[0]?.code).toBe("hidden-leakage");
      expect(JSON.stringify(committed.errors)).not.toContain(hiddenCreditor);
    }
  });

  it("checks available secret additions when a malformed patch omits gmThreads", () => {
    const text = "The sealed ledger names the witness";
    expect(
      detectHiddenTextLeakage(session(), text, {
        hiddenPatch: {
          secrets: {
            add: [{ text, status: "hidden" }],
            update: [],
            removeIds: [],
          },
        },
      } as never),
    ).toContainEqual({ field: "root", secretId: "proposed-secret-0" });
  });

  it("rejects a new secret marked revealed without an existing reveal ID", () => {
    const draft = proposal();
    draft.narration = hiddenCreditor;
    draft.hiddenPatch.secrets.add.push({
      text: hiddenCreditor,
      status: "revealed",
    });

    expect(detectHiddenLeakage(session(), draft)).toContainEqual({
      field: "root.narration",
      secretId: "proposed-secret-0",
    });
    const committed = applyCompletedTurn(session(), draft, meta);
    expect(committed.ok).toBe(false);
    if (!committed.ok) expect(committed.errors[0]?.code).toBe("hidden-leakage");
  });

  it("rejects copied text from a newly proposed GM-only thread", () => {
    const draft = proposal();
    draft.hiddenPatch.gmThreads.add.push({
      text: hiddenCreditor,
      status: "hidden",
    });
    draft.suggestedActions = [
      `Accuse ${hiddenCreditor}.`,
      "Ask the clerk to show the ledger.",
      "Leave the market.",
    ];

    expect(detectHiddenLeakage(session(), draft)).toContainEqual({
      field: "root.suggestedActions[0]",
      secretId: "proposed-thread-0",
    });
    const committed = applyCompletedTurn(session(), draft, meta);
    expect(committed.ok).toBe(false);
    if (!committed.ok) expect(committed.errors[0]?.code).toBe("hidden-leakage");
  });

  it("guards already committed hidden threads in narration and streaming text", () => {
    const current = session();
    current.hiddenState.gmThreads.push({
      id: "thread-1",
      text: hiddenRinger,
      status: "hidden",
    });

    const draft = proposal();
    draft.narration = hiddenRinger;
    expect(detectHiddenLeakage(current, draft)).toContainEqual({
      field: "root.narration",
      secretId: "thread-1",
    });
    expect(detectHiddenTextLeakage(current, hiddenRinger)).toContainEqual({
      field: "root",
      secretId: "thread-1",
    });
  });

  it("allows signs from newly revealed threads without exposing their GM text", () => {
    const current = session();
    current.hiddenState.gmThreads.push({
      id: "thread-1",
      text: hiddenRinger,
      status: "revealed",
    });
    const draft = proposal();
    draft.narration = hiddenRinger;
    expect(detectHiddenLeakage(current, draft)).toEqual([]);

    current.hiddenState.gmThreads[0]!.status = "hidden";
    draft.hiddenPatch.gmThreads.update.push({
      id: "thread-1",
      text: hiddenRinger + ". The bell rings once after midnight.",
      status: "revealed",
    });
    draft.narration = "A bell rings once after midnight, then falls silent.";
    expect(detectHiddenLeakage(current, draft)).toEqual([]);

    draft.narration = hiddenRinger + ". The bell rings once after midnight.";
    expect(detectHiddenLeakage(current, draft)).toContainEqual({
      field: "root.narration",
      secretId: "thread-1",
    });
    const committed = applyCompletedTurn(current, draft, meta);
    expect(committed.ok).toBe(false);
    if (!committed.ok) expect(committed.errors[0]?.code).toBe("hidden-leakage");
  });

  it("guards updated hidden text as well as the earlier committed value", () => {
    const current = session();
    current.hiddenState.secrets.push({
      id: "secret-1",
      text: hiddenRinger,
      status: "hidden",
    });
    const draft = proposal();
    draft.hiddenPatch.secrets.update.push({
      id: "secret-1",
      text: hiddenCreditor,
      status: "hidden",
    });

    draft.narration = hiddenRinger;
    expect(detectHiddenLeakage(current, draft)).toContainEqual({
      field: "root.narration",
      secretId: "secret-1",
    });
    draft.narration = hiddenCreditor;
    expect(detectHiddenLeakage(current, draft)).toContainEqual({
      field: "root.narration",
      secretId: "secret-1",
    });
  });

  it("does not let an update mark a hidden secret revealed without its ID", () => {
    const current = session();
    current.hiddenState.secrets.push({
      id: "secret-1",
      text: hiddenRinger,
      status: "hidden",
    });
    const draft = proposal();
    draft.hiddenPatch.secrets.update.push({
      id: "secret-1",
      text: hiddenCreditor,
      status: "revealed",
    });
    draft.narration = hiddenCreditor;

    expect(detectHiddenLeakage(current, draft)).toContainEqual({
      field: "root.narration",
      secretId: "secret-1",
    });
    const committed = applyCompletedTurn(current, draft, meta);
    expect(committed.ok).toBe(false);
    if (!committed.ok) expect(committed.errors[0]?.code).toBe("hidden-leakage");
  });

  it("reveals an updated secret only when its existing ID is explicit", () => {
    const current = session();
    current.hiddenState.secrets.push({
      id: "secret-1",
      text: hiddenRinger,
      status: "hidden",
    });
    const draft = proposal();
    draft.hiddenPatch.secrets.update.push({
      id: "secret-1",
      text: hiddenCreditor,
      status: "hidden",
    });
    draft.revealSecretIds = ["secret-1"];
    draft.narration = hiddenCreditor;

    const committed = applyCompletedTurn(current, draft, meta);
    expect(committed.ok).toBe(true);
    if (committed.ok) {
      expect(
        committed.value.hiddenState.secrets.find(
          (secret) => secret.id === "secret-1",
        )?.status,
      ).toBe("revealed");
    }
  });

  it("allows hidden-only inventions, public narration and genuine secret reveals", () => {
    const current = session();
    current.hiddenState.secrets.push({
      id: "known-secret",
      text: hiddenRinger,
      status: "hidden",
    });
    const draft = proposal();
    draft.narration = "The tally-keeper points to the public account rolls.";
    draft.hiddenPatch.gmThreads.add.push({
      text: hiddenCreditor,
      status: "hidden",
    });
    draft.hiddenPatch.secrets.add.push({
      text: "The clerk has kept a second set of books.",
      status: "revealed",
    });
    expect(detectHiddenLeakage(current, draft)).toEqual([]);
    const committed = applyCompletedTurn(current, draft, meta);
    expect(committed.ok).toBe(true);
    if (committed.ok) {
      expect(
        committed.value.hiddenState.secrets.find(
          (secret) =>
            secret.text === "The clerk has kept a second set of books.",
        )?.status,
      ).toBe("hidden");
    }

    const discovered = proposal();
    discovered.narration = hiddenRinger;
    discovered.revealSecretIds = ["known-secret"];
    expect(detectHiddenLeakage(current, discovered)).toEqual([]);
  });

  it("does not make newly proposed secrets revealable by arbitrary IDs", () => {
    const draft = proposal();
    draft.narration = hiddenCreditor;
    draft.hiddenPatch.secrets.add.push({
      text: hiddenCreditor,
      status: "hidden",
    });
    draft.revealSecretIds = ["proposed-secret-0"];
    expect(detectHiddenLeakage(session(), draft)).toContainEqual({
      field: "root.narration",
      secretId: "proposed-secret-0",
    });
  });

  it("guards stored and same-turn gm-only provisionalFact summaries without self-rejection or spoof bypass", () => {
    const secretSummary =
      "The bailiff forged the harbourmaster seal last winter.";
    const current = session();
    current.provisionalFacts.push({
      id: "pf-gm-1",
      kind: "clue",
      name: "Crow",
      summary: secretSummary,
      visibility: "gm-only",
      provenance: "play",
    });

    // Stored gm-only summary leaked in narration, suggestedActions, visiblePatch, or player-visible provisionalFacts
    const leakedNarration = proposal();
    leakedNarration.narration = secretSummary;
    const narrationFindings = detectHiddenLeakage(current, leakedNarration);
    expect(narrationFindings).toContainEqual({
      field: "root.narration",
      secretId: "gm-provisional-fact:pf-gm-1",
    });
    expect(classifyHiddenLeakageFinding(narrationFindings[0]!)).toEqual({
      guard: "scenario-secret",
      field: "root.narration",
      sourceRef: "session-secret",
    });
    expect(detectHiddenTextLeakage(current, secretSummary)).toContainEqual({
      field: "root",
      secretId: "gm-provisional-fact:pf-gm-1",
    });

    const leakedAction = proposal();
    leakedAction.suggestedActions = [
      `Ask about how ${secretSummary}`,
      "Leave the hall.",
      "Inspect the pier.",
    ];
    expect(detectHiddenLeakage(current, leakedAction)).toContainEqual({
      field: "root.suggestedActions[0]",
      secretId: "gm-provisional-fact:pf-gm-1",
    });

    const leakedVisiblePatch = proposal();
    leakedVisiblePatch.visiblePatch.knownFacts.add.push({
      text: secretSummary,
      source: "provisional",
    });
    expect(detectHiddenLeakage(current, leakedVisiblePatch)).toContainEqual({
      field: "root.visiblePatch.knownFacts.add[0].text",
      secretId: "gm-provisional-fact:pf-gm-1",
    });

    // Spoofing revealSecretIds with raw ID or gm-provisional-fact: prefix still rejects
    for (const spoofId of ["pf-gm-1", "gm-provisional-fact:pf-gm-1"]) {
      const spoofed = proposal();
      spoofed.narration = secretSummary;
      spoofed.revealSecretIds = [spoofId];
      expect(detectHiddenLeakage(current, spoofed)).toContainEqual({
        field: "root.narration",
        secretId: "gm-provisional-fact:pf-gm-1",
      });
      const rejected = applyCompletedTurn(current, spoofed, meta);
      expect(rejected.ok).toBe(false);
      if (!rejected.ok) expect(rejected.errors[0]?.code).toBe("hidden-leakage");
    }

    // Short/common-word gm-only provisional fact names do not collide with innocent prose
    const commonWordSession = session();
    commonWordSession.provisionalFacts.push(
      {
        id: "pf-crow",
        kind: "person",
        name: "Crow",
        summary: "Unrelated hidden crow secret.",
        visibility: "gm-only",
      },
      {
        id: "pf-ash",
        kind: "item",
        name: "Ash",
        summary: "Unrelated hidden ash secret.",
        visibility: "gm-only",
      },
      {
        id: "pf-inn",
        kind: "place",
        name: "Inn",
        summary: "Unrelated hidden inn secret.",
        visibility: "gm-only",
      },
    );
    const innocent = proposal();
    innocent.narration =
      "A crowd gathers beside the ashes near the inner gate.";
    expect(detectHiddenLeakage(commonWordSession, innocent)).toEqual([]);

    // Creating a same-turn gm-only provisional fact whose summary is absent from player-facing fields never self-rejects
    const cleanCreate = proposal();
    cleanCreate.narration = "Rain drums on the slate roof of the watchhouse.";
    cleanCreate.provisionalFacts.push({
      kind: "clue",
      name: "Forged Seal",
      summary: hiddenCreditor,
      visibility: "gm-only",
    });
    expect(detectHiddenLeakage(session(), cleanCreate)).toEqual([]);
    const pkgMeta: CommitMetadata = {
      ...meta,
      packageGmOnlyText: [hiddenCreditor],
      packageRecordIds: ["sec-pkg-1"],
      packageSecretTexts: { "sec-pkg-1": hiddenCreditor },
    };
    expect(detectPackageLeakage(cleanCreate, pkgMeta, session())).toEqual([]);
    const committedClean = applyCompletedTurn(session(), cleanCreate, meta);
    expect(committedClean.ok).toBe(true);

    // Same-turn gm-only provisional fact leaked into player-visible provisionalFacts[1] preserves index [1] and blocks spoofed revealSecretIds
    const sameTurnLeak = proposal();
    sameTurnLeak.provisionalFacts.push(
      {
        kind: "clue",
        name: "Private Ledger Note",
        summary: hiddenCreditor,
        visibility: "gm-only",
      },
      {
        kind: "clue",
        name: "Public Rumour",
        summary: hiddenCreditor,
        visibility: "player-visible",
      },
    );
    sameTurnLeak.revealSecretIds = ["proposed-provisional-fact-0"];
    const sameTurnFindings = detectHiddenLeakage(session(), sameTurnLeak);
    expect(sameTurnFindings).toContainEqual({
      field: "root.provisionalFacts[1].summary",
      secretId: "proposed-provisional-fact-0",
    });
    const rejectedSameTurn = applyCompletedTurn(session(), sameTurnLeak, meta);
    expect(rejectedSameTurn.ok).toBe(false);
    if (!rejectedSameTurn.ok) {
      expect(rejectedSameTurn.errors[0]?.code).toBe("hidden-leakage");
    }
  });

  it("validates sourceRecordIds elements and supports revealSecretIds in detectPackageTextLeakage", () => {
    const pkgMeta: CommitMetadata = {
      ...meta,
      packageGmOnlyText: [hiddenRinger],
      packageRecordIds: ["sec-pkg-1", "actor-gm-1", "loc-vis-1"],
      packageVisibleRecordIds: ["loc-vis-1"],
      packageSecretTexts: { "sec-pkg-1": hiddenRinger },
    };

    // Unrevealed secret ID and GM-only record ID in root.sourceRecordIds and nested .sourceRecordIds are rejected
    for (const badId of ["sec-pkg-1", "actor-gm-1"]) {
      const badRoot = proposal();
      badRoot.sourceRecordIds = [badId];
      expect(detectPackageLeakage(badRoot, pkgMeta, session())).toContainEqual({
        field: "root.sourceRecordIds[0]",
        secretId: "pinned-package-id",
      });

      const badNested = proposal();
      badNested.visiblePatch.knownFacts.add.push({
        text: "A public pier stands by the tidewall.",
        source: "canonical",
        sourceRecordIds: [badId],
      } as never);
      expect(
        detectPackageLeakage(badNested, pkgMeta, session()),
      ).toContainEqual({
        field: "root.visiblePatch.knownFacts.add[0].sourceRecordIds[0]",
        secretId: "pinned-package-id",
      });
    }

    // Revealed secret ID and allowed provenance ID in sourceRecordIds are permitted
    const allowedDraft = proposal();
    allowedDraft.revealSecretIds = ["sec-pkg-1"];
    allowedDraft.sourceRecordIds = ["loc-vis-1", "sec-pkg-1"];
    expect(detectPackageLeakage(allowedDraft, pkgMeta, session())).toEqual([]);

    // detectPackageTextLeakage: unrevealed flags text, revealSecretIds context excludes authorised secret text, raw package ID still blocked
    expect(detectPackageTextLeakage(hiddenRinger, pkgMeta, session())).toEqual([
      { field: "root", secretId: "pinned-package-text" },
    ]);
    expect(
      detectPackageTextLeakage(hiddenRinger, pkgMeta, session(), {
        revealSecretIds: ["sec-pkg-1"],
      }),
    ).toEqual([]);
    expect(
      detectPackageTextLeakage(
        `${hiddenRinger} (ref: sec-pkg-1)`,
        pkgMeta,
        session(),
        { revealSecretIds: ["sec-pkg-1"] },
      ),
    ).toContainEqual({ field: "root", secretId: "pinned-package-id" });
  });
});
