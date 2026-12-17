import { describe, expect, it, vi } from "vitest";
import { generateAdventureLocal } from "../public-adventure";
import { analyzeScenarioGraph } from "./adventure-scenario-analyzer";
import { resolveAdventureScaleProfile } from "./adventure-scale";
import { generateAdventureGraphTopology } from "./adventure-graph-generator";
import { expandAdventureHorizonTarget } from "./adventure-horizon-expand";
import { synthesizeScenarioDocumentFromCanvas } from "./adventure-horizon-expand";

function seededRng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

describe("Horizon Mode generation & progressive expansion", () => {
  it("forces prepMode to full for one-shot scale even when horizon is requested", () => {
    const out = generateAdventureLocal(
      {
        genre: "Classic Fantasy",
        scale: "One-Shot (Single Session)",
        prepMode: "horizon",
      },
      seededRng(11),
    );
    expect(out.adventureScenario).toBeDefined();
    expect(out.adventureScenario!.prepMode).toBe("full");
    expect(
      out.adventureScenario!.graph.nodes.every(
        (n) => n.detailState === "detailed",
      ),
    ).toBe(true);
  });

  it("emits Act I detailed + Acts II-IV horizon nodes with valid graph invariants for Short Arc and Campaign Arc", () => {
    for (const scale of [
      "Short Arc (2-3 Sessions)",
      "Campaign Arc (4-6 Sessions)",
    ]) {
      const out = generateAdventureLocal(
        {
          genre: "Classic Fantasy",
          scale,
          prepMode: "horizon",
        },
        seededRng(42),
      );
      const doc = out.adventureScenario!;
      expect(doc).toBeDefined();
      expect(doc.prepMode).toBe("horizon");
      expect(doc.lockedTruth.hiddenTruth.length).toBeGreaterThan(0);
      expect(doc.lockedTruth.midpointTurn.length).toBeGreaterThan(0);

      const act1Nodes = doc.graph.nodes.filter((n) => n.act === 1);
      const laterNodes = doc.graph.nodes.filter((n) => n.act >= 2);
      expect(act1Nodes.length).toBeGreaterThan(0);
      expect(act1Nodes.every((n) => n.detailState === "detailed")).toBe(true);
      expect(laterNodes.some((n) => n.detailState === "horizon")).toBe(true);
      for (const h of laterNodes.filter((n) => n.detailState === "horizon")) {
        expect(h.horizon?.hook).toBeTruthy();
        expect(h.horizon?.stakes).toBeTruthy();
      }

      const profile = resolveAdventureScaleProfile(scale);
      const analysis = analyzeScenarioGraph(doc.graph, profile);
      expect(analysis.hard).toEqual([]);
      expect(analysis.distinctAgendas.length).toBeGreaterThanOrEqual(3);
      expect(analysis.hasOppositionTriangleOrChain).toBe(true);
      expect(out.content).toContain("[Horizon — Act");
    }
  });

  it("expands a single horizon node locally and preserves locked truth and detailed canon", async () => {
    const out = generateAdventureLocal(
      {
        genre: "Cyberpunk / Corporate",
        scale: "Short Arc (2-3 Sessions)",
        prepMode: "horizon",
      },
      seededRng(23),
    );
    const doc = out.adventureScenario!;
    const targetNode = doc.graph.nodes.find(
      (n) => n.detailState === "horizon" && n.kind === "location",
    )!;
    const lockedTruthBefore = structuredClone(doc.lockedTruth);

    const res = await expandAdventureHorizonTarget(
      doc,
      { kind: "node", nodeId: targetNode.id },
      { useAI: false, rng: seededRng(99) },
    );

    expect(res.aiFallback).toBeFalsy();
    expect(res.expandedNodeIds).toContain(targetNode.id);
    expect(res.document.lockedTruth).toEqual(lockedTruthBefore);
    const updatedNode = res.document.graph.nodes.find(
      (n) => n.id === targetNode.id,
    )!;
    expect(updatedNode.detailState).toBe("detailed");
    expect(res.output.adventureScenario).toBe(res.document);
    expect(
      analyzeScenarioGraph(
        res.document.graph,
        resolveAdventureScaleProfile(doc.scale),
      ).hard,
    ).toEqual([]);
  });

  it("expands an entire Act via Prep Next Act and creates a reachable backup clue when partyChoices reports a missed or destroyed lead", async () => {
    const out = generateAdventureLocal(
      {
        genre: "Gothic Horror",
        scale: "Campaign Arc (4-6 Sessions)",
        prepMode: "horizon",
      },
      seededRng(7),
    );
    const doc = out.adventureScenario!;
    const act2HorizonIds = doc.graph.nodes
      .filter((n) => n.act === 2 && n.detailState === "horizon")
      .map((n) => n.id);
    expect(act2HorizonIds.length).toBeGreaterThan(0);

    const res = await expandAdventureHorizonTarget(
      doc,
      { kind: "act", act: 2 },
      {
        useAI: false,
        partyChoices:
          "The party burned down the first clue archive and missed the courier contact.",
        rng: seededRng(15),
      },
    );

    for (const id of act2HorizonIds) {
      const n = res.document.graph.nodes.find((node) => node.id === id);
      expect(n?.detailState).toBe("detailed");
      expect(res.expandedNodeIds).toContain(id);
    }
    expect(res.document.playUpdates.length).toBeGreaterThan(0);
    expect(
      res.document.discoveries.some((d) => /backup|alternate/i.test(d.title)),
    ).toBe(true);
    expect(
      analyzeScenarioGraph(
        res.document.graph,
        resolveAdventureScaleProfile(doc.scale),
      ).hard,
    ).toEqual([]);
  });

  it("returns unchanged document with warning when target is already detailed or missing without calling AI", async () => {
    const out = generateAdventureLocal(
      { scale: "Short Arc (2-3 Sessions)", prepMode: "horizon" },
      seededRng(31),
    );
    const doc = out.adventureScenario!;
    const complete = vi.fn();

    const missing = await expandAdventureHorizonTarget(
      doc,
      { kind: "node", nodeId: "non-existent" },
      { useAI: true, complete },
    );
    expect(missing.document).toBe(doc);
    expect(missing.expandedNodeIds).toEqual([]);
    expect(missing.warnings[0]).toMatch(/already detailed|no longer exists/i);
    expect(complete).not.toHaveBeenCalled();

    const act1Detailed = doc.graph.nodes.find(
      (n) => n.act === 1 && n.detailState === "detailed",
    )!;
    const detailedRes = await expandAdventureHorizonTarget(
      doc,
      { kind: "node", nodeId: act1Detailed.id },
      { useAI: true, complete },
    );
    expect(detailedRes.document).toBe(doc);
    expect(detailedRes.expandedNodeIds).toEqual([]);
    expect(complete).not.toHaveBeenCalled();
  });

  it("runs one repair attempt when AI violates graph invariants, then falls back deterministically on second failure", async () => {
    const out = generateAdventureLocal(
      { scale: "Short Arc (2-3 Sessions)", prepMode: "horizon" },
      seededRng(5),
    );
    const doc = out.adventureScenario!;
    const target = doc.graph.nodes.find(
      (n) => n.detailState === "horizon" && n.kind === "location",
    )!;

    const complete = vi
      .fn()
      .mockResolvedValueOnce(
        JSON.stringify({
          expandedLocations: [
            {
              id: target.id,
              name: "Valerius Hold",
              description: "Corrupted banned name.",
              hazard: "Spikes.",
              leverage: "None.",
              dilemma: "Go or stay.",
            },
          ],
        }),
      )
      .mockResolvedValueOnce("not valid json at all");

    const res = await expandAdventureHorizonTarget(
      doc,
      { kind: "node", nodeId: target.id },
      {
        useAI: true,
        partyChoices: "Allied with the harbour watch.",
        complete,
        rng: seededRng(10),
      },
    );

    expect(complete).toHaveBeenCalledTimes(2);
    expect(res.aiFallback).toBe(true);
    expect(res.warnings.length).toBeGreaterThan(0);
    expect(
      res.document.graph.nodes.find((n) => n.id === target.id)?.detailState,
    ).toBe("detailed");
    expect(res.document.lockedTruth).toEqual(doc.lockedTruth);
  });

  it("propagates AbortError cleanly without mutating or falling back", async () => {
    const out = generateAdventureLocal(
      { scale: "Short Arc (2-3 Sessions)", prepMode: "horizon" },
      seededRng(5),
    );
    const doc = out.adventureScenario!;
    const target = doc.graph.nodes.find((n) => n.detailState === "horizon")!;
    const controller = new AbortController();
    const complete = vi.fn().mockImplementation(async () => {
      controller.abort();
      throw new DOMException("Aborted", "AbortError");
    });

    await expect(
      expandAdventureHorizonTarget(
        doc,
        { kind: "node", nodeId: target.id },
        { useAI: true, complete, signal: controller.signal },
      ),
    ).rejects.toThrow();
    expect(target.detailState).toBe("horizon");
  });

  it("synthesizes a valid AdventureScenarioDocument from Canvas nodes when metadata.adventureScenario is absent", () => {
    const doc = synthesizeScenarioDocumentFromCanvas(
      [
        {
          id: "node-situation",
          type: "situation",
          position: { x: 0, y: 0 },
          data: {
            title: "The Red Flood",
            type: "situation",
            summary: "Dykes are failing.",
            hiddenTruth: "The mayor cut the floodgates.",
            act: 1,
            tier: "entry",
            detailState: "detailed",
          },
        },
        {
          id: "node-loc-1",
          type: "location",
          position: { x: 0, y: 200 },
          data: {
            title: "Sunken Weir",
            type: "location",
            act: 2,
            tier: "core",
            detailState: "horizon",
            horizon: {
              hook: "Floodwaters rise at midnight.",
              stakes: "Lower town drowns.",
            },
          },
        },
      ],
      [
        {
          id: "e1",
          source: "node-situation",
          target: "node-loc-1",
          type: "leads_to",
        },
      ],
      { kind: "adventure" },
    );
    expect(doc.version).toBe(1);
    expect(doc.prepMode).toBe("horizon");
    expect(doc.graph.nodes.some((n) => n.detailState === "horizon")).toBe(true);
  });

  it("synthesizes a fresh AdventureScenarioDocument when imported metadata.adventureScenario is malformed", () => {
    const doc = synthesizeScenarioDocumentFromCanvas(
      [
        {
          id: "node-situation",
          type: "situation",
          position: { x: 0, y: 0 },
          data: {
            title: "Broken Gate",
            type: "situation",
            summary: "Harbour chain snapped.",
            act: 1,
            tier: "entry",
            detailState: "detailed",
          },
        },
        {
          id: "node-loc-1",
          type: "location",
          position: { x: 0, y: 200 },
          data: {
            title: "Tide Lock",
            type: "location",
            act: 2,
            tier: "core",
            detailState: "horizon",
            horizon: {
              hook: "Gears grind below deck.",
              stakes: "Spillway floods.",
            },
          },
        },
      ],
      [],
      {
        kind: "adventure",
        adventureScenario: {
          version: 1,
          title: "Broken Import",
          locations: [],
          graph: null,
        },
      },
    );

    expect(doc.version).toBe(1);
    expect(doc.title).toBe("Broken Gate");
    expect(Array.isArray(doc.graph.nodes)).toBe(true);
    expect(doc.graph.nodes).toHaveLength(2);
    expect(doc.graph.nodes[1].detailState).toBe("horizon");
  });

  it("keeps outcome nodes detailed and out of expandable Horizon targets", async () => {
    const out = generateAdventureLocal(
      {
        genre: "Classic Fantasy",
        scale: "Short Arc (2-3 Sessions)",
        prepMode: "horizon",
      },
      seededRng(41),
    );
    const doc = out.adventureScenario!;
    const outcomes = doc.graph.nodes.filter((n) => n.kind === "outcome");
    expect(outcomes.length).toBeGreaterThan(0);
    expect(outcomes.every((n) => n.detailState === "detailed")).toBe(true);
    expect(outcomes.every((n) => n.horizon === undefined)).toBe(true);

    // Even if a legacy graph marks an outcome node as horizon, expansion rejects it
    const legacyDoc = structuredClone(doc);
    legacyDoc.graph.nodes = legacyDoc.graph.nodes.map((n) =>
      n.kind === "outcome" ? { ...n, detailState: "horizon" as const } : n,
    );
    const outcomeRes = await expandAdventureHorizonTarget(
      legacyDoc,
      { kind: "node", nodeId: outcomes[0].id },
      { useAI: false },
    );
    expect(outcomeRes.expandedNodeIds).toEqual([]);
    expect(outcomeRes.warnings[0]).toMatch(/unsupported|already detailed/i);
  });

  it("defers climax details in Horizon mode and reveals full set-piece only when final Act expands", async () => {
    const out = generateAdventureLocal(
      {
        genre: "Classic Fantasy",
        scale: "Short Arc (2-3 Sessions)",
        prepMode: "horizon",
      },
      seededRng(42),
    );
    const doc = out.adventureScenario!;
    expect(doc.climaxSetPieces.length).toBeGreaterThan(0);
    for (const c of doc.climaxSetPieces) {
      expect(c.detailState).toBe("horizon");
      expect(c.situation).toBe("");
      expect(c.dynamicElements).toBe("");
      expect(c.stakes).toBe("");
      expect(c.horizon?.hook).toBeTruthy();
      expect(c.horizon?.stakes).toBeTruthy();
    }
    expect(out.lore).toContain("[Horizon — Act 3]");
    expect(out.lore).not.toContain("Dynamic Element:");

    const act3Res = await expandAdventureHorizonTarget(
      doc,
      { kind: "act", act: 3 },
      {
        useAI: false,
        partyChoices: "Secured the signal lantern.",
        rng: seededRng(42),
      },
    );
    for (const c of act3Res.document.climaxSetPieces) {
      expect(c.detailState).toBe("detailed");
      expect(c.situation.length).toBeGreaterThan(0);
      expect(c.dynamicElements.length).toBeGreaterThan(0);
      expect(c.stakes.length).toBeGreaterThan(0);
    }
    expect(act3Res.output.lore).toContain("Dynamic Element:");
  });

  it("rejects partial AI expansion patches that omit a target in a multi-node Act without marking omitted nodes detailed", async () => {
    const out = generateAdventureLocal(
      {
        genre: "Classic Fantasy",
        scale: "Short Arc (2-3 Sessions)",
        prepMode: "horizon",
      },
      seededRng(53),
    );
    const doc = out.adventureScenario!;
    const act2Nodes = doc.graph.nodes.filter(
      (n) => n.act === 2 && n.detailState === "horizon" && n.kind !== "outcome",
    );
    expect(act2Nodes.length).toBeGreaterThan(1);
    const onlyFirstLoc = act2Nodes.find((n) => n.kind === "location")!;
    const omittedNode = act2Nodes.find((n) => n.id !== onlyFirstLoc.id)!;

    // Both AI attempts return only one location patch and omit the other Act 2 targets
    const partialPayload = JSON.stringify({
      expandedLocations: [
        {
          id: onlyFirstLoc.id,
          name: onlyFirstLoc.title,
          description: "Detailed description.",
          hazard: "Collapsing walkway.",
          leverage: "Rope bridge winch.",
          dilemma: "Save the envoy or the ledger.",
        },
      ],
    });
    const complete = vi.fn().mockResolvedValue(partialPayload);

    const res = await expandAdventureHorizonTarget(
      doc,
      { kind: "act", act: 2 },
      { useAI: true, complete, rng: seededRng(54) },
    );

    expect(complete).toHaveBeenCalledTimes(2);
    expect(res.aiFallback).toBe(true);
    expect(res.warnings[0]).toContain(omittedNode.id);
    expect(
      res.document.graph.nodes.find((n) => n.id === omittedNode.id)
        ?.detailState,
    ).toBe("detailed");
  });

  it("keeps unexpanded Horizon card sketches, graph nodes, and rendered Markdown in sync after local and AI hook shifts", async () => {
    const out = generateAdventureLocal(
      {
        genre: "Classic Fantasy",
        scale: "Short Arc (2-3 Sessions)",
        prepMode: "horizon",
      },
      seededRng(71),
    );
    const doc = out.adventureScenario!;
    const act2Node = doc.graph.nodes.find(
      (n) =>
        n.act === 2 && n.detailState === "horizon" && n.kind === "location",
    )!;
    const act3Node = doc.graph.nodes.find(
      (n) =>
        n.act === 3 && n.detailState === "horizon" && n.kind === "location",
    )!;
    expect(act2Node).toBeTruthy();
    expect(act3Node).toBeTruthy();

    // Local expansion shifts Act 3 horizon sketch on graph, card, and Markdown output
    const localRes = await expandAdventureHorizonTarget(
      doc,
      { kind: "node", nodeId: act2Node.id },
      { useAI: false, partyChoices: "Flooded the lower sluice gate." },
    );
    const shiftedGraphNode = localRes.document.graph.nodes.find(
      (n) => n.id === act3Node.id,
    )!;
    const shiftedCard = localRes.document.locations.find(
      (l) => l.id === act3Node.id,
    )!;
    expect(shiftedGraphNode.horizon?.hook).toContain(
      "Flooded the lower sluice",
    );
    expect(shiftedCard.horizon).toEqual(shiftedGraphNode.horizon);
    expect(localRes.output.content).toContain("Flooded the lower sluice");

    // AI updatedHorizonHooks also syncs graph, card, and rendered Markdown output
    const aiPayload = JSON.stringify({
      expandedLocations: [
        {
          id: act2Node.id,
          name: act2Node.title,
          description: "Detailed Act 2 site.",
          hazard: "Broken stone piers.",
          leverage: "Sluice lever.",
          dilemma: "Save the barges or the archive.",
        },
      ],
      updatedHorizonHooks: [
        {
          nodeId: act3Node.id,
          hook: "Tide-watchers barricade the spire after the sluice breach.",
          stakes: "Two bells before the archive floods.",
          gate: "Harbour Sluice Key",
        },
      ],
    });
    const aiRes = await expandAdventureHorizonTarget(
      doc,
      { kind: "node", nodeId: act2Node.id },
      {
        useAI: true,
        partyChoices: "Breached the sluice.",
        complete: vi.fn().mockResolvedValue(aiPayload),
      },
    );
    const aiGraphNode = aiRes.document.graph.nodes.find(
      (n) => n.id === act3Node.id,
    )!;
    const aiCard = aiRes.document.locations.find((l) => l.id === act3Node.id)!;
    expect(aiGraphNode.horizon?.hook).toBe(
      "Tide-watchers barricade the spire after the sluice breach.",
    );
    expect(aiCard.horizon).toEqual(aiGraphNode.horizon);
    expect(aiRes.output.content).toContain(
      "Tide-watchers barricade the spire after the sluice breach.",
    );
  });

  it("rejects unknown addEdges types in AI patches and syncs live Canvas edge removals/additions during synthesis", async () => {
    const out = generateAdventureLocal(
      {
        genre: "Classic Fantasy",
        scale: "Short Arc (2-3 Sessions)",
        prepMode: "horizon",
      },
      seededRng(81),
    );
    const doc = out.adventureScenario!;
    const loc = doc.graph.nodes.find(
      (n) => n.detailState === "horizon" && n.kind === "location",
    )!;
    const other = doc.graph.nodes.find((n) => n.id !== loc.id)!;

    const badEdgePayload = JSON.stringify({
      expandedLocations: [
        {
          id: loc.id,
          name: loc.title,
          description: "Detailed site.",
          hazard: "Broken bridge.",
          leverage: "Iron chain.",
          dilemma: "Cross fast or repair.",
        },
      ],
      addEdges: [
        {
          from: loc.id,
          to: other.id,
          type: "teleports_to",
          label: "bad portal edge",
        },
      ],
    });
    const complete = vi.fn().mockResolvedValue(badEdgePayload);

    const res = await expandAdventureHorizonTarget(
      doc,
      { kind: "node", nodeId: loc.id },
      { useAI: true, complete, rng: seededRng(82) },
    );

    expect(complete).toHaveBeenCalledTimes(2);
    expect(res.aiFallback).toBe(true);
    expect(res.warnings[0]).toContain("teleports_to");
    expect(
      res.document.graph.edges.some(
        (e) => (e.type as string) === "teleports_to",
      ),
    ).toBe(false);

    // Reconcile existing scenario doc against live Canvas: deleted edges removed, new Canvas node/edge kept
    const synced = synthesizeScenarioDocumentFromCanvas(
      [
        {
          id: "node-situation",
          type: "situation",
          position: { x: 0, y: 0 },
          data: {
            title: doc.graph.nodes.find((n) => n.kind === "situation")!.title,
            type: "situation",
            detailState: "detailed",
          },
        },
        {
          id: `node-${loc.id}`,
          type: "location",
          position: { x: 0, y: 200 },
          data: {
            title: loc.title,
            type: "location",
            detailState: "horizon",
            horizon: loc.horizon,
          },
        },
        {
          id: "custom-clue-1",
          type: "clue",
          position: { x: 200, y: 200 },
          data: {
            title: "Salt-Stained Wax",
            type: "clue",
            detailState: "detailed",
          },
        },
      ],
      [
        {
          id: "e-custom",
          source: `node-${loc.id}`,
          target: "custom-clue-1",
          type: "smoothstep" as never,
          label: "reveals",
        },
      ],
      { adventureScenario: doc },
    );
    expect(synced.graph.nodes.some((n) => n.id === "custom-clue-1")).toBe(true);
    expect(synced.graph.edges).toEqual([
      {
        from: loc.id,
        to: "custom-clue-1",
        type: "leads_to",
        label: "reveals",
      },
    ]);
  });

  it("projects all Canvas-editable node fields to scenario cards and prunes deleted node cards before rendering", () => {
    const out = generateAdventureLocal(
      {
        genre: "Classic Fantasy",
        scale: "Short Arc (2-3 Sessions)",
        prepMode: "horizon",
      },
      seededRng(91),
    );
    const topology = generateAdventureGraphTopology(out, { now: () => 500 });
    const locToEdit = topology.nodes.find(
      (n) => n.type === "location" && n.data.detailState === "detailed",
    )!;
    const npcToEdit = topology.nodes.find(
      (n) => n.type === "npc" && n.data.detailState === "detailed",
    )!;
    const locToDelete = topology.nodes.find(
      (n) => n.type === "location" && n.id !== locToEdit.id,
    )!;
    const deletedTitle = locToDelete.data.title;

    const editedNodes = topology.nodes
      .filter((n) => n.id !== locToDelete.id)
      .map((n) => {
        if (n.id === locToEdit.id) {
          return {
            ...n,
            data: {
              ...n.data,
              title: "Shattered Bell Quay",
              description: "Revised waterfront bastion held by storm-pilots.",
              role: "Primary Staging Ground",
              relation: "Watched by harbour bells",
              hazard: "Electrified floodwater",
              leverage: "Bribe the sluice master",
              dilemma: "Save the pilots or the archives",
            },
          };
        }
        if (n.id === npcToEdit.id) {
          return {
            ...n,
            data: {
              ...n.data,
              title: "Marshal Sorin",
              description: "Disgraced harbour commander",
              wants: "Reclaim the Admiralty seal",
              relation: "Indebted to smugglers",
              tactic: "Sounds false bells",
              secret: "Burned the court martial writ",
              leverage: "Letters from his estranged sister",
              dilemma: "Protect his crew or his oath",
            },
          };
        }
        return n;
      });
    const survivingIds = new Set(editedNodes.map((n) => n.id));
    const editedEdges = topology.edges.filter(
      (e) => survivingIds.has(e.source) && survivingIds.has(e.target),
    );

    const synced = synthesizeScenarioDocumentFromCanvas(
      editedNodes,
      editedEdges,
      { adventureScenario: out.adventureScenario },
    );

    const syncedLoc = synced.locations.find(
      (l) => l.name === "Shattered Bell Quay",
    )!;
    expect(syncedLoc).toBeTruthy();
    expect(syncedLoc.description).toBe(
      "Revised waterfront bastion held by storm-pilots.",
    );
    expect(syncedLoc.role).toBe("Primary Staging Ground");
    expect(syncedLoc.relation).toBe("Watched by harbour bells");
    expect(syncedLoc.hazard).toBe("Electrified floodwater");
    expect(syncedLoc.leverage).toBe("Bribe the sluice master");
    expect(syncedLoc.dilemma).toBe("Save the pilots or the archives");
    expect(synced.locations.some((l) => l.name === deletedTitle)).toBe(false);

    const syncedNpc = synced.npcs.find((n) => n.name === "Marshal Sorin")!;
    expect(syncedNpc).toBeTruthy();
    expect(syncedNpc.role).toBe("Disgraced harbour commander");
    expect(syncedNpc.goal).toBe("Reclaim the Admiralty seal");
    expect(syncedNpc.agenda).toBe("Reclaim the Admiralty seal");
    expect(syncedNpc.relation).toBe("Indebted to smugglers");
    expect(syncedNpc.tactic).toBe("Sounds false bells");
    expect(syncedNpc.secret).toBe("Burned the court martial writ");
    expect(syncedNpc.leverage).toBe("Letters from his estranged sister");
    expect(syncedNpc.dilemma).toBe("Protect his crew or his oath");
  });

  it("keeps unexpanded climax set-pieces expandable by climax target and final Act after all graph nodes are detailed", async () => {
    const generated = generateAdventureLocal(
      {
        genre: "Classic Fantasy",
        scale: "Short Arc (2-3 Sessions)",
        prepMode: "horizon",
      },
      seededRng(77),
    );
    let doc = generated.adventureScenario!;
    expect(doc.climaxSetPieces.every((c) => c.detailState === "horizon")).toBe(
      true,
    );

    // Expand every graph node individually without expanding the climax yet.
    const nodeIds = doc.graph.nodes
      .filter((n) => n.detailState === "horizon" && n.kind !== "outcome")
      .map((n) => n.id);
    for (const nodeId of nodeIds) {
      const step = await expandAdventureHorizonTarget(doc, {
        kind: "node",
        nodeId,
      });
      doc = step.document;
    }

    // Climax must still be horizon and expandable via its own climax target or final Act.
    const pendingClimaxes = doc.climaxSetPieces.filter(
      (c) => c.detailState === "horizon",
    );
    expect(pendingClimaxes.length).toBeGreaterThanOrEqual(1);
    const pendingClimax = pendingClimaxes[0]!;
    expect(pendingClimax.act).toBeGreaterThanOrEqual(2);
    const pendingClimaxAct = pendingClimax.act as 2 | 3 | 4;

    const actResult = await expandAdventureHorizonTarget(doc, {
      kind: "act",
      act: pendingClimaxAct,
    });
    expect(actResult.expandedNodeIds).toEqual(
      pendingClimaxes
        .filter((c) => c.act === pendingClimaxAct)
        .map((c) => c.id),
    );
    expect(
      actResult.document.climaxSetPieces.every(
        (c) => c.detailState === "detailed",
      ),
    ).toBe(true);
    expect(actResult.warnings).toEqual([]);

    // Now that nodes AND climaxes are detailed, re-running returns unchanged + warning.
    const redundant = await expandAdventureHorizonTarget(actResult.document, {
      kind: "climax",
      climaxId: pendingClimax.id,
    });
    expect(redundant.expandedNodeIds).toEqual([]);
    expect(redundant.warnings[0]).toMatch(/already detailed/i);

    // Also test direct { kind: "climax" } expansion path from initial doc.
    const initialClimax = generated.adventureScenario!.climaxSetPieces[0]!;
    const directClimax = await expandAdventureHorizonTarget(
      generated.adventureScenario!,
      { kind: "climax", climaxId: initialClimax.id },
      { partyChoices: "The party collapsed the harbour locks." },
    );
    expect(directClimax.expandedNodeIds).toEqual([initialClimax.id]);
    const expandedCard = directClimax.document.climaxSetPieces.find(
      (c) => c.id === initialClimax.id,
    )!;
    expect(expandedCard.detailState).toBe("detailed");
    expect(expandedCard.situation.length).toBeGreaterThan(0);
    expect(expandedCard.dynamicElements.length).toBeGreaterThan(0);
    expect(expandedCard.stakes.length).toBeGreaterThan(0);
  });

  it("rejects incomplete AI climax patches and unresolved foundAt/opens/from/to/hook refs via repair and fallback", async () => {
    const generated = generateAdventureLocal(
      {
        genre: "Classic Fantasy",
        scale: "Short Arc (2-3 Sessions)",
        prepMode: "horizon",
      },
      seededRng(88),
    );
    const doc = generated.adventureScenario!;
    const detailedLoc = doc.locations.find(
      (l) => l.detailState === "detailed",
    )!;
    const act3Climax = doc.climaxSetPieces.find(
      (c) => c.detailState === "horizon",
    )!;
    const horizonDisc = doc.discoveries.find(
      (d) => d.detailState === "horizon",
    )!;

    // 1. Direct climax expansion omitting dynamicElements triggers repair, then valid repair succeeds.
    const climaxComplete = vi
      .fn()
      .mockResolvedValueOnce(
        JSON.stringify({
          expandedClimaxes: [
            { id: act3Climax.id, situation: "Only situation provided" },
          ],
        }),
      )
      .mockResolvedValueOnce(
        JSON.stringify({
          expandedClimaxes: [
            {
              id: act3Climax.id,
              situation: "Bell tower floods as factions storm the spire.",
              dynamicElements: "Rising tide closes escapes every two rounds.",
              stakes: "Crown seal sinks or changes hands forever.",
            },
          ],
        }),
      );
    const repairedClimax = await expandAdventureHorizonTarget(
      doc,
      { kind: "climax", climaxId: act3Climax.id },
      { useAI: true, complete: climaxComplete },
    );
    expect(climaxComplete).toHaveBeenCalledTimes(2);
    expect(repairedClimax.aiFallback).toBe(false);
    expect(
      repairedClimax.document.climaxSetPieces.find(
        (c) => c.id === act3Climax.id,
      )?.dynamicElements,
    ).toContain("Rising tide");

    // 2. Unresolved foundAt & opens on newDiscoveries triggers repair, and valid repair links edges.
    const targetNode = doc.graph.nodes.find((n) => n.id === horizonDisc.id)!;
    const badClueComplete = vi
      .fn()
      .mockResolvedValueOnce(
        JSON.stringify({
          expandedDiscoveries: [
            {
              id: horizonDisc.id,
              text: "Torn customs ledger",
              foundAt: [detailedLoc.name],
            },
          ],
          newDiscoveries: [
            {
              title: "Ghost Backup",
              text: "Orphan backup clue",
              foundAt: ["Phantom Wharf Nowhere"],
              opens: "Phantom Gate Nowhere",
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        JSON.stringify({
          expandedDiscoveries: [
            {
              id: horizonDisc.id,
              text: "Torn customs ledger",
              foundAt: [detailedLoc.name],
            },
          ],
          newDiscoveries: [
            {
              title: "Tide-Stained Manifest",
              text: "Valid backup lead held at entry",
              foundAt: [detailedLoc.name],
              opens: doc.locations.at(-1)!.name,
            },
          ],
        }),
      );
    const repairedRefs = await expandAdventureHorizonTarget(
      doc,
      { kind: "node", nodeId: targetNode.id },
      { useAI: true, complete: badClueComplete },
    );
    expect(badClueComplete).toHaveBeenCalledTimes(2);
    expect(repairedRefs.aiFallback).toBe(false);
    expect(
      repairedRefs.document.discoveries.some((d) => d.title === "Ghost Backup"),
    ).toBe(false);
    expect(
      repairedRefs.document.discoveries.some(
        (d) => d.title === "Tide-Stained Manifest",
      ),
    ).toBe(true);

    // 3. Repeated invalid addEdges / updatedHorizonHooks falls back locally with warning and zero corrupt edges.
    const invalidEdgeAndHook = vi.fn().mockResolvedValue(
      JSON.stringify({
        expandedDiscoveries: [
          {
            id: horizonDisc.id,
            text: "Valid text",
            foundAt: ["Unknown Place"],
            opens: "Unknown Door",
          },
        ],
        addEdges: [
          { from: "ghost-src", to: detailedLoc.id, type: "leads_to" },
          { from: detailedLoc.id, to: "ghost-dst", type: "leads_to" },
          { from: detailedLoc.id, to: detailedLoc.id, type: "leads_to" },
        ],
        updatedHorizonHooks: [{ nodeId: "unknown-horizon-id", hook: "Bogus" }],
      }),
    );
    const fallbackResult = await expandAdventureHorizonTarget(
      doc,
      { kind: "node", nodeId: targetNode.id },
      { useAI: true, complete: invalidEdgeAndHook },
    );
    expect(invalidEdgeAndHook).toHaveBeenCalledTimes(2);
    expect(fallbackResult.aiFallback).toBe(true);
    expect(fallbackResult.warnings[0]).toMatch(/fell back to local tables/i);
    expect(
      fallbackResult.document.graph.edges.some(
        (e) =>
          e.from === "ghost-src" || e.to === "ghost-dst" || e.from === e.to,
      ),
    ).toBe(false);
  });
});
