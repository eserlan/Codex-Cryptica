import { describe, it, expect } from "vitest";
import {
  GraphTransformer,
  getGraphStyle,
  type GraphEdge,
  type GraphNode,
} from "./transformer";
import type { Entity } from "schema";

describe("GraphTransformer", () => {
  it("keeps each node before its edges and sizes nodes from the same edge budget", () => {
    const entities = [
      {
        id: "a",
        title: "A",
        type: "npc",
        connections: [
          { target: "b", type: "hidden", hidden: true },
          { target: "missing", type: "invalid" },
          { target: "b", type: "knows" },
        ],
      },
      {
        id: "b",
        title: "B",
        type: "npc",
        connections: [{ target: "a", type: "late" }],
      },
    ] as unknown as Entity[];

    const elements = GraphTransformer.entitiesToElements(
      entities,
      undefined,
      1,
    );
    expect(elements.map(({ data }) => data.id)).toEqual([
      "a",
      "a-b-knows",
      "b",
    ]);
    expect(
      elements
        .filter((element) => element.group === "nodes")
        .map(({ data }) => data.weight),
    ).toEqual([1, 1]);

    const withoutEdges = GraphTransformer.entitiesToElements(
      entities,
      undefined,
      0,
    );
    expect(withoutEdges.map(({ data }) => data.id)).toEqual(["a", "b"]);
    expect(
      withoutEdges.every(
        (element) => element.group === "nodes" && element.data.weight === 0,
      ),
    ).toBe(true);
  });

  it("caps rendered edges while retaining all provided nodes", () => {
    const entities = Array.from({ length: 4 }, (_, source) => ({
      id: `node-${source}`,
      type: "npc",
      title: `Node ${source}`,
      tags: [],
      labels: [],
      content: "",
      connections: Array.from({ length: 4 }, (_, target) => ({
        target: `node-${target}`,
        type: "knows",
      })),
    })) as unknown as Entity[];

    const elements = GraphTransformer.entitiesToElements(
      entities,
      undefined,
      3,
    );

    expect(
      elements.filter((element) => element.group === "nodes"),
    ).toHaveLength(4);
    expect(
      elements.filter((element) => element.group === "edges"),
    ).toHaveLength(3);
  });

  it("should transform entities to nodes and edges", () => {
    const entities = [
      {
        id: "n1",
        type: "npc",
        title: "Node 1",
        tags: [],
        labels: [],
        connections: [{ target: "n2", type: "knows", strength: 0.5 }],
        content: "",
      },
      {
        id: "n2",
        type: "location",
        title: "Node 2",
        tags: [],
        labels: [],
        connections: [],
        content: "",
      },
    ] as unknown as Entity[];

    const elements = GraphTransformer.entitiesToElements(entities);

    expect(elements).toHaveLength(3); // 2 nodes + 1 edge

    const node1 = elements.find(
      (e): e is GraphNode => e.group === "nodes" && e.data.id === "n1",
    );
    expect(node1).toBeDefined();
    expect(node1?.data.label).toBe("Node 1");

    const edge = elements.find(
      (e): e is GraphEdge => e.group === "edges" && e.data.source === "n1",
    );
    expect(edge).toBeDefined();
    expect(edge?.data.target).toBe("n2");
    expect(edge?.data.strength).toBe(0.5);
  });

  it("should handle entities with missing connections", () => {
    const entities: any[] = [
      {
        id: "n1",
        type: "npc",
        title: "Node 1",
        content: "",
      },
    ];

    const elements = GraphTransformer.entitiesToElements(entities);
    expect(elements).toHaveLength(1);
    expect(elements[0].group).toBe("nodes");
  });

  it("should handle entities with missing metadata", () => {
    const entities: any[] = [
      {
        id: "n1",
        type: "npc",
        title: "Node 1",
        connections: [],
        content: "",
      },
    ];

    const elements = GraphTransformer.entitiesToElements(entities);
    expect(elements).toHaveLength(1);
    expect((elements[0] as any).position).toBeDefined();
    expect((elements[0] as any).position).toHaveProperty("x");
    expect((elements[0] as any).position).toHaveProperty("y");
  });

  it("should transform image field", () => {
    const entities = [
      {
        id: "n1",
        type: "npc",
        title: "Node 1",
        tags: [],
        labels: [],
        connections: [],
        content: "",
        image: "http://example.com/img.png",
      },
    ] as unknown as Entity[];

    const elements = GraphTransformer.entitiesToElements(entities);
    const node = elements.find(
      (e): e is GraphNode => e.group === "nodes" && e.data.id === "n1",
    );
    expect(node?.data.image).toBe("http://example.com/img.png");
  });

  it("leaves stock placeholder art off the node so it gets a silhouette", () => {
    const icon = "https://www.scabard.com/images/cross_categories/event.png";
    const entities = [
      {
        id: "n1",
        type: "event",
        title: "Placeholder",
        tags: [],
        labels: [],
        connections: [],
        content: "",
        image: icon,
        thumbnail: icon,
      },
      {
        id: "n2",
        type: "event",
        title: "Real",
        tags: [],
        labels: [],
        connections: [],
        content: "",
        image: "https://www.scabard.com/images/rf_images/event/1.jpg",
        thumbnail: icon,
      },
    ] as unknown as Entity[];

    const nodes = GraphTransformer.entitiesToElements(entities).filter(
      (e): e is GraphNode => e.group === "nodes",
    );
    const [placeholder, real] = nodes;
    expect(placeholder.data.image).toBeUndefined();
    expect(placeholder.data.thumbnail).toBeUndefined();
    expect(real.data.image).toBe(
      "https://www.scabard.com/images/rf_images/event/1.jpg",
    );
    expect(real.data.thumbnail).toBeUndefined();
  });

  it("should transform imageFocus field", () => {
    const entities = [
      {
        id: "n1",
        type: "npc",
        title: "Node 1",
        tags: [],
        labels: [],
        connections: [],
        content: "",
        image: "http://example.com/img.png",
        imageFocus: "top",
      },
    ] as unknown as Entity[];

    const elements = GraphTransformer.entitiesToElements(entities);
    const node = elements.find(
      (e): e is GraphNode => e.group === "nodes" && e.data.id === "n1",
    );
    expect(node?.data.imageFocus).toBe("top");
  });

  it("should use custom label on edges when provided", () => {
    const entities = [
      {
        id: "n1",
        type: "npc",
        title: "Node 1",
        tags: [],
        labels: [],
        connections: [
          { target: "n2", type: "knows", strength: 1, label: "Best Friends" },
        ],
        content: "",
      },
      {
        id: "n2",
        type: "npc",
        title: "Node 2",
        tags: [],
        labels: [],
        connections: [],
        content: "",
      },
    ] as unknown as Entity[];

    const elements = GraphTransformer.entitiesToElements(entities);
    const edge = elements.find((e): e is GraphEdge => e.group === "edges");

    expect(edge).toBeDefined();
    expect(edge?.data.label).toBe("Best Friends"); // Custom label
    expect(edge?.data.connectionType).toBe("knows"); // Original type preserved
  });

  it("should fallback to connection type when no custom label", () => {
    const entities = [
      {
        id: "n1",
        type: "npc",
        title: "Node 1",
        tags: [],
        labels: [],
        connections: [{ target: "n2", type: "related_to", strength: 1 }],
        content: "",
      },
      {
        id: "n2",
        type: "npc",
        title: "Node 2",
        tags: [],
        labels: [],
        connections: [],
        content: "",
      },
    ] as unknown as Entity[];

    const elements = GraphTransformer.entitiesToElements(entities);
    const edge = elements.find((e): e is GraphEdge => e.group === "edges");

    expect(edge?.data.label).toBe("related_to"); // Falls back to type
    expect(edge?.data.connectionType).toBe("related_to");
  });

  it("should include labels in node data", () => {
    const entities: any[] = [
      {
        id: "n1",
        type: "npc",
        title: "Node 1",
        tags: [],
        labels: ["faction-a", "important"],
        connections: [],
        content: "",
      },
      {
        id: "n2",
        type: "npc",
        title: "Node 2",
        labels: [],
        connections: [],
        content: "",
      },
    ];

    const elements = GraphTransformer.entitiesToElements(entities);

    const node1 = elements.find(
      (e): e is GraphNode => e.group === "nodes" && e.data.id === "n1",
    );
    const node2 = elements.find(
      (e): e is GraphNode => e.group === "nodes" && e.data.id === "n2",
    );

    expect(node1?.data.labels).toEqual(["faction-a", "important"]);
    expect(node2?.data.labels).toEqual([]);
  });

  it("should derive important node data from labels case-insensitively", () => {
    const entities = [
      {
        id: "n1",
        type: "npc",
        title: "Node 1",
        labels: ["faction-a", "Important"],
        connections: [],
        content: "",
      },
      {
        id: "n2",
        type: "npc",
        title: "Node 2",
        labels: ["ordinary"],
        connections: [],
        content: "",
      },
    ] as unknown as Entity[];

    const elements = GraphTransformer.entitiesToElements(entities);
    const importantNode = elements.find(
      (e): e is GraphNode => e.group === "nodes" && e.data.id === "n1",
    );
    const ordinaryNode = elements.find(
      (e): e is GraphNode => e.group === "nodes" && e.data.id === "n2",
    );

    expect(importantNode?.data.isImportant).toBe(true);
    expect(ordinaryNode?.data.isImportant).toBeUndefined();
  });

  it("should append asterisk to the node label if entity has past label case-insensitively", () => {
    const entities = [
      {
        id: "n1",
        type: "npc",
        title: "Dead Hero",
        labels: ["PAST"],
        connections: [],
        content: "",
      },
      {
        id: "n2",
        type: "npc",
        title: "Living Legend",
        labels: ["active"],
        connections: [],
        content: "",
      },
    ] as unknown as Entity[];

    const elements = GraphTransformer.entitiesToElements(entities);
    const deadNode = elements.find(
      (e): e is GraphNode => e.group === "nodes" && e.data.id === "n1",
    );
    const livingNode = elements.find(
      (e): e is GraphNode => e.group === "nodes" && e.data.id === "n2",
    );

    expect(deadNode?.data.label).toBe("Dead Hero");
    expect(deadNode?.data.isPast).toBe(true);
    expect(livingNode?.data.label).toBe("Living Legend");
    expect(livingNode?.data.isPast).toBeUndefined();
  });

  it("should mark nodes as revealed if labels (or legacy tags) contain 'revealed' or 'visible'", () => {
    const entities: any[] = [
      {
        id: "n1",
        type: "npc",
        title: "Node 1",
        labels: ["REVEALED"],
        connections: [],
        content: "",
      },
      {
        id: "n2",
        type: "npc",
        title: "Node 2",
        labels: ["visible"],
        connections: [],
        content: "",
      },
      {
        id: "n3",
        type: "npc",
        title: "Node 3",
        labels: ["hidden"],
        connections: [],
        content: "",
      },
      {
        id: "n4",
        type: "npc",
        title: "Node 4",
        tags: ["revealed"],
        connections: [],
        content: "",
      },
    ];

    const elements = GraphTransformer.entitiesToElements(entities);

    const node1 = elements.find(
      (e): e is GraphNode => e.group === "nodes" && e.data.id === "n1",
    );
    const node2 = elements.find(
      (e): e is GraphNode => e.group === "nodes" && e.data.id === "n2",
    );
    const node3 = elements.find(
      (e): e is GraphNode => e.group === "nodes" && e.data.id === "n3",
    );

    const node4 = elements.find(
      (e): e is GraphNode => e.group === "nodes" && e.data.id === "n4",
    );

    expect(node1).toBeDefined();
    expect(node2).toBeDefined();
    expect(node3).toBeDefined();
    expect(node4).toBeDefined();

    expect((node1?.data as any).isRevealed).toBe(true);
    expect((node2?.data as any).isRevealed).toBe(true);
    expect((node3?.data as any).isRevealed).toBeUndefined();
    expect((node4?.data as any).isRevealed).toBe(true);
  });

  it("should format dates correctly", () => {
    const entities = [
      {
        id: "n1",
        type: "event",
        title: "Year Only",
        date: { year: 2026 },
        content: "",
      },
      {
        id: "n2",
        type: "event",
        title: "Year Month",
        date: { year: 2026, month: 2 },
        content: "",
      },
      {
        id: "n3",
        type: "event",
        title: "Full Date",
        date: { year: 2026, month: 2, day: 12 },
        content: "",
      },
      {
        id: "n4",
        type: "event",
        title: "With Label",
        date: { year: 1000, label: "Ancient Era" },
        content: "",
      },
      {
        id: "n5",
        type: "event",
        title: "Invalid Date",
        date: {} as any, // Missing year
        content: "",
      },
      {
        id: "n6",
        type: "event",
        title: "Single Digit Day",
        date: { year: 2026, month: 12, day: 5 },
        content: "",
      },
      {
        id: "n7",
        type: "event",
        title: "Double Digit Month",
        date: { year: 2026, month: 12 },
        content: "",
      },
    ] as unknown as Entity[];

    const elements = GraphTransformer.entitiesToElements(entities);

    const getNode = (id: string) =>
      elements.find(
        (e): e is GraphNode => e.group === "nodes" && e.data.id === id,
      );

    expect(getNode("n1")?.data.dateLabel).toBe("2026");
    expect(getNode("n2")?.data.dateLabel).toBe("2026-02");
    expect(getNode("n3")?.data.dateLabel).toBe("2026-02-12");
    expect(getNode("n4")?.data.dateLabel).toBe("Ancient Era");
    expect(getNode("n5")?.data.dateLabel).toBe("");
    expect(getNode("n6")?.data.dateLabel).toBe("2026-12-05");
    expect(getNode("n7")?.data.dateLabel).toBe("2026-12");
  });

  it("should respect provided validIds set", () => {
    const entities = [
      {
        id: "n1",
        type: "npc",
        title: "Node 1",
        tags: [],
        labels: [],
        connections: [{ target: "n2", type: "knows", strength: 1 }],
        content: "",
      },
    ] as unknown as Entity[];

    // Case 1: n2 is NOT in validIds
    const validIds1 = new Set(["n1"]);
    const elements1 = GraphTransformer.entitiesToElements(entities, validIds1);
    const edge1 = elements1.find((e) => e.group === "edges");
    expect(edge1).toBeUndefined(); // Edge should be filtered out because target n2 is not in validIds

    // Case 2: n2 IS in validIds (simulating it existing elsewhere)
    const validIds2 = new Set(["n1", "n2"]);
    const elements2 = GraphTransformer.entitiesToElements(entities, validIds2);
    const edge2 = elements2.find((e) => e.group === "edges");
    expect(edge2).toBeDefined(); // Edge should exist
  });

  it("should filter out entities with missing ID", () => {
    const entities: any[] = [
      { id: "valid-1", type: "npc", title: "Valid" },
      { type: "npc", title: "Broken Node" },
    ];

    const elements = GraphTransformer.entitiesToElements(entities);
    expect(elements).toHaveLength(1);
    expect(elements[0].data.id).toBe("valid-1");
  });

  it("should include background-image-crossorigin in getGraphStyle", () => {
    const mockTemplate = {
      tokens: {
        primary: "#000",
        background: "#fff",
        text: "#333",
        surface: "#eee",
        fontHeader: "Arial",
        fontBody: "Arial",
      },
      graph: {
        nodeShape: "ellipse",
        nodeBorderWidth: 1,
        edgeWidth: 1,
        edgeColor: "#ccc",
        edgeStyle: "solid",
      },
    } as any;
    const style = getGraphStyle(mockTemplate, [], true);
    const resolvedImageStyle = style.find((s: any) =>
      s.selector.includes("resolvedImage"),
    );
    expect(resolvedImageStyle.style["background-image-crossorigin"]).toBe(
      "null",
    );
  });

  it("crops a resolved portrait to the node's own imageFocus", () => {
    const mockTemplate = {
      tokens: {
        primary: "#000",
        background: "#fff",
        text: "#333",
        surface: "#eee",
        fontHeader: "Arial",
        fontBody: "Arial",
      },
      graph: {
        nodeShape: "ellipse",
        nodeBorderWidth: 1,
        edgeWidth: 1,
        edgeColor: "#ccc",
        edgeStyle: "solid",
      },
    } as any;
    const style = getGraphStyle(mockTemplate, [], true);
    const resolvedImageStyle = style.find((s: any) =>
      s.selector.includes("resolvedImage"),
    );
    const focused = { data: (key: string) => ({ imageFocus: "right" })[key] };
    const unset = { data: (key: string) => ({ imageFocus: undefined })[key] };

    expect(resolvedImageStyle.style["background-position-x"](focused)).toBe(
      "100%",
    );
    expect(resolvedImageStyle.style["background-position-y"](focused)).toBe(
      "50%",
    );
    expect(resolvedImageStyle.style["background-position-x"](unset)).toBe(
      "50%",
    );
  });

  it("should keep image node borders at normal entity thickness", () => {
    const mockTemplate = {
      tokens: {
        primary: "#000",
        background: "#fff",
        text: "#333",
        surface: "#eee",
        fontHeader: "Arial",
        fontBody: "Arial",
      },
      graph: {
        nodeShape: "ellipse",
        nodeBorderWidth: 1,
        edgeWidth: 1,
        edgeColor: "#ccc",
        edgeStyle: "solid",
      },
    } as any;

    const style = getGraphStyle(mockTemplate, [], true);

    // Base node should be +2
    const baseStyle = style.find((s) => s.selector === "node");
    expect(baseStyle.style["border-width"]).toBe(3);

    const imageStyle = style.find(
      (s) =>
        s.selector ===
        "node[resolvedImage][resolvedImage != 'none'], node[image][resolvedImage][resolvedImage != 'none'], node[thumbnail][resolvedImage][resolvedImage != 'none']",
    );
    expect(imageStyle).toBeDefined();
    expect(imageStyle.style["border-width"]).toBeUndefined();
    expect(
      style.some(
        (s) =>
          s.selector ===
          "node[image], node[thumbnail], node[resolvedImage][resolvedImage != 'none']",
      ),
    ).toBe(false);

    // Revealed should be +10
    const revealedStyle = style.find((s) => s.selector === "node[isRevealed]");
    expect(revealedStyle.style["border-width"]).toBe(11);
  });

  it("should include a non-text visual style for important nodes", () => {
    const mockTemplate = {
      tokens: {
        primary: "#000",
        accent: "#f59e0b",
        background: "#fff",
        text: "#333",
        surface: "#eee",
        fontHeader: "Arial",
        fontBody: "Arial",
      },
      graph: {
        nodeShape: "ellipse",
        nodeBorderWidth: 1,
        edgeWidth: 1,
        edgeColor: "#ccc",
        edgeStyle: "solid",
      },
    } as any;

    const style = getGraphStyle(mockTemplate, [], false);
    const importantStyle = style.find(
      (s) => s.selector === "node[isImportant]",
    );

    expect(importantStyle).toBeDefined();
    expect(importantStyle.style.label).toBeUndefined();
    expect(importantStyle.style["border-style"]).toBe("double");
    expect(importantStyle.style["underlay-opacity"]).toBeGreaterThan(0);
    expect(importantStyle.style.width).toBeUndefined();
    expect(importantStyle.style.height).toBeUndefined();
    expect(importantStyle.style["font-weight"]).toBe("bold");
    expect(importantStyle.style["font-size"]).toBe(12);
    expect(importantStyle.style["border-color"]).toBe("#8b5cf6");
    expect(importantStyle.style["underlay-color"]).toBe("#8b5cf6");
    expect(importantStyle.style["text-border-color"]).toBe("#8b5cf6");

    const importantSmallStyle = style.find(
      (s) => s.selector === "node[isImportant][weight <= 2]",
    );
    expect(importantSmallStyle).toBeUndefined();
  });

  it("should preserve revealed border treatment when a node is also important", () => {
    const mockTemplate = {
      tokens: {
        primary: "#000",
        accent: "#f59e0b",
        background: "#fff",
        text: "#333",
        surface: "#eee",
        fontHeader: "Arial",
        fontBody: "Arial",
      },
      graph: {
        nodeShape: "ellipse",
        nodeBorderWidth: 1,
        edgeWidth: 1,
        edgeColor: "#ccc",
        edgeStyle: "solid",
      },
    } as any;

    const style = getGraphStyle(mockTemplate, [], false);
    const importantStyleIndex = style.findIndex(
      (s) => s.selector === "node[isImportant]",
    );
    const revealedStyleIndex = style.findIndex(
      (s) => s.selector === "node[isRevealed]",
    );

    expect(importantStyleIndex).toBeGreaterThan(-1);
    expect(revealedStyleIndex).toBeGreaterThan(importantStyleIndex);
    expect(style[revealedStyleIndex].style["border-width"]).toBe(11);
  });

  it("should keep fantasy shield borders controlled for image and revealed nodes", () => {
    const mockTemplate = {
      id: "fantasy",
      tokens: {
        primary: "#5e3018",
        background: "#fdf6e3",
        text: "#2a2018",
        surface: "#f0ddb8",
        fontHeader: "Alegreya",
        fontBody: "Alegreya",
        texture: "parchment.svg",
      },
      graph: {
        nodeShape: "ellipse",
        nodeBorderWidth: 2,
        edgeWidth: 3,
        edgeColor: "#6b3820",
        edgeStyle: "solid",
      },
    } as any;

    const style = getGraphStyle(mockTemplate, [], true);

    const baseStyle = style.find((s) => s.selector === "node");
    expect(baseStyle.style["border-width"]).toBe(2);

    const imageStyle = style.find(
      (s) =>
        s.selector.includes("resolvedImage") &&
        s.style["background-image"] === "data(resolvedImage)",
    );
    expect(imageStyle).toBeDefined();
    expect(imageStyle.style["border-width"]).toBeUndefined();

    const revealedStyle = style.find((s) => s.selector === "node[isRevealed]");
    expect(revealedStyle.style["border-width"]).toBe(4);
    expect(revealedStyle.style["background-clip"]).toBe("node");
  });

  it("marks edges connected to unplaced nodes as pending layout", () => {
    const entities = [
      {
        id: "placed-1",
        type: "npc",
        title: "Placed 1",
        metadata: { coordinates: { x: 100, y: 100 } },
        connections: [
          { target: "placed-2", type: "knows" },
          { target: "unplaced-3", type: "knows" },
        ],
      },
      {
        id: "placed-2",
        type: "npc",
        title: "Placed 2",
        metadata: { coordinates: { x: 200, y: 200 } },
        connections: [],
      },
      {
        id: "unplaced-3",
        type: "npc",
        title: "Unplaced 3",
        connections: [],
      },
    ] as any;

    const elements = GraphTransformer.entitiesToElements(entities);
    const edges = elements.filter((e) => e.group === "edges");

    const placedEdge = edges.find((e) => e.data.target === "placed-2");
    const unplacedEdge = edges.find((e) => e.data.target === "unplaced-3");

    expect((placedEdge?.data as any).isPendingLayout).toBeUndefined();
    expect(placedEdge?.classes).toBeUndefined();

    expect((unplacedEdge?.data as any).isPendingLayout).toBe(true);
    expect(unplacedEdge?.classes).toBe("pending-layout");
  });

  it("includes zero-opacity and events:no rules for pending edges in stylesheet", () => {
    const mockTemplate = {
      id: "scifi",
      tokens: {
        primary: "#00ffff",
        background: "#0a0a0a",
        text: "#ffffff",
        surface: "#1a1a1a",
        fontHeader: "Courier",
        fontBody: "Courier",
      },
      graph: {
        nodeShape: "roundrectangle",
        nodeBorderWidth: 1,
        edgeWidth: 1,
        edgeColor: "#00ffff",
        edgeStyle: "solid",
      },
    } as any;

    const style = getGraphStyle(mockTemplate, [], false);
    const pendingStyle = style.find(
      (s) =>
        s.selector.includes("edge[isPendingLayout]") ||
        s.selector === ".pending-layout",
    );
    expect(pendingStyle).toBeDefined();
    expect(pendingStyle?.style.opacity).toBe(0);
    expect(pendingStyle?.style.events).toBe("no");
  });
});

