import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Core } from "cytoscape";
import {
  LABEL_CULLED_CLASS,
  clearCulledNodeLabels,
  cullOverlappingNodeLabels,
  getNodeLabelPriorityTier,
  setupLabelCollisionCulling,
} from "./label-culling";

interface MockNodeConfig {
  id: string;
  label?: string;
  box?: { x1: number; y1: number; x2: number; y2: number };
  pos?: { x: number; y: number };
  degree?: number;
  selected?: boolean;
  isImportant?: boolean;
  classes?: string[];
  visible?: boolean;
  opacity?: number;
  textOpacity?: number;
  fontSize?: number;
  minZoomedFontSize?: number;
}

function createMockNode(cfg: MockNodeConfig) {
  const classes = new Set<string>(cfg.classes ?? []);
  const box = cfg.box ?? { x1: 100, y1: 100, x2: 180, y2: 120 };
  const pos = cfg.pos ?? { x: (box.x1 + box.x2) / 2, y: box.y1 - 10 };
  const node: any = {
    id: () => cfg.id,
    visible: () => cfg.visible ?? true,
    effectiveOpacity: () => cfg.opacity ?? 1,
    selected: () => cfg.selected ?? false,
    degree: () => cfg.degree ?? 1,
    data: (key: string) => {
      if (key === "label") return cfg.label ?? cfg.id;
      if (key === "isImportant") return cfg.isImportant ?? false;
      return undefined;
    },
    hasClass: (cls: string) => classes.has(cls),
    addClass: vi.fn((cls: string) => {
      classes.add(cls);
      return node;
    }),
    removeClass: vi.fn((cls: string) => {
      classes.delete(cls);
      return node;
    }),
    style: (prop: string) => {
      if (prop === "label") {
        if (classes.has(LABEL_CULLED_CLASS)) return "";
        return cfg.label ?? cfg.id;
      }
      return "";
    },
    numericStyle: (prop: string) => {
      if (prop === "text-opacity") return cfg.textOpacity ?? 1;
      if (prop === "font-size") return cfg.fontSize ?? 10;
      if (prop === "min-zoomed-font-size") return cfg.minZoomedFontSize ?? 8;
      return 0;
    },
    renderedPosition: () => pos,
    renderedBoundingBox: () =>
      classes.has(LABEL_CULLED_CLASS)
        ? { x1: 0, y1: 0, x2: 0, y2: 0 }
        : { ...box },
    _classes: classes,
  };
  return node;
}

function createMockCy(
  nodes: ReturnType<typeof createMockNode>[],
  opts: { zoom?: number; width?: number; height?: number } = {},
) {
  const listeners = new Map<string, Set<(...args: any[]) => void>>();
  const makeCollection = (list: any[]) => {
    const col: any = {
      length: list.length,
      first: () => (list.length > 0 ? list[0] : { length: 0 }),
      forEach: (fn: (n: any) => void) => list.forEach(fn),
      removeClass: vi.fn((cls: string) => {
        list.forEach((n) => n.removeClass(cls));
        return col;
      }),
    };
    return col;
  };

  const cy: any = {
    destroyed: () => false,
    zoom: () => opts.zoom ?? 1,
    width: () => opts.width ?? 1000,
    height: () => opts.height ?? 800,
    batch: vi.fn((cb: () => void) => cb()),
    nodes: (selector?: string) => {
      if (selector === `.${LABEL_CULLED_CLASS}`) {
        return makeCollection(
          nodes.filter((n) => n.hasClass(LABEL_CULLED_CLASS)),
        );
      }
      return makeCollection(nodes);
    },
    on: vi.fn((events: string, selectorOrFn: any, maybeFn?: any) => {
      const fn = typeof selectorOrFn === "function" ? selectorOrFn : maybeFn;
      for (const ev of events.split(" ")) {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      }
    }),
    off: vi.fn((events: string, selectorOrFn: any, maybeFn?: any) => {
      const fn = typeof selectorOrFn === "function" ? selectorOrFn : maybeFn;
      for (const ev of events.split(" ")) {
        listeners.get(ev)?.delete(fn);
      }
    }),
    emit: (ev: string, payload?: any) => {
      listeners.get(ev)?.forEach((fn) => fn(payload));
    },
  };
  return cy;
}

