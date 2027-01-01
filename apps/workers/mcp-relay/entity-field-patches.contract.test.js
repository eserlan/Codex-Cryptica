import { afterEach, describe, expect, it } from "vitest";
import { createRelayHarness } from "./publishing-vault.harness.js";

const cleanups = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()();
});

describe("patch_entity_field MCP wire-layer contract (#6801)", () => {
  it("advertises patch_entity_field only in RW grants and rejects invalid arguments", async () => {
    const h = createRelayHarness();
    cleanups.push(h.cleanup);
    const vault = h.createVaultState();
    const { bridge, pair } = h.startForegroundBridge(vault, { canWrite: true });
    const session = await pair();
    const rwCtx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session, client: "client-1", canWrite: true },
    };
    const roCtx = {
      auth: { scope: ["vault:read"] },
      props: { session, client: "client-1", canWrite: false },
    };

    try {
      const rwTools = (await h.rpc("tools/list", {}, rwCtx)).result.tools;
      const roTools = (await h.rpc("tools/list", {}, roCtx)).result.tools;

      const rwTool = rwTools.find((t) => t.name === "patch_entity_field");
      expect(rwTool).toBeDefined();
      expect(
        roTools.find((t) => t.name === "patch_entity_field"),
      ).toBeUndefined();
      expect(rwTool.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: false,
      });

      // Rejects replaceAll without expectedMatches with -32602
      const missingCount = await h.rpc(
        "tools/call",
        {
          name: "patch_entity_field",
          arguments: {
            id: "pub-1",
            revision: "rev-1",
            requestId: "req-1",
            field: "content",
            edits: [{ find: "a", replace: "b", replaceAll: true }],
          },
        },
        rwCtx,
      );
      expect(missingCount.error?.code).toBe(-32602);

      // Rejects empty edits array with -32602
      const emptyEdits = await h.rpc(
        "tools/call",
        {
          name: "patch_entity_field",
          arguments: {
            id: "pub-1",
            revision: "rev-1",
            requestId: "req-2",
            field: "content",
            edits: [],
          },
        },
        rwCtx,
      );
      expect(emptyEdits.error?.code).toBe(-32602);
    } finally {
      bridge.disconnect();
    }
  });

  it("applies targeted patches end-to-end through the relay, returns updated revision, and replays retries", async () => {
    const h = createRelayHarness();
    cleanups.push(h.cleanup);
    const vault = h.createVaultState();
    const targetId = Array.from(vault.entries.keys())[0];
    const entry = vault.entries.get(targetId);
    entry.content =
      "# Upstream Bell\n\nA silver bell rings. Another silver bell echoes.\n\nKeep [[Millbridge]] intact.";

    const { bridge, pair } = h.startForegroundBridge(vault, { canWrite: true });
    const session = await pair();
    const rwCtx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session, client: "client-1", canWrite: true },
    };

    try {
      const entityRes = await h.rpc(
        "tools/call",
        { name: "get_entity", arguments: { id: targetId } },
        rwCtx,
      );
      const entity = JSON.parse(entityRes.result.content[0].text);

      const patchArgs = {
        id: targetId,
        revision: entity.revision,
        requestId: "req-patch-e2e-1",
        field: "content",
        edits: [
          {
            find: "silver bell",
            replace: "iron lantern",
            replaceAll: true,
            expectedMatches: 2,
          },
        ],
      };

      const patchRes = await h.rpc(
        "tools/call",
        { name: "patch_entity_field", arguments: patchArgs },
        rwCtx,
      );
      expect(patchRes.result.isError).not.toBe(true);
      const saved = JSON.parse(patchRes.result.content[0].text);
      expect(saved.status).toBe("saved");
      expect(saved.editsApplied).toBe(1);
      expect(saved.replacements).toBe(2);
      expect(saved.revision).toBeTruthy();
      expect(saved.revision).not.toBe(entity.revision);
      expect(vault.entries.get(targetId).content).toBe(
        "# Upstream Bell\n\nA iron lantern rings. Another iron lantern echoes.\n\nKeep [[Millbridge]] intact.",
      );

      // Idempotent retry replays the same saved response
      const retryRes = await h.rpc(
        "tools/call",
        { name: "patch_entity_field", arguments: patchArgs },
        rwCtx,
      );
      expect(JSON.parse(retryRes.result.content[0].text)).toEqual(saved);
    } finally {
      bridge.disconnect();
    }
  });

  it.each([
    [503, "unavailable", "tab_offline"],
    [504, "unknown", undefined],
  ])(
    "directs a patch caller to reread its affected field after %i",
    async (status, outcome, code) => {
      const h = createRelayHarness();
      cleanups.push(h.cleanup);
      const vault = h.createVaultState();
      const { bridge, pair } = h.startForegroundBridge(vault, {
        canWrite: true,
      });
      const session = await pair();
      const originalGet = h.env.SESSIONS.get;
      h.env.SESSIONS.get = (id) => {
        const sessionObject = originalGet(id);
        return {
          fetch: (input, init) => {
            const url = typeof input === "string" ? input : input.url;
            if (new URL(url).pathname === "/read") {
              return Promise.resolve(new Response(null, { status }));
            }
            return sessionObject.fetch(input, init);
          },
        };
      };

      try {
        const reply = await h.rpc(
          "tools/call",
          {
            name: "patch_entity_field",
            arguments: {
              id: "pub-1",
              revision: "rev-1",
              requestId: `req-patch-${status}`,
              field: "gmOnlyLore",
              edits: [{ find: "old secret", replace: "new secret" }],
            },
          },
          {
            auth: { scope: ["vault:read", "vault:write"] },
            props: { session, client: "client-1", canWrite: true },
          },
        );

        expect(reply.result.isError).toBe(true);
        expect(JSON.parse(reply.result.content[0].text)).toMatchObject({
          outcome,
          ...(code ? { code } : {}),
          message: expect.stringContaining(
            "get_entity_field for entry pub-1 and field gmOnlyLore before retrying",
          ),
        });
      } finally {
        h.env.SESSIONS.get = originalGet;
        bridge.disconnect();
      }
    },
  );
});
