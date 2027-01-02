import { describe, expect, it, vi } from "vitest";
import { ChatBridgeConnection } from "../src/connection";
import type { EdgeLink } from "../src/edges";
import { connectionsOf, toSharedNote, type VaultEntry } from "../src/entries";
import {
  planRelationshipEdit,
  type CommitRelationship,
} from "../src/relationship-edits";
import {
  MAX_REPLY_CHARS,
  type BridgeDependencies,
  type BridgeSocket,
  type NoteSource,
} from "../src/types";

type Answer = Record<string, unknown> & { connections: EdgeAnswer[] };
type EdgeAnswer = { id: string; label?: string; direction: string } & Record<
  "edgeId" | "revision",
  string
>;

/** A vault in memory, whose writer plans like the real ones. */
function makeVault(vaultId: string, connections: EdgeLink[]) {
  const entries: VaultEntry[] = [
    { id: "king", title: "King", type: "character", connections },
    { id: "duke", title: "Duke", type: "character", visibility: "hidden" },
  ];
  const find = (id: string) => entries.find((entry) => entry.id === id);
  const isSecret = (entry: VaultEntry) => entry.visibility === "hidden";
  const source: NoteSource = {
    activeVaultId: () => vaultId,
    findNotes: async () => [],
    readNote: async (id) => {
      const entry = find(id);
      return entry ? toSharedNote(entry, {}, isSecret(entry)) : null;
    },
    connectionsOf: (id) => connectionsOf(id, find, entries, isSecret),
  };
  const commit = vi.fn<CommitRelationship>(async (command) => {
    const entry = find(command.sourceId);
    if (!entry) return { status: "invalid", reason: "missing_entity" };
    const plan = await planRelationshipEdit(command, entry.connections);
    if (!plan.ok) return plan.refusal;
    entry.connections = plan.links;
    return plan.saved;
  });
  return { source, commit, links: () => find("king")!.connections };
}

async function connect(
  source: NoteSource,
  more: Partial<BridgeDependencies>,
  canWrite = true,
) {
  const sent: string[] = [];
  let socket!: BridgeSocket;
  const bridge = new ChatBridgeConnection({
    relayUrl: "https://relay.test",
    source,
    now: () => 0,
    commitNote: async () => "saved",
    fetch: async () =>
      Response.json({
        browserKey: "key",
        pairingCode: "code",
        codeExpiresAt: 100,
        expiresAt: 1000,
      }),
    createSocket: () =>
      (socket = {
        onmessage: null,
        onclose: null,
        send: (data) => void sent.push(data),
        close: () => undefined,
      }),
    ...more,
  });
  await bridge.start(async () => ({ turnstile: "token" }));
  const receive = (message: object) =>
    socket.onmessage?.({ data: JSON.stringify(message) });
  receive({ type: "state", client: "ChatGPT", canWrite });
  const ask = async (
    name: string,
    value: string | object,
    envelope?: object,
  ) => {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    const before = sent.length;
    receive({ type: "read", id: "1", name, value: text, envelope });
    for (let i = 0; i < 200 && sent.length === before; i++)
      await new Promise((resolve) => setTimeout(resolve, 1));
    expect(sent).toHaveLength(before + 1);
    const reply = JSON.parse(sent.at(-1)!);
    return (reply.text ? JSON.parse(reply.text) : reply) as Answer;
  };
  return Object.assign(ask, {
    setCanWrite: (enabled: boolean) =>
      receive({ type: "state", client: "ChatGPT", canWrite: enabled }),
  });
}

const edit = (requestId: string, { edgeId, revision }: EdgeAnswer) => ({
  requestId,
  sourceId: "king",
  targetId: "duke",
  edgeId,
  revision,
});

const envelope = {
  contractVersion: 2,
  requestId: "q",
  connectionId: "c",
  clientId: "chat",
  grantId: "g",
  vaultId: "vault-b",
  scope: "read_write",
  grantVersion: 1,
  admittedAt: 0,
  expiresAt: 1000,
};

const rivals = (): EdgeLink[] => [
  { target: "duke", type: "enemy", label: "Rival" },
  { target: "duke", type: "enemy", label: "Cousin" },
];

