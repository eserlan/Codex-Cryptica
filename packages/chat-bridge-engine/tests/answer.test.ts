import { describe, expect, it } from "vitest";
import { answerCommand, MAX_REPLY_CHARS } from "../src/answer";
import type { NoteSource, SharedNote, ShareGrant } from "../src/types";

const voice: SharedNote = {
  id: "voice",
  title: "Writing Voice",
  type: "note",
  aliases: ["House style"],
  content: "Humour should arise naturally from the situation.",
  lore: "",
};
const king: SharedNote = {
  id: "king",
  title: "The King",
  type: "character",
  aliases: [],
  content: "Rules the north.",
  lore: "Secretly poisoned his brother.",
};

function setup(notes: SharedNote[] = [voice, king]) {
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
    const { lore: _none, ...plain } = voice;
    expect(JSON.parse((await ask("get_entity", "voice"))!)).toEqual(plain);
    const { lore, ...open } = king;
    expect(JSON.parse((await ask("get_entity", "king"))!)).toEqual({
      ...open,
      gmOnlyLore: lore,
    });
    expect(await ask("get_entity", "missing")).toBeNull();
  });

  it("finds GM-only lore and marks where the excerpt came from", async () => {
    const { ask } = setup();
    const found = async (query: string) =>
      JSON.parse((await ask("search_entities", query))!);
    const named = { id: "king", title: "The King", type: "character" };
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
      content: "A voice, writing.",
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
    expect(long.content.startsWith(answer.content)).toBe(true);
    expect(answer.content.length).toBeGreaterThan(5000);

    const both = setup([{ ...long, lore: long.content }]);
    const reply = (await both.ask("get_entity", "voice"))!;
    expect(JSON.stringify({ id: "x", text: reply }).length).toBeLessThan(
      MAX_REPLY_CHARS,
    );
    expect(JSON.parse(reply).gmOnlyLore.length).toBeGreaterThan(2500);
  });
});
