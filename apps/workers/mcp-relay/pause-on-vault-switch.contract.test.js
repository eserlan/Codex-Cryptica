import { afterEach, describe, expect, it } from "vitest";
import {
  createRelayHarness,
  publishingFixture,
  startBackgroundRelay,
} from "./publishing-vault.harness.js";
import { PAUSED_MESSAGE } from "./paused.js";

const OTHER = "vault-secret-name";
const [{ id }] = publishingFixture.entities;
const writeCtx = (session) => ({
  auth: { scope: ["vault:read", "vault:write"] },
  props: { session, client: "client-1", canWrite: true },
});

// The real engine, relay and MCP handler together (#6645).
describe("opening another vault while ChatGPT is connected", () => {
  const h = createRelayHarness();
  afterEach(() => h.cleanup());

  it("refuses every tool with a clear message, then goes on without pairing", async () => {
    const vault = h.createVaultState();
    let open = publishingFixture.vaultId;
    vault.source.activeVaultId = () => open;
    const { bridge, pair } = h.startForegroundBridge(vault);
    const ctx = writeCtx(await pair());
    const read = () => h.callTool("get_entity", { id }, ctx);
    const before = structuredClone([...vault.entries]);
    expect(await read()).toMatchObject({ isError: false, body: { id } });

    open = OTHER;
    bridge.checkVault(OTHER);
    expect(await read()).toEqual({ isError: true, body: PAUSED_MESSAGE });
    const created = await h.callTool(
      "create_entity",
      { title: "Stray", requestId: "stray-1" },
      ctx,
    );
    expect(created).toEqual({
      isError: true,
      body: {
        status: "unavailable",
        message: "Nothing was changed. " + PAUSED_MESSAGE,
      },
    });
    const moved = await h.callTool(
      "move_entity",
      { id, newParentId: null, revision: "r1", requestId: "stray-move" },
      ctx,
    );
    expect(moved).toEqual(created);
    const preview = await h.callTool(
      "get_entity_image_preview",
      { entityId: id, imageId: "img" },
      ctx,
    );
    expect(preview).toMatchObject({
      isError: true,
      body: {
        status: "unavailable",
        errorCode: "vault_paused",
        reason: "vault_paused",
        message: PAUSED_MESSAGE,
      },
    });
    expect(JSON.stringify([created, preview])).not.toContain(OTHER);
    expect([...vault.entries]).toEqual(before);

    open = publishingFixture.vaultId;
    bridge.vaultReady();
    expect(await read()).toMatchObject({ isError: false, body: { id } });
    expect(
      await h.callTool(
        "create_entity",
        { title: "Stray", requestId: "stray-2" },
        ctx,
      ),
    ).toMatchObject({ isError: false, body: { status: "saved" } });
  });

  it("ends the connection when the vault is deleted while paused", async () => {
    const vault = h.createVaultState();
    const { bridge, pair } = h.startForegroundBridge(vault);
    const ctx = writeCtx(await pair());
    bridge.checkVault(OTHER);
    bridge.vaultDeleted(publishingFixture.vaultId);
    expect(bridge.state.endReason).toBe("vault-deleted");
    await expect
      .poll(async () => (await h.callTool("get_entity", { id }, ctx)).body)
      .toMatch(/has ended/);
  });

  it("is refused by the service worker too, and nothing is stored", async () => {
    const worker = await startBackgroundRelay(h, { paused: true });
    expect(await h.callTool("get_entity", { id }, worker.ctx)).toEqual({
      isError: true,
      body: PAUSED_MESSAGE,
    });
    expect(
      await h.callTool(
        "create_entity",
        { title: "Stray", requestId: "stray-3" },
        worker.ctx,
      ),
    ).toMatchObject({ isError: true, body: { status: "unavailable" } });
    // These can only be handled by the page, and are refused as quickly (#6658).
    const target = {
      entityId: id,
      expectedImageRevision: "a".repeat(64),
      requestId: "stray-4",
    };
    const startedAt = Date.now();
    for (const [name, args] of [
      ["detach_entity_image", { ...target, imageId: "img_1" }],
      ["update_entity_image", { ...target, imageId: "img_1", label: "Stray" }],
      ["add_entity_image", { ...target, transferId: "t1", role: "other" }],
    ])
      expect(await h.callTool(name, args, worker.ctx)).toEqual({
        isError: true,
        body: {
          outcome: "unavailable",
          code: "vault_paused",
          message: "Nothing was changed. " + PAUSED_MESSAGE,
        },
      });
    expect(
      await h.callTool(
        "get_entity_image_preview",
        { entityId: id, imageId: "img" },
        worker.ctx,
      ),
    ).toMatchObject({ isError: true, body: { errorCode: "vault_paused" } });
    expect(Date.now() - startedAt).toBeLessThan(5000);
    expect(worker.changes).toEqual([]);
    await h.cleanup();
    await worker.running;
  });
});
