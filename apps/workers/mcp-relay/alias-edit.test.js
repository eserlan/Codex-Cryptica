import { describe, expect, it } from "vitest";
import { encodeAliasEdit } from "./update.js";

describe("encodeAliasEdit", () => {
  it("encodes normalized add and remove lists while preserving first-seen casing", () => {
    const encoded = encodeAliasEdit({
      id: "ent-1",
      revision: "rev-1",
      requestId: "req-1",
      add: ["  The   Fox  ", "the fox", "Éclair"],
      remove: ["Old   Name"],
    });
    expect(encoded).not.toBeNull();
    expect(JSON.parse(encoded)).toEqual({
      id: "ent-1",
      revision: "rev-1",
      requestId: "req-1",
      add: ["The Fox", "Éclair"],
      remove: ["Old Name"],
    });
  });

  it("omits empty add or remove lists when only one side is provided", () => {
    const encoded = encodeAliasEdit({
      id: "ent-1",
      revision: "rev-1",
      requestId: "req-2",
      add: ["Shadow"],
    });
    expect(JSON.parse(encoded)).toEqual({
      id: "ent-1",
      revision: "rev-1",
      requestId: "req-2",
      add: ["Shadow"],
    });
  });

  it("rejects normalized key-insensitive overlap between add and remove", () => {
    expect(
      encodeAliasEdit({
        id: "ent-1",
        revision: "rev-1",
        requestId: "req-3",
        add: ["Lord Vane"],
        remove: ["  lord   vane  "],
      }),
    ).toBeNull();
  });

  it("rejects empty mutations, invalid alias elements, and unknown keys", () => {
    expect(
      encodeAliasEdit({
        id: "ent-1",
        revision: "rev-1",
        requestId: "req-4",
      }),
    ).toBeNull();
    expect(
      encodeAliasEdit({
        id: "ent-1",
        revision: "rev-1",
        requestId: "req-5",
        add: ["   "],
      }),
    ).toBeNull();
    expect(
      encodeAliasEdit({
        id: "ent-1",
        revision: "rev-1",
        requestId: "req-6",
        add: ["Valid"],
        extra: true,
      }),
    ).toBeNull();
  });
});
