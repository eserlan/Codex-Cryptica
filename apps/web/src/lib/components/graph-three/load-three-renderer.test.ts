import { beforeEach, describe, expect, it, vi } from "vitest";
import { preloadGraphCore } from "graph-engine";
import { loadThreeRenderer } from "./load-three-renderer";

vi.mock("graph-engine", () => ({ preloadGraphCore: vi.fn() }));
vi.mock("./three-graph-renderer", () => ({ ThreeGraphRenderer: () => {} }));

describe("loadThreeRenderer", () => {
  const cytoscape = vi.fn();
  beforeEach(() => {
    vi.mocked(preloadGraphCore).mockResolvedValue(cytoscape);
  });

  it("leaves the drawing to Cytoscape where WebGL 2 is missing", async () => {
    expect(await loadThreeRenderer({ supported: () => false })).toBeUndefined();
    expect(cytoscape).not.toHaveBeenCalled();
  });

  it("registers the drawing once", async () => {
    expect(await loadThreeRenderer({ supported: () => true })).toEqual({
      name: "three",
    });
    expect(await loadThreeRenderer({ supported: () => true })).toEqual({
      name: "three",
    });
    expect(cytoscape).toHaveBeenCalledOnce();
  });

  it("only takes an imitated graphics card where that is asked for", async () => {
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation(((_type: string, options: any) =>
        options.failIfMajorPerformanceCaveat
          ? null
          : { getExtension: () => null }) as never);
    expect(await loadThreeRenderer()).toBeUndefined();
    expect(await loadThreeRenderer({ anyDevice: true })).toEqual({
      name: "three",
    });
    getContext.mockRestore();
  });
});