describe("label-culling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("ranks priority tiers strictly: selected > neighborhood > hovered > isImportant > regular", () => {
    const selected = createMockNode({ id: "a", selected: true });
    const neighbor = createMockNode({ id: "b", classes: ["neighborhood"] });
    const hovered = createMockNode({ id: "c", classes: ["hovered"] });
    const important = createMockNode({ id: "d", isImportant: true });
    const regular = createMockNode({ id: "e" });

    expect(getNodeLabelPriorityTier(selected)).toBeGreaterThan(
      getNodeLabelPriorityTier(neighbor),
    );
    expect(getNodeLabelPriorityTier(neighbor)).toBeGreaterThan(
      getNodeLabelPriorityTier(hovered),
    );
    expect(getNodeLabelPriorityTier(hovered)).toBeGreaterThan(
      getNodeLabelPriorityTier(important),
    );
    expect(getNodeLabelPriorityTier(important)).toBeGreaterThan(
      getNodeLabelPriorityTier(regular),
    );
  });

  it("keeps higher-degree and alphabetically-earlier nodes when labels collide", () => {
    const sharedBox = { x1: 200, y1: 200, x2: 280, y2: 220 };
    const lowDeg = createMockNode({ id: "a-low", degree: 2, box: sharedBox });
    const highDegB = createMockNode({
      id: "b-high",
      degree: 10,
      box: sharedBox,
    });
    const highDegA = createMockNode({
      id: "a-high",
      degree: 10,
      box: sharedBox,
    });
    const farAway = createMockNode({
      id: "z-far",
      degree: 1,
      box: { x1: 500, y1: 500, x2: 580, y2: 520 },
    });

    const cy = createMockCy([lowDeg, highDegB, highDegA, farAway]);
    const res = cullOverlappingNodeLabels(cy as unknown as Core);

    expect(res).toEqual({ kept: 2, culled: 2, skipped: false });
    expect(highDegA.hasClass(LABEL_CULLED_CLASS)).toBe(false);
    expect(farAway.hasClass(LABEL_CULLED_CLASS)).toBe(false);
    expect(highDegB.hasClass(LABEL_CULLED_CLASS)).toBe(true);
    expect(lowDeg.hasClass(LABEL_CULLED_CLASS)).toBe(true);
  });

  it("never culls selected, 1-hop neighborhood, or hovered nodes and clears stale culls on them", () => {
    const sharedBox = { x1: 200, y1: 200, x2: 280, y2: 220 };
    const selected = createMockNode({
      id: "sel",
      selected: true,
      classes: [LABEL_CULLED_CLASS],
      box: sharedBox,
    });
    const neighbor = createMockNode({
      id: "nbr",
      classes: ["neighborhood", LABEL_CULLED_CLASS],
      box: sharedBox,
    });
    const hovered = createMockNode({
      id: "hov",
      classes: ["hovered", LABEL_CULLED_CLASS],
      box: sharedBox,
    });
    const bystander = createMockNode({
      id: "reg",
      degree: 50,
      isImportant: true,
      box: sharedBox,
    });

    const cy = createMockCy([bystander, hovered, neighbor, selected]);
    const res = cullOverlappingNodeLabels(cy as unknown as Core);

    expect(res).toEqual({ kept: 3, culled: 1, skipped: false });
    expect(selected.hasClass(LABEL_CULLED_CLASS)).toBe(false);
    expect(neighbor.hasClass(LABEL_CULLED_CLASS)).toBe(false);
    expect(hovered.hasClass(LABEL_CULLED_CLASS)).toBe(false);
    expect(bystander.hasClass(LABEL_CULLED_CLASS)).toBe(true);
  });

  it("ignores off-screen nodes and clears any stale .label-culled class on them", () => {
    const offscreen = createMockNode({
      id: "off",
      pos: { x: 5000, y: 5000 },
      box: { x1: 4960, y1: 5010, x2: 5040, y2: 5030 },
      classes: [LABEL_CULLED_CLASS],
    });
    const onscreen = createMockNode({
      id: "on",
      box: { x1: 100, y1: 100, x2: 180, y2: 120 },
    });

    const cy = createMockCy([offscreen, onscreen]);
    const res = cullOverlappingNodeLabels(cy as unknown as Core);

    expect(res).toEqual({ kept: 1, culled: 0, skipped: false });
    expect(offscreen.hasClass(LABEL_CULLED_CLASS)).toBe(false);
    expect(onscreen.hasClass(LABEL_CULLED_CLASS)).toBe(false);
  });

  it("clears .label-culled and skips culling when showLabels is off or in lod-low", () => {
    const n1 = createMockNode({ id: "n1", classes: [LABEL_CULLED_CLASS] });
    const cy = createMockCy([n1], { zoom: 1 });

    const offRes = cullOverlappingNodeLabels(cy as unknown as Core, {
      isLabelsEnabled: () => false,
    });
    expect(offRes.skipped).toBe(true);
    expect(n1.hasClass(LABEL_CULLED_CLASS)).toBe(false);

    n1.addClass(LABEL_CULLED_CLASS);
    const lowCy = createMockCy([n1], { zoom: 0.1 });
    const lowRes = cullOverlappingNodeLabels(lowCy as unknown as Core);
    expect(lowRes.skipped).toBe(true);
    expect(n1.hasClass(LABEL_CULLED_CLASS)).toBe(false);
  });

  it("setupLabelCollisionCulling debounces pan/zoom, runs on layoutstop, and cleans up on destroy", () => {
    const sharedBox = { x1: 100, y1: 100, x2: 180, y2: 120 };
    const n1 = createMockNode({ id: "a", degree: 5, box: sharedBox });
    const n2 = createMockNode({ id: "b", degree: 1, box: sharedBox });
    const cy = createMockCy([n1, n2]);

    const cleanup = setupLabelCollisionCulling(cy as unknown as Core, {
      debounceMs: 50,
    });

    cy.emit("pan");
    expect(n2.hasClass(LABEL_CULLED_CLASS)).toBe(false);
    vi.advanceTimersByTime(50);
    expect(n2.hasClass(LABEL_CULLED_CLASS)).toBe(true);

    // Clear and verify layoutstop runs immediately
    clearCulledNodeLabels(cy as unknown as Core);
    expect(n2.hasClass(LABEL_CULLED_CLASS)).toBe(false);
    cy.emit("layoutstop");
    expect(n2.hasClass(LABEL_CULLED_CLASS)).toBe(true);

    // Cleanup removes listeners and clears culled classes
    cleanup();
    expect(n2.hasClass(LABEL_CULLED_CLASS)).toBe(false);
    cy.emit("layoutstop");
    expect(n2.hasClass(LABEL_CULLED_CLASS)).toBe(false);
  });
});
