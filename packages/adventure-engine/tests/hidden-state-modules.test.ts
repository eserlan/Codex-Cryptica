import { describe, expect, it } from "vitest";
import * as publicApi from "../src/hidden-state";
import {
  classifyHiddenLeakageFinding,
  normalize,
  playerFacingStrings,
} from "../src/hidden-leakage-fields";
import {
  ensureScenarioSecrets,
  scenarioEventSecretId,
  scenarioSecretSources,
} from "../src/scenario-secret-sources";
import {
  historicalAnchorSecretIds,
  historicalAnchorSecretSources,
} from "../src/historical-secret-sources";
import {
  constrainHiddenSecretVisibility,
  proposedHiddenSources,
} from "../src/proposed-hidden-sources";
import {
  collectRevealedSecretTexts,
  secretIdAuthorization,
} from "../src/package-secret-authorization";
import {
  compilePackageIdGuard,
  compilePackageTextGuard,
  matchesPackageIdGuard,
  matchesPackageTextGuard,
  progressGuardsFor,
} from "../src/package-leakage-guards";
import {
  detectPackageLeakage,
  detectPackageTextLeakage,
} from "../src/package-leakage";
import {
  createHiddenTextMatcher,
  detectHiddenTextLeakage,
  revealedSecretIds,
} from "../src/hidden-leakage";
import { anchorSession } from "./historical-anchor-fixtures";
import { meta, proposal, scenario, session } from "./reducer-fixtures";

