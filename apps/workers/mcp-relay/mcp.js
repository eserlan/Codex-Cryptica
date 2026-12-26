import { fixture } from "./relay.js";
const tools = ["search_entities", "get_entity"].map((name, i) => {
  const key = i ? "id" : "query";
  return {
    name,
    description: i
      ? "Read a synthetic publishing note by ID"
      : "Search synthetic notes by title",
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
    inputSchema: {
      type: "object",
      properties: { [key]: { type: "string", minLength: 1, maxLength: 100 } },
      required: [key],
      additionalProperties: false,
    },
  };
});
export const apiHandler = {
  async fetch(r, env, ctx) {
    if (!ctx.auth?.scope.includes("vault:read") || ctx.props?.fixture !== true)
      return new Response(null, { status: 403 });
    if (r.method !== "POST")
      return new Response(null, { status: 405, headers: { Allow: "POST" } });
    if (!r.headers.get("Content-Type")?.startsWith("application/json"))
      return new Response(null, { status: 415 });
    const msg = await r.json().catch(() => null);
    if (msg?.jsonrpc !== "2.0" || typeof msg.method !== "string")
      return new Response(null, { status: 400 });
    const { method, id, params } = msg;
    if (id === undefined) return new Response(null, { status: 202 });
    const reply = (result) => Response.json({ jsonrpc: "2.0", id, result });
    const invalid = (code, message) =>
      Response.json({ jsonrpc: "2.0", id, error: { code, message } });
    if (method === "initialize")
      return reply({
        protocolVersion: ["2025-03-26", "2025-06-18", "2025-11-25"].includes(
          params?.protocolVersion,
        )
          ? params.protocolVersion
          : "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "cc-synthetic-relay", version: "0.1.0" },
      });
    if (method === "ping") return reply({});
    if (method === "tools/list") return reply({ tools });
    if (method !== "tools/call") return invalid(-32601, "Unknown method");
    const tool = tools.find((t) => t.name === params?.name);
    if (!tool) return invalid(-32602, "Unknown tool");
    const key = tool.inputSchema.required[0],
      args = params.arguments;
    if (
      !args ||
      Object.keys(args).length !== 1 ||
      typeof args[key] !== "string" ||
      !args[key].trim() ||
      args[key].length > 100
    )
      return invalid(-32602, "Invalid arguments");
    const error = () =>
      reply({
        isError: true,
        content: [{ type: "text", text: "Note or browser unavailable" }],
      });
    if (tool.name === "get_entity" && args.id !== "voice") return error();
    const response = await fixture(env).fetch("https://relay/read", {
      method: "POST",
      body: JSON.stringify({ name: tool.name, value: args[key] }),
    });
    if (!response.ok) return error();
    return reply({ content: [{ type: "text", text: await response.text() }] });
  },
};
