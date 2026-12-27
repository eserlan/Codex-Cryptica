import { describe, expect, it, vi } from "vitest";
import { answerCommand, MAX_REPLY_CHARS } from "../src/answer";
import type {
  NoteSource,
  SharedConnection,
  SharedNote,
  ShareGrant,
} from "../src/types";

const voice: SharedNote = {
  id: "voice",
  title: "Writing Voice",
  type: "note",
  aliases: ["House style"],
  content: "Humour should arise naturally from the situation.",
  lore: "",
  hidden: false,
};
const king: SharedNote = {
  id: "king",
  title: "The King",
  type: "character",
  aliases: [],
  content: "Rules the north.",
  lore: "Secretly poisoned his brother.",
  hidden: true,
};

const rival: SharedConnection = {
  id: "duke",
  title: "The Duke",
  type: "character",
  direction: "to",
  relation: "enemy",
  label: "Rival",
  hidden: true,
};

function setup(
  notes: SharedNote[] = [voice, king],
  links: Record<string, SharedConnection[]> = {},
) {
  let vault: string | null = "vault-a";
  let time = 0;
  const reads: string[] = [];
  const source: NoteSource = {
    activeVaultId: () => vault,
    // Like the app's index, this can match text the client may not see.
    findNotes: async () => notes.map((note) => note.id),
    readNote: async (id) => {
      reads.push(id);
      return notes.find((note) => note.id === id) ?? null;
    },
    connectionsOf: (id) => links[id] ?? [],
  };
  const grant: ShareGrant = {
    vaultId: "vault-a",
    expiresAt: 1000,
  };
  const ask = (name: string, value: string) =>
    answerCommand({ name, value }, grant, source, () => time);
  return {
    ask,
    reads,
    source,
    openVault: (id: string | null) => (vault = id),
    advanceTo: (at: number) => (time = at),
  };
}

describe("answerCommand", () => {
  it("returns any entry of the vault, and nothing for an unknown ID", async () => {
    const { ask } = setup();
    const { lore: _none, hidden: _shown, content, ...plain } = voice;
    expect(JSON.parse((await ask("get_entity", "voice"))!)).toEqual({
      ...plain,
      text: content,
      connections: [],
    });
    const { lore, hidden: _secret, content: body, ...open } = king;
    expect(JSON.parse((await ask("get_entity", "king"))!)).toEqual({
      ...open,
      text: body,
      hiddenFromPlayers: true,
      gmOnlyLore: lore,
      connections: [],
    });
    expect(await ask("get_entity", "missing")).toBeNull();
  });

  it("finds GM-only lore and marks where the excerpt came from", async () => {
    const { ask } = setup();
    const found = async (query: string) =>
      JSON.parse((await ask("search_entities", query))!);
    const named = {
      id: "king",
      title: "The King",
      type: "character",
      hiddenFromPlayers: true,
    };
    expect(await found("poisoned")).toEqual([
      { ...named, gmOnlyExcerpt: king.lore },
    ]);
    expect(await found("king north")).toEqual([
      { ...named, excerpt: king.content },
    ]);
    // The index also covers fields we never send, such as labels.
    expect(await found("label-only")).toEqual([]);
  });

  it("refuses another vault, an expired share and unknown tools", async () => {
    const { ask, openVault, advanceTo, reads } = setup();
    expect(await ask("update_entity", "voice")).toBeNull();
    openVault("vault-b");
    expect(await ask("get_entity", "voice")).toBeNull();
    expect(await ask("search_entities", "voice")).toBeNull();
    openVault("vault-a");
    advanceTo(1000);
    expect(await ask("get_entity", "voice")).toBeNull();
    expect(reads).toEqual([]);
  });

  it("drops a note when the vault changes while it loads", async () => {
    const { ask, openVault, source } = setup();
    const read = source.readNote;
    source.readNote = async (id) => {
      const note = await read(id);
      openVault("vault-b");
      return note;
    };
    expect(await ask("get_entity", "voice")).toBeNull();
    openVault("vault-a");
    expect(await ask("search_entities", "voice")).toBeNull();
  });

  it("ranks name matches first and accepts aliases", async () => {
    const other = {
      ...king,
      id: "other",
      title: "Style",
      text: "A voice, writing.",
    };
    const { ask } = setup([other, voice]);
    const ids = async (query: string) =>
      JSON.parse((await ask("search_entities", query))!).map(
        (result: SharedNote) => result.id,
      );
    expect(await ids("the writing voice")).toEqual(["voice", "other"]);
    expect(await ids("house")).toEqual(["voice"]);
    expect(await ids("dragons")).toEqual([]);
    expect(await ids("st")).toEqual(["other", "voice"]);
    expect(await ids("  ")).toEqual([]);
  });

  it("keeps a long note within the relay's limit and says it was cut", async () => {
    const long = { ...voice, content: '"\n'.repeat(40_000) };
    const { ask } = setup([long]);
    const text = (await ask("get_entity", "voice"))!;
    expect(JSON.stringify({ id: "x", text }).length).toBeLessThan(
      MAX_REPLY_CHARS,
    );
    const answer = JSON.parse(text);
    expect(answer.truncated).toBe(true);
    expect(long.content.startsWith(answer.text)).toBe(true);
    expect(answer.text.length).toBeGreaterThan(5000);

    const both = setup([{ ...long, lore: long.content }]);
    const reply = (await both.ask("get_entity", "voice"))!;
    expect(JSON.stringify({ id: "x", text: reply }).length).toBeLessThan(
      MAX_REPLY_CHARS,
    );
    expect(JSON.parse(reply).gmOnlyLore.length).toBeGreaterThan(2500);
  });

  it("lists links both ways and marks the secret ones", async () => {
    const open: SharedConnection = {
      id: "voice",
      title: "Writing Voice",
      type: "note",
      direction: "from",
      relation: "neutral",
      hidden: false,
    };
    const { ask } = setup([king], { king: [rival, open] });
    const { hidden: _secret, ...duke } = rival;
    const { hidden: _shown, ...plain } = open;
    const answer = JSON.parse((await ask("get_entity", "king"))!);
    expect(answer.connections).toEqual([
      { ...duke, hiddenFromPlayers: true },
      plain,
    ]);
    expect(answer).not.toHaveProperty("connectionsOmitted");
  });

  it("never lists links of a vault that was not shared", async () => {
    const { ask, source, openVault } = setup([king], { king: [rival] });
    const read = source.readNote;
    source.readNote = async (id) => {
      const note = await read(id);
      openVault("vault-b");
      return note;
    };
    const links = vi.spyOn(source, "connectionsOf");
    expect(await ask("get_entity", "king")).toBeNull();
    expect(links).not.toHaveBeenCalled();
  });

  it("fits a long entry with many links and says how many it left out", async () => {
    const links = Array.from({ length: 2000 }, () => ({
      ...rival,
      label: '"'.repeat(500),
    }));
    const long = { ...king, content: '"\n'.repeat(40_000) };
    const { ask } = setup([long], { king: links });
    const text = (await ask("get_entity", "king"))!;
    expect(JSON.stringify({ id: "x", text }).length).toBeLessThan(
      MAX_REPLY_CHARS,
    );
    const answer = JSON.parse(text);
    expect(answer.connections.length).toBeGreaterThan(10);
    expect(answer.connections.length + answer.connectionsOmitted).toBe(2000);
    expect(answer.text.length).toBeGreaterThan(5000);
  });
});
