/**
 * Cross-layer Phase 2 Horizon Builder contract test:
 * generateAdventureLocal(horizon) -> expandAdventureHorizonTarget(node & act) ->
 * buildGeneratorSavePayload & buildAdventureCanvasTransfer -> CanvasSchema & selectAdventureForPlay.
 */
import { describe, expect, it } from "vitest";
import { CanvasSchema } from "@codex/canvas-engine";
import { GuestExporter } from "@codex/vault-engine";
import { generateAdventureLocal } from "generator-engine/public-adventure";
import { selectAdventureForPlay } from "generator-engine/adventure-play-selection";
import {
  expandAdventureHorizonTarget,
  generateAdventureGraphTopology,
  type AdventureScenarioDocument,
} from "generator-engine/adventure";
import type { GeneratorOutput } from "#lib/services/seo/generator-helpers.js";
import { getGeneratorDocumentLayout } from "./generator-document-layout";
import { buildGeneratorSavePayload } from "./generator-save";
import { buildAdventureCanvasTransfer } from "./generator-canvas-transfer";

describe("Phase 2 Adventure Horizon cross-layer contract", () => {
  it("flows cleanly from Horizon generation through progressive expansion into Vault save, Canvas transfer, and Solo Play", async () => {
    const initial = generateAdventureLocal({
      genre: "Classic Fantasy",
      scale: "Short Arc (2-3 Sessions)",
      prepMode: "horizon",
    }) as GeneratorOutput;

    const doc = initial.adventureScenario as AdventureScenarioDocument;
    expect(doc).toBeTruthy();
    expect(doc.prepMode).toBe("horizon");
    expect(doc.npcs.length).toBeGreaterThanOrEqual(3);
    expect(doc.npcs.some((n) => Boolean(n.opposes))).toBe(true);
    expect(doc.lockedTruth.hiddenTruth).toBeTruthy();

    const firstHorizonNode = doc.graph.nodes.find(
      (n) => n.detailState === "horizon",
    )!;
    expect(firstHorizonNode).toBeTruthy();

    // Expand one node first
    const nodeExpanded = await expandAdventureHorizonTarget(
      doc,
      { kind: "node", nodeId: firstHorizonNode.id },
      { useAI: false, partyChoices: "Negotiated with the harbour wardens." },
    );
    expect(nodeExpanded.expandedNodeIds).toEqual([firstHorizonNode.id]);
    expect(nodeExpanded.document.lockedTruth).toEqual(doc.lockedTruth);

    // Expand the remaining Horizon nodes in an act via Prep Next Act
    const nextHorizonAct =
      nodeExpanded.document.graph.nodes.find((n) => n.detailState === "horizon")
        ?.act ?? 2;
    const actExpanded = await expandAdventureHorizonTarget(
      nodeExpanded.document,
      { kind: "act", act: nextHorizonAct },
      { useAI: false, partyChoices: "Lost the ledger in the flood." },
    );
    expect(actExpanded.expandedNodeIds.length).toBeGreaterThan(0);
    expect(actExpanded.document.lockedTruth).toEqual(doc.lockedTruth);

    const updatedOutput: GeneratorOutput = {
      ...initial,
      ...actExpanded.output,
      type: "note",
      status: "active",
      adventureScenario: actExpanded.document,
    };

    // Vault save payload preserves adventureScenario metadata and keeps GM lore private
    const savePayload = buildGeneratorSavePayload(
      updatedOutput,
      getGeneratorDocumentLayout(updatedOutput),
      undefined,
      "adventure-generator",
    );
    expect(savePayload.metadata?.adventureScenario).toEqual(
      actExpanded.document,
    );
    expect(savePayload.content).not.toContain(
      actExpanded.document.lockedTruth.hiddenTruth,
    );

    // Canvas transfer produces a valid CanvasSchema document with metadata + sourceEntity
    const transfer = buildAdventureCanvasTransfer(updatedOutput, (out) =>
      generateAdventureGraphTopology(out as never),
    );
    const parsedCanvas = CanvasSchema.parse(transfer.canvas);
    expect(parsedCanvas.metadata?.adventureScenario).toEqual(
      actExpanded.document,
    );
    expect(transfer.sourceEntity.metadata?.adventureScenario).toEqual(
      actExpanded.document,
    );

    // Solo Adventure Play never leaks Horizon GM truth into playerVisible.startingLocations
    const playDraft = selectAdventureForPlay({
      title: updatedOutput.title,
      summary: updatedOutput.summary,
      content: updatedOutput.content,
      lore: updatedOutput.lore ?? "",
    });
    expect(playDraft.playerVisible.startingLocations.join("\n")).not.toContain(
      actExpanded.document.lockedTruth.hiddenTruth,
    );
    expect(playDraft.playerVisible.startingLocations.join("\n")).not.toContain(
      "**Stakes:**",
    );

    // Guest Canvas export strips adventureScenario, playUpdates, sourceLore, and GM-only node fields
    const guestBundle = GuestExporter.export({
      entities: [],
      defaultVisibility: "visible",
      publishId: "pub-1",
      vaultTitle: "Test",
      publisherVersion: "1.0.0",
      canvases: [{ ...parsedCanvas, playerVisible: true } as any],
    });
    const exportedCanvas = guestBundle.canvases[0];
    expect(exportedCanvas.metadata?.adventureScenario).toBeUndefined();
    expect(exportedCanvas.metadata?.sourceLore).toBeUndefined();
    expect(exportedCanvas.metadata?.scenarioGraph).toBeUndefined();
    const serialized = JSON.stringify(exportedCanvas);
    expect(serialized).not.toContain(
      actExpanded.document.lockedTruth.hiddenTruth,
    );
    const remainingHorizonNodes = actExpanded.document.graph.nodes.filter(
      (n) => n.detailState === "horizon",
    );
    expect(remainingHorizonNodes.length).toBeGreaterThan(0);
    for (const hn of remainingHorizonNodes) {
      expect(
        exportedCanvas.nodes.some(
          (n: { id: string }) => n.id === `node-${hn.id}` || n.id === hn.id,
        ),
      ).toBe(false);
      if (hn.horizon?.hook) expect(serialized).not.toContain(hn.horizon.hook);
      if (hn.horizon?.stakes)
        expect(serialized).not.toContain(hn.horizon.stakes);
      if (hn.horizon?.gate) expect(serialized).not.toContain(hn.horizon.gate);
    }
    expect(
      exportedCanvas.nodes.every(
        (n: { data?: Record<string, unknown> }) =>
          n.data?.expandedFromPlayContext === undefined &&
          n.data?.hiddenTruth === undefined &&
          n.data?.secret === undefined &&
          n.data?.horizon === undefined &&
          n.data?.detailState === undefined,
      ),
    ).toBe(true);
    expect(serialized).not.toContain("playUpdate");
    expect(serialized).not.toContain("Stakes");
  });
});