describe("GraphTransformer node positions", () => {
  const entity = (id: string, coordinates?: { x: number; y: number }) =>
    ({
      id,
      type: "npc",
      title: id,
      content: "",
      lore: "",
      tags: [],
      labels: [],
      connections: [],
      ...(coordinates ? { metadata: { coordinates } } : {}),
    }) as any;

  it("starts a node at the entity's saved coordinates", () => {
    const elements = GraphTransformer.entitiesToElements([
      entity("a", { x: 12, y: -34 }),
    ]);

    expect((elements[0] as any).position).toEqual({ x: 12, y: -34 });
  });

  it("gives the node its own position, so moving it never edits the entity's saved coordinates (#3456)", () => {
    const saved = { x: 12, y: -34 };
    const source = entity("a", saved);

    const elements = GraphTransformer.entitiesToElements([source]);
    const position = (elements[0] as any).position;

    // Cytoscape adopts the object it is given as the node's live position, so
    // sharing the entity's object would let a drag or a view's saved layout
    // rewrite the vault's everyday arrangement.
    expect(position).not.toBe(saved);
    position.x = 999;
    position.y = 999;
    expect(source.metadata.coordinates).toEqual({ x: 12, y: -34 });
    expect(saved).toEqual({ x: 12, y: -34 });
  });

  it("gives two nodes separate positions even from the same coordinates object (negative)", () => {
    const shared = { x: 1, y: 2 };
    const elements = GraphTransformer.entitiesToElements([
      entity("a", shared),
      entity("b", shared),
    ]);

    expect((elements[0] as any).position).not.toBe(
      (elements[1] as any).position,
    );
  });

  describe("hidden connections", () => {
    const pair = (hidden?: boolean) =>
      [
        {
          id: "a",
          type: "npc",
          title: "A",
          tags: [],
          labels: [],
          content: "",
          connections: [
            { target: "b", type: "knows", hidden },
            { target: "b", type: "owns" },
          ],
        },
        {
          id: "b",
          type: "npc",
          title: "B",
          tags: [],
          labels: [],
          content: "",
          connections: [],
        },
      ] as unknown as Entity[];

    const edges = (entities: Entity[]) =>
      GraphTransformer.entitiesToElements(entities).filter(
        (e) => e.group === "edges",
      );

    it("leaves a hidden connection out of the edges but keeps both nodes", () => {
      const elements = GraphTransformer.entitiesToElements(pair(true));

      expect(elements.filter((e) => e.group === "nodes")).toHaveLength(2);
      expect(edges(pair(true)).map((e) => (e.data as any).id)).toEqual([
        "a-b-owns",
      ]);
    });

    it("draws every connection when none is hidden (negative)", () => {
      expect(edges(pair(undefined))).toHaveLength(2);
      expect(edges(pair(false))).toHaveLength(2);
    });

    it("does not spend the edge budget on a hidden connection", () => {
      const elements = GraphTransformer.entitiesToElements(
        pair(true),
        undefined,
        1,
      );
      expect(elements.filter((e) => e.group === "edges")).toHaveLength(1);
    });
  });
});