describe("hidden-state module contracts", () => {
  it("preserves the compatibility exports without exposing internal helpers", () => {
    expect(Object.keys(publicApi).sort()).toEqual(
      [
        "SCENARIO_IF_INVESTIGATED_SECRET_ID",
        "SCENARIO_TRUTH_SECRET_ID",
        "authorisedRevealedSecretIds",
        "classifyHiddenLeakageFinding",
        "collectRevealedSecretTexts",
        "constrainHiddenSecretVisibility",
        "createHiddenTextMatcher",
        "createSubstringMatcher",
        "detectHiddenLeakage",
        "detectHiddenTextLeakage",
        "detectPackageLeakage",
        "detectPackageTextLeakage",
        "ensureScenarioSecrets",
        "historicalAnchorSecretIds",
        "historicalAnchorSecretSources",
        "revealedSecretIds",
        "scenarioEventSecretId",
      ].sort(),
    );
    expect(publicApi.detectPackageLeakage).toBe(detectPackageLeakage);
  });

  it("projects visible fields and classifies diagnostics without revealing IDs", () => {
    const draft = proposal();
    draft.hiddenPatch.secrets.add.push({
      text: "Private ledger",
      status: "hidden",
    });
    draft.narration = "Public square";
    expect(playerFacingStrings(draft)).toContainEqual([
      "root.narration",
      "Public square",
    ]);
    expect(
      playerFacingStrings(draft).some(
        ([, value]) => value === "Private ledger",
      ),
    ).toBe(false);
    expect(normalize(" A\n B ")).toBe("a b");
    for (const [secretId, guard, sourceRef] of [
      ["pinned-package-text", "package-text", "pinned-package-text"],
      ["pinned-package-id", "package-id", "pinned-package-id"],
      [
        "historical-anchor-private",
        "scenario-secret",
        "historical-anchor-secret",
      ],
      ["scenario-private", "scenario-secret", "scenario-secret"],
      ["private", "scenario-secret", "session-secret"],
    ]) {
      expect(
        classifyHiddenLeakageFinding({ field: "root", secretId: secretId! }),
      ).toEqual({ field: "root", guard, sourceRef });
    }
  });

  it("collects bound scenario secrets and excludes public or unbound events", () => {
    const current = session();
    expect(ensureScenarioSecrets(current)).toBe(current);
    expect(scenarioSecretSources(current)).toEqual([]);
    const item = scenario();
    item.revealedSecretIds = [item.secretBindings.truth];
    item.events = [
      {
        id: "bound",
        kind: "consequence",
        visibility: "gm",
        text: "Bound truth",
        at: current.updatedAt,
      },
      {
        id: "unbound",
        kind: "consequence",
        visibility: "gm",
        text: "Unbound truth",
        at: current.updatedAt,
      },
      {
        id: "public",
        kind: "consequence",
        visibility: "player",
        text: "Public truth",
        at: current.updatedAt,
      },
    ];
    item.secretBindings.eventIds = { bound: "bound-secret" };
    current.scenarioCollection = {
      version: 1,
      items: [item],
      focusedScenarioId: null,
    };
    const sources = scenarioSecretSources(current);
    expect(sources).toContainEqual({
      id: item.secretBindings.truth,
      text: item.gmOnly.truth,
      revealed: true,
    });
    expect(sources).toContainEqual({
      id: "bound-secret",
      text: "Bound truth",
      revealed: false,
    });
    expect(
      sources.some(
        ({ text }) => text === "Unbound truth" || text === "Public truth",
      ),
    ).toBe(false);
    expect(scenarioEventSecretId(" event ")).toBe("scenario-event-event");
  });

  it("projects historical facts with reveal state and handles missing anchors", () => {
    expect(historicalAnchorSecretSources(session())).toEqual([]);
    const current = anchorSession();
    const sources = historicalAnchorSecretSources(current);
    expect(sources.length).toBeGreaterThan(0);
    const first = sources[0]!;
    current.historicalAnchor!.revealedFactIds.push(first.id);
    expect(historicalAnchorSecretSources(current)).toContainEqual({
      ...first,
      revealed: true,
    });
    expect(historicalAnchorSecretIds(current)).toEqual(
      sources.map(({ id }) => id),
    );
    expect(sources.every(({ revealed }) => !revealed)).toBe(true);
  });

  it("constrains invented reveals and retains stored thread visibility", () => {
    const current = session();
    current.hiddenState.gmThreads.push({
      id: "thread",
      text: "Old truth",
      status: "hidden",
    });
    const draft = proposal();
    draft.hiddenPatch.secrets.add.push({
      text: "New truth",
      status: "revealed",
    });
    draft.hiddenPatch.gmThreads.update.push({
      id: "thread",
      text: "Changed truth",
      status: "revealed",
    });
    const constrained = constrainHiddenSecretVisibility(current, draft);
    expect(constrained.hiddenPatch.secrets.add[0]?.status).toBe("hidden");
    expect(draft.hiddenPatch.secrets.add[0]?.status).toBe("revealed");
    expect(proposedHiddenSources(current, constrained)).toContainEqual({
      id: "thread",
      text: "Changed truth",
      status: "hidden",
    });
    current.hiddenState.gmThreads[0]!.status = "revealed";
    expect(proposedHiddenSources(current, constrained)).toContainEqual({
      id: "thread",
      text: "Changed truth",
      status: "revealed",
    });
  });

  it("authorizes only known secret IDs and normalizes revealed texts", () => {
    const current = session();
    current.hiddenState.secrets.push({
      id: "known",
      text: " Secret Text ",
      status: "hidden",
    });
    const draft = proposal();
    draft.revealSecretIds = ["known", "invented", "package-secret"];
    const result = secretIdAuthorization(current, draft, {
      "package-secret": "Package Truth",
    });
    expect([...result.revealed]).toEqual(["known", "package-secret"]);
    expect(result.knownSecretIds.has("invented")).toBe(false);
    expect([
      ...collectRevealedSecretTexts(result.revealed, current, {
        "package-secret": "Package Truth",
      }),
    ]).toEqual(["secret text", "package truth"]);
  });

  it("compiles cached text and ID guards with boundary and short-value rules", () => {
    const secrets = ["42", "x", "hidden truth"];
    const guard = compilePackageTextGuard(secrets);
    expect(compilePackageTextGuard(secrets)).toBe(guard);
    for (const value of ["42", "code 42", "x", "the hidden truth"])
      expect(matchesPackageTextGuard(guard, value)).toBe(true);
    for (const value of ["1420", "extra", "hidden truthful"])
      expect(matchesPackageTextGuard(guard, value)).toBe(false);
    const ids = ["secret-42", "the"];
    const idGuard = compilePackageIdGuard(ids);
    expect(compilePackageIdGuard(ids)).toBe(idGuard);
    expect(matchesPackageIdGuard(idGuard, "use secret-42 here")).toBe(true);
    expect(matchesPackageIdGuard(idGuard, "the")).toBe(true);
    expect(matchesPackageIdGuard(idGuard, "a the here")).toBe(false);
    expect(
      matchesPackageTextGuard(compilePackageTextGuard(undefined), "anything"),
    ).toBe(false);
  });

  it("invalidates progress guards after appends while reusing unchanged snapshots", () => {
    const progress = {
      sceneId: "scene",
      events: [
        {
          id: "event-1",
          kind: "clue" as const,
          recordId: "clue-1",
          from: "active" as const,
          to: "resolved" as const,
          certainty: "confirmed" as const,
          note: "Hidden event",
          turnId: "turn-1",
          sourceRecordIds: [],
        },
      ],
    };
    const first = progressGuardsFor(progress);
    expect(progressGuardsFor(progress)).toBe(first);
    progress.events.push({
      ...progress.events[0]!,
      id: "event-2",
      note: "Second secret",
    });
    const next = progressGuardsFor(progress);
    expect(next).not.toBe(first);
    expect(matchesPackageTextGuard(next.textGuard, "second secret")).toBe(true);
    expect(matchesPackageIdGuard(next.idGuard, "event-2")).toBe(true);
    expect(
      matchesPackageTextGuard(progressGuardsFor().textGuard, "second secret"),
    ).toBe(false);
  });

  it("scopes package text guards to authorized reveals and checks proposal fields", () => {
    const current = session();
    const metadata = {
      ...meta,
      packageGmOnlyText: ["Hidden package truth"],
      packageSecretTexts: { "secret-1": "Hidden package truth" },
      packageRecordIds: ["secret-1"],
    };
    expect(
      detectPackageTextLeakage("Hidden package truth", metadata, current),
    ).toEqual([{ field: "root", secretId: "pinned-package-text" }]);
    current.packageProgress = {
      sceneId: "scene",
      revealedSecretIds: ["secret-1"],
    };
    expect(
      detectPackageTextLeakage("Hidden package truth", metadata, current),
    ).toEqual([]);
    current.packageProgress.revealedSecretIds = [];
    expect(
      detectPackageTextLeakage("Hidden package truth", metadata, current),
    ).toHaveLength(1);
    const draft = proposal();
    draft.narration = "Hidden package truth";
    expect(detectPackageLeakage(draft, metadata, current)).toContainEqual({
      field: "root.narration",
      secretId: "pinned-package-text",
    });
    expect(detectPackageTextLeakage("Public view", metadata)).toEqual([]);
  });

  it("checks preview inventions and filters unknown reveal IDs", () => {
    const current = session();
    current.hiddenState.secrets.push({
      id: "known",
      text: "Stored secret",
      status: "hidden",
    });
    expect(revealedSecretIds(current, ["known", "unknown"])).toEqual(["known"]);
    expect(detectHiddenTextLeakage(current, "Stored secret")).toHaveLength(1);
    expect(
      detectHiddenTextLeakage(current, "Stored secret", {
        revealSecretIds: ["known"],
      }),
    ).toEqual([]);
    const draft = proposal();
    draft.hiddenPatch.secrets.add.push({
      text: "Invented secret",
      status: "revealed",
    });
    expect(
      detectHiddenTextLeakage(current, "Invented secret", {
        hiddenPatch: draft.hiddenPatch,
      }),
    ).toContainEqual({ field: "root", secretId: "proposed-secret-0" });
    expect(detectHiddenTextLeakage(current, "Public view")).toEqual([]);
  });

  it("compiles a reveal-aware hidden-text matcher excluding packageProgress and committed turn reveals", () => {
    const current = session();
    current.hiddenState.secrets.push(
      { id: "sec-unrevealed", text: "Vault cipher 77", status: "hidden" },
      { id: "sec-pkg-rev", text: "Opened gate code", status: "hidden" },
      { id: "sec-turn-rev", text: "Revealed harbor pact", status: "hidden" },
    );
    current.hiddenState.gmThreads.push({
      id: "gm-1",
      text: "Midnight ambush plan",
      status: "hidden",
    });
    current.causalCommitments = [
      {
        id: "cc-1",
        kind: "motive",
        commitmentClass: "speculative-plan",
        subject: "Captain",
        summary: "Burn the drydock",
        status: "committed",
        sourceTurnId: "t-0",
        sourceRevision: current.revision,
      },
    ];
    current.packageProgress = {
      sceneId: "scene-1",
      revealedSecretIds: ["sec-pkg-rev"],
    };
    current.turns = [
      {
        id: "t-1",
        sequence: 1,
        playerAction: "Listen",
        narration: "Heard talk.",
        committedAt: current.updatedAt,
        revealedSecretIds: ["sec-turn-rev"],
        provisionalFactIds: [],
        sourceRecordIds: [],
      } as never,
    ];

    const matches = createHiddenTextMatcher(current, {
      extraHiddenTexts: ["Extra secret phrase", "x", "42"],
    });
    expect(matches("mentions vault cipher 77")).toBe(true);
    expect(matches("mentions midnight ambush plan")).toBe(true);
    expect(matches("mentions burn the drydock")).toBe(true);
    expect(matches("mentions extra secret phrase")).toBe(true);
    expect(matches("x")).toBe(true);
    expect(matches("extra")).toBe(false);
    expect(matches("room 42")).toBe(true);
    expect(matches("room 1420")).toBe(false);
    expect(matches("mentions opened gate code")).toBe(false);
    expect(matches("mentions revealed harbor pact")).toBe(false);
    expect(matches("hi")).toBe(false);
  });
});
