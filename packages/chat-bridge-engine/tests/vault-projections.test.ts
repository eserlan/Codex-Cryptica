import { describe, expect, it } from "bun:test";
import {
  connectionsOf,
  optionalEntryFields,
  validateMoveDestination,
} from "../src/index";

describe("optional entry metadata", () => {
  it("keeps explicitly supplied empty values", () => {
    expect(
      optionalEntryFields({
        id: "hero",
        title: "Hero",
        type: "note",
        status: "",
        tags: [],
        summary: "",
        contentPreview: "",
      }),
    ).toEqual({ status: "", tags: [], summary: "", contentPreview: "" });
  });
  it("does not introduce absent optional metadata", () => {
    expect(
      optionalEntryFields({ id: "hero", title: "Hero", type: "note" }),
    ).toEqual({});
  });
});

describe("move destination constraints", () => {
  it("allows root files to move to root or another well-formed parent", () => {
    expect(
      validateMoveDestination("hero", { _path: ["hero.md"] }, null),
    ).toBeNull();
    expect(
      validateMoveDestination("hero", { _path: ["hero.md"] }, "castle"),
    ).toBeNull();
  });
  it("refuses subdirectory root moves, malformed parents and self-parenting", () => {
    expect(
      validateMoveDestination("hero", { _path: ["castle", "hero.md"] }, null),
    ).toEqual({ status: "invalid", reason: "subdirectory_root" });
    expect(validateMoveDestination("hero", {}, "../bad")).toEqual({
      status: "invalid",
      reason: "missing_parent",
    });
    expect(validateMoveDestination("Hero", {}, "hero")).toEqual({
      status: "invalid",
      reason: "self_parent",
    });
  });
});

describe("private links", () => {
  it.each([
    [{ hidden: true }, true],
    [{ gmOnly: true }, true],
    [{}, false],
  ])("marks %j as hidden from players: %s, both ways", (flag, expected) => {
    const entries = [
      {
        id: "a",
        title: "A",
        type: "note",
        connections: [{ target: "b", type: "related_to", ...flag }],
      },
      { id: "b", title: "B", type: "note" },
    ];
    const find = (id: string) => entries.find((e) => e.id === id);
    for (const id of ["a", "b"])
      expect(
        connectionsOf(id, find, entries, () => false).map((l) => l.hidden),
      ).toEqual([expected]);
  });
});
