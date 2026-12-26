import { describe, expect, it } from "bun:test";
import {
  applyClockAdvance,
  applyCompletedTurn,
  buildAdventurePrompt,
  convertMinutesToClockUnits,
  createEventClockFromSpec,
  isPackageUnexpandedHorizon,
  projectGmTimeLimit,
  projectPlayerClock,
  readScenarioExtension,
} from "../src";
import { playerFacingStrings } from "../src/hidden-leakage-fields";
import { compileAdventureJsonV1Sync } from "../src/adventure-json";
import { meta, proposal, session } from "./reducer-fixtures";

describe("scenario-clock runtime engine (#6445)", () => {
  it("converts deterministic time unitLasts strings and returns null for narrative units", () => {
    expect(convertMinutesToClockUnits(120, "2 hours")).toBe(1);
    expect(convertMinutesToClockUnits(90, "an hour")).toBe(1.5);
    expect(convertMinutesToClockUnits(720, "half a day")).toBe(1);
    expect(convertMinutesToClockUnits(45, "30 minutes")).toBe(1.5);
    expect(convertMinutesToClockUnits(10080, "1 week")).toBe(1);
    expect(convertMinutesToClockUnits(120, "a tide")).toBeNull();
    expect(convertMinutesToClockUnits(120, "varies")).toBeNull();
    expect(convertMinutesToClockUnits(-5, "1 hour")).toBeNull();
  });

  it("reads scenario extension metadata and detects unexpanded Horizon packages", () => {
    const compiled = compileAdventureJsonV1Sync({
      title: "Drowned Spire",
      summary: "Flooded clocktower.",
      content: [
        "## Initial Situation",
        "**Cold Open:** Rain lashes the spire.",
        "",
        "## Primary Objective & Pressure",
        "Seal the spire.",
        "",
        "| Clock | Value |",
        "|---|---|",
        "| Mode | Events |",
        "| Steps | 3 |",
        "| Trigger | a floodgate fails |",
        "",
        "## Key Locations",
        "- **Dock**: Timber pier.",
        "- **[Horizon — Act 2] Spire Nave**: Sunken nave.",
        "  - **Hook:** Bells chime below.",
        "  - **Stakes:** Secret flood stakes.",
      ].join("\n"),
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const ext = readScenarioExtension(compiled.package);
    expect(ext?.prepMode).toBe("horizon");
    expect(ext?.clockSpec).toEqual({
      mode: "events",
      hasTravelTimes: false,
      steps: 3,
      movedBy: "a floodgate fails",
    });
    expect(isPackageUnexpandedHorizon(compiled.package)).toBe(true);

    const legacyHorizonPkg = {
      ...compiled.package,
      extensions: undefined,
    };
    expect(readScenarioExtension(legacyHorizonPkg)).toBeNull();
    expect(isPackageUnexpandedHorizon(legacyHorizonPkg)).toBe(true);
  });

  it("advances eventClock via applyClockAdvance and applyCompletedTurn while keeping cause GM-only", () => {
    const initialClock = createEventClockFromSpec({
      mode: "events",
      hasTravelTimes: false,
      steps: 3,
      movedBy: "a pump fails",
    });
    expect(initialClock).toEqual({
      version: 1,
      steps: 3,
      currentStep: 0,
      movedBy: "a pump fails",
      events: [],
    });

    const baseSession = session();
    baseSession.eventClock = initialClock;

    const secretCause = "GM_SECRET_CAUSE: Syndicate divers sabotaged pump #2.";
    const draft = proposal();
    draft.clockAdvance = { steps: 2, cause: secretCause };

    // playerFacingStrings strips clockAdvance so GM-only cause never leaks to player surfaces.
    const playerStrings = playerFacingStrings(draft)
      .map(([, val]) => val)
      .join("\n");
    expect(playerStrings).not.toContain(secretCause);

    const committed = applyCompletedTurn(baseSession, draft, meta);
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;

    expect(committed.value.eventClock).toEqual({
      version: 1,
      steps: 3,
      currentStep: 2,
      movedBy: "a pump fails",
      events: [
        {
          id: "turn-1:clock",
          turnId: "turn-1",
          fromStep: 0,
          toStep: 2,
          cause: secretCause,
        },
      ],
    });
    expect(committed.value.turns[0]!.clockAdvance).toEqual({ steps: 2 });
    expect("cause" in committed.value.turns[0]!.clockAdvance!).toBe(false);

    // Clamps at max steps and drops invalid advances without failing the turn.
    const nextDraft = proposal();
    nextDraft.clockAdvance = { steps: 4, cause: "Final breach" };
    const clamped = applyCompletedTurn(committed.value, nextDraft, {
      ...meta,
      turnId: "turn-2",
      inputId: "input-2",
    });
    expect(clamped.ok).toBe(true);
    if (clamped.ok) {
      expect(clamped.value.eventClock?.currentStep).toBe(3);
    }

    const noClockSession = session();
    const invalidAttempt = applyClockAdvance(
      noClockSession,
      { steps: 1, cause: "No clock" },
      "turn-x",
    );
    expect(invalidAttempt.ok).toBe(false);

    const droppedTurn = applyCompletedTurn(
      noClockSession,
      { ...proposal(), clockAdvance: { steps: 1, cause: "No clock" } },
      meta,
    );
    expect(droppedTurn.ok).toBe(true);
    if (droppedTurn.ok) {
      expect(droppedTurn.value.eventClock).toBeUndefined();
      expect(droppedTurn.value.turns[0]!.dropped).toContain(
        "clockAdvance: no-event-clock",
      );
    }
  });

  it("projects player-safe timed and event clocks without leaking midpointCost, climaxAt, future stepMarks, or cause", () => {
    const compiled = compileAdventureJsonV1Sync({
      title: "Timed Siege",
      summary: "Hold the pier.",
      content: [
        "## Initial Situation",
        "**Cold Open:** Fog settles.",
        "",
        "## Primary Objective & Pressure",
        "Hold the causeway.",
        "",
        "| Clock | Value |",
        "|---|---|",
        "| Mode | Time |",
        "| Starts at | West Gate |",
        "| Climax at | Inner Belfry |",
        "| Length | 4 watches (2 hours each) |",
        "| Steps | 3 (at 1, 2, 3 watches) |",
        "| Long delay | 1 watch |",
        "| Midpoint turn | -1 watch |",
        "",
        "## Key Locations",
        "- **West Gate**: Stone arch.",
      ].join("\n"),
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const s = session();
    s.worldTime = { version: 1, elapsedMinutes: 180, events: [] };
    const projected = projectPlayerClock(s, compiled.package);
    expect(projected).toEqual({
      mode: "time",
      elapsedMinutes: 180,
      elapsedLabel: "3h",
      hasTravelTimes: true,
      unit: "watches",
      length: 4,
      unitLasts: "2 hours",
      delayCost: 1,
      elapsedUnits: 1.5,
      remainingUnits: 2.5,
      steps: 3,
      reachedStepMarks: [{ step: 1, at: 1 }],
    });
    const raw = JSON.stringify(projected);
    expect(raw).not.toContain("midpointCost");
    expect(raw).not.toContain("climaxAt");
    expect(raw).not.toContain("Inner Belfry");
    expect(raw).not.toContain('"step":2');
    expect(raw).not.toContain('"step":3');

    // Event clock projection omits GM-only cause.
    s.eventClock = {
      version: 1,
      steps: 3,
      currentStep: 1,
      movedBy: "a warden bell cracks",
      events: [
        {
          id: "t1:clock",
          turnId: "t1",
          fromStep: 0,
          toStep: 1,
          cause: "SECRET_EVENT_CAUSE",
        },
      ],
    };
    const eventProjected = projectPlayerClock(s, compiled.package);
    expect(eventProjected).toEqual({
      mode: "events",
      steps: 3,
      currentStep: 1,
      movedBy: "a warden bell cracks",
    });
    expect(JSON.stringify(eventProjected)).not.toContain("SECRET_EVENT_CAUSE");

    // Unclocked package returns null.
    const unclocked = session();
    expect(projectPlayerClock(unclocked, null)).toBeNull();
  });

  it("includes GM-ONLY event clock in prompt only when session.eventClock is defined", () => {
    const plain = buildAdventurePrompt({
      session: session(),
      phase: "action",
      playerAction: "Inspect the gate.",
      anchors: [],
      relevant: [],
    });
    expect(plain.state).not.toContain("GM-ONLY event clock");
    expect(plain.behavior).not.toContain("GM-ONLY event clock");

    const withClock = session();
    withClock.eventClock = createEventClockFromSpec({
      mode: "events",
      hasTravelTimes: false,
      steps: 3,
      movedBy: "a bell cracks",
    });
    const prompted = buildAdventurePrompt({
      session: withClock,
      phase: "action",
      playerAction: "Inspect the gate.",
      anchors: [],
      relevant: [],
    });
    expect(prompted.state).toContain("GM-ONLY event clock");
    expect(prompted.behavior).toContain("GM-ONLY event clock");
  });

  describe("GM time limit", () => {
    const clockSpec = {
      mode: "time" as const,
      hasTravelTimes: true,
      unit: "watches",
      unitLasts: "2 hours",
      length: 4,
      delayCost: 1,
      climaxAt: "Bell Vault",
    };
    const at = (elapsedMinutes: number) => ({
      ...session(),
      worldTime: { version: 1 as const, elapsedMinutes, events: [] },
    });
    const prompt = (
      current: ReturnType<typeof session>,
      spec?: typeof clockSpec,
    ) =>
      buildAdventurePrompt({
        session: current,
        phase: "action",
        playerAction: "I rest by the gate.",
        anchors: [],
        relevant: [],
        ...(spec
          ? {
              adventurePackage: { playerSafe: [], gmOnly: [], clockSpec: spec },
            }
          : {}),
      });

    it("tells the GM the limit, what is left and the price of a delay", () => {
      expect(projectGmTimeLimit(at(180), clockSpec)).toEqual({
        limit: 4,
        unit: "watches",
        unitLasts: "2 hours",
        used: 1.5,
        left: 2.5,
        longDelayCosts: 1,
      });
      expect(projectGmTimeLimit(at(6000), clockSpec)?.left).toBe(0);
      const sent = prompt(at(180), clockSpec);
      expect(sent.serialized).toContain('"left":2.5');
      expect(sent.behavior).toContain("When left is 0");
    });

    it("leaves the remainder to the GM when the unit is a story duration", () => {
      const limit = projectGmTimeLimit(at(180), {
        ...clockSpec,
        unitLasts: "a tide",
      });
      expect(limit).toMatchObject({ limit: 4, unitLasts: "a tide" });
      expect(limit).not.toHaveProperty("left");
    });

    it("says nothing without a limit or when an event clock runs", () => {
      expect(
        projectGmTimeLimit(at(0), { ...clockSpec, length: undefined }),
      ).toBeNull();
      expect(prompt(at(180)).serialized).not.toContain("GM-ONLY time limit");
      const events = {
        ...at(180),
        eventClock: createEventClockFromSpec({
          mode: "events",
          hasTravelTimes: false,
          steps: 3,
        }),
      };
      expect(prompt(events, clockSpec).serialized).not.toContain(
        "GM-ONLY time limit",
      );
    });
  });
});
