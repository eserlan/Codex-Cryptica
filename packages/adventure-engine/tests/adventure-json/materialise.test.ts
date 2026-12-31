import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { AdventureJsonV1 } from "../../src/adventure-json/schema";
import {
  approveAdventurePackage,
  parseAdventureMarkdown,
} from "../../src/source-package";
import * as M from "../../src/adventure-json/materialise";
import {
  loadJson,
  makeGmEncounterV1,
  makeOneShot,
  makeOverflowEdgeDoc,
  makeReuseBranchV1,
  makeRichV1,
  makeScenario,
  MINIMAL_V1_PATH as MINIMAL,
  mkNpc,
  ROOT,
} from "./materialise.fixtures";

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
const v1Ok = (data: unknown, opts?: M.PlanOptions) =>
  runOk({ kind: "adventure-json-v1", data }, opts);
const v1Err = async (data: unknown, opts?: M.PlanOptions) => {
  const res = await M.createAdventureMaterialisationPlan(
    { kind: "adventure-json-v1", data },
    opts,
  );
  return res.ok ? "" : (res.errors[0]?.code ?? "");
};
const byRole = (p: M.AdventureMaterialisationPlan, r: string) =>
  p.nodes.find((n) => n.role === r)!;
const byId = (p: M.AdventureMaterialisationPlan, id: string) =>
  p.nodes.find((n) => n.sourceId === id)!;

