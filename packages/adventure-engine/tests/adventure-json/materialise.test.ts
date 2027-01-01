import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { AdventureJsonV1 } from "../../src/adventure-json/schema";
import {
  approveAdventurePackage,
  parseAdventureMarkdown,
} from "../../src/source-package";
import * as M from "../../src/adventure-json/materialise";
import { validateOneShot } from "../../src/adventure-json/materialise/one-shot-validation";
import {
  loadJson,
  makeGmEncounterV1,
  makeOneShot,
  makeOverflowEdgeDoc,
  makeReuseBranchV1,
  makeRichV1,
  makeScenario,
  MINIMAL_V1_PATH as MINIMAL,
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
    expect(byRole(plan, "ending").lore).toContain("Offer amnesty? Yes");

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

  it("rejects One-Shot inputs whose routed clue-text expansion exceeds MAX_CLUE_EXPANSION_CHARS", async () => {
    const base = makeOneShot();
    const sceneCount = 20;
    const scenes = Array.from({ length: sceneCount }, (_, i) => ({
      ...base.scenes[i === 0 ? 0 : 1]!,
      id: `sc-${i}`,
      title: `Scene ${i}`,
      kind: (i === 0
        ? "opening"
        : i === sceneCount - 1
          ? "climax"
          : "middle") as "opening" | "middle" | "climax",
      npcIds: i === 0 ? ["npc-1"] : i === sceneCount - 1 ? ["npc-2"] : [],
      clueIds: [],
      next: i < sceneCount - 1 ? [`sc-${i + 1}`] : [],
      routes: undefined,
    }));
    const routes = scenes.map((s) => ({ sceneId: s.id, method: "Search" }));
    const clues = Array.from({ length: 10 }, (_, i) => ({
      id: `clue-big-${i}`,
      label: `Clue ${i}`,
      text: "C".repeat(3000),
      essential: false,
      routes,
    }));
    const bloated: M.MaterialisableOneShotInput = {
      ...base,
      scenes,
      clues,
      turn: { ...base.turn!, sceneId: "sc-0" },
      decisions: [
        { id: "dec_amnesty", question: "Offer?", introducedIn: "sc-0" },
      ],
      resources: [
        {
          ...base.resources![0]!,
          spends: [{ sceneId: "sc-0", what: "J", amount: 1 }],
        },
      ],
      solution: {
        ...base.solution!,
        requirements: [{ what: "Key", detail: "Belt", sceneIds: ["sc-19"] }],
      },
    };
    const res = await M.createAdventureMaterialisationPlan({
      kind: "one-shot",
      data: bloated,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors[0]?.code).toBe("PAYLOAD_TOO_LARGE");

    const withinBudget = {
      ...bloated,
      clues: clues.slice(0, 2),
    };
    expect(
      (
        await M.createAdventureMaterialisationPlan({
          kind: "one-shot",
          data: withinBudget,
        })
      ).ok,
    ).toBe(true);
  });

  it("hides every new entry when gmOnlyDefault is on, and only GM-only ones when off", async () => {
    const world = ["actor", "location", "faction", "item"];
    const worldNodes = (p: M.AdventureMaterialisationPlan) =>
      p.nodes.filter((n) => world.includes(n.role));

    const gmOnly = await v1Ok(makeRichV1(), { gmOnlyDefault: true });
    expect(worldNodes(gmOnly).length).toBeGreaterThan(0);
    for (const node of gmOnly.nodes) {
      expect([node.title, node.visibility]).toEqual([node.title, "hidden"]);
      expect(node.labels).toContain("hidden");
    }

    const open = await v1Ok(makeRichV1(), { gmOnlyDefault: false });
    expect(worldNodes(open).some((n) => n.visibility !== "hidden")).toBe(true);
  });

  it("persists reusedEdgeNotes in a hidden gm-briefing child note when root and endpoints are all reused", async () => {
    const base = loadJson<AdventureJsonV1>(MINIMAL);
    const pkg: AdventureJsonV1 = {
      ...base,
      actors: [{ ...base.actors[0]!, locationId: "loc-watchtower" }],
    };
    const hash = "b".repeat(64);
    const ex = (
      id: string,
      type: string,
      title: string,
      sourceId: string,
    ): M.ExistingEntitySummary => ({
      id,
      type,
      title,
      adventureSource: {
        packageId: pkg.id,
        packageHash: hash,
        sourceId,
        adventureLabel: "adventure:the-silent-watchtower",
      },
    });
    const plan = await v1Ok(pkg, {
      packageHash: hash,
      existingEntities: [
        ex("ent-root", "note", pkg.title, "root"),
        ex("ent-end", "note", `${pkg.title} — Endings`, "endings"),
        ex("ent-loc", "location", "Ridge Watchtower", "loc-watchtower"),
        ex("ent-act", "character", "Reeve Tomas", "actor-reeve-tomas"),
        ex("ent-sc", "note", "The Cold Beacon", "scene-beacon-room"),
      ],
    });
    expect(plan.nodes).toHaveLength(1);
    const note = plan.nodes[0]!;
    expect(note.kind).toBe("gm-briefing");
    expect(note.visibility).toBe("hidden");
    expect(note.labels).toContain("hidden");
    expect(note.labels).toContain(plan.adventureLabel);
    expect(note.parentNodeKey).toBe("root:root");
    expect(note.parentEntityId).toBe("ent-root");
    expect(note.content).toBe("");
    expect(note.lore).toContain(
      "Reeve Tomas (located_in: located at) -> Ridge Watchtower",
    );
    expect(plan.summary.createdCount).toBe(1);
    expect(plan.summary.hiddenCount).toBe(1);
  });

  it("enforces One-Shot structural minimums: non-empty scenes, opening first, climax last, and at least one ending", async () => {
    const checkErr = async (os: M.MaterialisableOneShotInput) => {
      const res = await M.createAdventureMaterialisationPlan({
        kind: "one-shot",
        data: os,
      });
      expect(res.ok).toBe(false);
      if (!res.ok)
        expect(
          res.errors.some((e) => e.code === "SCHEMA_VALIDATION_ERROR"),
        ).toBe(true);
    };
    const emptyScenes = { ...makeOneShot(), scenes: [], turn: undefined };
    await checkErr(emptyScenes);
    expect(validateOneShot(emptyScenes).some((e) => e.path === "scenes")).toBe(
      true,
    );

    const noOpening = makeOneShot();
    noOpening.scenes[0] = { ...noOpening.scenes[0]!, kind: "middle" };
    await checkErr(noOpening);

    const noClimax = makeOneShot();
    noClimax.scenes[1] = { ...noClimax.scenes[1]!, kind: "middle" };
    await checkErr(noClimax);

    const swapped = makeOneShot();
    swapped.scenes = [
      { ...swapped.scenes[0]!, kind: "climax" },
      { ...swapped.scenes[1]!, kind: "opening" },
    ];
    await checkErr(swapped);

    for (const endings of [[], makeOneShot().endings.slice(0, 1)]) {
      const bad = { ...makeOneShot(), endings };
      await checkErr(bad);
      expect(validateOneShot(bad).some((e) => e.path === "endings")).toBe(true);
    }
  });
});
