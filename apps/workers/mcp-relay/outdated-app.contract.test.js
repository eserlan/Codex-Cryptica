import { describe, expect, it } from "vitest";
// Test only: checks the app's real answer against the real tool list.
// fallow-ignore-next-line boundary-violation
import { answerIfOutdated, CLIENT_CAPABILITIES } from "chat-bridge-engine";
import { diagnosticHeaders, hasRequiredCapability } from "./client-meta.js";
import { apiHandler } from "./mcp.js";

/** A relay session where the app answers everything with `answer`. */
async function rpc(method, params, answer = null, status = 200, headers = {}) {
  const env = {
    SESSIONS: {
      idFromName: (name) => name,
      get: () => ({
        fetch: async () =>
          new Response(JSON.stringify(answer), { status, headers }),
      }),
    },
  };
  const request = new Request("https://relay.test/mcp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const response = await apiHandler.fetch(request, env, {
    auth: { scope: ["vault:read", "vault:write"] },
    props: { session: "session", client: "client", canWrite: true },
  });
  return (await response.json()).result;
}

describe("an app that is older than the relay", () => {
  // These are answered by the relay itself.
  const RELAY_ONLY = [
    "get_vault_context",
    "list_vaults",
    "get_active_vault",
    "switch_vault",
  ];

  it("is never suspected for a tool that this version offers", async () => {
    const { tools } = await rpc("tools/list");
    const names = tools
      .map(({ name }) => name)
      .filter((name) => !RELAY_ONLY.includes(name));
    expect(names).toContain("update_entity_aliases");
    expect(names.filter((name) => answerIfOutdated(name))).toEqual([]);
  });

  it.each([
    ["audit_vault", {}],
    [
      "update_entity_aliases",
      { id: "edith", revision: "r", requestId: "1", add: ["Edie"] },
    ],
  ])("reaches the chat as an error from %s", async (name, args) => {
    const answer = answerIfOutdated("tool_from_the_future");
    const result = await rpc("tools/call", { name, arguments: args }, answer);
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text)).toEqual(answer);
  });

  // Versions from before `app_outdated` only refuse, which the relay sees as 404.
  const refusal = async (name, args) => {
    const params = { name, arguments: args };
    const { isError, content } = await rpc("tools/call", params, null, 404);
    expect(isError).toBe(true);
    return content[0].text;
  };

  it.each([
    ["get_subgraph", { roots: ["tavern"] }],
    ["analyze_graph", { sections: ["orphans"], limit: 50 }],
    ["audit_vault", { categories: ["zeroConnections"], limit: 25 }],
    ["search_entities", { maxConnections: 0, draftPolicy: "exclude" }],
    ["list_labels", {}],
  ])("suggests a reload when %s is refused", async (name, args) => {
    const text = await refusal(name, args);
    expect(text).toContain("reload every open Codex Cryptica tab");
    expect(text).not.toContain("No entry with that ID");
  });

  it.each(["get_entity", "list_entity_images"])(
    "still says that the entry is missing when %s is refused",
    async (name) => {
      expect(await refusal(name, { id: "nobody" })).toBe(
        "No entry with that ID, or it could not be read.",
      );
    },
  );

  it("keeps client-meta required capabilities in parity with chat-bridge-engine CLIENT_CAPABILITIES", () => {
    const advertised = {
      protocolVersion: 2,
      clientVersion: "0.40.1+test",
      capabilities: [...CLIENT_CAPABILITIES],
    };
    for (const cmd of [
      "search_entities",
      "audit_vault",
      "analyze_graph",
      "get_subgraph",
      "list_labels",
    ]) {
      expect(hasRequiredCapability(advertised, cmd)).toBe(true);
    }
  });

  it.each([
    ["list_relationships", "list_relationships"],
    ["update_relationship", "edit_relationships"],
    ["delete_relationship", "edit_relationships"],
  ])("prefers a tab that can do %s", (name, needed) => {
    const withCapabilities = (capabilities) =>
      hasRequiredCapability({ protocolVersion: 2, capabilities }, name);
    expect(withCapabilities([...CLIENT_CAPABILITIES])).toBe(true);
    expect(
      withCapabilities(CLIENT_CAPABILITIES.filter((cap) => cap !== needed)),
    ).toBe(false);
  });

  it("surfaces safe X-CC-* diagnostics on 404 vault-wide refusals and 503 timeouts", async () => {
    const headers404 = diagnosticHeaders({
      responder: "foreground",
      meta: { protocolVersion: 0, clientVersion: null },
      reason: "legacy_refusal",
    });
    const res404 = await rpc(
      "tools/call",
      { name: "analyze_graph", arguments: { sections: ["orphans"] } },
      null,
      404,
      headers404,
    );
    expect(res404.isError).toBe(true);
    expect(JSON.parse(res404.content[0].text)).toMatchObject({
      status: "unavailable",
      errorCode: "legacy_refusal",
      diagnostics: {
        responder: "foreground",
        protocolVersion: 0,
        reason: "legacy_refusal",
      },
    });

    const headers503 = diagnosticHeaders({
      responder: "none",
      meta: { protocolVersion: 2, clientVersion: "0.40.1+abc" },
      reason: "no_capable_responder",
    });
    const res503 = await rpc(
      "tools/call",
      { name: "search_entities", arguments: { maxConnections: 0 } },
      null,
      503,
      headers503,
    );
    expect(res503.isError).toBe(true);
    expect(JSON.parse(res503.content[0].text)).toMatchObject({
      status: "unavailable",
      errorCode: "vault_unavailable",
      diagnostics: {
        responder: "none",
        protocolVersion: 2,
        clientVersion: "0.40.1+abc",
        reason: "no_capable_responder",
      },
    });
  });
});
