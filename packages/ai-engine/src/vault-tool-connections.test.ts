import { describe, expect, it } from "vitest";
import { runGetConnections } from "./vault-tool-connections";
import { makeEntity, makeVault } from "./vault-tools.test-fixtures";

describe("vault connections tool", () => {
  it("combines outgoing and incoming connections in order, deduplicating the root and targets", () => {
    const root = makeEntity({
      id: "root",
      connections: [
        { target: "out", type: "related", strength: 1, label: "ally" },
        { target: "root", type: "related", strength: 1 },
        { target: "missing", type: "related", strength: 1 },
      ],
    });
    const out = makeEntity({ id: "out" });
    const inbound = makeEntity({ id: "in" });
    const vault = makeVault([root, out, inbound]);
    vault.inboundConnections = {
      root: [
        { sourceId: "out" },
        { sourceId: "in", connection: { label: "incoming" } },
        {},
      ],
    };
    const result = runGetConnections({ id: "root" }, { vault });
    expect(result.entityIds).toEqual(["root", "out", "in"]);
    expect(result.response.connections).toEqual([
      { id: "out", title: out.title, type: out.type, label: "ally" },
      { id: "in", title: inbound.title, type: inbound.type, label: "incoming" },
    ]);
  });

  it.each([{ hidden: true }, { gmOnly: true }])(
    "tracks hidden relationship labels for GM use and filters them in player-visible mode (%j)",
    (flag) => {
      const target = makeEntity({ id: "target", title: "Public ally" });
      const root = makeEntity({
        id: "root",
        connections: [
          {
            target: target.id,
            type: "related",
            strength: 1,
            ...flag,
            label: "Secret allegiance",
          },
        ],
      });
      const vault = makeVault([root, target]);
      expect(runGetConnections({ id: "root" }, { vault }).gmOnlyTexts).toEqual([
        "Secret allegiance",
      ]);
      const result = runGetConnections(
        { id: "root" },
        { vault, secrecyPolicy: "player-visible" },
      );
      expect(result.response.connections).toEqual([]);
      expect(result).not.toHaveProperty("gmOnlyTexts");
    },
  );

  it("shares the examination budget across both directions and tolerates malformed inbound data", () => {
    const root = makeEntity({
      id: "root",
      connections: [{ target: "other", type: "related", strength: 1 }],
    });
    const other = makeEntity({ id: "other" });
    const vault = makeVault([root, other]);
    vault.inboundConnections = { root: [{ sourceId: "another" }] };
    const bounded = runGetConnections(
      { id: "root" },
      { vault, maxConnectionsToExamine: 1 },
    );
    expect(bounded.entityIds).toEqual(["root", "other"]);
    expect(bounded.response.truncated).toBe(true);
    vault.inboundConnections.root = "invalid";
    expect(
      runGetConnections({ id: "root" }, { vault }).response,
    ).not.toHaveProperty("truncated");
    expect(
      runGetConnections({ id: "root" }, { vault, maxConnectionsToExamine: 0 })
        .response,
    ).toMatchObject({ connections: [], truncated: true });
  });

  it("refuses hidden roots and aborts before traversing connections", () => {
    const root = makeEntity({ visibility: "hidden" });
    const vault = makeVault([root]);
    expect(
      runGetConnections(
        { id: root.id },
        { vault, secrecyPolicy: "player-visible" },
      ),
    ).toEqual({
      ok: false,
      name: "get_connections",
      entityIds: [],
      response: { error: "Not found" },
    });
    expect(() =>
      runGetConnections(
        { id: root.id },
        { vault, signal: AbortSignal.abort() },
      ),
    ).toThrowError(expect.objectContaining({ name: "AbortError" }));
  });
});