describe("Adventure JSON to Vault Graph Materialisation Core", () => {
  it("materialises AdventureJsonV1 with nested locations, scenes, briefing, and endings", async () => {
    const fixture = loadJson<AdventureJsonV1>(
      "fixtures/adventures/reference-one-shot/adventure.v1.json",
    );
    const plan = await v1Ok(fixture);
    expect(plan.sourceFormat).toBe("adventure-json/v1");
    expect(plan.adventureLabel).toBe("adventure:the-last-grind");
    const root = byRole(plan, "root");
    expect([
      root.visibility,
      root.labels.includes("hidden"),
      root.lore.includes("Canonical Source Snapshot"),
    ]).toEqual(["hidden", true, true]);
    expect([
      byRole(plan, "gm-briefing").content,
      byRole(plan, "ending").content,
    ]).toEqual(["", ""]);
    expect(
      plan.nodes
        .filter((n) => n.role === "scene")
        .map((s) => s.adventureSource.order),
    ).toEqual(fixture.scenes.map((_, i) => i));
    const pLoc = byId(plan, "loc-greywater-bend");
    const cLoc = byId(plan, "loc-ferry-landing");
    expect(cLoc.parentNodeKey).toBe(pLoc.nodeKey);
    expect(plan.nodes.indexOf(pLoc)).toBeLessThan(plan.nodes.indexOf(cLoc));
  });

  it("supports factions, items, creatures, and field-level GM secrecy splitting", async () => {
    const pkg = makeRichV1();
    const scId = pkg.scenes[0]!.id;
    const plan = await v1Ok(pkg, { gmOnlyDefault: false });
    const actor = byId(plan, "act-1");
    expect([actor.type, actor.aliases]).toEqual(["creature", []]);
    expect(actor.content).not.toContain("Protect vault");
    expect(actor.lore).toContain("Protect vault");
    expect(actor.lore).toContain("Secret Hound");
    const scene = byId(plan, scId);
    expect(scene.content).toContain("Lanterns sway");
    for (const s of ["Trapdoor under rug", "Oil whistle", "Vance fled north"]) {
      expect(scene.content).not.toContain(s);
      expect(scene.lore).toContain(s);
    }
    expect(
      plan.edges.some(
        (e) =>
          e.type === "owns" && e.hidden && e.label.startsWith("holds clue:"),
      ),
    ).toBe(true);
    expect(plan.nodes.some((n) => n.role === "ending")).toBe(false);
  });

  it("materialises OneShotAdventure, legacy-source-package, and adventure-scenario losslessly", async () => {
    const plan = await runOk({ kind: "one-shot", data: makeOneShot() });
    expect(plan.sourceFormat).toBe("one-shot/v1");
    expect(byRole(plan, "root").labels).toContain("one-shot");
    expect(byRole(plan, "root").content).not.toContain("Harbour Steps");
    const bLore = byRole(plan, "gm-briefing").lore;
    for (const s of [
      "Vance quenched the lamp",
      "Convoy Approach",
      "Dry Lanterns",
      "Smuggling Signal",
      "Oil Valve Key",
      "royal seal",
    ])
      expect(bLore).toContain(s);
    expect(byId(plan, "npc-2").visibility).toBe("hidden");
    expect(byId(plan, "scene-1").content).toContain("Cold rain hammers");
    expect(byId(plan, "scene-1").lore).toContain("Tarred Logbook");
    expect(byRole(plan, "ending").lore).toContain("dec_amnesty");

    const md = readFileSync(
      resolve(ROOT, "fixtures/adventures/reference-one-shot/adventure.md"),
      "utf8",
    );
    const parsed = await parseAdventureMarkdown(md, {
      fileName: "adventure.md",
      title: "The Last Grind",
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(
      (
        await runOk({
          kind: "legacy-source-package",
          data: approveAdventurePackage(parsed.package),
        })
      ).sourceFormat,
    ).toBe("legacy-source-package");
    expect(
      (await runOk({ kind: "adventure-scenario", data: makeScenario() }))
        .sourceFormat,
    ).toBe("adventure-scenario/v1");
  });

  it("enforces unknown-field preservation, prototype keys, visibility checks, snapshot modes, and size limits", async () => {
    const base = loadJson<AdventureJsonV1>(MINIMAL);
    const withUnk = {
      ...base,
      customRootNote: "Extra ```fenced``` note",
      actors: base.actors.map((a, i) =>
        i === 0 ? { ...a, customBadge: "secret" } : a,
      ),
    };
    expect(await v1Err(withUnk, { allowUnknownFields: false })).toBe(
      "SCHEMA_VALIDATION_ERROR",
    );
    const perm = await v1Ok(withUnk, { allowUnknownFields: true });
    expect(
      perm.warnings.some((w) => w.code === "UNKNOWN_FIELD_PRESERVED"),
    ).toBe(true);
    expect(byRole(perm, "root").lore).toContain("````");

    const unsafe = JSON.parse(
      '{"formatVersion":"adventure-json/v1","id":"bad","title":"Bad","version":"1.0.0","__proto__":{"x":1}}',
    );
    expect(await v1Err(unsafe, { allowUnknownFields: true })).toBe(
      "UNSAFE_KEY",
    );
    const badVis = {
      ...base,
      secrets: [
        {
          id: "sec-bad",
          text: "Leaked",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
    };
    expect(await v1Err(badVis, { allowUnknownFields: true })).toBe(
      "INVALID_VISIBILITY",
    );

    const bigDesc = "x".repeat(M.MAX_SNAPSHOT_CHARS + 5000);
    const huge = { ...base, description: bigDesc };
    expect(await v1Err(huge, { snapshotMode: "embedded" })).toBe(
      "PAYLOAD_TOO_LARGE",
    );
    const extOk = await v1Ok(huge, { snapshotMode: "external-ref" });
    expect(byRole(extOk, "root").lore).toContain(".codex/adventures/packages/");
    expect(byRole(extOk, "root").lore).not.toContain(bigDesc);
  });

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

  it("hides scene->actor edges when the actor appears only in GM-only encounters", async () => {
    const pkg = makeGmEncounterV1();
    const scId = pkg.scenes[0]!.id;
    const plan = await v1Ok(pkg, { gmOnlyDefault: false });
    const edgeTo = (aId: string) =>
      plan.edges.find(
        (e) =>
          e.sourceNodeKey === `scene:${scId}` &&
          e.targetNodeKey === `actor:${aId}`,
      );
    expect(edgeTo("act-gm")?.hidden).toBe(true);
    expect(edgeTo("act-pub")?.hidden).toBe(false);
  });

  it("rejects unreachable orphan One-Shot scenes and mandatory dead-end cycles", async () => {
    const orphan = makeOneShot();
    orphan.scenes.push({
      ...orphan.scenes[1]!,
      id: "scene-orphan",
      title: "Orphan",
      next: [],
    });
    const orphanRes = await M.createAdventureMaterialisationPlan({
      kind: "one-shot",
      data: orphan,
    });
    expect(orphanRes.ok).toBe(false);
    if (!orphanRes.ok) {
      expect(
        orphanRes.errors.some(
          (e) =>
            e.code === "UNREACHABLE_SCENE" && e.entityId === "scene-orphan",
        ),
      ).toBe(true);
    }

    const cycle = makeOneShot();
    cycle.scenes[1] = { ...cycle.scenes[1]!, next: ["scene-1"] };
    const cycleRes = await M.createAdventureMaterialisationPlan({
      kind: "one-shot",
      data: cycle,
    });
    expect(cycleRes.ok).toBe(false);
    if (!cycleRes.ok) {
      expect(cycleRes.errors.some((e) => e.code === "DEAD_END_CYCLE")).toBe(
        true,
      );
    }

    const exitLoop = makeOneShot();
    exitLoop.scenes[1] = {
      ...exitLoop.scenes[1]!,
      kind: "middle",
      next: ["scene-1", "scene-3"],
    };
    exitLoop.scenes.push({
      ...exitLoop.scenes[1]!,
      id: "scene-3",
      title: "Finale",
      kind: "climax",
      next: [],
    });
    const okExit = await M.createAdventureMaterialisationPlan({
      kind: "one-shot",
      data: exitLoop,
    });
    expect(okExit.ok).toBe(true);
  });

  it("emits an inverse edge from a new target scene to a reused source scene without mutating the reused scene", async () => {
    const existing: M.ExistingEntitySummary[] = [
      {
        id: "ent-scene-a",
        type: "note",
        title: "Scene A",
        adventureSource: {
          packageId: "pkg-reuse-branch",
          packageHash: "old-hash-v1",
          sourceId: "scene-a",
        },
      },
    ];
    const plan = await v1Ok(makeReuseBranchV1(), {
      existingEntities: existing,
      packageHash: "new-hash-v2",
    });
    expect(
      plan.reusedEntities.some(
        (r) => r.sourceId === "scene-a" && r.entityId === "ent-scene-a",
      ),
    ).toBe(true);
    expect(plan.nodes.some((n) => n.sourceId === "scene-a")).toBe(false);
    expect(plan.edges.some((e) => e.sourceNodeKey === "scene:scene-a")).toBe(
      false,
    );
    expect(
      plan.edges.some(
        (e) =>
          e.sourceNodeKey === "scene:scene-b" &&
          e.targetNodeKey === "scene:scene-a" &&
          e.targetEntityId === "ent-scene-a" &&
          e.label === "follows from: Take the stair",
      ),
    ).toBe(true);
  });

  it("enforces MAX_MATERIALISE_EDGES cap with PAYLOAD_TOO_LARGE before formatting or edge allocation", async () => {
    const base = loadJson<AdventureJsonV1>(MINIMAL);
    const s0 = base.scenes[0]!;
    const s1 = { ...s0, id: "scene-2", title: "Scene 2", branches: [] };
    const mkBranches = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        targetSceneId: "scene-2",
        description: `Branch ${i}`,
      }));
    expect(
      await v1Err({
        ...base,
        scenes: [
          { ...s0, branches: mkBranches(M.MAX_MATERIALISE_EDGES + 1) },
          s1,
        ],
      }),
    ).toBe("PAYLOAD_TOO_LARGE");
    expect(
      await v1Err({
        ...base,
        scenes: [
          { ...s0, branches: mkBranches(M.MAX_MATERIALISE_EDGES - 3) },
          s1,
        ],
      }),
    ).toBe("PAYLOAD_TOO_LARGE");

    const directRes = M.planConnectionEdges({
      doc: makeOverflowEdgeDoc(M.MAX_MATERIALISE_EDGES + 1),
      hasBriefing: false,
      hasEndings: false,
      reusedByNodeKey: new Map(),
      hiddenByNodeKey: new Map(),
    });
    expect(directRes.ok).toBe(false);
    if (!directRes.ok)
      expect(directRes.errors[0]?.code).toBe("PAYLOAD_TOO_LARGE");
  });
});
