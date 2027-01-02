import { beforeEach, describe, expect, it } from "vitest";
// Test only: the real tool list and arguments against the app's real code.
// fallow-ignore-next-line boundary-violation
import { answerCommand } from "chat-bridge-engine/src/answer";
// fallow-ignore-next-line boundary-violation
import { connectionsOf, toSharedNote } from "chat-bridge-engine/src/entries";
// fallow-ignore-next-line boundary-violation
import * as relationshipEdits from "chat-bridge-engine/src/relationship-edits";
import { apiHandler } from "./mcp.js";
import { resolveRelayScope } from "./scope.js";

const { planRelationshipEdit, RelationshipEdits } = relationshipEdits;
const VAULT_ID = "vault-relationships";
const NAMES = [
  "list_relationships",
  "update_relationship",
  "delete_relationship",
];

let entries;
let sent;
beforeEach(() => {
  sent = [];
  entries = [
    {
      id: "king",
      title: "King",
      type: "character",
      connections: [
        { target: "duke", type: "enemy", label: "Rival" },
        { target: "duke", type: "enemy", label: "Cousin" },
        { target: "spy", type: "knows", gmOnly: true },
      ],
    },
    {
      id: "duke",
      title: "Duke",
      type: "character",
      parent: "king",
      connections: [{ target: "king", type: "enemy", label: "Rival" }],
    },
    { id: "spy", title: "Spy", type: "character", visibility: "hidden" },
  ];
});

const find = (id) => entries.find((entry) => entry.id === id);
const isSecret = (entry) => entry.visibility === "hidden";
const source = {
  activeVaultId: () => VAULT_ID,
  findNotes: async () => [],
  readNote: async (id) =>
    find(id) ? toSharedNote(find(id), {}, isSecret(find(id))) : null,
  connectionsOf: (id) => connectionsOf(id, find, entries, isSecret),
};

