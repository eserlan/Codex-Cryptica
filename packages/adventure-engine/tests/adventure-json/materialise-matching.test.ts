import { describe, expect, it } from "bun:test";
import * as M from "../../src/adventure-json/materialise";
import { makeOneShot, mkNpc } from "./materialise.fixtures";

function okPlan(res: ReturnType<typeof M.buildAdventureMaterialisationPlan>) {
  expect(res.ok).toBe(true);
  if (!res.ok)
    throw new Error(
      res.errors.map((e) => `${e.code}: ${e.message}`).join("; "),
    );
  return res.plan;
}

const runOk = async (
  input: M.AdventureMaterialisationInput,
  opts?: M.PlanOptions,
) => okPlan(await M.createAdventureMaterialisationPlan(input, opts));

describe("Adventure JSON Materialisation Labels & Matching", () => {
  it("allocates collision-safe labels <= 64 chars, matches provenance/ambiguities, and stays deterministic", async () => {
    const title =
      "A Very Long Expedition Across The Sunken Clockwork Archipelago Beyond Stars";
    const alloc = (
      existingEntities: M.ExistingEntitySummary[],
      forceNewCopy = false,
    ) =>
      M.allocateAdventureLabel({
        title,
        packageId: "pkg-1",
        packageHash: "h1",
        existingEntities,
        forceNewCopy,
      });
    const lbl1 = alloc([]);
    expect(lbl1.length).toBeLessThanOrEqual(M.MAX_ENTITY_LABEL_CHARS);
    expect(lbl1).toBe(M.normalizeEntityLabel(lbl1));
    expect(
      alloc([{ id: "e1", type: "note", title: "O", labels: [lbl1] }]),
    ).toBe(`${lbl1}-2`);
    const match: M.ExistingEntitySummary = {
      id: "e2",
      type: "note",
      title: "S",
      labels: [lbl1],
      adventureSource: {
        packageId: "pkg-1",
        packageHash: "h1",
        sourceId: "root",
        adventureLabel: lbl1,
      },
    };
    expect([alloc([match]), alloc([match], true)]).toEqual([lbl1, `${lbl1}-2`]);

    // A reused world entry carries the label too, which must not look foreign.
    const reused = { id: "e3", type: "character", title: "R", labels: [lbl1] };
    expect(alloc([reused, match])).toBe(lbl1);
    // Another adventure that owns the same label still keeps it to itself.
    const other = {
      ...match,
      id: "e4",
      adventureSource: { ...match.adventureSource!, packageId: "pkg-2" },
    };
    expect(alloc([other, match])).toBe(`${lbl1}-2`);

    const oneShot = makeOneShot();
    oneShot.npcs.push(mkNpc("npc-3", "Harbourmaster Fen"));
    const hash = "a".repeat(64);
    const ex = (
      id: string,
      type: string,
      t: string,
      sourceId?: string,
    ): M.ExistingEntitySummary => ({
      id,
      type,
      title: t,
      ...(sourceId
        ? {
            adventureSource: {
              packageId: "lanterns-of-dusk",
              packageHash: hash,
              sourceId,
              adventureLabel: "adventure:lanterns-of-dusk",
            },
          }
        : {}),
    });
    const existing = [
      ex("ent-b", "character", "Harbourmaster Fen"),
      ex("ent-a", "character", "Harbourmaster Fen"),
      ex("ent-vance", "character", "Keeper Vance"),
      ex("ent-loc-1", "location", "Old Pier", "loc:old-pier"),
      ex("ent-s1", "note", "Harbour Steps", "scene-1"),
    ];
    const runMatch = (confirmedReuse?: Record<string, string>) =>
      M.buildAdventureMaterialisationPlan(
        { kind: "one-shot", data: oneShot, packageId: "lanterns-of-dusk" },
        { existingEntities: existing, packageHash: hash, confirmedReuse },
      );
    const ambig = okPlan(runMatch());
    const a1 = ambig.ambiguities.find((a) => a.sourceId === "npc-1");
    expect(a1?.status).toBe("ambiguous-duplicate");
    expect(a1?.candidates.map((c) => c.entityId)).toEqual(["ent-a", "ent-b"]);
    expect(ambig.ambiguities.find((a) => a.sourceId === "npc-2")?.status).toBe(
      "ambiguous-title",
    );
    expect(
      ambig.nodes
        .filter((n) => n.role === "actor" && n.title === "Harbourmaster Fen")
        .map((n) => n.sourceId),
    ).toEqual(["npc-1", "npc-3"]);
    expect(ambig.reusedEntities.some((r) => r.entityId === "ent-loc-1")).toBe(
      true,
    );
    expect(
      ambig.edges.every(
        (e) => !ambig.reusedEntities.some((r) => r.nodeKey === e.sourceNodeKey),
      ),
    ).toBe(true);
    expect(
      ambig.warnings.some((w) => w.code === "REUSED_ENTITY_EDGE_SKIPPED"),
    ).toBe(true);

    expect(
      okPlan(
        runMatch({ "npc-1": "ent-a", "npc-3": "ent-b", "npc-2": "ent-vance" }),
      ).ambiguities,
    ).toHaveLength(0);
    expect(runMatch({ "npc-1": "missing" }).ok).toBe(false);
    expect(await runOk({ kind: "one-shot", data: oneShot })).toEqual(
      await runOk({ kind: "one-shot", data: oneShot }),
    );
    expect(
      M.formatFencedCodeBlock("a ``` b ```` c", "json").startsWith(
        "`````json\n",
      ),
    ).toBe(true);
  });
});
