import { afterEach, describe, expect, it, vi } from "vitest";
import { computeImageRevision } from "schema";
import { ChatBridgeConnection } from "../src/connection";
import type { CommitNote } from "../src/edits";
import { InMemoryTransferSessionStore } from "../src/image-transfers";
import type {
  BridgeDependencies,
  BridgeSocket,
  BridgeState,
  SavedShare,
} from "../src/types";

const session = {
  browserKey: "key",
  pairingCode: "code",
  codeExpiresAt: 100,
  expiresAt: 1000,
};

const prove = async () => ({ turnstile: "token" });

function setup(
  reply: () => Promise<Response> = async () => json(session),
  more: Partial<BridgeDependencies> = {},
) {
  let vault: string | null = "vault-a";
  let time = 0;
  const posts: { path: string; body: string }[] = [];
  const sockets: (BridgeSocket & { sent: string[]; closed: boolean })[] = [];
  const states: BridgeState[] = [];
  const saved: (SavedShare | null)[] = [];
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
    ...more,
    relayUrl: "https://relay.test",
    source: more.source ?? {
      activeVaultId: () => vault,
      findNotes: async () => [],
      connectionsOf: () => [],
      readNote,
    },
    now: () => time,
    onChange: (state) => states.push(state),
    remember: (share) => saved.push(share),
    fetch:
      more.fetch ??
      (async (url, init) => {
        const path = new URL(url).pathname;
        posts.push({ path, body: String(init.body) });
        return path === "/pair" ? reply() : new Response(null, { status: 204 });
      }),
    createSocket: (url, protocols) => {
      const parsed = new URL(url);
      expect(parsed.origin + parsed.pathname).toBe("wss://relay.test/connect");
      expect(parsed.searchParams.get("pv")).toBe("2");
      expect(protocols).toEqual(["cc-relay", "key"]);
      const socket = {
        url,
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
    await bridge.start(prove);
    await receive({ type: "state", client: null });
    await receive({ type: "state", client: "ChatGPT" });
  };
  return {
    bridge,
    posts,
    sockets,
    states,
    saved,
    readNote,
    receive,
    pair,
    openVault: (id: string | null) => (vault = id),
    advanceTo: (at: number) => (time = at),
    revoked: () => posts.filter((post) => post.path === "/revoke").length,
  };
}
const until = async (isDone: () => boolean) => {
  for (let i = 0; i < 100 && !isDone(); i++)
    await new Promise((resolve) => setTimeout(resolve, 1));
};
const json = (value: unknown, status = 200) => Response.json(value, { status });
const read = { type: "read", id: "1", name: "get_entity", value: "voice" };

describe("ChatBridgeConnection", () => {
  afterEach(() => vi.useRealTimers());

  it("shows the code until a client pairs, then the client", async () => {
    const { bridge, receive, states } = setup();
    await bridge.start(prove);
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

  it("asks for a reload when the relay knows a newer tool", async () => {
    const { pair, receive, sockets } = setup();
    await pair();
    await receive({ ...read, name: "tool_from_the_future", value: "{}" });
    await receive({ ...read, id: "2", name: "awake", value: "" });
    const [answer, probe] = sentTo(sockets[0]);
    expect(JSON.parse(answer.text)).toMatchObject({
      status: "unavailable",
      errorCode: "app_outdated",
    });
    expect(probe).toEqual({ id: "2", refused: true });
  });

  it("answers an entry and refuses a change without write access", async () => {
    const { pair, receive, sockets } = setup();
    await pair();
    await receive(read);
    await receive({ ...read, id: "2", name: "update_entity" });
    expect(sockets[0].sent.map((data) => JSON.parse(data))).toEqual([
      { id: "1", text: expect.stringContaining('"voice"') },
      { id: "2", refused: true },
    ]);
  });

  it("finishes waiting work before it reads, but not for a probe", async () => {
    let finish = () => {};
    const beforeReply = vi.fn(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const { pair, receive, readNote, sockets } = setup(undefined, {
      beforeReply,
    });
    await pair();
    await receive({ ...read, id: "0", name: "awake", value: "" });
    expect(beforeReply).not.toHaveBeenCalled();
    await receive(read);
    expect(readNote).not.toHaveBeenCalled();
    finish();
    await until(() => sentTo(sockets[0]).some(({ id }) => id === "1"));
    expect(readNote).toHaveBeenCalledOnce();
  });

  it("answers paused when another vault opened while it waited", async () => {
    const test = setup(undefined, {
      beforeReply: async () => test.openVault("vault-b"),
    });
    await test.pair();
    await test.receive(read);
    expect(test.readNote).not.toHaveBeenCalled();
    expect(sentTo(test.sockets[0])).toEqual([paused]);
  });

  it("rechecks a downgraded local grant before foreground writes", async () => {
    let writeAllowed = true;
    const commitNote = vi.fn(async () => "saved");
    const { pair, receive, sockets } = setup(undefined, {
      isGrantAllowed: (_share, write) => !write || writeAllowed,
      commitNote: commitNote as unknown as CommitNote,
    });
    await pair();
    await receive(read);
    writeAllowed = false;
    await receive({ ...read, id: "2", name: "update_entity", value: "{}" });
    expect(sentTo(sockets[0]).at(-1)).toEqual({ id: "2", refused: true });
    expect(commitNote).not.toHaveBeenCalled();
  });

  const paused = { id: "1", refused: true, paused: true };
  const sentTo = (socket: { sent: string[] }) =>
    socket.sent.map((data) => JSON.parse(data)).filter((data) => data.id);

  it("pauses in another vault, and goes on once its own has loaded", async () => {
    const { bridge, pair, openVault, receive, readNote, sockets, ...rest } =
      setup();
    await pair();
    bridge.checkVault("vault-a");
    expect(bridge.state.paused).toBeUndefined();

    // Reported before the vault itself changes.
    bridge.checkVault("vault-b");
    await receive(read);
    openVault("vault-b");
    await receive(read);
    bridge.vaultReady();
    await receive({ ...read, name: "update_entity" });
    expect(bridge.state).toMatchObject({ paused: true, status: "paired" });
    expect(readNote).not.toHaveBeenCalled();
    expect(sentTo(sockets[0])).toEqual([paused, paused, paused]);
    // Nor may the relay keep an image of the shared vault.
    expect(sockets[0].sent.slice(0, 2).map((data) => JSON.parse(data))).toEqual(
      [
        { type: "revoke_direct_image_transfer" },
        { type: "revoke_outbound_image_export" },
      ],
    );

    // Open again, but its entries are still loading.
    openVault("vault-a");
    bridge.checkVault("vault-a");
    await receive(read);
    expect(sentTo(sockets[0]).at(-1)).toEqual(paused);

    bridge.vaultReady();
    expect(bridge.state.paused).toBeUndefined();
    await receive(read);
    expect(sentTo(sockets[0]).at(-1).text).toContain("vault-a");
    expect(sockets).toHaveLength(1);
    expect(rest.revoked()).toBe(0);
    expect(rest.saved).not.toContain(null);
  });

  it("notices a vault change that nobody reported", async () => {
    const { bridge, pair, openVault, receive, readNote, sockets } = setup();
    await pair();
    openVault("vault-b");
    await receive(read);
    expect(bridge.state.paused).toBe(true);
    expect(readNote).not.toHaveBeenCalled();
    expect(sentTo(sockets[0])).toEqual([paused]);
  });

  it.each([
    read,
    { ...read, name: "list_relationships", value: '{"id":"voice"}' },
  ])("never sends what loaded across a switch: $name", async (command) => {
    const { bridge, pair, openVault, receive, readNote, sockets } = setup();
    await pair();
    let finish = (_: unknown) => {};
    readNote.mockReturnValueOnce(new Promise((r) => (finish = r)) as never);
    await receive(command);
    await until(() => readNote.mock.calls.length === 1);
    openVault("vault-b");
    bridge.checkVault();
    openVault("vault-a");
    bridge.vaultReady();
    finish({ id: "voice", title: "Other vault", aliases: [], content: "" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sentTo(sockets[0])).toEqual([paused]);
  });

  it("neither saves nor reports a write that a switch interrupted", async () => {
    let isCurrent = () => true;
    let finish = (_: string) => {};
    const commitNote = vi.fn((_before, _edit, current: () => boolean) => {
      isCurrent = current;
      return new Promise<string>((resolve) => (finish = resolve));
    });
    const { bridge, receive, openVault, sockets, readNote } = setup(undefined, {
      commitNote: commitNote as unknown as CommitNote,
    });
    await bridge.start(prove);
    await receive({ type: "state", client: "ChatGPT", canWrite: true });
    await receive(read);
    await until(() => sentTo(sockets[0]).length === 1);
    const { revision } = JSON.parse(sentTo(sockets[0])[0].text);
    await receive({
      type: "read",
      id: "2",
      name: "update_entity",
      value: JSON.stringify({
        id: "voice",
        field: "content",
        body: "New",
        revision,
        requestId: "r1",
      }),
    });
    await until(() => commitNote.mock.calls.length === 1);
    expect(isCurrent()).toBe(true);
    openVault("vault-b");
    bridge.checkVault();
    openVault("vault-a");
    bridge.vaultReady();
    expect(isCurrent()).toBe(false);
    finish("unavailable");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sentTo(sockets[0])).toHaveLength(1);
    expect(readNote).toHaveBeenCalled();
  });

  it("still ends while paused: by the user, a deletion or expiry", async () => {
    for (const [end, endReason] of [
      ["user", "disconnected"],
      ["deletion", "vault-deleted"],
      ["expiry", "expired"],
    ]) {
      const { bridge, pair, receive, sockets, saved, ...rest } = setup();
      await pair();
      bridge.checkVault("vault-b");
      bridge.vaultDeleted("vault-b");
      expect(bridge.state.paused).toBe(true);
      if (end === "user") bridge.disconnect();
      if (end === "deletion") bridge.vaultDeleted("vault-a");
      if (end === "expiry") {
        rest.advanceTo(1000);
        await receive(read);
      }
      expect(bridge.state).toMatchObject({ status: "ended", endReason });
      expect(bridge.state.paused).toBeUndefined();
      expect(sentTo(sockets[0])).toEqual([]);
      expect(saved.at(-1)).toBeNull();
      expect(rest.revoked()).toBe(1);
    }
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

  it("ends when the share expires", async () => {
    const { bridge, pair, advanceTo, receive, sockets } = setup();
    await pair();
    advanceTo(1000);
    await receive(read);
    expect(bridge.state.endReason).toBe("expired");
    expect(sockets[0].sent).toEqual([]);
  });

  it("lasts longer when the relay renews it", async () => {
    const { bridge, pair, advanceTo, receive, sockets, saved } = setup();
    await pair();
    await receive({ type: "state", client: "ChatGPT", expiresAt: 5000 });
    expect(bridge.state.grant).toEqual({ vaultId: "vault-a", expiresAt: 5000 });
    expect(saved.at(-1)).toMatchObject({
      key: "key",
      grant: { expiresAt: 5000 },
    });
    const count = saved.length;
    await receive({ type: "state", client: "ChatGPT", expiresAt: 5000 });
    expect(saved).toHaveLength(count);

    advanceTo(4999);
    await receive(read);
    expect(sockets[0].sent).toHaveLength(1);
    advanceTo(5000);
    await receive(read);
    expect(bridge.state.endReason).toBe("expired");
  });

  it("reconnects by itself after a drop, with the same key", async () => {
    const { bridge, pair, receive, sockets, revoked } = setup();
    await pair();
    vi.useFakeTimers();
    sockets[0].onclose?.();
    expect(bridge.state).toMatchObject({
      status: "reconnecting",
      client: "ChatGPT",
      grant: { vaultId: "vault-a" },
    });
    // Waits longer each time.
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
    sockets[1].onclose?.();
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1500);
    expect(sockets).toHaveLength(3);
    vi.useRealTimers();

    await receive({ type: "state", client: "ChatGPT" }, 2);
    expect(bridge.state.status).toBe("paired");
    await receive(read, 0); // a late message on the dead socket
    await receive(read, 2);
    expect(sockets[0].sent).toEqual([]);
    expect(sockets[2].sent).toHaveLength(1);
    expect(revoked()).toBe(0);
  });

  it("accepts an edit across a reconnect, and runs a repeat only once", async () => {
    let text = "Old";
    const commitNote = vi.fn<CommitNote>(async (_before, { body }) => {
      text = body;
      return "saved";
    });
    const { bridge, receive, sockets, readNote } = setup(undefined, {
      commitNote,
    });
    readNote.mockImplementation(async (id) => ({
      ...{
        id,
        title: "Title",
        type: "note",
        aliases: [],
        labels: [],
        hidden: false,
      },
      ...{ content: text, lore: "" },
    }));
    const greeting = { type: "state", client: "ChatGPT", canWrite: true };
    const ask = async (name: string, value: string, at: number) => {
      await receive({ type: "read", id: "1", name, value }, at);
      // Working out a revision takes a moment.
      for (let i = 0; i < 100 && !sockets[at].sent.length; i++)
        await new Promise((resolve) => setTimeout(resolve, 5));
      return JSON.parse(JSON.parse(sockets[at].sent.pop()!).text);
    };
    const reconnect = async (at: number) => {
      sockets[at].onclose?.();
      bridge.reconnect();
      await receive(greeting, at + 1);
    };
    await bridge.start(prove);
    await receive(greeting);
    const { revision } = await ask("get_entity", "a", 0);
    await reconnect(0);
    const edit = { id: "a", revision, field: "content", body: "New" };
    const send = (requestId: string, at: number) =>
      ask("update_entity", JSON.stringify({ ...edit, requestId }), at);
    expect(await send("r1", 1)).toEqual({ status: "saved" });
    await reconnect(1);
    expect(await send("r1", 2)).toEqual({ status: "saved" });
    // Another edit of the old text would undo the first one.
    expect(await send("r2", 2)).toEqual({ status: "conflict" });
    expect(commitNote).toHaveBeenCalledOnce();
  });

  it("handles update_entity_labels across reconnects and refuses when write permission is absent", async () => {
    let labels = ["guide"];
    const commitNote = vi.fn<CommitNote>(async () => "saved");
    const commitLabels = vi.fn<import("../src/label-edits").CommitLabels>(
      async (_before, edit) => {
        const next = labels.filter((l) => !(edit.remove ?? []).includes(l));
        for (const item of edit.add ?? []) {
          if (!next.includes(item)) next.push(item);
        }
        labels = next;
        return { status: "saved", id: "a", labels };
      },
    );
    const { bridge, receive, sockets, readNote } = setup(undefined, {
      commitNote,
      commitLabels,
    });
    readNote.mockImplementation(async (id) => ({
      id,
      title: "Title",
      type: "note",
      aliases: [],
      labels,
      content: "Body",
      lore: "",
      hidden: false,
    }));
    const ask = async (name: string, value: string, at: number) => {
      await receive({ type: "read", id: "1", name, value }, at);
      for (let i = 0; i < 100 && !sockets[at].sent.length; i++)
        await new Promise((resolve) => setTimeout(resolve, 5));
      return JSON.parse(sockets[at].sent.pop()!);
    };
    const reconnect = async (at: number, canWrite = true) => {
      sockets[at].onclose?.();
      bridge.reconnect();
      await receive({ type: "state", client: "ChatGPT", canWrite }, at + 1);
    };

    // Read-only grant refuses update_entity_labels.
    await bridge.start(prove);
    await receive({ type: "state", client: "ChatGPT", canWrite: false });
    expect(
      await ask(
        "update_entity_labels",
        JSON.stringify({
          id: "a",
          revision: "r",
          requestId: "ro-1",
          add: ["canon"],
        }),
        0,
      ),
    ).toEqual({ id: "1", refused: true });

    // Upgrade to RW on reconnect.
    await reconnect(0, true);
    const readRes = JSON.parse((await ask("get_entity", "a", 1)).text);
    const sendLabels = async (requestId: string, add: string[], at: number) =>
      JSON.parse(
        (
          await ask(
            "update_entity_labels",
            JSON.stringify({
              id: "a",
              revision: readRes.revision,
              requestId,
              add,
            }),
            at,
          )
        ).text,
      );

    expect(await sendLabels("l1", ["Publishing"], 1)).toEqual({
      status: "saved",
      id: "a",
      labels: ["guide", "publishing"],
    });
    await reconnect(1, true);
    // Replay with different casing/order replays saved result without calling commitLabels again.
    expect(await sendLabels("l1", ["publishing"], 2)).toEqual({
      status: "saved",
      id: "a",
      labels: ["guide", "publishing"],
    });
    // Same requestId with different payload conflicts.
    expect(await sendLabels("l1", ["other"], 2)).toEqual({
      status: "conflict",
    });
    // Fresh requestId with stale revision conflicts.
    expect(await sendLabels("l2", ["other"], 2)).toEqual({
      status: "conflict",
    });
    expect(commitLabels).toHaveBeenCalledOnce();
  });

  describe("on a line that went dead without closing", () => {
    const greeting = { type: "state", client: "ChatGPT", pings: true };
    /** Time for the bridge's own clock and its timers alike. */
    const live = async (pings = true) => {
      const all = setup(async () => json({ ...session, expiresAt: 3_600_000 }));
      await all.bridge.start(prove);
      await all.receive({ ...greeting, pings });
      vi.useFakeTimers();
      let at = 0;
      const pass = (ms: number, steps = ms / 500) => {
        for (let i = 0; i < steps; i++) {
          all.advanceTo((at += ms / steps));
          vi.advanceTimersByTime(ms / steps);
        }
      };
      const say = (data: string, socket = 0) =>
        all.sockets[socket].onmessage?.({ data });
      // The greeting came in before the timers were faked.
      say(JSON.stringify({ ...greeting, pings }));
      const { sockets } = all;
      return { ...all, pass, say, sent: (n = 0) => sockets[n].sent };
    };

    it("asks for a sign of life, and connects again without one", async () => {
      const { sockets, pass, say, sent, revoked, bridge } = await live();
      pass(15_000);
      expect(sent()).toEqual(["ping"]);
      say("pong");
      pass(14_000);
      expect(sent()).toHaveLength(1);
      pass(5500);
      expect(sent()).toHaveLength(2);
      expect(sockets).toHaveLength(2);
      expect(sockets[0].closed).toBe(true);
      expect([revoked(), bridge.state.status]).toEqual([0, "paired"]);
    });

    it("asks at once when the page wakes", async () => {
      const { bridge, sockets, pass, say, sent } = await live();
      bridge.reconnect();
      expect(sent()).toEqual(["ping"]);
      say("pong");
      pass(5000);
      expect(sockets).toHaveLength(1);
      bridge.reconnect();
      pass(2500);
      expect(sockets).toHaveLength(2);
      // The new line is dead too, so this one waits before the next try.
      pass(10_500);
      expect(sockets).toHaveLength(3);
      expect(sockets[1].closed).toBe(true);
    });

    it("asks again after a freeze, as the answer may be waiting", async () => {
      const { bridge, sockets, sent, say, advanceTo } = await live();
      bridge.reconnect();
      advanceTo(600_000);
      vi.advanceTimersByTime(2500);
      expect(sockets).toHaveLength(1);
      expect(sent()).toHaveLength(2);
      say("pong");
      expect(sockets).toHaveLength(1);
    });

    it("leaves a relay alone that does not answer pings", async () => {
      const { bridge, sockets, pass, sent } = await live(false);
      bridge.reconnect();
      pass(120_000);
      expect(sent()).toEqual([]);
      expect(sockets).toHaveLength(1);
    });

    it("stops asking once the user disconnects", async () => {
      const { bridge, sockets, pass, sent } = await live();
      bridge.disconnect();
      pass(120_000);
      expect(sent()).toEqual([]);
      expect(sockets).toHaveLength(1);
    });
  });

  it("retries at once when the page wakes, and only if it dropped", async () => {
    const { bridge, pair, sockets } = setup();
    bridge.reconnect();
    await pair();
    bridge.reconnect();
    expect(sockets).toHaveLength(1);
    vi.useFakeTimers();
    sockets[0].onclose?.();
    bridge.reconnect();
    const greeting = JSON.stringify({ type: "state", client: "ChatGPT" });
    sockets[1].onmessage?.({ data: greeting });
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(2);
  });

  it("stops retrying once the share must end", async () => {
    for (const [change, reason] of [
      ["expiry", "expired"],
      ["user", "disconnected"],
    ]) {
      const { bridge, pair, sockets, saved, revoked, ...set } = setup();
      await pair();
      vi.useFakeTimers();
      sockets[0].onclose?.();
      if (change === "expiry") set.advanceTo(1000);
      if (change === "user") bridge.disconnect();
      vi.advanceTimersByTime(60_000);
      vi.useRealTimers();
      expect(bridge.state.endReason).toBe(reason);
      expect(sockets).toHaveLength(1);
      expect(revoked()).toBe(1);
      expect(saved.at(-1)).toBeNull();
    }
  });

  it("drops an answer whose socket was replaced while the note loaded", async () => {
    const { bridge, pair, receive, readNote, sockets } = setup();
    await pair();
    let finish = (_: unknown) => {};
    readNote.mockReturnValueOnce(new Promise((r) => (finish = r)) as never);
    await receive(read);
    sockets[0].onclose?.();
    bridge.reconnect();
    finish({ id: "voice", title: "T", aliases: [], content: "", lore: "" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sockets.map((socket) => socket.sent)).toEqual([[], []]);
    bridge.disconnect();
  });

  it("saves the client's name with the share, once", async () => {
    const { bridge, receive, saved } = setup();
    await bridge.start(prove);
    await receive({ type: "state", client: null });
    expect(saved.at(-1)).not.toHaveProperty("client");
    await receive({ type: "state", client: "Claude" });
    expect(saved.at(-1)).toMatchObject({ key: "key", client: "Claude" });
    const count = saved.length;
    await receive({ type: "state", client: "Claude" });
    expect(saved).toHaveLength(count);
  });

  it("resumes a saved share after a reload, and paused in another vault", async () => {
    const first = setup();
    await first.pair();
    const share = first.saved[0]!;

    const reloaded = setup();
    reloaded.bridge.resume(share);
    expect(reloaded.bridge.state.status).toBe("reconnecting");
    await reloaded.receive({ type: "state", client: "ChatGPT" });
    expect(reloaded.bridge.state).toMatchObject({
      status: "paired",
      grant: share.grant,
    });

    const elsewhere = setup();
    elsewhere.openVault("vault-b");
    elsewhere.bridge.resume(share);
    await elsewhere.receive({ type: "state", client: "ChatGPT" });
    expect(elsewhere.bridge.state).toMatchObject({
      status: "paired",
      paused: true,
    });
    elsewhere.openVault("vault-a");
    elsewhere.bridge.vaultReady();
    expect(elsewhere.bridge.state.paused).toBeUndefined();
    expect(elsewhere.revoked()).toBe(0);
  });

  it("lets go without revoking when another tab takes over", async () => {
    const { bridge, pair, receive, saved, revoked } = setup();
    await pair();
    await receive({ type: "ended", reason: "Replaced" });
    expect(bridge.state.endReason).toBe("opened-elsewhere");
    expect(saved.at(-1)).toBeNull();
    expect(revoked()).toBe(0);
  });

  it("says when the share was ended from elsewhere", async () => {
    const { bridge, pair, receive, saved, revoked } = setup();
    await pair();
    await receive({ type: "ended", reason: "Revoked" });
    expect(bridge.state.endReason).toBe("ended-elsewhere");
    expect(saved.at(-1)).toBeNull();
    // It is gone at the relay already.
    expect(revoked()).toBe(0);
  });

  it("calls its own disconnect that, even when the relay answers it", async () => {
    const { bridge, pair, receive } = setup();
    await pair();
    bridge.disconnect();
    await receive({ type: "ended", reason: "Revoked" });
    expect(bridge.state.endReason).toBe("disconnected");
  });

  it("revokes a session that arrives after the user cancelled", async () => {
    let finish = (_: Response) => {};
    const { bridge, posts, sockets, revoked } = setup(
      () => new Promise((resolve) => (finish = resolve)),
    );
    const starting = bridge.start(prove);
    // The proof is ready, and the relay has been asked.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(posts).toHaveLength(1);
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
    await bridge.start(prove);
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
      [async () => json({ reason: "full" }, 503), "full"],
      [async () => json({ reason: "closed" }, 503), "closed"],
      [status(503), "unreachable"],
      [() => Promise.reject(new Error("offline")), "unreachable"],
    ] as const) {
      const { bridge } = setup(reply);
      await bridge.start(prove);
      expect(bridge.state).toMatchObject({
        status: "ended",
        endReason: reason,
      });
    }
  });

  it("sends its proof, and asks the relay for nothing without one", async () => {
    const { bridge, posts } = setup();
    await bridge.start(async () => ({ turnstile: "a token" }));
    expect(posts[0]).toEqual({ path: "/pair", body: "turnstile=a+token" });

    const blocked = setup();
    await blocked.bridge.start(() => Promise.reject(new Error("blocked")));
    expect(blocked.posts).toEqual([]);
    expect(blocked.bridge.state).toMatchObject({
      status: "ended",
      endReason: "unverified",
    });
  });

  it("stays off when the user cancels during the check", async () => {
    let finish = (_: { turnstile: string }) => {};
    const { bridge, posts } = setup();
    const starting = bridge.start(
      () => new Promise((resolve) => (finish = resolve)),
    );
    bridge.disconnect();
    finish({ turnstile: "token" });
    await starting;
    expect(posts).toEqual([]);
    expect(bridge.state.endReason).toBe("disconnected");
  });

  it("needs an open vault", async () => {
    const { bridge, openVault, posts } = setup();
    openVault(null);
    await expect(bridge.start(prove)).rejects.toThrow("Open a vault");
    expect(posts).toEqual([]);
  });

  it("reports foreground visibility and direct image consent on direct_image probes and refuses unconsented ingest", async () => {
    let visible = false;
    let consented = false;
    const fetchSpy = vi.fn();
    const { bridge, receive, sockets } = setup(async () => json(session), {
      isForeground: () => visible,
      allowDirectImageTransfer: () => consented,
    });
    await bridge.start(prove);
    await receive({ type: "state", client: null });
    await receive({
      type: "state",
      client: "ChatGPT",
      canWrite: true,
    });

    await receive({
      type: "read",
      id: "probe-1",
      name: "awake",
      value: "direct_image",
    });
    visible = true;
    await receive({
      type: "read",
      id: "probe-2",
      name: "awake",
      value: "direct_image",
    });
    consented = true;
    await receive({
      type: "read",
      id: "probe-3",
      name: "awake",
      value: "direct_image",
    });

    consented = false;
    await receive({
      type: "read",
      id: "ingest-denied",
      name: "ingest_image_transfer",
      value: JSON.stringify({
        requestId: "r-denied",
        entityId: "voice",
        intent: "add",
        transferId: "tr_" + "a".repeat(32),
        relayTransferToken: "b".repeat(64),
        byteLength: 100,
        mimeType: "image/png",
      }),
    });

    expect(sockets[0].sent.map((d) => JSON.parse(d))).toEqual([
      {
        id: "probe-1",
        text: JSON.stringify({
          visible: true,
          tabLive: true,
          tabVisible: false,
          directTransferConsented: false,
        }),
      },
      {
        id: "probe-2",
        text: JSON.stringify({
          visible: true,
          tabLive: true,
          tabVisible: true,
          directTransferConsented: false,
        }),
      },
      {
        id: "probe-3",
        text: JSON.stringify({
          visible: true,
          tabLive: true,
          tabVisible: true,
          directTransferConsented: true,
        }),
      },
      {
        id: "ingest-denied",
        text: expect.stringContaining('"consent_required"'),
      },
    ]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("revokes in-flight direct transfers locally and on the relay, and honors relay cancel_direct_transfer", async () => {
    const { InMemoryTransferSessionStore } =
      await import("../src/image-transfers");
    const transfers = new InMemoryTransferSessionStore();
    const onTransferReady = vi.fn();
    let abortedFetches = 0;
    let notifyStarted = () => {};
    const fetchStarted = new Promise<void>((r) => {
      notifyStarted = r;
    });
    let consented = true;

    const { bridge, receive, sockets } = setup(undefined, {
      transfers,
      allowDirectImageTransfer: () => consented,
      onTransferReady,
      fetch: async (url, init) => {
        if (String(url).endsWith("/pair")) return json(session);
        if (String(url).endsWith("/revoke")) {
          return new Response(null, { status: 204 });
        }
        notifyStarted();
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => {
              abortedFetches++;
              reject(
                Object.assign(new Error("aborted"), { name: "AbortError" }),
              );
            },
            { once: true },
          );
        });
      },
    });

    await bridge.start(prove);
    await receive({ type: "state", client: "ChatGPT", canWrite: true });

    const transferId = "tr_" + "c".repeat(32);
    const ingestPromise = receive({
      type: "read",
      id: "ingest-1",
      name: "ingest_image_transfer",
      value: JSON.stringify({
        requestId: "r-revoke-1",
        entityId: "voice",
        intent: "add",
        transferId,
        relayTransferToken: "d".repeat(64),
        byteLength: 100,
        mimeType: "image/png",
      }),
    });

    await fetchStarted;
    consented = false;
    bridge.revokeDirectImageTransfer();
    await ingestPromise;

    expect(abortedFetches).toBe(1);
    expect(onTransferReady).not.toHaveBeenCalled();
    expect(sockets[0].sent.map((d) => JSON.parse(d))).toContainEqual({
      type: "revoke_direct_image_transfer",
    });
    expect(
      sockets[0].sent.map((d) => JSON.parse(d)).find((m) => m.id === "ingest-1")
        ?.text,
    ).toContain('"consent_required"');

    // cancel_direct_transfer cancels an active adopted transfer session
    const cancelId = "tr_" + "e".repeat(32);
    transfers.adopt(
      {
        transferId: cancelId,
        sessionKey: session.browserKey,
        vaultId: "vault-a",
        entityId: "voice",
        intent: "add",
        state: "awaiting_upload",
        createdAt: 0,
        expiresAt: 60_000,
      },
      0,
    );
    await receive({ type: "cancel_direct_transfer", transferId: cancelId });
    expect(transfers.get(cancelId, 1)?.state).toBe("cancelled");
  });

  it("allows request_image_transfer and add_entity_image between old and renewed share expiry", async () => {
    const transfers = new InMemoryTransferSessionStore();
    const snapshot = {
      id: "voice",
      type: "note",
      title: "Title",
      hidden: false,
      createdAt: 100,
      updatedAt: 200,
    };
    const expectedImageRevision = await computeImageRevision(snapshot);
    const { bridge, pair, advanceTo, receive, sockets } = setup(
      async () => json(session),
      {
        transfers,
        commitNote: async () => "saved",
        commitEntityImage: {
          prepareEntity: async () => ({ ok: true, snapshot }),
          commitAdd: async (_snap, cmd) => ({
            outcome: "saved",
            entityId: cmd.entityId,
            imageId: "img_renewed_1",
            imageRevision: "b".repeat(64),
            isPrimary: false,
            role: cmd.role,
            visibility: "visible",
            mimeType: "image/webp",
            width: 64,
            height: 64,
            sourceSha256: "a".repeat(64),
            sha256: "c".repeat(64),
          }),
        },
      },
    );

    await pair();
    // Initial share expires at 1000; relay renews to 10_000.
    await receive({
      type: "state",
      client: "ChatGPT",
      canWrite: true,
      expiresAt: 10_000,
    });
    expect(bridge.state.grant?.expiresAt).toBe(10_000);

    // Advance past the original expiry (1000) while still before renewed expiry (10_000).
    advanceTo(2000);

    await receive({
      type: "read",
      id: "req-transfer-after-renew",
      name: "request_image_transfer",
      value: JSON.stringify({
        requestId: "r-tr-renew",
        entityId: "voice",
        intent: "add",
      }),
    });
    const transferReply = JSON.parse(JSON.parse(sockets[0].sent.at(-1)!).text);
    expect(transferReply).toMatchObject({
      status: "saved",
      transferState: "awaiting_upload",
    });

    const readyRecord = transfers.markReady(
      transferReply.transferId,
      {
        mimeType: "image/png",
        bytes: 8,
        width: 64,
        height: 64,
        sourceSha256: "a".repeat(64),
      },
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      2000,
    );
    expect(readyRecord?.state).toBe("ready");

    await receive({
      type: "read",
      id: "req-add-after-renew",
      name: "add_entity_image",
      value: JSON.stringify({
        entityId: "voice",
        transferId: transferReply.transferId,
        expectedImageRevision,
        requestId: "r-add-renew",
        role: "portrait",
      }),
    });
    const addReply = JSON.parse(JSON.parse(sockets[0].sent.at(-1)!).text);
    expect(addReply).toMatchObject({
      outcome: "saved",
      entityId: "voice",
      imageId: "img_renewed_1",
    });
  });

  it("handles move_entity across reconnects, refuses RO/revocation, and replays requestId", async () => {
    let parentId: string | null = "ashford";
    const commitMove = vi.fn<import("../src/move-edits").CommitMove>(
      async (before, edit) => {
        const oldParentId = parentId;
        parentId = edit.newParentId;
        return {
          status: "saved",
          id: before.id,
          oldParentId,
          newParentId: edit.newParentId,
        };
      },
    );
    const { bridge, receive, sockets, readNote } = setup(undefined, {
      commitNote: async () => "saved",
      commitMove,
    });
    readNote.mockImplementation(async (id) => ({
      id,
      title: "Copper",
      type: "location",
      aliases: [],
      labels: [],
      parentId,
      content: "Harbour",
      lore: "",
      hidden: false,
    }));
    const ask = async (name: string, value: string, at: number) => {
      await receive({ type: "read", id: "1", name, value }, at);
      for (let i = 0; i < 100 && !sockets[at].sent.length; i++)
        await new Promise((resolve) => setTimeout(resolve, 5));
      return JSON.parse(sockets[at].sent.pop()!);
    };
    const reconnect = async (at: number, canWrite = true) => {
      sockets[at].onclose?.();
      bridge.reconnect();
      await receive({ type: "state", client: "ChatGPT", canWrite }, at + 1);
    };

    // Read-only refuses move_entity.
    await bridge.start(prove);
    await receive({ type: "state", client: "ChatGPT", canWrite: false });
    expect(
      await ask(
        "move_entity",
        JSON.stringify({
          id: "copper",
          newParentId: "winebridge",
          revision: "r",
          requestId: "ro-mv",
        }),
        0,
      ),
    ).toEqual({ id: "1", refused: true });

    await reconnect(0, true);
    const readRes = JSON.parse((await ask("get_entity", "copper", 1)).text);
    const sendMove = async (
      requestId: string,
      newParentId: string | null,
      at: number,
      revision = readRes.revision,
    ) =>
      JSON.parse(
        (
          await ask(
            "move_entity",
            JSON.stringify({ id: "copper", newParentId, revision, requestId }),
            at,
          )
        ).text,
      );

    expect(await sendMove("mv-1", "winebridge", 1)).toEqual({
      status: "saved",
      id: "copper",
      oldParentId: "ashford",
      newParentId: "winebridge",
    });
    await reconnect(1, true);
    // Replay returns saved outcome without calling commitMove again.
    expect(await sendMove("mv-1", "winebridge", 2)).toEqual({
      status: "saved",
      id: "copper",
      oldParentId: "ashford",
      newParentId: "winebridge",
    });
    // Same requestId with different payload conflicts.
    expect(await sendMove("mv-1", null, 2)).toEqual({ status: "conflict" });
    // Fresh requestId with stale revision conflicts.
    expect(await sendMove("mv-2", null, 2)).toEqual({
      status: "conflict",
      reason: "stale_revision",
    });
    expect(commitMove).toHaveBeenCalledOnce();

    // Mid-flight write revocation stops move_entity cleanly.
    await reconnect(2, false);
    expect(
      await ask(
        "move_entity",
        JSON.stringify({
          id: "copper",
          newParentId: null,
          revision: readRes.revision,
          requestId: "mv-revoked",
        }),
        3,
      ),
    ).toEqual({ id: "1", refused: true });
  });

  it("handles vault_availability probes without pausing, surfaces selectedVaultId from state, and dispatches scoped inactive-vault reads", async () => {
    const release = vi.fn();
    const { bridge, openVault, receive, sockets } = setup(undefined, {
      getAuthorisedVaultIds: () => ["vault-a", "vault-b"],
      vaultAccess: {
        getAvailability: async (vaultId) => ({
          vaultId,
          displayName: vaultId === "vault-a" ? "Alpha" : "Beta",
          availability: "ready",
        }),
        openScopedSource: async (envelope) => {
          if (envelope.vaultId !== "vault-b") return null;
          return {
            source: {
              activeVaultId: () => "vault-b",
              findNotes: async () => [],
              connectionsOf: () => [],
              readNote: async (id) => ({
                id,
                title: "Beta Note",
                type: "note",
                aliases: [],
                labels: [],
                content: "from-vault-b",
                lore: "",
                hidden: false,
              }),
            },
            release,
          };
        },
      },
    });

    await bridge.start(prove);
    await receive({
      type: "state",
      client: null,
      selectedVaultId: null,
    });
    expect(bridge.state.selectedVaultId).toBeNull();

    await receive({
      type: "state",
      client: "ChatGPT",
      canWrite: true,
      selectedVaultId: "vault-b",
    });
    expect(bridge.state.selectedVaultId).toBe("vault-b");

    // Switch UI to another vault so single-vault canUseVault would normally pause.
    openVault("vault-other");

    // vault_availability probe bypasses single-vault pause and filters ungranted IDs.
    await receive({
      type: "read",
      id: "probe-1",
      name: "vault_availability",
      value: JSON.stringify({
        vaultIds: ["vault-a", "vault-b", "vault-ungranted"],
      }),
    });
    const probeReply = JSON.parse(sockets[0].sent.pop()!);
    expect(probeReply.id).toBe("probe-1");
    expect(probeReply.paused).toBeUndefined();
    expect(JSON.parse(probeReply.text)).toEqual({
      statuses: [
        { vaultId: "vault-a", displayName: "Alpha", availability: "ready" },
        { vaultId: "vault-b", displayName: "Beta", availability: "ready" },
      ],
    });

    // Scoped v2 read against inactive vault-b uses vaultAccess.openScopedSource and releases it.
    await receive({
      type: "read",
      id: "read-b",
      name: "get_entity",
      value: "beta-1",
      envelope: {
        contractVersion: 2,
        requestId: "req-b",
        connectionId: "conn-1",
        clientId: "client-1",
        grantId: "g-b",
        vaultId: "vault-b",
        scope: "read",
        grantVersion: 1,
        admittedAt: 0,
        expiresAt: 1000,
      },
    });
    const readReply = JSON.parse(sockets[0].sent.pop()!);
    expect(readReply.id).toBe("read-b");
    expect(JSON.parse(readReply.text)).toMatchObject({
      text: "from-vault-b",
    });
    expect(release).toHaveBeenCalledOnce();

    // Images and maps of an inactive vault return foreground_required.
    for (const [name, args] of [
      ["get_entity_image_preview", { entityId: "beta-1", imageId: "img-1" }],
      ["get_map_preview", { mapId: "map-1" }],
      ["list_entity_maps", { entityId: "beta-1" }],
    ] as const) {
      await receive({
        type: "read",
        id: "img-b",
        name,
        value: JSON.stringify(args),
        envelope: {
          contractVersion: 2,
          requestId: "req-img",
          connectionId: "conn-1",
          clientId: "client-1",
          grantId: "g-b",
          vaultId: "vault-b",
          scope: "read",
          grantVersion: 1,
          admittedAt: 0,
          expiresAt: 1000,
        },
      });
      const imgReply = JSON.parse(sockets[0].sent.pop()!);
      expect(JSON.parse(imgReply.text)).toMatchObject({
        status: "unavailable",
        errorCode: "tab_offline",
        reason: "foreground_required",
        vaultId: "vault-b",
      });
    }
  });

  it("advertises client capabilities on /connect and returns safe handler_error without leaking messages", async () => {
    const { bridge, receive, sockets } = setup(undefined, {
      clientVersion: "0.40.1+cafebabe",
      source: {
        activeVaultId: () => "vault-a",
        findNotes: async () => [],
        connectionsOf: () => [],
        readNote: async () => null,
        listNotes: async () => {
          throw new TypeError("PRIVATE_VAULT_SECRET_TEXT");
        },
      },
    });

    await bridge.start(prove);
    const connectUrl = new URL(sockets[0].url);
    expect(connectUrl.pathname).toBe("/connect");
    expect(connectUrl.searchParams.get("pv")).toBe("2");
    expect(connectUrl.searchParams.get("cv")).toBe("0.40.1+cafebabe");
    expect(connectUrl.searchParams.get("caps")).toContain("analyze_graph");
    expect(connectUrl.searchParams.get("caps")).toContain("tab_live_media");

    await receive({ type: "state", client: "ChatGPT", canWrite: false });
    await receive({
      type: "read",
      id: "err-1",
      name: "analyze_graph",
      value: JSON.stringify({ sections: ["orphans"] }),
    });

    const sent = JSON.parse(sockets[0].sent.pop()!);
    expect(sent.id).toBe("err-1");
    expect(sent.text).not.toContain("PRIVATE_VAULT_SECRET_TEXT");
    expect(JSON.parse(sent.text)).toMatchObject({
      status: "unavailable",
      errorCode: "handler_error",
      diagnostics: {
        clientVersion: "0.40.1+cafebabe",
        protocolVersion: 2,
        responder: "foreground",
        reason: "TypeError",
        stage: "dispatch",
      },
    });
  });

  it("surfaces allowlisted endDetail newer_client_active on Replaced and sanitizes unknown details", async () => {
    const first = setup();
    await first.pair();
    await first.receive({
      type: "ended",
      reason: "Replaced",
      detail: "newer_client_active",
    });
    expect(first.bridge.state).toMatchObject({
      status: "ended",
      endReason: "opened-elsewhere",
      endDetail: "newer_client_active",
    });
    expect(first.revoked()).toBe(0);

    // Unknown or non-Replaced details are ignored/sanitized.
    const unknown = setup();
    await unknown.pair();
    await unknown.receive({
      type: "ended",
      reason: "Replaced",
      detail: "secret-internal-detail",
    });
    expect(unknown.bridge.state.endReason).toBe("opened-elsewhere");
    expect(unknown.bridge.state.endDetail).toBeUndefined();

    const wrongReason = setup();
    await wrongReason.pair();
    await wrongReason.receive({
      type: "ended",
      reason: "Revoked",
      detail: "newer_client_active",
    });
    expect(wrongReason.bridge.state.endReason).toBe("ended-elsewhere");
    expect(wrongReason.bridge.state.endDetail).toBeUndefined();
  });

  it("handles multi-vault awake outbound_image probes with consent-first ordering, wrong_vault_active, and active scoped previews", async () => {
    let consented = false;
    const pngHeader = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48,
      0x44, 0x52, 0, 0, 0, 10, 0, 0, 0, 10, 8, 6, 0, 0, 0,
    ]);
    const previewBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const { bridge, openVault, receive, sockets } = setup(undefined, {
      getAuthorisedVaultIds: () => ["vault-a", "vault-b"],
      allowOutboundImageExport: () => consented,
      isForeground: () => false,
      readEntityImageForExport: async (entityId, imageId, _sig, vaultId) => ({
        ok: true,
        asset: {
          entityId,
          imageId,
          role: "exterior",
          bytes: pngHeader,
          mimeType: "image/png",
          fileName: `${vaultId}.png`,
        },
      }),
      encodePreviewImage: async () => ({
        ok: true,
        preview: {
          bytes: previewBytes,
          mimeType: "image/jpeg",
          width: 10,
          height: 10,
        },
      }),
      vaultAccess: {
        getAvailability: async (vaultId) => ({
          vaultId,
          displayName: vaultId,
          availability: "ready",
        }),
        openScopedSource: async () => null,
      },
    });

    await bridge.start(prove);
    await receive({ type: "state", client: "ChatGPT", canWrite: false });

    const makeEnvelope = (vaultId: string) => ({
      contractVersion: 2 as const,
      requestId: `req-${vaultId}`,
      connectionId: "conn-1",
      clientId: "client-1",
      grantId: `g-${vaultId}`,
      vaultId,
      scope: "read" as const,
      grantVersion: 1,
      admittedAt: 0,
      expiresAt: 1000,
    });

    // 1. Wrong vault active (vault-a open, probe targets vault-b) + consent off => consent-first!
    await receive({
      type: "read",
      id: "probe-no-consent",
      name: "awake",
      value: "outbound_image",
      envelope: makeEnvelope("vault-b"),
    });
    const noConsentReply = JSON.parse(sockets[0].sent.pop()!);
    expect(JSON.parse(noConsentReply.text)).toEqual({
      visible: false,
      tabLive: false,
      tabVisible: false,
      outboundImageConsented: false,
    });

    // 2. Consent enabled while vault-a is open and probe targets vault-b => wrong_vault_active
    consented = true;
    await receive({
      type: "read",
      id: "probe-wrong-vault",
      name: "awake",
      value: "outbound_image",
      envelope: makeEnvelope("vault-b"),
    });
    const wrongVaultReply = JSON.parse(sockets[0].sent.pop()!);
    expect(JSON.parse(wrongVaultReply.text)).toEqual({
      visible: false,
      tabLive: false,
      tabVisible: false,
      outboundImageConsented: true,
      wrongVaultActive: true,
      reason: "wrong_vault_active",
    });

    // 3. Unauthorised vault-c always refuses even if active (never enumerates unauthorised vaults)
    openVault("vault-c");
    await receive({
      type: "read",
      id: "probe-unauth",
      name: "awake",
      value: "outbound_image",
      envelope: makeEnvelope("vault-c"),
    });
    expect(JSON.parse(sockets[0].sent.pop()!)).toEqual({
      id: "probe-unauth",
      refused: true,
    });

    // 4. Switch to authorised vault-b (even behind another tab, and even if base vault-a was paused)
    openVault("vault-b");
    bridge.checkVault("vault-b");
    await receive({
      type: "read",
      id: "probe-b-ready",
      name: "awake",
      value: "outbound_image",
      envelope: makeEnvelope("vault-b"),
    });
    const readyReply = JSON.parse(sockets[0].sent.pop()!);
    expect(JSON.parse(readyReply.text)).toEqual({
      visible: true,
      tabLive: true,
      tabVisible: false,
      outboundImageConsented: true,
    });

    // Subsequent get_entity_image_preview for active scoped vault-b succeeds!
    await receive({
      type: "read",
      id: "preview-b",
      name: "get_entity_image_preview",
      value: JSON.stringify({ entityId: "tavern", imageId: "img-1" }),
      envelope: makeEnvelope("vault-b"),
    });
    const previewReply = JSON.parse(sockets[0].sent.pop()!);
    expect(JSON.parse(previewReply.text)).toMatchObject({
      status: "ok",
      vaultId: "vault-b",
      entityId: "tavern",
      imageId: "img-1",
    });
  });
});
