import { afterEach, describe, expect, it } from "vitest";
import {
  createRelayHarness,
  publishingFixture,
  startBackgroundRelay,
} from "./publishing-vault.harness.js";
import { claimSession, openSession, revokeSession } from "./relay.js";

// The app ends the pairing that held a browser's background slot (#6588). Its
// own side of this is in chat-bridge-background.contract.test.ts.
describe("ending the older of two pairings", () => {
  const h = createRelayHarness();
  afterEach(() => h.cleanup());

  it("tells its client to pair again, and still answers the newer one", async () => {
    const older = await openSession(h.env);
    const session = await claimSession(h.env, older.pairingCode, {
      id: "older-client",
      name: "ChatGPT",
      canWrite: true,
    });
    const olderCtx = {
      auth: { scope: ["vault:read"] },
      props: { session, client: "older-client", canWrite: true },
    };
    const newer = await startBackgroundRelay(h);
    const [{ id }] = publishingFixture.entities;

    await revokeSession(h.env, older.browserKey);

    expect(await h.callTool("get_entity", { id }, olderCtx)).toEqual({
      isError: true,
      body: "This connection has ended. Pair again from Codex Cryptica.",
    });
    expect(await h.callTool("get_entity", { id }, newer.ctx)).toMatchObject({
      isError: false,
      body: { id },
    });
    await h.cleanup();
    await newer.running;
  });
});