function connect(canWrite = true) {
  const edits = new RelationshipEdits(async (command) => {
    const entry = find(command.sourceId);
    if (!entry) return { status: "invalid", reason: "missing_entity" };
    const plan = await planRelationshipEdit(command, entry.connections);
    if (!plan.ok) return plan.refusal;
    entry.connections = plan.links;
    return plan.saved;
  });
  const grant = { vaultId: VAULT_ID, expiresAt: Date.now() + 60_000 };
  const fetch = async (_url, init) => {
    const { command } = JSON.parse(init.body);
    sent.push(command.name);
    const reply = /^(update|delete)_/.test(command.name)
      ? await edits.apply(command.name, command.value, () => true)
      : await answerCommand(command, grant, source, () => Date.now());
    return new Response(reply, { status: reply === null ? 404 : 200 });
  };
  const env = {
    SESSIONS: { idFromName: (name) => name, get: () => ({ fetch }) },
  };
  const ctx = {
    auth: { scope: canWrite ? ["vault:read", "vault:write"] : ["vault:read"] },
    props: { session: "s", client: "c", canWrite },
  };
  const rpc = async (method, params) => {
    const request = new Request("https://relay.test/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    return (await apiHandler.fetch(request, env, ctx)).json();
  };
  const call = async (name, args) => {
    const { result, error } = await rpc("tools/call", {
      name,
      arguments: args,
    });
    if (error) return { error };
    const [{ text }] = result.content;
    const isJson = text.startsWith("{");
    return {
      isError: !!result.isError,
      ...(isJson ? JSON.parse(text) : { text }),
    };
  };
  return { rpc, call };
}

const naming = (requestId, { edgeId, revision }) => ({
  requestId,
  sourceId: "king",
  targetId: "duke",
  edgeId,
  revision,
});

describe("relationship tools", () => {
  it("offers a read-only client the list, and not the changes", async () => {
    const names = async (canWrite) =>
      (await connect(canWrite).rpc("tools/list")).result.tools
        .map(({ name }) => name)
        .filter((name) => NAMES.includes(name));
    expect(await names(true)).toEqual(NAMES);
    expect(await names(false)).toEqual(["list_relationships"]);

    const { call } = connect(false);
    const [link] = (await call("list_relationships", { id: "king" }))
      .relationships;
    sent = [];
    const answer = await call("delete_relationship", naming("r1", link));
    expect(answer.error).toMatchObject({ code: -32602 });
    expect(sent).toEqual([]);
  });

  it("marks the changes as replacing or removing something", async () => {
    const { tools } = (await connect().rpc("tools/list")).result;
    for (const name of NAMES.slice(1))
      expect(tools.find((tool) => tool.name === name).annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: false,
      });
  });

  it("names the same links as get_entity, from either end", async () => {
    const { call } = connect();
    const list = await call("list_relationships", { id: "king" });
    expect(list).toMatchObject({ id: "king", total: 4 });
    const { connections } = await call("get_entity", { id: "king" });
    expect(list.relationships).toEqual(
      connections.filter(({ edgeId }) => edgeId),
    );
    // The duke is inside the king, which is not a link to edit.
    expect(connections.length).toBe(list.total + 1);

    const other = { id: "duke", otherId: "king" };
    const seen = (await call("list_relationships", other)).relationships;
    const ids = (links) => links.map(({ edgeId }) => edgeId).sort();
    const pair = list.relationships.filter(({ id }) => id === "duke");
    expect(ids(seen)).toEqual(ids(pair));
  });

  it("changes one of two parallel links, then removes it, once", async () => {
    const { call } = connect();
    const { relationships } = await call("list_relationships", {
      id: "king",
      otherId: "duke",
    });
    const rival = relationships.find(
      ({ label, direction }) => label === "Rival" && direction === "to",
    );
    const change = { ...naming("r1", rival), label: null, hidden: true };
    const changed = await call("update_relationship", change);
    expect(changed).toMatchObject({
      isError: false,
      status: "saved",
      hidden: true,
    });
    expect(await call("update_relationship", change)).toEqual(changed);
    expect(await call("delete_relationship", naming("r2", rival))).toEqual({
      isError: true,
      status: "conflict",
      reason: "missing_relationship",
    });
    expect(
      await call("delete_relationship", naming("r3", changed)),
    ).toMatchObject({ isError: false, status: "saved", deleted: true });
    expect(find("king").connections).toEqual([
      { target: "duke", type: "enemy", label: "Cousin" },
      { target: "spy", type: "knows", gmOnly: true },
    ]);
    expect(find("duke").connections).toHaveLength(1);
  });

  it("does not show players a GM-only link", async () => {
    const { call } = connect();
    const args = { id: "king", otherId: "spy" };
    const [link] = (await call("list_relationships", args)).relationships;
    expect(link.hiddenFromPlayers).toBe(true);
    const answer = await call("update_relationship", {
      ...naming("r1", link),
      targetId: "spy",
      hidden: false,
    });
    expect(answer).toMatchObject({ isError: true, reason: "gm_only" });
    expect(find("king").connections[2].gmOnly).toBe(true);
  });

  it("pages through more links than one answer can hold", async () => {
    const { call } = connect();
    find("king").connections = Array.from({ length: 400 }, (_, i) => ({
      target: i % 2 ? "duke" : "spy",
      type: "knows",
      label: `Link ${i}`,
    }));
    expect(
      (await call("get_entity", { id: "king" })).connectionsOmitted,
    ).toBeGreaterThan(0);
    const labels = [];
    let pages = 0;
    for (let offset = 0; offset !== undefined; pages++) {
      const page = await call("list_relationships", { id: "king", offset });
      labels.push(...page.relationships.map(({ label }) => label));
      offset = page.nextOffset;
    }
    expect(pages).toBeGreaterThan(1);
    // The duke also has one link to the king.
    expect(labels).toHaveLength(401);
    expect(new Set(labels).size).toBe(401);
  });

  it.each([
    ["update_relationship", {}],
    ["update_relationship", { relation: "parent_of" }],
    ["update_relationship", { relation: "enemy", direction: "from" }],
    ["update_relationship", { hidden: "yes" }],
    ["update_relationship", { label: "x", expectedVaultId: "other" }],
    ["delete_relationship", { label: "x" }],
    ["delete_relationship", { edgeId: "king-duke" }],
    ["delete_relationship", { revision: undefined }],
    ["list_relationships", { id: "" }],
    ["list_relationships", { id: "king", offset: -1 }],
    ["list_relationships", { id: "king", otherId: 4 }],
  ])("never sends %s with %j to the app", async (name, fields) => {
    const tokens = { edgeId: "e_" + "0".repeat(16), revision: "0".repeat(16) };
    const args = name.startsWith("list") ? {} : naming("r1", tokens);
    const answer = await connect().call(name, { ...args, ...fields });
    expect(answer.error).toMatchObject({ code: -32602 });
    expect(sent).toEqual([]);
  });

  it("says that there is no such entry", async () => {
    const answer = await connect().call("list_relationships", { id: "nobody" });
    expect(answer.isError).toBe(true);
    expect(answer.text).toContain("No entry with that ID");
  });

  describe("with more than one vault", () => {
    const resolve = (toolName, scope, expectedVaultId) =>
      resolveRelayScope({
        env: { MULTI_VAULT: "true", MULTI_VAULT_ENABLED: "true" },
        session: { client: { id: "c", canWrite: true } },
        grantsState: {
          version: 1,
          grants: ["a", "b"].map((vaultId) => ({
            grantId: `grant-${vaultId}`,
            vaultId,
            scope,
            expiresAt: Date.now() + 60_000,
          })),
        },
        activeVaultId: "a",
        sessionId: "s",
        clientId: "c",
        canWrite: true,
        toolName,
        expectedVaultId,
        protocolContractVersion: 2,
      });

    it.each(["update_relationship", "delete_relationship"])(
      "%s needs a read-write grant and the name of the vault",
      (name) => {
        expect(resolve(name, "read", "a").errorCode).toBe("insufficient_scope");
        expect(resolve(name, "read_write").errorCode).toBe(
          "expected_vault_required",
        );
        expect(resolve(name, "read_write", "b").ok).toBe(false);
        expect(resolve(name, "read_write", "a").ok).toBe(true);
      },
    );

    it("lists relationships with a read-only grant", () => {
      expect(resolve("list_relationships", "read").ok).toBe(true);
    });
  });
});
