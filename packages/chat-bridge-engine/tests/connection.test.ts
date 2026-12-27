import { describe, expect, it, vi } from "vitest";
import { ChatBridgeConnection } from "../src/connection";
import type { BridgeSocket, BridgeState } from "../src/types";

const session = {
  browserKey: "key",
  pairingCode: "code",
  codeExpiresAt: 100,
  expiresAt: 1000,
};

function setup(reply: () => Promise<Response> = async () => json(session)) {
  let vault: string | null = "vault-a";
  let time = 0;
  const posts: { path: string; body: string }[] = [];
  const sockets: (BridgeSocket & { sent: string[]; closed: boolean })[] = [];
  const states: BridgeState[] = [];
  const readNote = vi.fn(async (id: string) => ({
    id,
    title: "Title",
    type: "note",
    aliases: [],
    content: vault ?? "",
    lore: "",
    hidden: false,
  }));
  const bridge = new ChatBridgeConnection({
    relayUrl: "https://relay.test",
    source: {
      activeVaultId: () => vault,
      findNotes: async () => [],
      connectionsOf: () => [],
      readNote,
    },
    now: () => time,
    onChange: (state) => states.push(state),
    fetch: async (url, init) => {
      const path = new URL(url).pathname;
      posts.push({ path, body: String(init.body) });
      return path === "/pair" ? reply() : new Response(null, { status: 204 });
    },
    createSocket: (url, protocols) => {
      expect(url).toBe("wss://relay.test/connect");
      expect(protocols).toEqual(["cc-relay", "key"]);
      const socket = {
        onmessage: null,
        onclose: null,
        sent: [] as string[],
        closed: false,
        send: (data: string) => void socket.sent.push(data),
        close: () => void (socket.closed = true),
      };
      sockets.push(socket);
      return socket;
    },
  });
  const receive = async (message: unknown, at = 0) => {
    sockets[at].onmessage?.({ data: JSON.stringify(message) });
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const pair = async () => {
    await bridge.start("password");
    await receive({ type: "state", client: null });
    await receive({ type: "state", client: "ChatGPT" });
  };
  return {
    bridge,
    posts,
    sockets,
    states,
    readNote,
    receive,
    pair,
    openVault: (id: string | null) => (vault = id),
    advanceTo: (at: number) => (time = at),
    revoked: () => posts.filter((post) => post.path === "/revoke").length,
  };
}
const json = (value: unknown) => Response.json(value);
const read = { type: "read", id: "1", name: "get_entity", value: "voice" };

describe("ChatBridgeConnection", () => {
  it("shows the code until a client pairs, then the client", async () => {
    const { bridge, receive, states } = setup();
    await bridge.start("password");
    await receive({ type: "state", client: null });
    expect(bridge.state).toMatchObject({
      status: "waiting-for-client",
      pairingCode: "code",
      grant: { vaultId: "vault-a", expiresAt: 1000 },
    });
    await receive({ type: "state", client: "ChatGPT" });
    expect(bridge.state).toMatchObject({
      status: "paired",
      client: "ChatGPT",
      pairingCode: null,
    });
    expect(states[0].status).toBe("connecting");
  });

  it("answers an entry and refuses an unknown tool", async () => {
    const { pair, receive, sockets } = setup();
    await pair();
    await receive(read);
    await receive({ ...read, id: "2", name: "update_entity" });
    expect(sockets[0].sent.map((data) => JSON.parse(data))).toEqual([
      { id: "1", text: expect.stringContaining('"voice"') },
      { id: "2", refused: true },
    ]);
  });

  it("ends and revokes when the vault changes", async () => {
    const { bridge, pair, openVault, receive, sockets, revoked } = setup();
    await pair();
    bridge.checkVault();
    bridge.checkVault("vault-a");
    expect(bridge.state.status).toBe("paired");
    openVault("vault-b");
    bridge.checkVault();
    expect(bridge.state).toMatchObject({
      status: "ended",
      endReason: "vault-changed",
      grant: null,
    });
    expect(sockets[0].closed).toBe(true);
    expect(revoked()).toBe(1);
    await receive(read);
    expect(sockets[0].sent).toEqual([]);
  });

  it("ends as another vault starts opening", async () => {
    const { bridge, pair } = setup();
    await pair();
    bridge.checkVault("vault-b");
    expect(bridge.state.endReason).toBe("vault-changed");
  });

  it("ends on a read after a vault change nobody reported", async () => {
    const { bridge, pair, openVault, receive, readNote, sockets } = setup();
    await pair();
    openVault("vault-b");
    await receive(read);
    expect(bridge.state.endReason).toBe("vault-changed");
    expect(readNote).not.toHaveBeenCalled();
    expect(sockets[0].sent).toEqual([]);
  });

  it("sends nothing when disconnected while a note loads", async () => {
    const { bridge, pair, receive, readNote, sockets } = setup();
    await pair();
    let finish = (_: unknown) => {};
    readNote.mockReturnValueOnce(new Promise((r) => (finish = r)) as never);
    await receive(read);
    bridge.disconnect();
    finish({ id: "voice", title: "T", content: "late" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sockets[0].sent).toEqual([]);
    expect(bridge.state.endReason).toBe("disconnected");
  });

  it("ends when the share expires or the connection drops", async () => {
    const expired = setup();
    await expired.pair();
    expired.advanceTo(1000);
    await expired.receive(read);
    expect(expired.bridge.state.endReason).toBe("expired");
    expect(expired.sockets[0].sent).toEqual([]);

    const dropped = setup();
    await dropped.pair();
    dropped.sockets[0].onclose?.();
    expect(dropped.bridge.state.endReason).toBe("connection-lost");
    expect(dropped.revoked()).toBe(1);
  });

  it("revokes a session that arrives after the user cancelled", async () => {
    let finish = (_: Response) => {};
    const { bridge, sockets, revoked } = setup(
      () => new Promise((resolve) => (finish = resolve)),
    );
    const starting = bridge.start("password");
    bridge.disconnect();
    finish(json(session));
    await starting;
    expect(sockets).toEqual([]);
    expect(revoked()).toBe(1);
    expect(bridge.state.endReason).toBe("disconnected");
  });

  it("does not share the new vault if it changed while connecting", async () => {
    const { bridge, sockets, revoked, openVault } = setup(async () => {
      openVault("vault-b");
      return json(session);
    });
    await bridge.start("password");
    expect(bridge.state.endReason).toBe("vault-changed");
    expect(sockets).toEqual([]);
    expect(revoked()).toBe(1);
  });

  it("explains why it could not start", async () => {
    const status = (code: number) => async () =>
      new Response(null, { status: code });
    for (const [reply, reason] of [
      [status(403), "refused"],
      [status(429), "rate-limited"],
      [() => Promise.reject(new Error("offline")), "unreachable"],
    ] as const) {
      const { bridge } = setup(reply);
      await bridge.start("password");
      expect(bridge.state).toMatchObject({
        status: "ended",
        endReason: reason,
      });
    }
  });

  it("needs an open vault", async () => {
    const { bridge, openVault, posts } = setup();
    openVault(null);
    await expect(bridge.start("p")).rejects.toThrow("Open a vault");
    expect(posts).toEqual([]);
  });
});