describe("relationship commands over a connection", () => {
  it("edits the one link that was read, from either end", async () => {
    const vault = makeVault("vault-a", rivals());
    const ask = await connect(vault.source, {
      commitRelationship: vault.commit,
    });
    // Read from the other end, which players cannot see.
    const [rival, cousin] = (await ask("get_entity", "duke")).connections;
    expect(rival).toMatchObject({ direction: "from", label: "Rival" });

    const change = { ...edit("r1", rival), label: "Old rival" };
    const saved = await ask("update_relationship", change);
    expect(saved).toMatchObject({ status: "saved", label: "Old rival" });
    expect(await ask("update_relationship", change)).toEqual(saved);
    const again = (await ask("get_entity", "king")).connections;
    expect(again[0]).toMatchObject({
      edgeId: saved.edgeId,
      revision: saved.revision,
      hiddenFromPlayers: true,
    });
    expect(again[1]).toMatchObject({ label: "Cousin", edgeId: cousin.edgeId });

    expect(await ask("delete_relationship", edit("r2", rival))).toEqual({
      status: "conflict",
      reason: "missing_relationship",
    });
    expect(await ask("delete_relationship", edit("r3", cousin))).toMatchObject({
      status: "saved",
      deleted: true,
    });
    expect(vault.links()).toEqual([
      { target: "duke", type: "enemy", label: "Old rival" },
    ]);
  });

  it("does nothing for a client that may only read", async () => {
    const vault = makeVault("vault-a", rivals());
    const ask = await connect(
      vault.source,
      { commitRelationship: vault.commit },
      false,
    );
    const [rival] = (await ask("get_entity", "king")).connections;
    await ask("delete_relationship", edit("r1", rival));
    expect(vault.commit).not.toHaveBeenCalled();
  });

  it("refuses a relationship save when write permission is revoked mid-commit", async () => {
    const vault = makeVault("vault-a", rivals());
    let markStarted!: () => void;
    let finishPlanning!: () => void;
    const started = new Promise<void>((resolve) => (markStarted = resolve));
    const planning = new Promise<void>((resolve) => (finishPlanning = resolve));
    const commit: CommitRelationship = async (command, current) => {
      markStarted();
      await planning;
      if (!current()) return { status: "unavailable" };
      return vault.commit(command, current);
    };
    const ask = await connect(vault.source, { commitRelationship: commit });
    const [rival] = (await ask("get_entity", "king")).connections;
    const pending = ask("delete_relationship", edit("r1", rival));
    await started;
    ask.setCanWrite(false);
    finishPlanning();

    expect(await pending).toMatchObject({ status: "unavailable" });
    expect(vault.links()).toHaveLength(2);
  });

  it("refuses when this page cannot save such a change", async () => {
    const vault = makeVault("vault-a", rivals());
    const ask = await connect(vault.source, {});
    const [rival] = (await ask("get_entity", "king")).connections;
    const answer = await ask("delete_relationship", edit("r1", rival));
    expect(answer).toMatchObject({ refused: true });
    expect(answer).not.toHaveProperty("status");
  });

  it("writes to an authorised vault that is not open, and only once", async () => {
    const open = makeVault("vault-a", rivals());
    const other = makeVault("vault-b", rivals());
    const release = vi.fn();
    const ask = await connect(open.source, {
      commitRelationship: open.commit,
      getAuthorisedVaultIds: () => ["vault-a", "vault-b"],
      vaultAccess: {
        getAvailability: async (vaultId) => ({
          vaultId,
          displayName: null,
          availability: "ready",
        }),
        openScopedSource: async () => ({
          source: other.source,
          commitNote: async () => "saved",
          commitRelationship: other.commit,
          release,
        }),
      },
    });
    const [rival] = (await ask("get_entity", "king", envelope)).connections;
    const request = { ...edit("r1", rival), expectedVaultId: "vault-b" };
    const saved = await ask("delete_relationship", request, envelope);
    expect(saved).toMatchObject({ status: "saved", vaultId: "vault-b" });
    expect(await ask("delete_relationship", request, envelope)).toEqual(saved);
    expect(
      await ask(
        "delete_relationship",
        { ...request, requestId: "r2", expectedVaultId: "vault-a" },
        envelope,
      ),
    ).toMatchObject({ status: "invalid", errorCode: "vault_mismatch" });
    expect(other.commit).toHaveBeenCalledOnce();
    expect(other.links()).toHaveLength(1);
    expect(open.commit).not.toHaveBeenCalled();
    expect(open.links()).toHaveLength(2);
    expect(release).toHaveBeenCalledTimes(4);
  });

  it("refuses an inactive scoped relationship save after permission is revoked", async () => {
    const open = makeVault("vault-a", rivals());
    const other = makeVault("vault-b", rivals());
    let markStarted!: () => void;
    let finishPlanning!: () => void;
    const started = new Promise<void>((resolve) => (markStarted = resolve));
    const planning = new Promise<void>((resolve) => (finishPlanning = resolve));
    const commit: CommitRelationship = async (command, current) => {
      markStarted();
      await planning;
      if (!current()) return { status: "unavailable" };
      return other.commit(command, current);
    };
    const ask = await connect(open.source, {
      commitRelationship: open.commit,
      getAuthorisedVaultIds: () => ["vault-a", "vault-b"],
      vaultAccess: {
        getAvailability: async (vaultId) => ({
          vaultId,
          displayName: null,
          availability: "ready",
        }),
        openScopedSource: async () => ({
          source: other.source,
          commitRelationship: commit,
          release: () => undefined,
        }),
      },
    });
    const [rival] = (await ask("get_entity", "king", envelope)).connections;
    const pending = ask(
      "delete_relationship",
      { ...edit("r1", rival), expectedVaultId: "vault-b" },
      envelope,
    );
    await started;
    ask.setCanWrite(false);
    finishPlanning();

    expect(await pending).toMatchObject({ status: "unavailable" });
    expect(other.links()).toHaveLength(2);
  });

  it("knows a repeated request after its vault was opened", async () => {
    const vaults = {
      "vault-a": makeVault("vault-a", rivals()),
      "vault-b": makeVault("vault-b", rivals()),
    };
    let open: keyof typeof vaults = "vault-a";
    const live: NoteSource = {
      activeVaultId: () => open,
      findNotes: async () => [],
      readNote: (id) => vaults[open].source.readNote(id),
      connectionsOf: (id) => vaults[open].source.connectionsOf(id),
    };
    const ask = await connect(live, {
      commitRelationship: (...args) => vaults[open].commit(...args),
      getAuthorisedVaultIds: () => ["vault-a", "vault-b"],
      vaultAccess: {
        getAvailability: async (vaultId) => ({
          vaultId,
          displayName: null,
          availability: "ready",
        }),
        openScopedSource: async () => ({
          source: vaults["vault-b"].source,
          commitRelationship: vaults["vault-b"].commit,
          release: () => undefined,
        }),
      },
    });
    const [rival] = (await ask("get_entity", "king", envelope)).connections;
    const request = {
      ...edit("r1", rival),
      expectedVaultId: "vault-b",
      label: "Old rival",
    };
    const saved = await ask("update_relationship", request, envelope);
    expect(saved).toMatchObject({ status: "saved", label: "Old rival" });
    open = "vault-b";
    expect(await ask("update_relationship", request, envelope)).toEqual(saved);
    expect(vaults["vault-b"].commit).toHaveBeenCalledOnce();
  });

  it("keeps the answer for an entry with very many links in bounds", async () => {
    const links = Array.from({ length: 2000 }, (_, i) => ({
      target: "duke",
      type: "enemy",
      label: `"${i}"`,
    }));
    const ask = await connect(makeVault("vault-a", links).source, {});
    const answer = await ask("get_entity", "king");
    const { connections, connectionsOmitted } = answer;
    expect(connections.length).toBeGreaterThan(50);
    expect(connections.length + Number(connectionsOmitted)).toBe(2000);
    expect(JSON.stringify(JSON.stringify(connections)).length).toBeLessThan(
      21_000,
    );
    expect(JSON.stringify(JSON.stringify(answer)).length).toBeLessThan(
      MAX_REPLY_CHARS,
    );
  });
});
