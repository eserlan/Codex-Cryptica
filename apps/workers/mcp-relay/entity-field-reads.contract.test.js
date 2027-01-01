import { afterEach, describe, expect, it } from "vitest";
import { createRelayHarness } from "./publishing-vault.harness.js";

const cleanups = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()();
});

describe("get_entity_field MCP wire-layer contract (#6800)", () => {
  it("advertises get_entity_field in RW and RO grants and rejects invalid arguments", async () => {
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

      const rwTool = rwTools.find((t) => t.name === "get_entity_field");
      const roTool = roTools.find((t) => t.name === "get_entity_field");
      expect(rwTool).toBeDefined();
      expect(roTool).toBeDefined();
      expect(rwTool.annotations).toEqual({
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
      });
      expect(rwTool.inputSchema.required).toEqual(["id", "field"]);

      // Rejects offset + cursor together with -32602
      const both = await h.rpc(
        "tools/call",
        {
          name: "get_entity_field",
          arguments: {
            id: "pub-1",
            field: "content",
            offset: 0,
            cursor: "v2:abc",
          },
        },
        rwCtx,
      );
      expect(both.error?.code).toBe(-32602);

      // Rejects invalid field enum with -32602
      const badField = await h.rpc(
        "tools/call",
        {
          name: "get_entity_field",
          arguments: { id: "pub-1", field: "title" },
        },
        rwCtx,
      );
      expect(badField.error?.code).toBe(-32602);

      // Rejects limit > 32000 with -32602
      const badLimit = await h.rpc(
        "tools/call",
        {
          name: "get_entity_field",
          arguments: { id: "pub-1", field: "content", limit: 32_001 },
        },
        rwCtx,
      );
      expect(badLimit.error?.code).toBe(-32602);
    } finally {
      bridge.disconnect();
    }
  });

  it("reconstructs a truncated field losslessly through the relay and unlocks update_entity", async () => {
    const h = createRelayHarness();
    cleanups.push(h.cleanup);
    const vault = h.createVaultState();

    // Create a long entity whose content is truncated by get_entity (due to
    // double-JSON escaping) while remaining within update_entity's 32k body cap.
    const longContent = `${'{"scene":"🎲\\"\\\\"}\n'.repeat(1600)}TRAILING-CONTENT-SENTINEL`;
    const targetId = Array.from(vault.entries.keys())[0];
    const entry = vault.entries.get(targetId);
    entry.content = longContent;

    const { bridge, pair } = h.startForegroundBridge(vault, { canWrite: true });
    const session = await pair();
    const rwCtx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session, client: "client-1", canWrite: true },
    };

    try {
      // 1. get_entity truncates the long field
      const entityRes = await h.rpc(
        "tools/call",
        { name: "get_entity", arguments: { id: targetId } },
        rwCtx,
      );
      const entity = JSON.parse(entityRes.result.content[0].text);
      expect(entity.truncated).toBe(true);
      expect(entity.text).not.toContain("TRAILING-CONTENT-SENTINEL");

      // 2. Paginate content losslessly from offset 0 via get_entity_field
      let reconstructed = "";
      let cursor;
      let lastPage;
      let pages = 0;
      do {
        const args =
          cursor === undefined
            ? { id: targetId, field: "content", offset: 0, limit: 15_000 }
            : { id: targetId, field: "content", cursor, limit: 15_000 };
        const res = await h.rpc(
          "tools/call",
          { name: "get_entity_field", arguments: args },
          rwCtx,
        );
        expect(res.result.isError).not.toBe(true);
        lastPage = JSON.parse(res.result.content[0].text);
        reconstructed += lastPage.chunk;
        cursor = lastPage.nextCursor;
        pages++;
      } while (lastPage.hasMore);

      expect(pages).toBeGreaterThan(1);
      expect(reconstructed).toBe(longContent);
      expect(lastPage.complete).toBe(true);
      expect(lastPage.revision).toBeTruthy();

      // 3. The full-field proof revision unlocks update_entity for content
      const updatedBody = `${reconstructed}\n\n## Epilogue`;
      const updateRes = await h.rpc(
        "tools/call",
        {
          name: "update_entity",
          arguments: {
            id: targetId,
            field: "content",
            body: updatedBody,
            revision: lastPage.revision,
            requestId: "req-field-proof-1",
          },
        },
        rwCtx,
      );
      expect(updateRes.result.isError).not.toBe(true);
      expect(vault.entries.get(targetId).content).toBe(updatedBody);
    } finally {
      bridge.disconnect();
    }
  });
});
