import { describe, expect, it } from "vitest";
// Test only: cross-layer contract test coupling the real relay MCP handler
// with the real chat-bridge-engine answerCommand + NoteEdits logic.
// fallow-ignore-next-line boundary-violation
import { answerCommand } from "../../../packages/chat-bridge-engine/src/answer.ts";
import { apiHandler } from "./mcp.js";

function createLongFixture() {
  const paragraph = (label, idx) =>
    `## ${label} Section ${idx}\n` +
    `The upstream bell rings at dusk 🔔 — "listen closely" & check the ledge 🏮.\n` +
    `Details: ${"copper-clapper ".repeat(40)}\n\n`;
  const content =
    Array.from({ length: 18 }, (_, i) => paragraph("Content", i + 1)).join("") +
    "TRAILING_CONTENT_SENTINEL_BELL_END 🔔";
  const gmOnlyLore =
    Array.from({ length: 18 }, (_, i) => paragraph("GM Secret", i + 1)).join(
      "",
    ) + "TRAILING_LORE_SENTINEL_SECRET_END 🗝️";
  return { content, gmOnlyLore };
}

function createHarness({ hidden = false, contractVersion = 1 } = {}) {
  const fixture = createLongFixture();
  const state = {
    note: {
      id: "the-upstream-bell",
      title: "The Upstream Bell",
      type: "Adventure",
      content: fixture.content,
      lore: fixture.gmOnlyLore,
      connections: [],
      labels: ["adventure"],
      aliases: [],
      hidden,
      status: "published",
    },
  };
  const env = {
    MULTI_VAULT_ENABLED: contractVersion === 2 ? "true" : "false",
    SESSIONS: {
      idFromName: (name) => name,
      get: () => ({
        fetch: async (reqUrl, init) => {
          const url = new URL(typeof reqUrl === "string" ? reqUrl : reqUrl.url);
          if (url.pathname === "/scope" || url.pathname === "/resolve-scope") {
            return Response.json({
              ok: true,
              envelope:
                contractVersion === 2
                  ? {
                      contractVersion: 2,
                      vaultId: "vault-a",
                      grantId: "grant-a",
                    }
                  : null,
            });
          }
          const body = JSON.parse(init?.body ? init.body : await reqUrl.text());
          const command = body.command ?? {
            name: body.name,
            value: body.value,
          };
          const grant = {
            vaultId: "vault-a",
            expiresAt: Date.now() + 60_000,
            aiAllowed: true,
          };
          const source = {
            activeVaultId: () => "vault-a",
            aiAllowed: () => true,
            readNote: async (id) =>
              id === state.note.id ? { ...state.note } : null,
            connectionsOf: () => [],
            search: () => [],
            allNotes: () => [{ ...state.note }],
          };
          const answer = await answerCommand(command, grant, source, () =>
            Date.now(),
          );
          if (answer === null || answer === undefined) {
            return new Response(null, { status: 404 });
          }
          return new Response(answer, { status: 200 });
        },
      }),
    },
  };

  async function rpc(method, params = {}, { canWrite = true } = {}) {
    const scope = canWrite ? ["vault:read", "vault:write"] : ["vault:read"];
    const request = new Request("https://relay.test/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const response = await apiHandler.fetch(request, env, {
      auth: { scope },
      props: { session: "sess-1", client: "client-1", canWrite },
    });
    return response.json();
  }

  return { state, fixture, rpc };
}

describe("get_entity_field relay cross-layer contract (#6800)", () => {
  it("exposes get_entity_field on both read-only and read-write grants", async () => {
    const { rpc } = createHarness();
    const ro = await rpc("tools/list", {}, { canWrite: false });
    const rw = await rpc("tools/list", {}, { canWrite: true });
    const roNames = ro.result.tools.map((t) => t.name);
    const rwNames = rw.result.tools.map((t) => t.name);

    expect(roNames).toContain("get_entity_field");
    expect(roNames).not.toContain("update_entity");
    expect(rwNames).toContain("get_entity_field");
    expect(rwNames).toContain("update_entity");
  });

  it("rejects invalid arguments at the relay boundary", async () => {
    const { rpc } = createHarness();
    const both = await rpc("tools/call", {
      name: "get_entity_field",
      arguments: {
        id: "the-upstream-bell",
        field: "content",
        offset: 0,
        cursor: "v2:abc",
      },
    });
    expect(both.error?.code).toBe(-32602);

    const badField = await rpc("tools/call", {
      name: "get_entity_field",
      arguments: { id: "the-upstream-bell", field: "title" },
    });
    expect(badField.error?.code).toBe(-32602);

    const badLimit = await rpc("tools/call", {
      name: "get_entity_field",
      arguments: { id: "the-upstream-bell", field: "content", limit: 32_001 },
    });
    expect(badLimit.error?.code).toBe(-32602);
  });

  it("reconstructs long content and gmOnlyLore byte-for-byte with surrogate safety", async () => {
    const { rpc, fixture } = createHarness({ hidden: true });

    for (const field of ["content", "gmOnlyLore"]) {
      let cursor;
      let rebuilt = "";
      let pages = 0;
      let lastPage;
      do {
        const res = await rpc("tools/call", {
          name: "get_entity_field",
          arguments: {
            id: "the-upstream-bell",
            field,
            limit: 4000,
            ...(cursor ? { cursor } : { offset: 0 }),
          },
        });
        expect(res.result.isError, res.result.content[0].text).toBeFalsy();
        lastPage = JSON.parse(res.result.content[0].text);
        expect(lastPage.hiddenFromPlayers).toBe(true);
        rebuilt += lastPage.chunk;
        cursor = lastPage.nextCursor;
        pages += 1;
      } while (lastPage.hasMore);

      expect(pages).toBeGreaterThan(1);
      expect(lastPage.complete).toBe(true);
      expect(rebuilt).toBe(fixture[field]);
    }
  });

  it("detects concurrent edits with stale_revision and leaks zero note text", async () => {
    const { rpc, state } = createHarness();
    const first = await rpc("tools/call", {
      name: "get_entity_field",
      arguments: {
        id: "the-upstream-bell",
        field: "gmOnlyLore",
        offset: 0,
        limit: 4000,
      },
    });
    const page1 = JSON.parse(first.result.content[0].text);
    expect(page1.hasMore).toBe(true);

    // Concurrent edit between pages
    state.note = {
      ...state.note,
      lore: state.note.lore + "\nNEW_SECRET_LINE",
    };

    const second = await rpc("tools/call", {
      name: "get_entity_field",
      arguments: {
        id: "the-upstream-bell",
        field: "gmOnlyLore",
        cursor: page1.nextCursor,
        limit: 4000,
      },
    });
    expect(second.result.isError).toBe(true);
    const body = JSON.parse(second.result.content[0].text);
    expect(body.errorCode).toBe("stale_revision");
    expect(JSON.stringify(body)).not.toContain("NEW_SECRET_LINE");
  });
});
