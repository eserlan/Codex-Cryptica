import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import { resolveAdventureScaleProfile } from "./adventure-scale";
import { buildSkeleton } from "./adventure-shapes";
import { type Skeleton, validateSkeleton } from "./adventure-skeleton";
import {
  buildFallbackSkeleton,
  withPremiseText,
} from "./adventure-structure-fallback";
import { runStructureStage } from "./adventure-structure-stage";

const profile = resolveAdventureScaleProfile("short-arc");

/** What a model might write for a premise: its own words on a drawn shape. */
function modelReply(shape: Skeleton["shape"] = "heist"): Skeleton {
  const s = buildSkeleton(shape, "short-arc", seeded(2), { locations: 4 });
  s.conclusions = s.conclusions.map((k, i) => ({
    ...k,
    statement: `The abbot sold the relic ${i + 1}`,
  }));
  s.climax.objectiveNeeds = "the abbot's ledger";
  s.midpoint = { trigger: { kind: "action", ref: "The bells ring at noon" } };
  return s;
}

/** A readable reply that repair refuses: a one-way link back into the entry. */
function refusedReply(): Skeleton {
  const s = modelReply("heist");
  s.links.push({ from: "n3", to: "n1", cost: 1 });
  return s;
}

describe("withPremiseText", () => {
  const built = () =>
    buildSkeleton("funnel", "short-arc", seeded(7), { locations: 4 });

  it("carries the model's conclusions, objective and midpoint action across", () => {
    const base = built();
    const out = withPremiseText(base, modelReply(), profile);
    expect(out.premiseText).toBe(true);
    expect(out.skeleton.conclusions.map((k) => k.statement)).toEqual(
      base.conclusions.map((_, i) => `The abbot sold the relic ${i + 1}`),
    );
    expect(out.skeleton.climax.objectiveNeeds).toBe("the abbot's ledger");
    expect(out.skeleton.midpoint.trigger).toEqual({
      kind: "action",
      ref: "The bells ring at noon",
    });
    expect(validateSkeleton(out.skeleton, profile)).toEqual([]);
  });

  it("keeps the code's ids, clue places and links", () => {
    const base = built();
    const out = withPremiseText(base, modelReply(), profile).skeleton;
    expect(out.links).toEqual(base.links);
    expect(out.clues).toEqual(base.clues);
    expect(out.nodes).toEqual(base.nodes);
    expect(out.conclusions.map((k) => k.id)).toEqual(
      base.conclusions.map((k) => k.id),
    );
  });

  it("fills conclusions the model did not write from the shape menu", () => {
    const base = built();
    const model = modelReply();
    model.conclusions = [model.conclusions[0]!];
    const out = withPremiseText(base, model, profile).skeleton;
    expect(out.conclusions[0]!.statement).toBe("The abbot sold the relic 1");
    expect(out.conclusions[1]!.statement).toBe(base.conclusions[1]!.statement);
  });

  it("keeps each statement in its own slot when one is blank", () => {
    const base = built();
    const model = modelReply();
    model.conclusions[0] = { ...model.conclusions[0]!, statement: "  " };
    const out = withPremiseText(base, model, profile).skeleton;
    expect(out.conclusions[0]!.statement).toBe(base.conclusions[0]!.statement);
    expect(out.conclusions[1]!.statement).toBe("The abbot sold the relic 2");
  });

  it("does not count wording beyond the scale's conclusions", () => {
    const base = built();
    const model = modelReply();
    model.conclusions = [
      ...base.conclusions.map((k) => ({ ...k, statement: "" })),
      { id: "k9", statement: "Only this one has words" },
    ];
    model.climax.objectiveNeeds = "";
    model.midpoint = { trigger: { kind: "clue", ref: "c1" } };
    const out = withPremiseText(base, model, profile);
    expect(out.premiseText).toBe(false);
    expect(out.skeleton).toEqual(base);
  });

  it("keeps a conclusion midpoint rather than the model's action", () => {
    const base = buildSkeleton("clue-web", "short-arc", seeded(7), {
      locations: 4,
    });
    expect(base.midpoint.trigger.kind).toBe("conclusion");
    const out = withPremiseText(base, modelReply(), profile).skeleton;
    expect(out.midpoint).toEqual(base.midpoint);
  });

  it("does not count an action the shape's midpoint cannot use", () => {
    const base = buildSkeleton("clue-web", "short-arc", seeded(7), {
      locations: 4,
    });
    const model = modelReply();
    model.conclusions = model.conclusions.map((k) => ({ ...k, statement: "" }));
    model.climax.objectiveNeeds = "";
    const out = withPremiseText(base, model, profile);
    expect(out.premiseText).toBe(false);
    expect(out.skeleton).toEqual(base);
  });

  it("reports no premise text when the model wrote none", () => {
    const base = built();
    const model = modelReply();
    model.conclusions = model.conclusions.map((k) => ({
      ...k,
      statement: " ",
    }));
    model.climax.objectiveNeeds = "";
    model.midpoint = { trigger: { kind: "clue", ref: "c1" } };
    const out = withPremiseText(base, model, profile);
    expect(out.premiseText).toBe(false);
    expect(out.skeleton).toEqual(base);
  });
});

describe("buildFallbackSkeleton", () => {
  it("builds the shape the model chose", () => {
    const out = buildFallbackSkeleton({
      profile,
      rng: seeded(1),
      locations: 4,
      suggested: "loop",
      model: modelReply("siege"),
    });
    expect(out.skeleton.shape).toBe("siege");
    expect(out.premiseText).toBe(true);
    expect(validateSkeleton(out.skeleton, profile)).toEqual([]);
  });

  it("builds the suggested shape with menu wording when no reply was read", () => {
    const out = buildFallbackSkeleton({
      profile,
      rng: seeded(1),
      locations: 4,
      suggested: "race",
      model: null,
    });
    expect(out.skeleton.shape).toBe("race");
    expect(out.premiseText).toBe(false);
  });
});

describe("the structure stage's fallback (#6119)", () => {
  const run = (reply: string) =>
    runStructureStage({
      complete: async () => reply,
      system: "",
      briefing: "",
      contextPrefix: "",
      situation: {},
      profile,
      locations: 4,
      rng: seeded(1),
    });

  it("keeps the premise wording from a refused reply", async () => {
    const out = await run(JSON.stringify(refusedReply()));
    expect(out.source).toBe("built");
    expect(out.premiseText).toBe(true);
    expect(out.skeleton.shape).toBe("heist");
    expect(out.skeleton.conclusions[0]!.statement).toBe(
      "The abbot sold the relic 1",
    );
    expect(validateSkeleton(out.skeleton, profile)).toEqual([]);
  });

  it("uses menu wording when no reply can be read", async () => {
    const out = await run("not json");
    expect(out.source).toBe("built");
    expect(out.premiseText).toBe(false);
  });

  it("marks a model or repaired skeleton as premise text", async () => {
    const out = await run(JSON.stringify(modelReply()));
    expect(out.source).not.toBe("built");
    expect(out.premiseText).toBe(true);
  });
});
