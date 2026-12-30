import { describe, it, expect } from "vitest";
import { GuestExporter, type ExporterOptions } from "./GuestExporter";
import type { Entity } from "schema";

describe("GuestExporter", () => {
  const publicEntity: Entity = {
    id: "entity-1",
    type: "note",
    title: "Public Note",
    status: "active",
    content:
      "This is a public node with a link to [Secret Node](entity-2) and [Public Node 2](entity-3) and [Google](https://google.com).",
    lore: "Top secret GM only note",
    artDirection: "GM visual description",
    adventureArtwork: { version: 2, privatePath: "images/artwork_secret.png" },
    adventureSource: {
      packageId: "pkg",
      packageVersion: "1.0.0",
      packageHash: "abc",
      actorIds: ["actor-1"],
      encounterIds: ["enc-1"],
      sourceTitle: "Source",
    },
    connections: [
      { target: "entity-2", type: "neutral" },
      { target: "entity-3", type: "friendly", label: "Ally" },
    ],
  };

  const secretEntity: Entity = {
    id: "entity-2",
    type: "note",
    title: "Secret Note",
    status: "active",
    labels: ["hidden"], // makes it hidden
    content: "Secrets secrets",
    connections: [],
  };

  const publicEntity2: Entity = {
    id: "entity-3",
    type: "note",
    title: "Public Note 2",
    status: "active",
    content: "Another public node.",
    connections: [],
  };

  const draftEntity: Entity = {
    id: "entity-4",
    type: "note",
    title: "Draft Note",
    status: "draft", // draft should be excluded
    content: "Draft in progress",
    connections: [],
  };

  const defaultOptions: ExporterOptions = {
    entities: [publicEntity, secretEntity, publicEntity2, draftEntity],
    defaultVisibility: "visible",
    activeTheme: { primaryColor: "#ff0000" },
    publishId: "snapshot-123",
    vaultTitle: "My Vault",
    publisherVersion: "1.0.0",
  };

  it("should compile a bundle excluding drafts and hidden entities", () => {
    const bundle = GuestExporter.export(defaultOptions);

    expect(bundle.publishId).toBe("snapshot-123");
    expect(bundle.vaultTitle).toBe("My Vault");
    expect(bundle.publisherVersion).toBe("1.0.0");
    expect(bundle.activeTheme).toEqual({ primaryColor: "#ff0000" });
    expect(bundle.publishedAt).toBeDefined();

    const ids = bundle.entities.map((e) => e.id);
    expect(ids).toContain("entity-1");
    expect(ids).toContain("entity-3");
    expect(ids).not.toContain("entity-2"); // Hidden
    expect(ids).not.toContain("entity-4"); // Draft
  });

  it("should physically delete GM secrets on included entities", () => {
    const secret = "The ledger is a forgery; she conceals the stolen signet.";
    const bundle = GuestExporter.export({
      ...defaultOptions,
      entities: [
        { ...publicEntity, lore: `GM-only secret: ${secret}` },
        secretEntity,
        publicEntity2,
      ],
    });

    const exportedE1 = bundle.entities.find((e) => e.id === "entity-1")!;
    expect(exportedE1.lore).toBeUndefined();
    expect(JSON.stringify(bundle)).not.toContain(secret);
    expect(exportedE1.artDirection).toBeUndefined();
    expect(exportedE1.adventureArtwork).toBeUndefined();
    expect(exportedE1.adventureSource).toBeUndefined();
    expect((exportedE1 as any)._path).toBeUndefined();
  });
  it("never exposes private artwork snapshot paths through ordinary media fields", () => {
    const entity = {
      ...publicEntity,
      image: "images/artwork_secret.png",
      thumbnail: "./images/artwork_thumb.webp",
    };
    const bundle = GuestExporter.export({
      ...defaultOptions,
      entities: [entity, { ...publicEntity2, image: "images/public.png" }],
      maps: [
        {
          id: "private-map",
          name: "Private image",
          playerVisible: true,
          assetPath: "images/artwork_secret.png",
          pins: [],
        } as never,
      ],
      assetManifest: [
        {
          assetId: "private",
          filename: "images/artwork_secret.png",
          mimeType: "image/png",
          hash: "h",
        },
        {
          assetId: "public",
          filename: "images/public.png",
          mimeType: "image/png",
          hash: "h",
        },
      ],
      metadata: {
        description: "Visible description",
        coverImage: "images/artwork_secret.png",
      },
    });
    expect(bundle.entities[0].image).toBeUndefined();
    expect(bundle.entities[0].thumbnail).toBeUndefined();
    expect(bundle.entities[1].image).toBe("images/public.png");
    expect(bundle.maps).toEqual([]);
    expect(bundle.assetManifest.map((item) => item.assetId)).toEqual([
      "public",
    ]);
    expect(bundle.metadata?.coverImage).toBeUndefined();
    expect(bundle.metadata?.description).toBe("Visible description");
    expect(entity.image).toBe("images/artwork_secret.png");
  });

  it("should redact links to private/excluded entities but preserve public and external links", () => {
    const bundle = GuestExporter.export(defaultOptions);

    const exportedE1 = bundle.entities.find((e) => e.id === "entity-1")!;
    expect(exportedE1.content).toContain("[Redacted]"); // entity-2 link is redacted
    expect(exportedE1.content).toContain("entity-3"); // entity-3 link is preserved
    expect(exportedE1.content).toContain("https://google.com"); // google link is preserved
    expect(exportedE1.content).not.toContain("entity-2");
  });

  it("should filter out relationships where either endpoint is excluded", () => {
    const bundle = GuestExporter.export(defaultOptions);

    expect(bundle.relationships).toHaveLength(1);
    expect(bundle.relationships[0].sourceId).toBe("entity-1");
    expect(bundle.relationships[0].targetId).toBe("entity-3");
    expect(bundle.relationships[0].label).toBe("Ally");
  });

  it("never exports hex crawl data to guests, but keeps the grid geometry (T008, FR-041)", () => {
    const bundle = GuestExporter.export({
      ...defaultOptions,
      maps: [
        {
          id: "map-hex",
          name: "Overland",
          playerVisible: true,
          pins: [],
          grid: { type: "hex-pointy", size: 48, offsetX: 0, offsetY: 0 },
          hexCrawl: {
            enabled: true,
            hexes: {
              "1,2": {
                terrain: { kind: "preset", id: "hills" },
                generated: { seed: "SECRET-SEEDX", rules: 1 },
                notes: "GM secret: the ruin hides a cult",
                aiNotes: "Hazard: sinkholes",
                explored: true,
                updatedAt: 1,
              },
            },
          },
        } as any,
        {
          id: "map-hidden",
          name: "Hidden",
          playerVisible: false,
          pins: [],
          hexCrawl: { enabled: true, hexes: {} },
        } as any,
      ],
    });

    expect(bundle.maps).toHaveLength(1);
    expect(bundle.maps[0].grid?.type).toBe("hex-pointy");
    expect("hexCrawl" in bundle.maps[0]).toBe(false);
    expect(JSON.stringify(bundle)).not.toContain("cult");
    expect(JSON.stringify(bundle)).not.toContain("sinkholes");
    expect(JSON.stringify(bundle)).not.toContain("SECRET-SEEDX");
  });

  it("should sanitize maps and canvases based on player visibility and entity inclusion", () => {
    const options: ExporterOptions = {
      ...defaultOptions,
      maps: [
        {
          id: "map-public",
          name: "Public Map",
          playerVisible: true,
          pins: [
            { id: "pin-1", entityId: "entity-1", label: "Public Pin" }, // keep
            { id: "pin-2", entityId: "entity-2", label: "Secret Pin" }, // remove (entity-2 is hidden)
            { id: "pin-3", label: "Label Only Pin" }, // keep (no entityId)
          ],
        } as any,
        {
          id: "map-private",
          name: "Private Map",
          playerVisible: false,
          pins: [],
        } as any,
      ],
      canvases: [
        {
          id: "canvas-public",
          name: "Public Canvas",
          playerVisible: true,
          nodes: [
            { id: "node-1", type: "entity", entityId: "entity-1" }, // keep
            { id: "node-2", type: "entity", entityId: "entity-2" }, // remove
            { id: "node-3", type: "text", content: "General text" }, // keep
          ],
          edges: [
            { id: "edge-1-3", source: "node-1", target: "node-3" }, // keep
            { id: "edge-1-2", source: "node-1", target: "node-2" }, // remove (node-2 removed)
          ],
        },
        {
          id: "canvas-private",
          name: "Private Canvas",
          playerVisible: false,
          nodes: [],
          edges: [],
        },
      ],
    };

    const bundle = GuestExporter.export(options);

    // Verify maps
    expect(bundle.maps).toHaveLength(1);
    expect(bundle.maps[0].id).toBe("map-public");
    expect(bundle.maps[0].pins).toHaveLength(2);
    expect(bundle.maps[0].pins.map((p) => p.id)).toContain("pin-1");
    expect(bundle.maps[0].pins.map((p) => p.id)).toContain("pin-3");
    expect(bundle.maps[0].pins.map((p) => p.id)).not.toContain("pin-2");

    // Verify canvases
    expect(bundle.canvases).toHaveLength(1);
    expect(bundle.canvases[0].id).toBe("canvas-public");
    expect(bundle.canvases[0].nodes).toHaveLength(2);
    expect(bundle.canvases[0].nodes.map((n) => n.id)).toContain("node-1");
    expect(bundle.canvases[0].nodes.map((n) => n.id)).toContain("node-3");
    expect(bundle.canvases[0].nodes.map((n) => n.id)).not.toContain("node-2");

    expect(bundle.canvases[0].edges).toHaveLength(1);
    expect(bundle.canvases[0].edges[0].id).toBe("edge-1-3");
  });

  it("redacts adventureScenario, sourceLore, scenarioGraph, and GM-only node fields from player-visible Adventure Canvases", () => {
    const GM_CANARY = "GM-SECRET-PARTY-CHOICE-CANARY";
    const originalCanvas = {
      id: "adv-canvas-public",
      name: "Public Adventure Board",
      playerVisible: true,
      nodes: [
        {
          id: "node-situation",
          type: "situation",
          data: {
            title: "Flooded Quay",
            type: "situation",
            summary: "Public quay description.",
            hiddenTruth: `${GM_CANARY} hidden truth`,
            midpointTurn: `${GM_CANARY} midpoint`,
            escalationBeats: [`${GM_CANARY} escalation`],
            climaxSetPiece: `${GM_CANARY} climax`,
            expandedFromPlayContext: `${GM_CANARY} node choice`,
            entityId: "entity-2",
          },
        },
        {
          id: "node-npc-0",
          type: "npc",
          data: {
            title: "Harbour Master",
            type: "npc",
            secret: `${GM_CANARY} npc secret`,
            expandedFromPlayContext: `${GM_CANARY} npc context`,
            act: 2,
            detailState: "horizon",
            scenarioNodeId: "npc-0",
            horizon: {
              hook: `${GM_CANARY} horizon hook`,
              stakes: `${GM_CANARY} horizon stakes`,
              gate: `${GM_CANARY} horizon gate`,
              factionOwner: `${GM_CANARY} horizon faction`,
            },
            entityId: "entity-1",
          },
        },
      ],
      edges: [{ id: "e1", source: "node-situation", target: "node-npc-0" }],
      metadata: {
        kind: "adventure",
        adventureScenario: {
          version: 1,
          lockedTruth: { hiddenTruth: `${GM_CANARY} scenario truth` },
          playUpdates: [{ id: "p1", summary: `${GM_CANARY} play update` }],
        },
        sourceLore: `### Hidden Truth & Midpoint Turn\n${GM_CANARY}`,
        scenarioGraph: {
          nodes: [
            {
              id: "loc-1",
              expandedFromPlayContext: `${GM_CANARY} graph choice`,
            },
          ],
          edges: [],
        },
        lastHorizonExpandedAt: 12345,
      },
    };

    const bundle = GuestExporter.export({
      ...defaultOptions,
      canvases: [originalCanvas as any],
    });

    expect(bundle.canvases).toHaveLength(1);
    const exported = bundle.canvases![0];
    expect(exported.metadata?.kind).toBe("adventure");
    expect(exported.metadata?.adventureScenario).toBeUndefined();
    expect(exported.metadata?.sourceLore).toBeUndefined();
    expect(exported.metadata?.scenarioGraph).toBeUndefined();
    expect(exported.metadata?.lastHorizonExpandedAt).toBeUndefined();
    expect(exported.metadata?.escalationStep).toBeUndefined();

    const sitData = exported.nodes[0].data;
    expect(sitData.title).toBe("Flooded Quay");
    expect(sitData.hiddenTruth).toBeUndefined();
    expect(sitData.midpointTurn).toBeUndefined();
    expect(sitData.escalationBeats).toBeUndefined();
    expect(sitData.climaxSetPiece).toBeUndefined();
    expect(sitData.expandedFromPlayContext).toBeUndefined();
    expect(sitData.entityId).toBeUndefined();

    const npcData = exported.nodes[1].data;
    expect(npcData.secret).toBeUndefined();
    expect(npcData.expandedFromPlayContext).toBeUndefined();
    expect(npcData.horizon).toBeUndefined();
    expect(npcData.detailState).toBeUndefined();
    expect(npcData.act).toBeUndefined();
    expect(npcData.scenarioNodeId).toBeUndefined();
    expect(npcData.entityId).toBe("entity-1");

    expect(JSON.stringify(bundle)).not.toContain(GM_CANARY);
    // Original canvas remains intact in-memory
    expect(originalCanvas.metadata.adventureScenario).toBeDefined();
    expect(originalCanvas.nodes[0].data.expandedFromPlayContext).toContain(
      GM_CANARY,
    );
  });

  it("omits unrevealed Horizon nodes, Horizon hooks/stakes/gates, GM-only NPC leverage/wants, and hidden sourceEntityId from guest Canvas JSON", () => {
    const HOOK_CANARY = "UNREVEALED-ACT2-HORIZON-HOOK-CANARY";
    const STAKES_CANARY = "UNREVEALED-ACT3-HORIZON-STAKES-CANARY";
    const GATE_CANARY = "UNREVEALED-ACT4-HORIZON-GATE-CANARY";
    const CLIMAX_CANARY = "UNREVEALED-CLIMAX-HORIZON-CANARY";
    const NPC_GM_CANARY = "DETAILED-NPC-LEVERAGE-SECRET-CANARY";

    const bundle = GuestExporter.export({
      ...defaultOptions,
      canvases: [
        {
          id: "adv-canvas-horizon-leak-check",
          name: "Player Shared Board",
          playerVisible: true,
          nodes: [
            {
              id: "node-situation",
              type: "situation",
              data: {
                title: "Harbour Siege",
                type: "situation",
                summary: "Public opening situation.",
                hiddenTruth: "GM-HIDDEN-TRUTH-CANARY",
              },
            },
            {
              id: "node-npc-detailed",
              type: "npc",
              data: {
                title: "Captain Meris",
                type: "npc",
                description: "Harbour quartermaster.",
                role: "Quartermaster",
                wants: `${NPC_GM_CANARY}-wants`,
                agenda: `${NPC_GM_CANARY}-agenda`,
                tactic: `${NPC_GM_CANARY}-tactic`,
                leverage: `${NPC_GM_CANARY}-leverage`,
                dilemma: `${NPC_GM_CANARY}-dilemma`,
                secret: `${NPC_GM_CANARY}-secret`,
                entityId: "entity-1",
              },
            },
            {
              id: "node-loc-act2",
              type: "location",
              data: {
                title: "[Horizon - Act 2] Drowned Lighthouse",
                type: "location",
                description: `Description containing ${HOOK_CANARY}`,
                role: "Act 2 Crux",
                act: 2,
                detailState: "horizon",
                scenarioNodeId: "loc-act2",
                horizon: {
                  hook: HOOK_CANARY,
                  stakes: STAKES_CANARY,
                  gate: GATE_CANARY,
                },
              },
            },
            // Simulated legacy pre-fix stray node spawned without detailState="horizon"
            {
              id: "node-clue-stray-hook",
              type: "clue",
              data: {
                title: "Hook",
                type: "clue",
                description: HOOK_CANARY,
              },
            },
            {
              id: "node-outcome-stray-climax",
              type: "outcome",
              data: {
                title: "Stakes",
                type: "outcome",
                description: CLIMAX_CANARY,
              },
            },
          ],
          edges: [
            {
              id: "e-sit-npc",
              source: "node-situation",
              target: "node-npc-detailed",
            },
            {
              id: "e-sit-horizon",
              source: "node-situation",
              target: "node-loc-act2",
            },
            {
              id: "e-sit-stray",
              source: "node-situation",
              target: "node-clue-stray-hook",
            },
          ],
          metadata: {
            kind: "adventure",
            sourceEntityId: "entity-2",
            adventureScenario: {
              version: 1,
              graph: {
                nodes: [
                  {
                    id: "loc-act2",
                    detailState: "horizon",
                    horizon: {
                      hook: HOOK_CANARY,
                      stakes: STAKES_CANARY,
                      gate: GATE_CANARY,
                    },
                  },
                ],
                edges: [],
              },
              climaxSetPieces: [
                {
                  id: "climax-0",
                  detailState: "horizon",
                  horizon: { hook: CLIMAX_CANARY, stakes: STAKES_CANARY },
                },
              ],
            },
          },
        } as any,
      ],
    });

    const exported = bundle.canvases[0];
    expect(exported.metadata?.sourceEntityId).toBeUndefined();
    expect(exported.nodes.map((n: any) => n.id)).toEqual([
      "node-situation",
      "node-npc-detailed",
    ]);
    expect(exported.edges.map((e: any) => e.id)).toEqual(["e-sit-npc"]);

    const exportedNpc = exported.nodes[1].data;
    expect(exportedNpc.title).toBe("Captain Meris");
    expect(exportedNpc.role).toBe("Quartermaster");
    expect(exportedNpc.wants).toBeUndefined();
    expect(exportedNpc.agenda).toBeUndefined();
    expect(exportedNpc.tactic).toBeUndefined();
    expect(exportedNpc.leverage).toBeUndefined();
    expect(exportedNpc.dilemma).toBeUndefined();
    expect(exportedNpc.secret).toBeUndefined();

    const json = JSON.stringify(bundle);
    const canvasJson = JSON.stringify(exported);
    expect(json).not.toContain(HOOK_CANARY);
    expect(json).not.toContain(STAKES_CANARY);
    expect(json).not.toContain(GATE_CANARY);
    expect(json).not.toContain(CLIMAX_CANARY);
    expect(json).not.toContain(NPC_GM_CANARY);
    expect(json).not.toContain("Drowned Lighthouse");
    expect(canvasJson).not.toContain("entity-2");
  });

  it("strips arbitrary private extension metadata on entities while keeping allowlisted coordinates and size", () => {
    const GM_CANARY = "GM-SECRET-ENTITY-METADATA-CANARY";
    const entityWithPrivateMeta: Entity = {
      id: "entity-meta-canary",
      type: "note",
      title: "Public Town Map Note",
      status: "active",
      visibility: "visible",
      content: "Public harbor overview.",
      connections: [],
      metadata: {
        coordinates: { x: 42, y: 84 },
        width: 280,
        adventureScenario: {
          lockedTruth: { hiddenTruth: `Scenario ${GM_CANARY}` },
        },
        privateExtensionSecret: `Extension ${GM_CANARY}`,
      } as Entity["metadata"],
    };

    const bundle = GuestExporter.export({
      ...defaultOptions,
      entities: [entityWithPrivateMeta],
    });

    expect(bundle.entities).toHaveLength(1);
    expect(bundle.entities[0].metadata).toEqual({
      coordinates: { x: 42, y: 84 },
      width: 280,
    });
    expect(JSON.stringify(bundle)).not.toContain(GM_CANARY);
    expect(JSON.stringify(bundle)).not.toContain("privateExtensionSecret");
  });

  describe("report entities", () => {
    const report: Entity = {
      id: "report-1",
      type: "note",
      title: "Party Report",
      status: "active",
      kind: "report",
      content: "## Overview",
      connections: [],
    };
    const normalNote: Entity = {
      id: "note-1",
      type: "note",
      title: "Party Notes",
      status: "active",
      content: "Regular note",
      connections: [{ target: "report-1", type: "neutral" }],
    };

    it("excludes reports and connections that target them", () => {
      const bundle = GuestExporter.export({
        ...defaultOptions,
        entities: [normalNote, report],
      });
      const ids = bundle.entities.map((e) => e.id);
      expect(ids).not.toContain("report-1");
      expect(bundle.relationships.some((r) => r.target === "report-1")).toBe(
        false,
      );
    });

    it("still exports an ordinary note", () => {
      const bundle = GuestExporter.export({
        ...defaultOptions,
        entities: [normalNote, report],
      });
      expect(bundle.entities.map((e) => e.id)).toContain("note-1");
    });

    it("drops canvas nodes that point at a report", () => {
      const bundle = GuestExporter.export({
        ...defaultOptions,
        entities: [normalNote, report],
        canvases: [
          {
            id: "c",
            name: "C",
            playerVisible: true,
            nodes: [
              { id: "n1", type: "entity", entityId: "report-1" },
              { id: "n2", type: "entity", entityId: "note-1" },
            ],
            edges: [],
          } as any,
        ],
      });
      const nodes = bundle.canvases?.[0]?.nodes.map((n: any) => n.id);
      expect(nodes).toEqual(["n2"]);
    });
  });
  describe("stat sheets (#3964)", () => {
    const CANARY = "CANARY-GM-ONLY";
    const shop: Entity = {
      id: "shop-1",
      type: "location",
      title: "Tallow's Goods",
      status: "active",
      content: "A shop.",
      connections: [],
      statSheet: {
        templateId: "builtin-shop-merchant",
        fields: [
          {
            id: "gm_notes",
            label: "GM notes",
            type: "longtext",
            value: CANARY,
          },
          {
            id: "stock",
            label: "Stock",
            type: "item-table",
            stockLedger: true,
            rows: [
              {
                rowId: "r1",
                entityId: "entity-2",
                stock: { quantity: 1, note: CANARY },
              },
            ],
          },
        ],
      },
    } as Entity;
    const character: Entity = {
      id: "char-1",
      type: "character",
      title: "Mira",
      status: "active",
      content: "",
      connections: [],
      statSheet: {
        templateId: null,
        fields: [{ id: "hp", label: "HP", type: "counter", value: 8 }],
      },
    } as Entity;
    const options = (
      extra: Partial<ExporterOptions> = {},
    ): ExporterOptions => ({
      ...defaultOptions,
      entities: [shop, character, secretEntity],
      ...extra,
    });
    const sheetOf = (
      bundle: ReturnType<typeof GuestExporter.export>,
      id: string,
    ) => bundle.entities.find((e) => e.id === id)?.statSheet;

    it("withholds a merchant ledger when no sanitiser is given, so it fails closed", () => {
      const bundle = GuestExporter.export(options());
      expect(sheetOf(bundle, "shop-1")).toEqual({
        templateId: null,
        fields: [],
      });
      expect(JSON.stringify(bundle)).not.toContain(CANARY);
    });

    it("leaves an ordinary sheet unchanged when no sanitiser is given", () => {
      const bundle = GuestExporter.export(options());
      expect(sheetOf(bundle, "char-1")).toEqual(character.statSheet);
    });

    it("hands each sheet to the sanitiser and uses what it returns", () => {
      const bundle = GuestExporter.export(
        options({
          sanitizeStatSheet: (sheet) => ({
            templateId: sheet.templateId,
            fields: sheet.fields.filter((f) => f.id !== "gm_notes"),
          }),
        }),
      );
      const fields = sheetOf(bundle, "shop-1")!.fields.map((f) => f.id);
      expect(fields).toEqual(["stock"]);
    });

    it("names a linked Item only when that Item is itself in the export", () => {
      const asked: Record<string, string | undefined> = {};
      GuestExporter.export(
        options({
          entities: [shop, character, secretEntity, publicEntity2],
          sanitizeStatSheet: (sheet, { resolveName }) => {
            asked["entity-2"] = resolveName("entity-2");
            asked["entity-3"] = resolveName("entity-3");
            return sheet;
          },
        }),
      );
      // entity-2 is hidden (fog of war), entity-3 is published.
      expect(asked["entity-2"]).toBeUndefined();
      expect(asked["entity-3"]).toBe("Public Note 2");
    });

    it("does not change the sheet on the GM's entity", () => {
      const before = JSON.stringify(shop);
      GuestExporter.export(options());
      expect(JSON.stringify(shop)).toBe(before);
    });
  });

  describe("biome entities", () => {
    const biome = {
      version: 1 as const,
      reference: null,
      own: {
        climate: {},
        terrain: "Black glass flats",
        vegetation: "",
        water: "",
        pressures: "",
        notes: "",
      },
      alterations: [],
      referenceLinks: [
        { url: "https://example.com/my-research", label: "Mine" },
      ],
    };
    const biomeEntity: Entity = {
      id: "biome-1",
      type: "note",
      title: "Ashen Flats",
      status: "active",
      kind: "biome",
      content:
        "# Ashen Flats\n\n## Reference links\n\n- [Mine](https://example.com/my-research)\n\n## Sources\n\n1. Public source",
      connections: [],
      biome,
    };

    it("exports a visible biome profile without its reference links", () => {
      const bundle = GuestExporter.export({
        ...defaultOptions,
        entities: [biomeEntity],
      });
      const exported = bundle.entities.find((e) => e.id === "biome-1");
      expect(exported?.biome?.own.terrain).toBe("Black glass flats");
      expect(exported?.biome?.referenceLinks).toEqual([]);
      expect(exported?.content).not.toContain(
        "https://example.com/my-research",
      );
      expect(exported?.content).not.toContain("## Reference links");
      expect(exported?.content).toContain("## Sources");
      expect(exported?.content).toContain("1. Public source");
    });

    it("redacts private URLs when a reference label injects a heading", () => {
      const privateUrl = "https://example.com/multiline-research";
      const entity: Entity = {
        ...biomeEntity,
        biome: {
          ...biome,
          referenceLinks: [{ url: privateUrl, label: "Mine\n## Sources" }],
        },
        content: `# Ashen Flats\n\n## Reference links\n\n- [Mine\n## Sources](${privateUrl})\n\n## Sources\n\n1. Public source`,
      };

      const bundle = GuestExporter.export({
        ...defaultOptions,
        entities: [entity],
      });

      expect(bundle.entities[0].content).not.toContain(privateUrl);
      expect(bundle.entities[0].biome?.referenceLinks).toEqual([]);
      expect(bundle.entities[0].content).toContain("1. Public source");
    });

    it("does not change the original entity", () => {
      GuestExporter.export({ ...defaultOptions, entities: [biomeEntity] });
      expect(biomeEntity.biome?.referenceLinks).toHaveLength(1);
    });

    it("leaves an entity without a biome field unchanged", () => {
      const note: Entity = {
        id: "n",
        type: "note",
        title: "N",
        status: "active",
        content: "x",
        connections: [],
      };
      const bundle = GuestExporter.export({
        ...defaultOptions,
        entities: [note],
      });
      expect(bundle.entities[0].biome).toBeUndefined();
    });

    it("excludes a hidden or draft biome profile", () => {
      const bundle = GuestExporter.export({
        ...defaultOptions,
        entities: [
          { ...biomeEntity, id: "hidden-biome", labels: ["hidden"] },
          { ...biomeEntity, id: "draft-biome", status: "draft" },
        ],
      });
      expect(bundle.entities.map((e) => e.id)).toEqual([]);
    });
  });

  it("strips conn.hidden === true connections from relationships and exported entities even when both endpoints are visible", () => {
    const visibleLocation: Entity = {
      id: "loc-harbour",
      type: "location",
      title: "Sunken Lighthouse",
      status: "active",
      labels: [],
      aliases: [],
      content: "A windswept beacon over dark shoals.",
      connections: [
        {
          target: "clue-cipher",
          type: "owns",
          strength: 1,
          label: "holds clue: Tide Cipher",
          hidden: true,
        },
        {
          target: "loc-vault",
          type: "related_to",
          strength: 1,
          label: "requires: Brass Key",
          hidden: true,
        },
        {
          target: "loc-vault",
          type: "related_to",
          strength: 1,
          label: "leads to",
          hidden: false,
        },
      ],
    };
    const visibleClue: Entity = {
      id: "clue-cipher",
      type: "item",
      title: "Tide Cipher",
      status: "active",
      labels: [],
      aliases: [],
      content: "A salt-stained brass astrolabe.",
      connections: [],
    };
    const visibleVault: Entity = {
      id: "loc-vault",
      type: "location",
      title: "Tidal Vault",
      status: "active",
      labels: [],
      aliases: [],
      content: "A stone cistern below the lighthouse.",
      connections: [],
    };

    const bundle = GuestExporter.export({
      ...defaultOptions,
      entities: [visibleLocation, visibleClue, visibleVault],
    });

    expect(bundle.relationships).toHaveLength(1);
    expect(bundle.relationships[0]).toMatchObject({
      sourceId: "loc-harbour",
      targetId: "loc-vault",
      label: "leads to",
    });

    const exportedLoc = bundle.entities.find((e) => e.id === "loc-harbour")!;
    expect(exportedLoc.connections).toEqual([
      {
        target: "loc-vault",
        type: "related_to",
        strength: 1,
        label: "leads to",
        hidden: false,
      },
    ]);
    expect(JSON.stringify(bundle)).not.toContain("holds clue: Tide Cipher");
    expect(JSON.stringify(bundle)).not.toContain("requires: Brass Key");
  });

  it("suppresses the visible inverse direction of a hidden family link between characters", () => {
    const tobin: Entity = {
      id: "tobin",
      type: "character",
      title: "Tobin Reed",
      status: "active",
      labels: [],
      aliases: [],
      content: "Ferry hand.",
      connections: [
        {
          target: "odile",
          type: "parent_of",
          strength: 1,
          label: "Mother",
          hidden: true,
        },
        {
          target: "odile",
          type: "knows",
          strength: 1,
          label: "Crewmate",
        },
      ],
    };
    const odile: Entity = {
      id: "odile",
      type: "character",
      title: "Odile Marsh",
      status: "active",
      labels: [],
      aliases: [],
      content: "Ferry owner.",
      connections: [
        {
          target: "tobin",
          type: "child_of",
          strength: 1,
          label: "Daughter",
        },
        {
          target: "tobin",
          type: "knows",
          strength: 1,
          label: "Employer",
        },
      ],
    };

    const bundle = GuestExporter.export({
      ...defaultOptions,
      entities: [tobin, odile],
    });
    const json = JSON.stringify(bundle);
    expect(json).not.toContain("Mother");
    expect(json).not.toContain("Daughter");
    expect(bundle.relationships.map((r) => r.label).sort()).toEqual([
      "Crewmate",
      "Employer",
    ]);
    expect(bundle.entities.find((e) => e.id === "odile")?.connections).toEqual([
      {
        target: "tobin",
        type: "knows",
        strength: 1,
        label: "Employer",
      },
    ]);
  });

  it("strips escalationStep, playState, outcomeNote, and all GM-only Adventure Canvas fields on playerVisible canvases without mutating source", () => {
    const PLAY_CANARY = "GM-OUTCOME-NOTE-SECRET-CANARY";
    const sourceCanvas = {
      id: "adv-canvas-play-state",
      name: "Live Adventure Board",
      playerVisible: true,
      metadata: {
        kind: "adventure",
        escalationStep: 2,
        adventureScenario: {
          version: 1,
          escalationStep: 2,
          lockedTruth: { hiddenTruth: `${PLAY_CANARY}-truth` },
        },
        scenarioGraph: { nodes: [], edges: [] },
        sourceLore: `GM Lore ${PLAY_CANARY}`,
      },
      nodes: [
        {
          id: "node-loc-1",
          type: "location",
          data: {
            title: "Flooded Quay",
            type: "location",
            summary: "A broken stone pier.",
            playState: "burned",
            outcomeNote: `${PLAY_CANARY}-burned-note`,
            secret: `${PLAY_CANARY}-secret`,
            hiddenTruth: `${PLAY_CANARY}-hiddenTruth`,
            midpointTurn: `${PLAY_CANARY}-midpoint`,
            leverage: `${PLAY_CANARY}-leverage`,
            dilemma: `${PLAY_CANARY}-dilemma`,
            agenda: `${PLAY_CANARY}-agenda`,
            tactic: `${PLAY_CANARY}-tactic`,
            escalationBeats: [`${PLAY_CANARY}-beat`],
            climaxSetPiece: `${PLAY_CANARY}-climax`,
            gatedBy: `${PLAY_CANARY}-gate`,
            expandedFromPlayContext: `${PLAY_CANARY}-context`,
          },
        },
        {
          id: "node-text-legacy",
          type: "text",
          playState: "resolved",
          outcomeNote: `${PLAY_CANARY}-top-level`,
          data: {
            text: "Public note",
            playState: "active",
            outcomeNote: `${PLAY_CANARY}-legacy-note`,
            secret: `${PLAY_CANARY}-legacy-secret`,
          },
        },
      ],
      edges: [{ id: "e-1", source: "node-loc-1", target: "node-text-legacy" }],
    };

    const bundle = GuestExporter.export({
      ...defaultOptions,
      canvases: [sourceCanvas as any],
    });

    expect(bundle.canvases).toHaveLength(1);
    const exported = bundle.canvases![0];
    expect(exported.metadata?.kind).toBe("adventure");
    expect(exported.metadata?.escalationStep).toBeUndefined();
    expect(exported.metadata?.adventureScenario).toBeUndefined();
    expect(exported.metadata?.scenarioGraph).toBeUndefined();
    expect(exported.metadata?.sourceLore).toBeUndefined();

    const locData = exported.nodes[0].data;
    expect(locData.title).toBe("Flooded Quay");
    expect(locData.summary).toBe("A broken stone pier.");
    for (const key of [
      "playState",
      "outcomeNote",
      "secret",
      "hiddenTruth",
      "midpointTurn",
      "leverage",
      "dilemma",
      "agenda",
      "tactic",
      "horizon",
      "escalationBeats",
      "climaxSetPiece",
      "gatedBy",
      "expandedFromPlayContext",
    ]) {
      expect(locData[key]).toBeUndefined();
    }

    const legacyTextNode = exported.nodes[1];
    expect(legacyTextNode.playState).toBeUndefined();
    expect(legacyTextNode.outcomeNote).toBeUndefined();
    expect(legacyTextNode.data.playState).toBeUndefined();
    expect(legacyTextNode.data.outcomeNote).toBeUndefined();
    expect(legacyTextNode.data.secret).toBeUndefined();
    expect(legacyTextNode.data.text).toBe("Public note");

    expect(JSON.stringify(bundle)).not.toContain(PLAY_CANARY);

    // Source canvas remains completely unmutated
    expect(sourceCanvas.metadata.escalationStep).toBe(2);
    expect(sourceCanvas.nodes[0].data.playState).toBe("burned");
    expect(sourceCanvas.nodes[0].data.outcomeNote).toBe(
      `${PLAY_CANARY}-burned-note`,
    );
    expect(sourceCanvas.nodes[1].playState).toBe("resolved");
  });

  it("strips villainMotive from both adventure situation nodes and legacy canvas nodes (#6420)", () => {
    const MOTIVE_CANARY = "VILLAIN-MOTIVE-SECRET-CANARY";
    const bundle = GuestExporter.export({
      ...defaultOptions,
      canvases: [
        {
          id: "adv-canvas-motive",
          name: "Board",
          playerVisible: true,
          nodes: [
            {
              id: "node-situation",
              type: "situation",
              data: {
                title: "Flooded Quay",
                type: "situation",
                summary: "**Cold Open:** Rain lashes the pier.",
                villainMotive: `${MOTIVE_CANARY}-situation`,
              },
            },
            {
              id: "node-legacy",
              type: "text",
              villainMotive: `${MOTIVE_CANARY}-top`,
              data: {
                text: "Safe public card",
                villainMotive: `${MOTIVE_CANARY}-legacy`,
              },
            },
          ],
          edges: [],
        } as any,
      ],
    });

    const exported = bundle.canvases![0];
    expect(exported.nodes[0].data.villainMotive).toBeUndefined();
    expect(exported.nodes[1].villainMotive).toBeUndefined();
    expect(exported.nodes[1].data.villainMotive).toBeUndefined();
    expect(JSON.stringify(bundle)).not.toContain(MOTIVE_CANARY);
  });

  it("strips hidden entity.images attachments and GM-only image provenance (#6598)", () => {
    const GM_NOTE = "SECRET-IMAGE-PROMPT-CANARY";
    const entityWithImages: Entity = {
      ...publicEntity,
      images: [
        {
          id: "img_vis",
          image: "images/visible.webp",
          thumbnail: "images/visible_thumb.webp",
          role: "exterior",
          visibility: "visible",
          provenance: {
            kind: "generated",
            creator: "Artist",
            seed: "seed-1",
            sourceSha256: "a".repeat(64),
            internalNotes: GM_NOTE,
          },
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "img_hid",
          image: "images/hidden_cellar.webp",
          role: "floorplan",
          visibility: "hidden",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    };
    const bundle = GuestExporter.export({
      ...defaultOptions,
      entities: [entityWithImages],
    });
    expect(bundle.entities[0].images).toHaveLength(1);
    expect(bundle.entities[0].images![0].id).toBe("img_vis");
    expect(bundle.entities[0].images![0].provenance).toEqual({
      kind: "generated",
      creator: "Artist",
    });
    expect(JSON.stringify(bundle)).not.toContain(GM_NOTE);
    expect(JSON.stringify(bundle)).not.toContain("hidden_cellar");
  });

  it("clears or rebinds legacy image/thumbnail when they alias a hidden attachment (#6598)", () => {
    const withFallback: Entity = {
      ...publicEntity,
      image: "images/hidden_cellar.webp",
      thumbnail: "images/hidden_cellar_thumb.webp",
      images: [
        {
          id: "img_hid",
          image: "images/hidden_cellar.webp",
          thumbnail: "images/hidden_cellar_thumb.webp",
          role: "floorplan",
          visibility: "hidden",
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "img_vis",
          image: "images/visible.webp",
          thumbnail: "images/visible_thumb.webp",
          role: "exterior",
          visibility: "visible",
          createdAt: 2,
          updatedAt: 2,
        },
      ],
    };
    const reboundBundle = GuestExporter.export({
      ...defaultOptions,
      entities: [withFallback],
    });
    expect(reboundBundle.entities[0].image).toBe("images/visible.webp");
    expect(reboundBundle.entities[0].thumbnail).toBe(
      "images/visible_thumb.webp",
    );
    expect(JSON.stringify(reboundBundle)).not.toContain("hidden_cellar");

    const withoutFallback: Entity = {
      ...withFallback,
      images: [withFallback.images![0]],
    };
    const clearedBundle = GuestExporter.export({
      ...defaultOptions,
      entities: [withoutFallback],
    });
    expect(clearedBundle.entities[0].image).toBeUndefined();
    expect(clearedBundle.entities[0].thumbnail).toBeUndefined();
    expect(clearedBundle.entities[0].images).toBeUndefined();
    expect(JSON.stringify(clearedBundle)).not.toContain("hidden_cellar");
  });
});
