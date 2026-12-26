import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import {
  ADVENTURE_SCALE_PROFILES,
  resolveAdventureScaleProfile,
} from "./adventure-scale";
import type { AdventurePlan } from "./adventure-plan";
import { type Skeleton, validateSkeleton } from "./adventure-skeleton";
import {
  hasTravelTimes,
  locationNodes,
  quickestPath,
  shortestRouteCost,
  travelLinks,
} from "./adventure-skeleton-graph";
import { locksCanBeRefused } from "./adventure-locked-roads";
import { clockRoom, longDelay, sideTrips } from "./adventure-skeleton-quality";
import { ADVENTURE_SCALE_PROFILES as SCALES } from "./adventure-scale";
import { SKELETON_SHAPE_IDS, buildSkeleton } from "./adventure-shapes";
import { midpointPlaces, planActPlaces } from "./adventure-journey";
import {
  castStructureBlock,
  clockLine,
  routesLine,
  structureOf,
} from "./adventure-structure-slots";
import { placeStoryPeople } from "./adventure-plan-cast";
import { travelCostLabel } from "./adventure-scenario-graph";
import {
  buildFillCandidates,
  fitPlanToClock,
  readFill,
  runFillStage,
} from "./adventure-structure-fill";

const ONE_SHOT = resolveAdventureScaleProfile("one-shot");
const CAMPAIGN = resolveAdventureScaleProfile("Campaign Arc (4-6 Sessions)");

/** A complete reply for the chosen plan: a line for every place, conclusion and faction. */
function replyFor(chosen: AdventurePlan, letter: string, extra: object = {}) {
  const plan = chosen.skeleton;
  return JSON.stringify({
    plan: letter,
    places: Object.fromEntries(
      locationNodes(plan).map((n) => [
        n.id,
        `the ${n.id} of the drowned abbey`,
      ]),
    ),
    conclusions: Object.fromEntries(
      plan.conclusions.map((k) => [k.id, `the abbess forged ${k.id}`]),
    ),
    factions: Object.fromEntries(
      chosen.factions.map((f) => [f.id, `the ${f.stance} order of the abbey`]),
    ),
    objectiveNeeds: "the abbey's true charter",
    finaleOnly: "the ford hears no other oath",
    midpointAction:
      plan.midpoint.trigger.kind === "action" ? "the bell tower falls" : "",
    midpointAt: midpointPlaces(plan, 4)[0],
    ...extra,
  });
}

describe("buildFillCandidates", () => {
  it("builds three valid plans with different shapes, the same for the same seed", () => {
    const plans = buildFillCandidates(CAMPAIGN, seeded(4), 0);
    expect(plans).toHaveLength(3);
    expect(new Set(plans.map((p) => p.skeleton.shape)).size).toBe(3);
    for (const p of plans) {
      expect(validateSkeleton(p.skeleton, CAMPAIGN)).toEqual([]);
      expect(p.npcs.length).toBeGreaterThan(0);
    }
    expect(buildFillCandidates(CAMPAIGN, seeded(4), 0)).toEqual(plans);
  });

  it("gives every plan at least the places the assets need", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      for (const p of buildFillCandidates(CAMPAIGN, seeded(seed), 6)) {
        expect(locationNodes(p.skeleton).length).toBeGreaterThanOrEqual(6);
      }
    }
  });
});

