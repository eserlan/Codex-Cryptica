import { describe, expect, it } from "vitest";
import { quickNotesToElements } from "./graph-quick-notes";
import { GraphTransformer } from "./transformer";

describe("quick notes to graph elements", () => {
  it("creates a pending draft node per note with an id", () => {
    const elements = quickNotesToElements(
      [
        { id: 7, content: "First line\nsecond line", createdAt: 1 },
        { content: "no id is skipped", createdAt: 2 },
        { id: 0, content: "falsy id is skipped", createdAt: 3 },
      ],
      2,
    );

    expect(elements).toHaveLength(1);
    expect(elements[0].group).toBe("nodes");
    expect(elements[0].data).toMatchObject({
      id: "quicknote-7",
      label: "First line",
      type: "quicknote",
      status: "draft",
      weight: 1,
      labels: ["quicknote"],
      textureVariant: 0,
    });
    expect((elements[0].data as any).isQuickNote).toBe(true);
    expect((elements[0].data as any).isPendingLayout).toBe(true);
    expect(elements[0].classes).toBe("pending-layout");
    expect(elements[0].group === "nodes" && elements[0].position).toEqual({
      x: expect.any(Number),
      y: expect.any(Number),
    });
  });

  it("falls back to Untitled Note and truncates long first lines", () => {
    const [empty, long] = quickNotesToElements(
      [
        { id: 1, content: "   ", createdAt: 1 },
        { id: 2, content: "a".repeat(31), createdAt: 2 },
      ],
      0,
    );
    expect(empty.data.label).toBe("Untitled Note");
    expect(long.data.label).toBe("a".repeat(30) + "...");
  });

  it("returns no elements for empty input", () => {
    expect(quickNotesToElements([], 0)).toEqual([]);
  });

  it("is exposed through GraphTransformer for compatibility", () => {
    const viaTransformer = GraphTransformer.quickNotesToElements(
      [{ id: 3, content: "Hello", createdAt: 1 }],
      1,
    );
    expect(viaTransformer).toEqual(
      quickNotesToElements([{ id: 3, content: "Hello", createdAt: 1 }], 1),
    );
    expect(viaTransformer[0].data.id).toBe("quicknote-3");
  });
});
