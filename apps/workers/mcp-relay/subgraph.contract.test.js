import { describe, expect, it } from "vitest";
// fallow-ignore-next-line boundary-violation
import { answerCommand } from "chat-bridge-engine/src/answer";
import { apiHandler } from "./mcp.js";

const VAULT_ID = "vault-subgraph-test";

function makeNotes() {
  const byId = new Map([
    [
      "harbour",
      {
        id: "harbour",
        title: "Harbour District",
        type: "location",
        status: "active",
        labels: ["district"],
        aliases: [],
        visibility: "visible",
        summary: "Busy waterfront quarter.",
        content: "Full harbour body text that must stay omitted by default.",
        lore: "Secret smuggler tunnels beneath the quay.",
        connections: [],
      },
    ],
    [
      "tavern",
      {
        id: "tavern",
        title: "The Rusty Anchor",
        type: "location",
        status: "active",
        labels: ["hub"],
        aliases: ["Anchor"],
        visibility: "visible",
        parent: "harbour",
        summary: "Salt-stained waterfront tavern.",
        content: `${"A ".repeat(140)}Tavern main prose body tail secret.`,
        lore: "GM secret behind the fireplace.",
        connections: [{ target: "guild", type: "ally", hidden: true }],
      },
    ],
    [
      "bartender",
      {
        id: "bartender",
        title: "Maren",
        type: "character",
        status: "active",
        labels: ["npc"],
        aliases: [],
        visibility: "visible",
        parent: "tavern",
        summary: "Quiet tavern keeper.",
        content: "Maren knows every ship captain.",
        lore: "Maren is actually a royal spy.",
        connections: [{ target: "guild", type: "contact" }],
      },
    ],
    [
      "guild",
      {
        id: "guild",
        title: "Lantern Guild",
        type: "organisation",
        status: "active",
        labels: ["faction"],
        aliases: [],
        visibility: "hidden",
        summary: "Clandestine dockside network.",
        content: "Guild charter.",
        lore: "Controlled by the harbourmaster.",
        connections: [],
      },
    ],
  ]);

  return {
    activeVaultId: () => VAULT_ID,
    findNotes: async () => [],
    listNotes: async () =>
      [...byId.values()].map((n) => ({
        id: n.id,
        title: n.title,
        type: n.type,
        status: n.status,
        labels: [...n.labels],
        aliases: [...n.aliases],
        visibility: n.visibility,
        parent: n.parent,
        summary: n.summary,
        contentPreview: n.summary,
        connections: n.connections.map((c) => ({ ...c })),
        textLoaded: false,
      })),
    readNote: async (id) => byId.get(id) ?? null,
    connectionsOf: (id) => byId.get(id)?.connections ?? [],
  };
}

