import { describe, expect, it } from "vitest";
// Test only: checks the app's real answer against the real tool list.
// fallow-ignore-next-line boundary-violation
import { answerIfOutdated } from "chat-bridge-engine";
import { apiHandler } from "./mcp.js";

/** A relay session where the app answers everything with `answer`. */
async function rpc(method, params, answer = null, status = 200) {
  const env = {
    SESSIONS: {
      idFromName: (name) => name,
      get: () => ({
        fetch: async () => new Response(JSON.stringify(answer), { status }),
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
  const RELAY_ONLY = ["list_vaults", "get_active_vault", "switch_vault"];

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
});
