import { describe, expect, it, vi } from "vitest";
import { generateAdventureLocal } from "../public-adventure";
import { analyzeScenarioGraph } from "./adventure-scenario-analyzer";
import { resolveAdventureScaleProfile } from "./adventure-scale";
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
});
