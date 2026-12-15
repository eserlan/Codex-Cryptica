import { describe, expect, it, vi } from "vitest";
import { ImportConnections } from "./import-connections.js";
import { ImportDraftSchema } from "./import-draft.js";

describe("import connection wiring", () => {
  it("sets parents before links and skips existing connections", async () => {
    const store = {
      entities: {
        a: { connections: [{ target: "b", type: "references", label: "B" }] },
      },
      updateEntity: vi.fn(),
      addConnection: vi.fn(),
    };
    await new ImportConnections(store as any).wireDrafts(
      [
        ImportDraftSchema.parse({
          type: "note",
          title: "A",
          parentReference: "B",
          references: ["B"],
        }),
      ],
      new Map([
        ["a", "a"],
        ["b", "b"],
      ]),
    );
    expect(store.updateEntity).toHaveBeenCalledWith("a", { parent: "b" });
    expect(store.addConnection).not.toHaveBeenCalled();
  });
  it("continues after parent and connection failures, ignoring unresolved sources", async () => {
    const store = {
      entities: {},
      updateEntity: vi.fn().mockRejectedValue(new Error("parent failure")),
      addConnection: vi.fn().mockRejectedValueOnce(new Error("link failure")),
    };
    const draft = ImportDraftSchema.parse({
      type: "note",
      title: "A",
      parentReference: "B",
      references: ["B", "C"],
    });
    await new ImportConnections(store as any).wireDrafts(
      [draft, { ...draft, title: "Missing" }],
      new Map([
        ["a", "a"],
        ["b", "b"],
        ["c", "c"],
      ]),
    );
    expect(store.addConnection).toHaveBeenCalledTimes(2);
    expect(store.addConnection).toHaveBeenLastCalledWith(
      "a",
      "c",
      "references",
      "C",
    );
  });
});