describe("readFill", () => {
  const plans = buildFillCandidates(CAMPAIGN, seeded(2), 0);

  it("puts the words on the chosen plan and keeps its links", () => {
    const { skeleton, plan, problems } = readFill(
      replyFor(plans[1]!, "B"),
      plans,
      4,
    );
    expect(problems).toEqual([]);
    expect(skeleton!.links).toEqual(plans[1]!.skeleton.links);
    expect(skeleton!.shape).toBe(plans[1]!.skeleton.shape);
    // The factions are worded; the people stay as code placed them.
    expect(plan!.factions[0]!.brief).toBe(
      `the ${plans[1]!.factions[0]!.stance} order of the abbey`,
    );
    expect(plan!.npcs).toEqual(plans[1]!.npcs);
    expect(skeleton!.nodes[0]!.purpose).toBe("the n1 of the drowned abbey");
    expect(skeleton!.conclusions[0]!.statement).toBe("the abbess forged k1");
    expect(skeleton!.climax.objectiveNeeds).toBe("the abbey's true charter");
  });

  it("lists what is missing and keeps code wording in those slots", () => {
    const plan = plans[0]!.skeleton;
    const reply = JSON.parse(replyFor(plans[0]!, "A"));
    delete reply.places.n1;
    delete reply.factions.f2;
    reply.objectiveNeeds = "";
    const read = readFill(JSON.stringify(reply), plans, 4);
    const { skeleton, problems } = read;
    expect(problems).toContain('"places" has no line for n1');
    expect(problems).toContain('"factions" has no line for f2');
    expect(read.plan!.factions[1]!.brief).toBeUndefined();
    expect(problems).toContain('"objectiveNeeds" is empty');
    expect(skeleton!.nodes[0]!.purpose).toBe(plan.nodes[0]!.purpose);
    expect(skeleton!.climax.objectiveNeeds).toBe(plan.climax.objectiveNeeds);
  });

  it("takes the midpoint's place only from the places that can host it (#6351)", () => {
    const index = plans.findIndex(
      (p) => midpointPlaces(p.skeleton, 4).length > 1,
    );
    const plan = plans[index]!;
    const letter = "ABC"[index]!;
    const hosts = midpointPlaces(plan.skeleton, 4);
    const at = (midpointAt: string) =>
      readFill(replyFor(plan, letter, { midpointAt }), plans, 4);
    expect(at(hosts[1]!).skeleton!.midpointAt).toBe(hosts[1]);
    const wrong = at(plan.skeleton.climax.at);
    expect(wrong.skeleton!.midpointAt).toBeUndefined();
    expect(wrong.problems).toEqual([
      `"midpointAt" must be one of ${hosts.join(", ")} for this plan`,
    ]);
  });

  it("refuses an unknown plan and a reply that is not JSON", () => {
    expect(readFill(replyFor(plans[0]!, "D"), plans, 4)).toEqual({
      problems: ['"plan" must be one of A, B, C'],
      hasModelWording: false,
      hasPremiseWording: false,
    });
    expect(readFill("no json here", plans, 4).problems).toEqual([
      "the reply was not a JSON object",
    ]);
  });
});

