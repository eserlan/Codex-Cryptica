import { describe, expect, it } from "vitest";
import { generateAdventureLocal } from "../../src/public-adventure";
import {
  ADVENTURE_NODE_PLAY_STATES,
  MAX_CANVAS_BRIEF_CHARS,
  MAX_OUTCOME_NOTE_CHARS,
  clampEscalationStep,
  cycleAdventurePlayState,
  expandAdventureHorizonLocal,
  generateAdventureGraphTopology,
  normalizeAdventurePlayState,
  normalizeOutcomeNote,
  preserveCanvasPlayStateOnNodes,
  resolveCanvasEscalationBeats,
  syncCanvasPlayStateIntoScenario,
  synthesizeCanvasPlayStateBrief,
  synthesizeScenarioDocumentFromCanvas,
  type AdventureNode,
} from "../../src/adventure";

function seededRng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

describe("adventure-play-state", () => {
  describe("normalizeAdventurePlayState & cycleAdventurePlayState", () => {
    it("accepts canonical states and falls back to undiscovered for invalid input", () => {
      for (const state of ADVENTURE_NODE_PLAY_STATES) {
        expect(normalizeAdventurePlayState(state)).toBe(state);
      }
      for (const invalid of [undefined, null, "", "unknown", 42, {}]) {
        expect(normalizeAdventurePlayState(invalid)).toBe("undiscovered");
      }
    });

    it("cycles undiscovered -> active -> resolved -> burned -> undiscovered", () => {
      expect(cycleAdventurePlayState(undefined)).toBe("active");
      expect(cycleAdventurePlayState("invalid")).toBe("active");
      expect(cycleAdventurePlayState("undiscovered")).toBe("active");
      expect(cycleAdventurePlayState("active")).toBe("resolved");
      expect(cycleAdventurePlayState("resolved")).toBe("burned");
      expect(cycleAdventurePlayState("burned")).toBe("undiscovered");
    });
  });

  describe("normalizeOutcomeNote & clampEscalationStep", () => {
    it("strips control characters, collapses newlines/whitespace, clamps to 180 chars, and returns undefined when empty", () => {
      expect(normalizeOutcomeNote(undefined)).toBeUndefined();
      expect(normalizeOutcomeNote(123)).toBeUndefined();
      expect(normalizeOutcomeNote("   \r\n\t\u0007  ")).toBeUndefined();
      expect(
        normalizeOutcomeNote("  Bribed\r\nthe\u0000harbour\nwatch\u007f  "),
      ).toBe("Bribed the harbour watch");

      const longNote = "x".repeat(MAX_OUTCOME_NOTE_CHARS + 50);
      const normalized = normalizeOutcomeNote(longNote);
      expect(normalized).toHaveLength(MAX_OUTCOME_NOTE_CHARS);
    });

    it("clamps escalation step across negatives, NaN, Infinity, overflow, and zero totalBeats", () => {
      expect(clampEscalationStep(-3, 4)).toBe(0);
      expect(clampEscalationStep(99, 4)).toBe(4);
      expect(clampEscalationStep(Number.NaN, 4)).toBe(0);
      expect(clampEscalationStep(Number.POSITIVE_INFINITY, 4)).toBe(0);
      expect(clampEscalationStep("2", 4)).toBe(0);
      expect(clampEscalationStep(2.9, 4)).toBe(2);
      expect(clampEscalationStep(2, 0)).toBe(0);
      expect(clampEscalationStep(2, -1)).toBe(0);
    });
  });

  describe("resolveCanvasEscalationBeats", () => {
    it("prefers adventureScenario.escalationBeats, falls back to legacy situation.data.escalationBeats, and returns [] when absent", () => {
      const fromScenario = resolveCanvasEscalationBeats({
        metadata: {
          adventureScenario: {
            escalationBeats: [
              {
                phase: "Dusk",
                act: 1,
                trigger: "Bell tolls",
                consequence: "Gates shut",
              },
              {
                phase: "Midnight",
                act: 2,
                trigger: "Tide rises",
                consequence: "Docks flood",
              },
            ],
          },
        },
        nodes: [
          {
            type: "situation",
            data: {
              title: "Sit",
              type: "situation",
              escalationBeats: ["Legacy Beat: Ignored"],
            },
          },
        ],
      });
      expect(fromScenario).toEqual([
        {
          index: 1,
          phase: "Dusk",
          summary: "Bell tolls -> Gates shut",
          act: 1,
        },
        {
          index: 2,
          phase: "Midnight",
          summary: "Tide rises -> Docks flood",
          act: 2,
        },
      ]);

      const fromLegacy = resolveCanvasEscalationBeats({
        metadata: { kind: "adventure" },
        nodes: [
          {
            type: "situation",
            data: {
              title: "Sit",
              type: "situation",
              escalationBeats: [
                "**Alarm**: Patrols double",
                "Purge: Archives sealed",
                "Final flood breaches lower wards",
              ],
            },
          },
        ],
      });
      expect(fromLegacy).toEqual([
        { index: 1, phase: "Alarm", summary: "Patrols double" },
        { index: 2, phase: "Purge", summary: "Archives sealed" },
        {
          index: 3,
          phase: "Beat 3",
          summary: "Final flood breaches lower wards",
        },
      ]);

      expect(resolveCanvasEscalationBeats(null)).toEqual([]);
      expect(resolveCanvasEscalationBeats({ metadata: {}, nodes: [] })).toEqual(
        [],
      );
    });

    it("ignores object beats with no non-empty trigger, consequence, or summary and clamps step to 0", () => {
      const scenarioCanvas = {
        metadata: {
          adventureScenario: {
            escalationBeats: [{}],
          },
        },
        nodes: [],
      };
      const beats = resolveCanvasEscalationBeats(scenarioCanvas);
      expect(beats).toEqual([]);
      expect(clampEscalationStep(1, beats.length)).toBe(0);
      expect(
        synthesizeCanvasPlayStateBrief({
          nodes: [],
          escalationStep: 1,
          escalationBeats: [{}],
        }),
      ).toBe("");
    });

    it("ignores heading-only legacy string beats with no event summary", () => {
      const legacyBeats = ["**Dusk**", "**Dawn**:   "];
      const beats = resolveCanvasEscalationBeats(legacyBeats);
      expect(beats).toEqual([]);
      expect(clampEscalationStep(1, beats.length)).toBe(0);
      expect(
        synthesizeCanvasPlayStateBrief({
          nodes: [],
          escalationStep: 1,
          escalationBeats: legacyBeats,
        }),
      ).toBe("");
    });
  });

  describe("synthesizeCanvasPlayStateBrief", () => {
    it("returns empty string when escalationStep is 0 and all nodes are untouched", () => {
      const brief = synthesizeCanvasPlayStateBrief({
        nodes: [
          {
            id: "n1",
            type: "location",
            data: { title: "Dock", type: "location", act: 1 },
          },
          {
            id: "n2",
            type: "clue",
            data: {
              title: "Manifest",
              type: "clue",
              act: 1,
              playState: "undiscovered",
              outcomeNote: "   ",
            },
          },
        ],
        escalationStep: 0,
        escalationBeats: [
          { phase: "Dusk", trigger: "Bell", consequence: "Curfew" },
        ],
      });
      expect(brief).toBe("");
    });

    it("formats Escalation Clock, Burned, Resolved, Active, and Noted lines deterministically and triggers backup clues in expandAdventureHorizonLocal", () => {
      const brief = synthesizeCanvasPlayStateBrief({
        escalationStep: 2,
        escalationBeats: [
          { phase: "Beat 1", trigger: "T1", consequence: "C1" },
          {
            phase: "Rising Tide",
            trigger: "Sluices jam",
            consequence: "Lower quay floods",
          },
        ],
        nodes: [
          {
            id: "n-note",
            type: "location",
            data: {
              title: "Bell Tower",
              type: "location",
              act: 2,
              outcomeNote: "Scouted roof from afar\n\u0007",
            },
          },
          {
            id: "n-active",
            type: "npc",
            data: {
              title: "Captain Meris",
              type: "npc",
              act: 1,
              playState: "active",
              outcomeNote: "Demands proof",
            },
          },
          {
            id: "n-burned",
            type: "clue",
            data: {
              title: "Harbour Ledger",
              type: "clue",
              act: 1,
              playState: "burned",
              outcomeNote: "Torched during dock brawl",
            },
          },
          {
            id: "n-resolved",
            type: "location",
            data: {
              title: "Salt Gate",
              type: "location",
              act: 1,
              playState: "resolved",
            },
          },
        ],
      });

      expect(brief.length).toBeLessThanOrEqual(MAX_CANVAS_BRIEF_CHARS);
      expect(brief).toBe(
        [
          "Escalation Clock: 2/2 — Rising Tide: Sluices jam -> Lower quay floods",
          "Burned: Harbour Ledger (clue, Act 1) — Torched during dock brawl",
          "Resolved: Salt Gate (location, Act 1)",
          "Active: Captain Meris (npc, Act 1) — Demands proof",
          "Noted: Bell Tower (location, Act 2) — Scouted roof from afar",
        ].join("\n"),
      );

      // Verify Burned: prefix triggers LOST_LEAD_PATTERN backup clue in expandAdventureHorizonLocal
      const out = generateAdventureLocal(
        {
          genre: "Classic Fantasy",
          scale: "Short Arc (2-3 Sessions)",
          prepMode: "horizon",
        },
        seededRng(17),
      );
      const expanded = expandAdventureHorizonLocal(
        out.adventureScenario!,
        { kind: "act", act: 2 },
        brief,
        seededRng(19),
      );
      expect(
        expanded.document.discoveries.some((d) => /backup/i.test(d.title)),
      ).toBe(true);
    });

    it("truncates cleanly at line boundary with (+N more canvas updates) within 1100 chars", () => {
      const manyNodes = Array.from({ length: 30 }, (_, i) => ({
        id: `n-${i}`,
        type: "clue" as const,
        data: {
          title: `Lead Archive Number ${i + 1} with Extended Location Descriptor`,
          type: "clue" as const,
          act: 1 as const,
          playState: "burned" as const,
          outcomeNote: `Destroyed during chaotic faction raid ${i + 1}`,
        },
      }));
      const brief = synthesizeCanvasPlayStateBrief({ nodes: manyNodes });
      expect(brief.length).toBeLessThanOrEqual(MAX_CANVAS_BRIEF_CHARS);
      expect(brief).toMatch(/\(\+\d+ more canvas updates\)$/);
      const lines = brief.split("\n");
      expect(lines[0]).toContain("Lead Archive Number 1");
    });

    it("handles large 10,000-node canvases in linear time within 1100 chars", () => {
      const largeNodes = Array.from({ length: 10_000 }, (_, i) => ({
        id: `bulk-${i}`,
        type: "clue" as const,
        data: {
          title: `Bulk Clue ${i + 1}`,
          type: "clue" as const,
          act: 1 as const,
          playState: "active" as const,
          outcomeNote: `Trace ${i + 1}`,
        },
      }));
      const start = performance.now();
      const brief = synthesizeCanvasPlayStateBrief({ nodes: largeNodes });
      const elapsedMs = performance.now() - start;

      expect(elapsedMs).toBeLessThan(500);
      expect(brief.length).toBeLessThanOrEqual(MAX_CANVAS_BRIEF_CHARS);
      const lines = brief.split("\n");
      const keptCount = lines.length - 1;
      expect(keptCount).toBeGreaterThan(0);
      expect(lines[keptCount]).toBe(
        `(+${10_000 - keptCount} more canvas updates)`,
      );
    });

    it("still stays under 1100 chars when the first line alone is huge", () => {
      const brief = synthesizeCanvasPlayStateBrief({
        nodes: [
          {
            id: "n-1",
            type: "clue",
            data: {
              title: "T".repeat(1200),
              type: "clue",
              playState: "active",
            },
          },
          {
            id: "n-2",
            type: "clue",
            data: {
              title: "Second Clue",
              type: "clue",
              playState: "resolved",
            },
          },
        ],
      });
      expect(brief.length).toBeLessThanOrEqual(MAX_CANVAS_BRIEF_CHARS);
      expect(brief).toContain("(+1 more canvas updates)");
    });
  });

  describe("scenario sync & topology re-layout preservation", () => {
    it("preserves playState, outcomeNote, and escalationStep across synthesizeScenarioDocumentFromCanvas -> expand -> generateAdventureGraphTopology -> preserveCanvasPlayStateOnNodes", () => {
      const out = generateAdventureLocal(
        {
          genre: "Classic Fantasy",
          scale: "Short Arc (2-3 Sessions)",
          prepMode: "horizon",
        },
        seededRng(33),
      );
      const initialCanvas = generateAdventureGraphTopology(out, {
        now: () => 500,
      });
      const act1Target = initialCanvas.nodes.find(
        (n) => n.type === "location" && n.data.act === 1,
      )!;
      const clueTarget = initialCanvas.nodes.find((n) => n.type === "clue")!;

      const editedNodes: AdventureNode[] = initialCanvas.nodes.map((n) => {
        if (n.id === act1Target.id) {
          return {
            ...n,
            data: {
              ...n.data,
              playState: "resolved",
              outcomeNote: "Secured the weir gate.",
            },
          };
        }
        if (n.id === clueTarget.id) {
          return {
            ...n,
            data: {
              ...n.data,
              playState: "burned",
              outcomeNote: "Burned in warehouse fire.",
            },
          };
        }
        return n;
      });
      const customNode: AdventureNode = {
        id: "node-custom-gm",
        type: "npc",
        position: { x: 10, y: 10 },
        data: {
          title: "Unlisted Ferryman",
          type: "npc",
          playState: "active",
          outcomeNote: "Owes party a crossing.",
        },
      };

      const metadata = { ...initialCanvas.metadata, escalationStep: 2 };
      const syncedViaHelper = syncCanvasPlayStateIntoScenario(
        out.adventureScenario!,
        editedNodes,
        metadata,
      );
      expect(syncedViaHelper.escalationStep).toBe(2);
      expect(out.adventureScenario!.escalationStep).toBeUndefined();

      const synthesized = synthesizeScenarioDocumentFromCanvas(
        editedNodes,
        initialCanvas.edges,
        metadata,
      );
      expect(synthesized.escalationStep).toBe(2);

      const expanded = expandAdventureHorizonLocal(
        synthesized,
        { kind: "act", act: 2 },
        synthesizeCanvasPlayStateBrief({
          nodes: editedNodes,
          escalationStep: 2,
          escalationBeats: synthesized.escalationBeats,
        }),
        seededRng(37),
      );
      expect(expanded.document.escalationStep).toBe(2);

      const regeneratedCanvas = generateAdventureGraphTopology(
        expanded.output,
        { now: () => 600 },
      );
      expect(regeneratedCanvas.metadata?.escalationStep).toBe(2);

      const regAct1 = regeneratedCanvas.nodes.find(
        (n) => n.id === act1Target.id,
      )!;
      const regClue = regeneratedCanvas.nodes.find(
        (n) => n.id === clueTarget.id,
      )!;
      expect(regAct1.data.playState).toBe("resolved");
      expect(regAct1.data.outcomeNote).toBe("Secured the weir gate.");
      expect(regClue.data.playState).toBe("burned");
      expect(regClue.data.outcomeNote).toBe("Burned in warehouse fire.");

      // Also preserves play-state on unmatched / custom nodes when merged via preserveCanvasPlayStateOnNodes
      const merged = preserveCanvasPlayStateOnNodes(
        [
          ...regeneratedCanvas.nodes,
          { ...customNode, data: { title: "Unlisted Ferryman", type: "npc" } },
        ],
        [...editedNodes, customNode],
      );
      const preservedCustom = merged.find((n) => n.id === "node-custom-gm")!;
      expect(preservedCustom.data.playState).toBe("active");
      expect(preservedCustom.data.outcomeNote).toBe("Owes party a crossing.");
    });

    it("clears playState and outcomeNote in synthesized scenario when reset to undiscovered/empty", () => {
      const out = generateAdventureLocal(
        {
          genre: "Classic Fantasy",
          scale: "Short Arc (2-3 Sessions)",
          prepMode: "horizon",
        },
        seededRng(41),
      );
      const canvas = generateAdventureGraphTopology(out, { now: () => 700 });
      const target = canvas.nodes[0];
      const markedNodes = canvas.nodes.map((n) =>
        n.id === target.id
          ? {
              ...n,
              data: {
                ...n.data,
                playState: "active" as const,
                outcomeNote: "Temp note",
              },
            }
          : n,
      );
      const step1Doc = synthesizeScenarioDocumentFromCanvas(
        markedNodes,
        canvas.edges,
        {
          ...canvas.metadata,
          escalationStep: 1,
        },
      );
      const resetNodes = markedNodes.map((n) =>
        n.id === target.id
          ? {
              ...n,
              data: {
                ...n.data,
                playState: "undiscovered" as const,
                outcomeNote: "",
              },
            }
          : n,
      );
      const step2Doc = synthesizeScenarioDocumentFromCanvas(
        resetNodes,
        canvas.edges,
        {
          ...canvas.metadata,
          adventureScenario: step1Doc,
          escalationStep: 0,
        },
      );
      const matched = step2Doc.graph.nodes.find(
        (gn) => `node-${gn.id}` === target.id || gn.id === target.id,
      )!;
      expect(matched.playState).toBe("undiscovered");
      expect(matched.outcomeNote).toBeUndefined();
      expect(step2Doc.escalationStep).toBe(0);
    });

    it("preserves existing scenario playState/outcomeNote when omitted from partial canvas nodes and clears only when keys are explicitly present", () => {
      const out = generateAdventureLocal(
        {
          genre: "Classic Fantasy",
          scale: "Short Arc (2-3 Sessions)",
          prepMode: "horizon",
        },
        seededRng(43),
      );
      const baseDoc = structuredClone(out.adventureScenario!);
      const firstNode = baseDoc.graph.nodes[0];
      const secondNode = baseDoc.graph.nodes[1];
      firstNode.playState = "resolved";
      firstNode.outcomeNote = "Existing GM note";
      secondNode.playState = "burned";
      secondNode.outcomeNote = "Existing burned note";

      const partialCanvasNodes: AdventureNode[] = [
        {
          id: `node-${firstNode.id}`,
          type: firstNode.kind,
          position: { x: 0, y: 0 },
          data: {
            title: firstNode.title,
            type: firstNode.kind,
          },
        },
        {
          id: `node-${secondNode.id}`,
          type: secondNode.kind,
          position: { x: 100, y: 0 },
          data: {
            title: secondNode.title,
            type: secondNode.kind,
            playState: undefined,
            outcomeNote: "",
          },
        },
      ];

      const synced = syncCanvasPlayStateIntoScenario(
        baseDoc,
        partialCanvasNodes,
      );
      expect(synced.graph.nodes[0].playState).toBe("resolved");
      expect(synced.graph.nodes[0].outcomeNote).toBe("Existing GM note");
      expect(synced.graph.nodes[1].playState).toBeUndefined();
      expect(synced.graph.nodes[1].outcomeNote).toBeUndefined();
    });

    it("preserves distinct playState and outcomeNote on duplicate-titled nodes without reusing the first match", () => {
      const prevNodes: AdventureNode[] = [
        {
          id: "node-guard-a",
          type: "location",
          position: { x: 0, y: 0 },
          data: {
            title: "Watchpost",
            type: "location",
            playState: "resolved",
            outcomeNote: "North gate cleared",
          },
        },
        {
          id: "node-guard-b",
          type: "location",
          position: { x: 100, y: 0 },
          data: {
            title: "Watchpost",
            type: "location",
            playState: "burned",
            outcomeNote: "South post torched",
          },
        },
      ];

      // Different IDs falling back to kind+title should consume prevNodes[0] then prevNodes[1]
      const renamedNext: AdventureNode[] = [
        {
          id: "node-new-1",
          type: "location",
          position: { x: 0, y: 0 },
          data: { title: "Watchpost", type: "location" },
        },
        {
          id: "node-new-2",
          type: "location",
          position: { x: 100, y: 0 },
          data: { title: "Watchpost", type: "location" },
        },
      ];
      const preservedFallback = preserveCanvasPlayStateOnNodes(
        renamedNext,
        prevNodes,
      );
      expect(preservedFallback[0].data.playState).toBe("resolved");
      expect(preservedFallback[0].data.outcomeNote).toBe("North gate cleared");
      expect(preservedFallback[1].data.playState).toBe("burned");
      expect(preservedFallback[1].data.outcomeNote).toBe("South post torched");

      // Exact ID match appearing after a title-fallback node must still get its own exact prior node
      const reorderedWithExactSecond: AdventureNode[] = [
        {
          id: "node-new-fallback",
          type: "location",
          position: { x: 0, y: 0 },
          data: { title: "Watchpost", type: "location" },
        },
        {
          id: "node-guard-a",
          type: "location",
          position: { x: 100, y: 0 },
          data: { title: "Watchpost", type: "location" },
        },
      ];
      const preservedOrdered = preserveCanvasPlayStateOnNodes(
        reorderedWithExactSecond,
        prevNodes,
      );
      expect(preservedOrdered[0].data.playState).toBe("burned");
      expect(preservedOrdered[0].data.outcomeNote).toBe("South post torched");
      expect(preservedOrdered[1].data.playState).toBe("resolved");
      expect(preservedOrdered[1].data.outcomeNote).toBe("North gate cleared");
    });

    it("prefers exact node IDs over node- prefix aliases and scenarioNodeId aliases", () => {
      const prevNodes: AdventureNode[] = [
        {
          id: "node-foo",
          type: "clue",
          position: { x: 0, y: 0 },
          data: {
            title: "Alpha Clue",
            type: "clue",
            playState: "burned",
            outcomeNote: "From node-foo",
          },
        },
        {
          id: "foo",
          type: "clue",
          position: { x: 100, y: 0 },
          data: {
            title: "Beta Clue",
            type: "clue",
            playState: "resolved",
            outcomeNote: "From exact foo",
          },
        },
      ];

      // Even when only `foo` is targeted and `node-foo` appears earlier, exact `foo` must win
      const preservedSingle = preserveCanvasPlayStateOnNodes(
        [
          {
            id: "foo",
            type: "clue",
            position: { x: 0, y: 0 },
            data: { title: "Different Title", type: "clue" },
          },
        ],
        prevNodes,
      );
      expect(preservedSingle[0].data.playState).toBe("resolved");
      expect(preservedSingle[0].data.outcomeNote).toBe("From exact foo");

      // When `scenarioNodeId` alias precedes an exact ID later in targets, exact ID still matches its own node
      const out = generateAdventureLocal(
        {
          genre: "Classic Fantasy",
          scale: "Short Arc (2-3 Sessions)",
          prepMode: "horizon",
        },
        seededRng(53),
      );
      const baseDoc = structuredClone(out.adventureScenario!);
      baseDoc.graph.nodes[0] = {
        ...baseDoc.graph.nodes[0],
        id: "alias-target",
      };
      baseDoc.graph.nodes[1] = {
        ...baseDoc.graph.nodes[1],
        id: "exact-target",
      };
      const canvasWithAliasFirst: AdventureNode[] = [
        {
          id: "exact-target",
          type: "clue",
          position: { x: 0, y: 0 },
          data: {
            title: "Exact First",
            type: "clue",
            scenarioNodeId: "alias-target",
            playState: "resolved",
            outcomeNote: "Owned by exact-target",
          } as AdventureNode["data"],
        },
        {
          id: "other-node",
          type: "clue",
          position: { x: 100, y: 0 },
          data: {
            title: "Alias Holder",
            type: "clue",
            scenarioNodeId: "alias-target",
            playState: "active",
            outcomeNote: "Owned by alias-target",
          } as AdventureNode["data"],
        },
      ];
      const synced = syncCanvasPlayStateIntoScenario(
        baseDoc,
        canvasWithAliasFirst,
      );
      expect(synced.graph.nodes[0].playState).toBe("active");
      expect(synced.graph.nodes[0].outcomeNote).toBe("Owned by alias-target");
      expect(synced.graph.nodes[1].playState).toBe("resolved");
      expect(synced.graph.nodes[1].outcomeNote).toBe("Owned by exact-target");
    });
  });
});
