import { describe, expect, it } from "vitest";
import { buildConnectionContext } from "./context-retrieval-connections";

describe("retrieval connection context", () => {
  const vault = (): any => ({
    entities: {
      a: {
        title: "Alpha",
        connections: [
          { target: "b", type: "knows", label: "advises" },
          { target: "missing", type: "knows" },
        ],
      },
      b: { title: "Beta", labels: ["hidden"] },
      c: { title: "Gamma" },
    },
    inboundConnections: {
      a: [
        { sourceId: "c", connection: { type: "rules" } },
        { sourceId: "missing", connection: { type: "knows" } },
      ],
    },
  });

  it("formats outbound then inbound edges with labels and type fallbacks", () => {
    expect(buildConnectionContext("a", vault())).toBe(
      "\n--- Connections ---\n- Alpha → advises → Beta\n- Gamma → rules → Alpha",
    );
  });

  it("omits hidden guest neighbours and returns empty content for no visible edges", () => {
    const guest = { ...vault(), isGuest: true, defaultVisibility: "visible" };
    expect(buildConnectionContext("a", guest)).toBe(
      "\n--- Connections ---\n- Gamma → rules → Alpha",
    );
    guest.entities.c.labels = ["hidden"];
    expect(buildConnectionContext("a", guest)).toBe("");
    expect(buildConnectionContext("b", vault())).toBe("");
  });
});