describe("runFillStage", () => {
  it("shows which way is long, but no travel times that would change later", async () => {
    const messages: string[] = [];
    await runFillStage({
      complete: async (_system, message) => {
        messages.push(message);
        return "";
      },
      system: "",
      briefing: "",
      contextPrefix: "",
      situation: {},
      profile: ONE_SHOT,
      minPlaces: 0,
      rng: seeded(4),
    });
    const routes = messages[0]!.match(/^Routes \(.*\): .*$/gm)!;
    expect(routes).toHaveLength(3);
    expect(routes.join("\n")).toContain("long way round");
    expect(routes.join("\n")).not.toMatch(/\b(hour|day|watch)/);
    expect(routes.join("\n")).toContain("can also walk back along it");
  });

  const input = (complete: (s: string, m: string) => Promise<string>) => ({
    complete,
    system: "system",
    briefing: "A charter must reach the queen.",
    contextPrefix: "",
    situation: { title: "The Drowned Charter" },
    profile: CAMPAIGN,
    minPlaces: 0,
    rng: seeded(9),
  });
  const candidates = () => buildFillCandidates(CAMPAIGN, seeded(9), 0);

  it("leaves time to go round a locked road when the deadline has no count (#6353)", async () => {
    let locked = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const plan = buildFillCandidates(ONE_SHOT, seeded(seed), 0)[0]!;
      const { skeleton } = await runFillStage({
        ...input(async () => replyFor(plan, "A", { clockMoves: "time" })),
        situation: { primaryObjective: "Bring the charter before dawn." },
        profile: ONE_SHOT,
        rng: seeded(seed),
      });
      if (!skeleton.links.some((l) => l.gatedBy)) continue;
      locked++;
      expect(locksCanBeRefused(skeleton), `seed ${seed}`).toBe(true);
      expect(validateSkeleton(skeleton, ONE_SHOT)).toEqual([]);
    }
    expect(locked).toBeGreaterThan(3);
  });

  it("uses the model's words on its chosen plan in one call", async () => {
    const plan = candidates()[2]!;
    const messages: string[] = [];
    const out = await runFillStage(
      input(async (_s, m) => {
        messages.push(m);
        return replyFor(plan, "C");
      }),
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("PLAN A:");
    expect(messages[0]).toContain("PLAN C:");
    // The conclusions that lead to the midpoint are marked, and must set up its turn.
    expect(messages[0]).toContain("(leads towards the midpoint)");
    expect(messages[0]).toContain("must point at the midpoint turn");
    // The map fits the opening and the turn, which were written first (#6327).
    expect(messages[0]).toContain(
      'The entry is the place where "coldOpen" happens, and the climax place is somewhere else',
    );
    expect(messages[0]).toContain("make that site part of one of these places");
    expect(out).toMatchObject({ premiseText: true, retried: false });
    expect(out.validBeforeRepair).toBe(true);
    expect(out.skeleton.links).toEqual(plan.skeleton.links);
    expect(out.plan.npcs).toEqual(plan.npcs);
    expect(messages[0]).toContain('"factions"');
    // Factions get no proper names here, so later checks never meet an unknown name.
    expect(messages[0]).toContain("without proper names");
    expect(messages[0]).toContain(
      "The threat is the power behind the hidden truth and loses something specific if the party succeeds;",
    );
    expect(messages[0].toLowerCase()).not.toContain(
      "the threat is the power behind the hidden truth;",
    );
  });

  it("switches threat wording when situation.villain is empty while keeping it for named or omitted villains (#6260)", async () => {
    const messageFor = async (situation: Record<string, unknown>) => {
      const messages: string[] = [];
      await runFillStage({
        ...input(async (_s, m) => {
          messages.push(m);
          return "";
        }),
        situation,
      });
      return messages[0]!;
    };

    const emptyVillain = await messageFor({
      title: "Winter Wolves",
      villain: "",
    });
    expect(emptyVillain).toContain(
      "The threat is the danger itself (or a person/faction profiting from it when no person leads it) and stands against the party's objective;",
    );
    expect(emptyVillain).not.toContain("power behind the hidden truth");

    const blankVillain = await messageFor({
      title: "Winter Wolves",
      villain: "   ",
    });
    expect(blankVillain).toContain("The threat is the danger itself");

    const namedVillain = await messageFor({
      title: "The Drowned Charter",
      villain: "Oren Pell",
    });
    expect(namedVillain).toContain(
      "The threat is the power behind the hidden truth and loses something specific if the party succeeds;",
    );
  });

  it("asks again naming what was missing, then accepts the complete reply", async () => {
    const plan = candidates()[0]!;
    const messages: string[] = [];
    const out = await runFillStage(
      input(async (_s, m) => {
        messages.push(m);
        return messages.length === 1
          ? replyFor(plan, "A", { objectiveNeeds: "" })
          : replyFor(plan, "A");
      }),
    );
    expect(messages[1]).toContain('"objectiveNeeds" is empty');
    expect(out).toMatchObject({ premiseText: true, retried: true });
    expect(out.validBeforeRepair).toBe(false);
  });

  it("puts the plan on the situation's deadline when the reply gives one", async () => {
    const plan = candidates()[1]!;
    const messages: string[] = [];
    const out = await runFillStage(
      input(async (_s, m) => {
        messages.push(m);
        return replyFor(plan, "B", { clock: { length: 3, unit: "dawns" } });
      }),
    );
    expect(messages[0]).toContain(
      "never change the deadline to match the plan",
    );
    expect(out.skeleton.clock).toEqual({
      length: 3,
      unit: "dawns",
      moves: "time",
    });
    // Same places and links, travel times fitted to the three dawns.
    expect(out.skeleton.links.map((l) => [l.from, l.to])).toEqual(
      plan.skeleton.links.map((l) => [l.from, l.to]),
    );
    const share = shortestRouteCost(out.skeleton)! / 3;
    expect(share).toBeGreaterThanOrEqual(0.3);
    expect(share).toBeLessThanOrEqual(0.8);
    expect(validateSkeleton(out.skeleton, CAMPAIGN)).toEqual([]);
    expect(out.validBeforeRepair).toBe(true);
  });

  it("keeps the code-built clock when the reply's clock is missing or unusable", async () => {
    const plan = candidates()[1]!;
    for (const clock of [
      null,
      [],
      { length: 0, unit: "days" },
      { length: -3, unit: "days" },
      { length: "3", unit: "days" },
      { length: 4 },
      { length: 4, unit: "   " },
      { length: 366, unit: "days" },
      { length: 4, unit: "x".repeat(25) },
    ]) {
      const out = await runFillStage(
        input(async () => replyFor(plan, "B", { clock })),
      );
      expect(out.skeleton.clock).toEqual(plan.skeleton.clock);
      expect(out.skeleton.links).toEqual(plan.skeleton.links);
    }
  });

  it("reads how the count runs, and keeps it on a fitted clock (#6188)", async () => {
    const plan = candidates()[1]!;
    const run = (extra: object) =>
      runFillStage(input(async () => replyFor(plan, "B", extra)));
    const fitted = await run({
      clock: { length: 6, unit: "hours" },
      clockMoves: "time",
      clockSteps: 3,
    });
    expect(fitted.skeleton.clock).toEqual({
      length: 6,
      unit: "hours",
      moves: "time",
      steps: 3,
    });
    // A bad step count is dropped; an unknown mover says nothing at all.
    for (const clockSteps of [null, 1, 2.5, "3", 13]) {
      const out = await run({ clockMoves: "events", clockSteps });
      expect(out.skeleton.clock).toEqual({
        ...plan.skeleton.clock,
        moves: "events",
      });
    }
    const unknown = await run({ clockMoves: "luck", clockSteps: 3 });
    expect(unknown.skeleton.clock).toEqual(plan.skeleton.clock);
  });

  it("reads what moves an event-driven count, but not a step that causes itself (#6311)", async () => {
    const plan = candidates()[1]!;
    const movedBy = async (clockMovedBy: unknown, clockMoves = "events") =>
      (
        await runFillStage(
          input(async () => replyFor(plan, "B", { clockMoves, clockMovedBy })),
        )
      ).skeleton.clock.movedBy;
    expect(await movedBy("Whenever the party breaks a promise.")).toBe(
      "the party breaks a promise",
    );
    expect(await movedBy("the party reaches a camp too late")).toBe(
      "the party reaches a camp too late",
    );
    for (const bad of [
      null,
      3,
      "",
      "another banner arrives",
      "each cutter arrival adds one",
      "the party fails at n2",
      `the party ${"very ".repeat(40)}fails`,
    ]) {
      expect(await movedBy(bad)).toBeUndefined();
    }
    expect(await movedBy("the party rests", "time")).toBeUndefined();
  });

  it("keeps how long a story unit lasts, but not for ordinary time (#6188)", async () => {
    const plan = candidates()[1]!;
    const clockOf = async (unit: string, clockUnitLasts: unknown) =>
      (
        await runFillStage(
          input(async () =>
            replyFor(plan, "B", {
              clock: { length: 3, unit },
              clockMoves: "time",
              clockUnitLasts,
            }),
          ),
        )
      ).skeleton.clock;
    expect((await clockOf("bells", "about two hours.")).unitLasts).toBe(
      "about two hours",
    );
    expect(await clockOf("days", "about two hours")).not.toHaveProperty(
      "unitLasts",
    );
    for (const bad of [null, 2, "a while", `${"very ".repeat(9)}long hours`]) {
      expect(await clockOf("bells", bad)).not.toHaveProperty("unitLasts");
    }
  });

  it("does not invent a deadline the objective never states (#6188)", async () => {
    const plan = candidates()[1]!;
    const clockFor = async (primaryObjective: string) =>
      (
        await runFillStage({
          ...input(async () => replyFor(plan, "B", { clockMoves: "time" })),
          situation: { primaryObjective },
        })
      ).skeleton.clock;
    expect(
      await clockFor(
        "Expose the cover-up. Delay makes the record harder to find.",
      ),
    ).toEqual(plan.skeleton.clock);
    expect(await clockFor("Reach the court before the solstice.")).toEqual({
      ...plan.skeleton.clock,
      moves: "time",
    });
  });

  it("does not set travel times by a count that only events move (#6188)", async () => {
    const plan = candidates()[1]!;
    const out = await runFillStage(
      input(async () =>
        replyFor(plan, "B", {
          clock: { length: 3, unit: "trust marks" },
          clockMoves: "events",
          clockSteps: 3,
        }),
      ),
    );
    expect(out.skeleton.links).toEqual(plan.skeleton.links);
    expect(out.skeleton.clock).toEqual({
      ...plan.skeleton.clock,
      moves: "events",
      steps: 3,
    });
  });

  it("drops how the count runs if the stated clock is too short for the plan (#6188)", async () => {
    const plan = candidates()[1]!;
    const out = await runFillStage(
      input(async () =>
        replyFor(plan, "B", {
          clock: { length: 0.5, unit: "bells" },
          clockMoves: "time",
          clockSteps: 3,
        }),
      ),
    );
    expect(out.clockNotFitted).toBe(true);
    expect(out.skeleton.clock).toEqual(plan.skeleton.clock);
  });

  describe("places in one settlement (#6360)", () => {
    const outcome = async (extra: object) =>
      (
        await runFillStage(
          input(async () =>
            replyFor(candidates()[1]!, "B", { clockMoves: "time", ...extra }),
          ),
        )
      ).skeleton;
    const month = { length: 31, unit: "days" };

    it("asks whether they are", async () => {
      const messages: string[] = [];
      await runFillStage(
        input(async (_s, m) => {
          messages.push(m);
          return replyFor(candidates()[1]!, "B");
        }),
      );
      expect(messages[0]).toContain('"oneSettlement": true if every place');
      expect(messages[0]).toContain("keep every place in or just outside it");
    });

    it("keeps a deadline of days, but sets no travel times by it", async () => {
      const s = await outcome({ clock: month, oneSettlement: true });
      expect(s.clock).toMatchObject({ ...month, moves: "time" });
      expect(hasTravelTimes(s)).toBe(false);
      const names = new Map(
        locationNodes(s).map((n) => [n.id, `Site ${n.id}`]),
      );
      expect(routesLine(s, names)).not.toContain("Quickest way");
      expect(routesLine(s, names)).toContain("↔");
      expect(routesLine(s, names)).not.toMatch(/\bdays?\b/);
      expect(clockLine(s, names)).toMatch(
        /^Time runs out 31 days after the start at Site n1\..* close together, .* spends 8 days\.$/,
      );
      expect(clockLine(s, names)).not.toContain("fastest route");
      expect(castStructureBlock(s)).toContain("in or around one settlement");
      expect(castStructureBlock(s)).not.toMatch(/\d days/);
      expect(structureOf(s, names).links.some((l) => l.unit)).toBe(false);
      expect(planActPlaces(s, 4)).toHaveLength(4);
      expect(midpointPlaces(s, 4)).toContain(s.midpointAt);
    });

    it.each([
      { clock: { length: 48, unit: "hours" } },
      { clock: { length: 3, unit: "dawns" } },
      { clock: { length: 3, unit: "stages" }, clockUnitLasts: "about a day" },
    ])("counts $clock.length $clock.unit as days", async (extra) => {
      const s = await outcome({ ...extra, oneSettlement: true });
      expect(hasTravelTimes(s)).toBe(false);
    });

    it.each([
      { clock: month, oneSettlement: false },
      { clock: month },
      { clock: month, oneSettlement: "true" },
      { clock: { length: 6, unit: "hours" }, oneSettlement: true },
      {
        clock: { length: 3, unit: "stages" },
        clockUnitLasts: "about two hours",
        oneSettlement: true,
      },
    ])("keeps the travel times for %j", async (extra) => {
      const s = await outcome(extra);
      expect(hasTravelTimes(s)).toBe(true);
      expect(s.clock).not.toHaveProperty("local");
      const names = new Map(
        locationNodes(s).map((n) => [n.id, `Site ${n.id}`]),
      );
      expect(routesLine(s, names)).toContain("Fastest route");
      expect(clockLine(s, names)).toContain("fastest route leaves");
    });
  });

  it("records clockNotFitted when a stated clock cannot fit (#6174)", async () => {
    const plan = candidates()[1]!;
    const out = await runFillStage(
      input(async () =>
        replyFor(plan, "B", { clock: { length: 0.5, unit: "bells" } }),
      ),
    );
    expect(out.clockNotFitted).toBe(true);
    expect(out.skeleton.clock).toEqual(plan.skeleton.clock);
  });

  it("falls back to the first plan with code wording when no reply can be read", async () => {
    const out = await runFillStage(input(async () => "not json"));
    expect(out).toMatchObject({ premiseText: false, retried: true });
    expect(out.validBeforeRepair).toBe(false);
    expect(out.skeleton).toEqual(candidates()[0]!.skeleton);
    expect(out.plan).toEqual(candidates()[0]);
  });

  it("keeps the best partial reply over code wording", async () => {
    const plan = candidates()[1]!;
    const out = await runFillStage(
      input(async () => replyFor(plan, "B", { objectiveNeeds: "" })),
    );
    expect(out.premiseText).toBe(true);
    expect(out.validBeforeRepair).toBe(false);
    expect(out.skeleton.links).toEqual(plan.skeleton.links);
    expect(out.skeleton.nodes[0]!.purpose).toBe("the n1 of the drowned abbey");
  });

  it("keeps a more complete first partial when the retry is weaker", async () => {
    const plan = candidates()[1]!;
    let calls = 0;
    const out = await runFillStage(
      input(async () => {
        calls += 1;
        if (calls === 1) {
          const reply = JSON.parse(replyFor(plan, "B"));
          delete reply.conclusions[plan.skeleton.conclusions[0]!.id];
          return JSON.stringify(reply);
        }
        return JSON.stringify({ plan: "B", places: {}, conclusions: {} });
      }),
    );
    expect(calls).toBe(2);
    expect(out.skeleton.climax.objectiveNeeds).toBe("the abbey's true charter");
    expect(out.hasModelWording).toBe(true);
  });

  it("counts place-only wording as filled without claiming premise text", async () => {
    const plan = candidates()[0]!;
    const out = await runFillStage(
      input(async () =>
        JSON.stringify({
          plan: "A",
          places: {
            [locationNodes(plan.skeleton)[0]!.id]: "the drowned abbey",
          },
          conclusions: {},
          objectiveNeeds: "",
          finaleOnly: "the ford hears no other oath",
          midpointAction: "",
        }),
      ),
    );
    expect(out.hasModelWording).toBe(true);
    expect(out.premiseText).toBe(false);
  });

  it("classifies a selected plan with no model wording as built", async () => {
    const plan = candidates()[0]!;
    const out = await runFillStage(
      input(async () =>
        JSON.stringify({
          plan: "A",
          places: {},
          conclusions: {},
          objectiveNeeds: "",
          midpointAction: "",
        }),
      ),
    );
    expect(out).toMatchObject({
      premiseText: false,
      validBeforeRepair: false,
      retried: true,
    });
    expect(out.skeleton).toEqual(plan.skeleton);
  });

  it("stops when cancelled", async () => {
    const controller = new AbortController();
    await expect(
      runFillStage({
        ...input(async () => {
          controller.abort();
          throw new DOMException("aborted", "AbortError");
        }),
        signal: controller.signal,
      }),
    ).rejects.toThrow();
  });

  it("extracts and promotes 4-failure event clocks without local travel flags", async () => {
    const plan = candidates()[1]!;
    const plumberObjective =
      "Shut down the rogue relays before each system taken over makes another district’s pumps uncontrollable, and all four failures bring citywide pressure collapse.";

    const runWith = (extra: object, primaryObjective = plumberObjective) =>
      runFillStage({
        ...input(async () => replyFor(plan, "B", extra)),
        situation: { primaryObjective },
      });

    // (a) Explicit events + clockSteps + null clock
    const a = await runWith({
      clock: null,
      clockMoves: "events",
      clockSteps: 4,
      clockMovedBy: "a district pump station fails",
    });
    expect(a.skeleton.clock).toMatchObject({
      moves: "events",
      steps: 4,
      movedBy: "a district pump station fails",
    });
    expect(a.skeleton.clock).not.toHaveProperty("local");

    // (b) Explicit events + clock.length fallback when clockSteps is null
    const b = await runWith({
      clock: { length: 4, unit: "failures" },
      clockMoves: "events",
      clockSteps: null,
    });
    expect(b.skeleton.clock).toMatchObject({
      moves: "events",
      steps: 4,
    });

    // (c) Null/omitted clockMoves + null clock promoted from objective
    const cWithSteps = await runWith({
      clock: null,
      clockMoves: null,
      clockSteps: 4,
      clockMovedBy: "a pumping station is taken over",
    });
    expect(cWithSteps.skeleton.clock).toMatchObject({
      moves: "events",
      steps: 4,
      movedBy: "a pumping station is taken over",
    });

    const cWithoutSteps = await runWith({
      clock: null,
      clockMoves: null,
      clockSteps: null,
    });
    expect(cWithoutSteps.skeleton.clock).toMatchObject({
      moves: "events",
      steps: 4,
    });

    // (d) oneSettlement: true + moves: "events" never attaches local: true
    const dExplicit = await runWith({
      clock: null,
      clockMoves: "events",
      clockSteps: 4,
      oneSettlement: true,
    });
    expect(dExplicit.skeleton.clock).not.toHaveProperty("local");

    const dPromoted = await runWith({
      clock: null,
      clockMoves: null,
      clockSteps: null,
      oneSettlement: true,
    });
    expect(dPromoted.skeleton.clock).not.toHaveProperty("local");

    // Negatives: invalid clockMoves, vague objective, unfitted time clock
    const invalidMoves = await runWith({
      clock: null,
      clockMoves: "luck",
      clockSteps: 4,
    });
    expect(invalidMoves.skeleton.clock).toEqual(plan.skeleton.clock);

    const vagueObjective = await runWith(
      { clock: null, clockMoves: null, clockSteps: null },
      "Expose the cover-up. Delay makes the record harder to find.",
    );
    expect(vagueObjective.skeleton.clock).toEqual(plan.skeleton.clock);

    const unfittedTime = await runWith({
      clock: { length: 0.5, unit: "bells" },
      clockMoves: "time",
      clockSteps: 4,
    });
    expect(unfittedTime.clockNotFitted).toBe(true);
    expect(unfittedTime.skeleton.clock).toEqual(plan.skeleton.clock);
  });
});

