import { describe, expect, it } from "bun:test";
import {
  parseRelationshipCommand,
  relationshipTools,
} from "./chat-bridge-relationships";

const target = {
  requestId: "req",
  sourceId: "king",
  targetId: "duke",
  edgeId: "e_0123456789abcdef",
  revision: "0123456789abcdef",
};
const update = (fields: object) =>
  parseRelationshipCommand("update_relationship", { ...target, ...fields });

describe("parseRelationshipCommand", () => {
  it("accepts each change, and a label that is cleared", () => {
    for (const change of [
      { relation: "enemy" },
      { label: "Rival" },
      { label: null },
      { hidden: false },
      { hidden: true, expectedVaultId: "vault" },
    ])
      expect(update(change)).toEqual({
        ...target,
        ...change,
        name: "update_relationship",
      });
    expect(parseRelationshipCommand("delete_relationship", target)).toEqual({
      ...target,
      name: "delete_relationship",
    });
  });

  it("refuses an update that changes nothing, or something else", () => {
    for (const fields of [
      {},
      { relation: "parent_of" },
      { relation: "made_up" },
      { label: "" },
      { label: " padded" },
      { label: "two\nlines" },
      { label: "x".repeat(121) },
      { hidden: "true" },
      { label: "ok", strength: 1 },
      { label: "ok", expectedVaultId: "" },
      { label: "ok", edgeId: "e_0123" },
      { label: "ok", edgeId: "e_0123456789ABCDEF" },
      { label: "ok", revision: "stale" },
      { label: "ok", sourceId: " king" },
    ])
      expect(update(fields)).toBeNull();
  });

  it("refuses a delete that also changes something, or lacks a field", () => {
    const remove = (args: unknown) =>
      parseRelationshipCommand("delete_relationship", args);
    expect(remove({ ...target, label: "x" })).toBeNull();
    for (const key of Object.keys(target))
      expect(remove({ ...target, [key]: undefined })).toBeNull();
    const { revision: _, ...withoutRevision } = target;
    expect(remove(withoutRevision)).toBeNull();
    for (const args of [null, [], "text"]) expect(remove(args)).toBeNull();
    expect(parseRelationshipCommand("constructor", target)).toBeNull();
  });
});

describe("relationshipTools", () => {
  it.each(relationshipTools)(
    "$name describes exactly what the parser accepts",
    ({ name, inputSchema }) => {
      const values: Record<string, unknown> = {
        ...target,
        relation: "enemy",
        label: null,
        hidden: true,
      };
      const named = Object.keys(inputSchema.properties);
      const args = Object.fromEntries(named.map((key) => [key, values[key]]));
      expect(parseRelationshipCommand(name, args)).toEqual({ ...args, name });
      for (const key of inputSchema.required) {
        const { [key]: _, ...others } = args;
        expect(parseRelationshipCommand(name, others)).toBeNull();
      }
      const extra = { ...args, expectedVaultId: "a" };
      expect(named).not.toContain("expectedVaultId");
      expect(parseRelationshipCommand(name, extra)).not.toBeNull();
    },
  );
});