function makeEnv(source, { canWrite = false } = {}) {
  const grant = { vaultId: VAULT_ID, expiresAt: Date.now() + 60_000 };
  const env = {
    SESSIONS: {
      idFromName: (name) => name,
      get: () => ({
        fetch: async (_url, init) => {
          const body = JSON.parse(init.body);
          const reply = await answerCommand(body.command, grant, source, () =>
            Date.now(),
          );
          if (reply === null) return new Response(null, { status: 404 });
          return new Response(reply, { status: 200 });
        },
      }),
    },
  };
  const ctx = {
    auth: { scope: canWrite ? ["vault:read", "vault:write"] : ["vault:read"] },
    props: { session: "sess-1", client: "client-1", canWrite },
  };
  const rpc = async (method, params) => {
    const req = new Request("https://relay.test/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const res = await apiHandler.fetch(req, env, ctx);
    return res.json();
  };
  return { rpc };
}

describe("get_subgraph relay contract", () => {
  it("exposes get_subgraph to read-only grants with human-readable title and annotations", async () => {
    const { rpc } = makeEnv(makeNotes(), { canWrite: false });
    const list = await rpc("tools/list", {});
    const tool = list.result.tools.find((t) => t.name === "get_subgraph");
    expect(tool).toBeDefined();
    expect(tool.title).toBe("Get entity subgraph");
    expect(tool.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
  });

  it("returns bounded subgraph over the wire with zero body/lore leaks and :t= revision mask", async () => {
    const { rpc } = makeEnv(makeNotes(), { canWrite: false });
    const res = await rpc("tools/call", {
      name: "get_subgraph",
      arguments: { roots: ["tavern"], maxDepth: 1 },
    });
    expect(res.result.isError).toBeUndefined();
    const raw = res.result.content[0].text;
    const body = JSON.parse(raw);

    expect(body.nodes.map((n) => n.id)).toEqual([
      "tavern",
      "harbour",
      "guild",
      "bartender",
    ]);
    // Zero body or lore leaks in default compact mode.
    expect(raw).not.toContain("Tavern main prose body tail secret");
    expect(raw).not.toContain("GM secret behind the fireplace");
    expect(raw).not.toContain("royal spy");
    expect(raw).not.toContain('"text"');
    expect(raw).not.toContain('"gmOnlyLore"');

    // Revision carries truncation mask so compact reads cannot blindly overwrite bodies.
    const tavern = body.nodes.find((n) => n.id === "tavern");
    expect(tavern.revision).toMatch(/:t=cl$/);
  });

  it("supports containment-tree mode (incoming descendants vs outgoing ancestors)", async () => {
    const { rpc } = makeEnv(makeNotes(), { canWrite: false });
    const down = await rpc("tools/call", {
      name: "get_subgraph",
      arguments: {
        roots: ["tavern"],
        includeContainment: true,
        includeRelationships: false,
        direction: "incoming",
        maxDepth: 2,
      },
    });
    const downBody = JSON.parse(down.result.content[0].text);
    expect(downBody.nodes.map((n) => n.id)).toEqual(["tavern", "bartender"]);
    expect(downBody.edges).toEqual([
      {
        sourceId: "bartender",
        targetId: "tavern",
        type: "parent",
        kind: "containment",
      },
    ]);

    const up = await rpc("tools/call", {
      name: "get_subgraph",
      arguments: {
        roots: ["tavern"],
        includeContainment: true,
        includeRelationships: false,
        direction: "outgoing",
        maxDepth: 2,
      },
    });
    const upBody = JSON.parse(up.result.content[0].text);
    expect(upBody.nodes.map((n) => n.id)).toEqual(["tavern", "harbour"]);
  });

  it.each([
    ["missing roots", {}],
    ["empty roots", { roots: [] }],
    ["duplicate roots", { roots: ["tavern", "tavern"] }],
    ["duplicate trimmed roots", { roots: ["tavern", " tavern "] }],
    [
      "over-bound roots",
      { roots: Array.from({ length: 21 }, (_, i) => `r${i}`) },
    ],
    ["control char in root", { roots: ["tavern\nsecret"] }],
    [
      "both edge kinds disabled",
      {
        roots: ["tavern"],
        includeContainment: false,
        includeRelationships: false,
      },
    ],
    ["unknown key", { roots: ["tavern"], vaultId: "other" }],
    ["invalid direction", { roots: ["tavern"], direction: "sideways" }],
    ["invalid draftPolicy", { roots: ["tavern"], draftPolicy: "all" }],
    ["maxDepth > 5", { roots: ["tavern"], maxDepth: 6 }],
    ["maxDepth < 0", { roots: ["tavern"], maxDepth: -1 }],
    ["maxNodes > 100", { roots: ["tavern"], maxNodes: 101 }],
    ["maxNodes < 1", { roots: ["tavern"], maxNodes: 0 }],
    ["maxEdges > 500", { roots: ["tavern"], maxEdges: 501 }],
    ["maxBytes < 1024", { roots: ["tavern"], maxBytes: 512 }],
    ["maxBytes > 62000", { roots: ["tavern"], maxBytes: 70_000 }],
    ["invalid cursor", { roots: ["tavern"], cursor: "bad-cursor" }],
    [
      "control char in connectionTypes",
      { roots: ["tavern"], connectionTypes: ["a\0b"] },
    ],
  ])("rejects %s with JSON-RPC -32602", async (_label, args) => {
    const { rpc } = makeEnv(makeNotes(), { canWrite: false });
    const res = await rpc("tools/call", {
      name: "get_subgraph",
      arguments: args,
    });
    expect(res.error?.code).toBe(-32602);
  });
});
