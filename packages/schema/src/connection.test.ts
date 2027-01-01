import { describe, it, expect } from "vitest";
import {
  ConnectionSchema,
  isPrivateConnection,
  ConnectionTypeSchema,
} from "./connection";

describe("ConnectionTypeSchema family types", () => {
  it.each(["parent_of", "child_of", "spouse_of", "sibling_of"])(
    "accepts family relationship type %s",
    (type) => {
      expect(ConnectionTypeSchema.parse(type)).toBe(type);
    },
  );

  it("parses a connection using a family type", () => {
    const conn = ConnectionSchema.parse({
      target: "entity-2",
      type: "parent_of",
    });
    expect(conn.type).toBe("parent_of");
    expect(conn.target).toBe("entity-2");
    expect(conn.strength).toBe(1);
  });

  it("still accepts existing generic types and custom strings", () => {
    expect(ConnectionSchema.parse({ target: "e", type: "knows" }).type).toBe(
      "knows",
    );
    expect(
      ConnectionSchema.parse({ target: "e", type: "custom_bond" }).type,
    ).toBe("custom_bond");
  });
});

describe("ConnectionSchema hidden flag", () => {
  it("keeps hidden: true through a parse", () => {
    expect(
      ConnectionSchema.parse({ target: "e", type: "knows", hidden: true })
        .hidden,
    ).toBe(true);
  });

  it("leaves hidden unset when it was never written", () => {
    expect(
      ConnectionSchema.parse({ target: "e", type: "knows" }),
    ).not.toHaveProperty("hidden");
  });

  it("rejects a non-boolean hidden value", () => {
    expect(
      ConnectionSchema.safeParse({ target: "e", hidden: "yes" }).success,
    ).toBe(false);
  });
});

describe("isPrivateConnection", () => {
  it.each([
    [{ hidden: true }, true],
    [{ gmOnly: true }, true],
    [{}, false],
    [undefined, false],
  ])("%j is private: %s", (connection, expected) => {
    expect(isPrivateConnection(connection)).toBe(expected);
  });

  it("keeps gmOnly when a connection is parsed", () => {
    expect(ConnectionSchema.parse({ target: "a", gmOnly: true }).gmOnly).toBe(
      true,
    );
  });
});