describe("planning labels in the structure prompt (#6272)", () => {
  it("asks for what each group is, on every attempt", async () => {
    const messages: string[] = [];
    await runFillStage({
      complete: async (_system: string, message: string) => {
        messages.push(message);
        return "not JSON";
      },
      profile: CAMPAIGN,
      system: "",
      contextPrefix: "",
      briefing: "",
      situation: {},
      rng: seeded(1),
      minPlaces: 0,
    } as Parameters<typeof runFillStage>[0]).catch(() => undefined);
    expect(messages.length).toBeGreaterThan(1);
    for (const m of messages) {
      expect(m).toContain('never "the rival"');
      expect(m).toContain("never split one site into two places");
    }
  });
});

describe("fitPlanToClock", () => {
  const plan = () => buildFillCandidates(CAMPAIGN, seeded(4), 0)[0]!.skeleton;

  it("scales travel times in half-unit steps to fit the clock", () => {
    const fitted = fitPlanToClock(
      plan(),
      { length: 6, unit: "bells" },
      CAMPAIGN,
    )!;
    expect(fitted.clock).toEqual({ length: 6, unit: "bells" });
    for (const l of fitted.links) {
      expect(l.cost! * 2).toBe(Math.round(l.cost! * 2));
      expect(l.cost).toBeGreaterThanOrEqual(0.5);
    }
    expect(validateSkeleton(fitted, CAMPAIGN)).toEqual([]);
  });

  it("fits a one-unit deadline using quarter-unit steps (#6174)", () => {
    const fitted = fitPlanToClock(
      plan(),
      { length: 1, unit: "bells" },
      CAMPAIGN,
    )!;
    expect(fitted.clock).toEqual({ length: 1, unit: "bells" });
    for (const l of fitted.links) {
      expect(l.cost! * 4).toBe(Math.round(l.cost! * 4));
      expect(l.cost).toBeGreaterThanOrEqual(0.25);
    }
    expect(validateSkeleton(fitted, CAMPAIGN)).toEqual([]);
  });

  it("keeps every lock on the quickest way in, on any clock", () => {
    for (let seed = 1; seed <= 60; seed++) {
      for (const p of buildFillCandidates(ONE_SHOT, seeded(seed), 0)) {
        for (const length of [1, 3, 24]) {
          const s = fitPlanToClock(
            p.skeleton,
            { length, unit: "pulses" },
            ONE_SHOT,
          )!;
          const open = s.links.filter((l) => !l.gatedBy);
          if (open.length === s.links.length) continue;
          const wayRound = shortestRouteCost({ ...s, links: open })!;
          expect(wayRound).toBeGreaterThan(shortestRouteCost(s)!);
          expect(wayRound).toBeLessThanOrEqual(length);
        }
      }
    }
  });

  it("leaves time to reach whoever the objective asks for, on the way to the climax", () => {
    const situation = {
      primaryObjective: "Find Tavi Neral before the third stage.",
      keyPeople: [{ name: "Tavi Neral", part: "protect" }],
    };
    for (let seed = 1; seed <= 40; seed++) {
      for (const p of buildFillCandidates(ONE_SHOT, seeded(seed), 0)) {
        const { skeleton } = placeStoryPeople(p, situation, 4);
        for (const length of [3, 24]) {
          const s = fitPlanToClock(
            skeleton,
            { length, unit: "stages" },
            ONE_SHOT,
          )!;
          const entry = s.nodes[0]!.id;
          const there = quickestPath(s, entry, s.findAt!)!.cost;
          const onward = quickestPath(s, s.findAt!, s.climax.at)!.cost;
          expect(there + onward).toBeLessThanOrEqual(length);
        }
      }
    }
  });

  /** Longest trip that calls at one place on the way to the climax. */
  const longestCall = (s: Skeleton) => {
    const entry = s.nodes[0]!.id;
    return Math.max(
      ...locationNodes(s)
        .filter((n) => n.id !== entry && n.id !== s.climax.at)
        .map(
          (n) =>
            (quickestPath(s, entry, n.id)?.cost ?? 0) +
            (quickestPath(s, n.id, s.climax.at)?.cost ?? 0),
        ),
    );
  };

  it.each([7, 24])(
    "leaves room for a long delay on the way through every place, on a clock of %i (#6271)",
    (length) => {
      for (const profile of [ONE_SHOT, CAMPAIGN]) {
        for (let seed = 1; seed <= 30; seed++) {
          for (const p of buildFillCandidates(profile, seeded(seed), 0)) {
            const s = fitPlanToClock(
              p.skeleton,
              { length, unit: "hours" },
              profile,
            )!;
            const delay = longDelay(length - shortestRouteCost(s)!);
            expect(longestCall(s) + delay).toBeLessThanOrEqual(length);
          }
        }
      }
    },
  );

  /** Longest trip by the routes the page shows, never crossing the climax on the way out. */
  const longestShownCall = (s: Skeleton) => {
    const entry = s.nodes[0]!.id;
    const { at } = s.climax;
    const shown = { ...s, links: travelLinks(s) };
    return Math.max(
      ...locationNodes(s)
        .filter((n) => n.id !== entry && n.id !== at)
        .map((n) => {
          const there = quickestPath(
            shown,
            entry,
            n.id,
            (l) => l.from !== at && l.to !== at,
          );
          const onward = quickestPath(shown, n.id, at);
          // No way on would strand the party: never good enough.
          return there ? there.cost + (onward?.cost ?? Infinity) : 0;
        }),
    );
  };

  it.each([7, 25])(
    "leaves time for every side trip, there and back, on a clock of %i (#6281)",
    (length) => {
      let withSideTrips = 0;
      for (const scale of ["one-shot", "short-arc", "campaign-arc"] as const) {
        const profile = ADVENTURE_SCALE_PROFILES[scale];
        for (let seed = 1; seed <= 30; seed++) {
          for (const p of buildFillCandidates(profile, seeded(seed), 0)) {
            const s = fitPlanToClock(
              p.skeleton,
              { length, unit: "hours" },
              profile,
            )!;
            if (sideTrips(s).length > 0) withSideTrips++;
            expect(longestShownCall(s)).toBeLessThanOrEqual(length);
          }
        }
      }
      expect(withSideTrips).toBeGreaterThan(0);
    },
  );

  it("still fits every place exactly when a tight clock has no room to give (#6271)", () => {
    let exact = 0;
    for (let seed = 1; seed <= 30; seed++) {
      for (const p of buildFillCandidates(ONE_SHOT, seeded(seed), 0)) {
        const s = fitPlanToClock(
          p.skeleton,
          { length: 1, unit: "hours" },
          ONE_SHOT,
        )!;
        expect(longestCall(s)).toBeLessThanOrEqual(1);
        if (longestCall(s) === 1) exact++;
      }
    }
    expect(exact).toBeGreaterThan(0);
  });

  it("refuses a clock too short even for quarter-unit steps", () => {
    expect(
      fitPlanToClock(plan(), { length: 0.5, unit: "days" }, CAMPAIGN),
    ).toBe(undefined);
  });

  it("words quarter-unit travel costs naturally (#6174)", () => {
    expect(travelCostLabel(0.25, "bells")).toBe("a quarter of a bell");
    expect(travelCostLabel(0.25, "hours")).toBe("a quarter of an hour");
    expect(travelCostLabel(0.75, "days")).toBe("three quarters of a day");
    expect(travelCostLabel(0.75, "hours")).toBe("three quarters of an hour");
  });
});

describe("every place can be visited before a short deadline (#6341)", () => {
  it.each(SKELETON_SHAPE_IDS)("leaves time for one delay: %s", (shape) => {
    for (const scale of ["short-arc", "campaign-arc"] as const) {
      for (let seed = 1; seed <= 60; seed++) {
        const plan = buildSkeleton(shape, scale, seeded(seed * 7919));
        const clock = { length: 3, unit: "nights" };
        const fitted = fitPlanToClock(plan, clock, SCALES[scale]);
        expect(fitted && clockRoom(fitted), `${scale} ${seed}`).toBe(2);
        expect(validateSkeleton(fitted!, SCALES[scale])).toEqual([]);
      }
    }
  });
});
