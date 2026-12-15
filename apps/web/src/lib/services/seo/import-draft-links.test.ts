import { describe, expect, it } from "vitest";
import { ImportDraftSchema } from "./import-draft.js";
import { collectConnections, pickRootIndex } from "./import-draft-links.js";

const draft = (data: Record<string, unknown>) =>
  ImportDraftSchema.parse({ type: "note", ...data });

describe("draft links", () => {
  it("picks the most connected root including child references", () => {
    expect(
      pickRootIndex([
        draft({ title: "Other" }),
        draft({ title: "Root" }),
        draft({ title: "Child", parentReference: "root" }),
      ]),
    ).toBe(1);
  });
  it("keeps the earliest tie and falls back when every draft has a parent", () => {
    expect(pickRootIndex([draft({ title: "A" }), draft({ title: "B" })])).toBe(
      0,
    );
    expect(
      pickRootIndex([
        draft({ title: "A", parentReference: "B" }),
        draft({ title: "B", parentReference: "A" }),
      ]),
    ).toBe(0);
  });
  it("deduplicates resolved links and excludes self and missing targets", () => {
    const source = draft({
      title: "A",
      relationships: [{ title: "B" }],
      references: ["B", "Missing", "A"],
      content: "[[B]]",
    });
    expect([
      ...collectConnections(
        source,
        "a",
        new Map([
          ["a", "a"],
          ["b", "b"],
        ]),
      ),
    ]).toEqual([{ targetId: "b", type: "references", label: "B" }]);
  });
});
