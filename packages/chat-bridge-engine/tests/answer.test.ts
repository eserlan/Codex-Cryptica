import { describe, expect, it } from "vitest";
import { answerCommand, MAX_REPLY_CHARS } from "../src/answer";
import type { NoteSource, SharedNote, ShareGrant } from "../src/types";

const voice: SharedNote = {
  id: "voice",
  title: "Writing Voice",
  content: "Humour should arise naturally from the situation.",
};
const secret: SharedNote = {
  id: "secret",
  title: "Humour of the hidden king",
  content: "Humour humour humour",
};

function setup(notes: SharedNote[] = [voice, secret]) {
  let vault: string | null = "vault-a";
  let time = 0;
  const reads: string[] = [];
  const source: NoteSource = {
    activeVaultId: () => vault,
    readNote: async (id) => {
      reads.push(id);
      return notes.find((note) => note.id === id) ?? null;
    },
  };
  const grant: ShareGrant = {
    vaultId: "vault-a",
    noteIds: ["voice"],
    expiresAt: 1000,
  };
  const ask = (name: string, value: string, over: Partial<ShareGrant> = {}) =>
    answerCommand({ name, value }, { ...grant, ...over }, source, () => time);
  return {
    ask,
    reads,
    source,
    openVault: (id: string | null) => (vault = id),
    advanceTo: (at: number) => (time = at),
  };
}

describe("answerCommand", () => {
  it("returns a shared note", async () => {
    const { ask } = setup();
    expect(JSON.parse((await ask("get_entity", "voice"))!)).toEqual(voice);
  });

  it("never reads or reveals a note that was not shared", async () => {
    const { ask, reads } = setup();
    expect(await ask("get_entity", "secret")).toBeNull();
    const results = await ask("search_entities", "humour king");
    expect(JSON.parse(results!)).toEqual([
      { id: "voice", title: "Writing Voice", excerpt: voice.content },
    ]);
    expect(reads).not.toContain("secret");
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

  it("ranks title matches first and ignores short words", async () => {
    const other = { id: "other", title: "Style", content: "A voice, writing." };
    const { ask } = setup([other, voice]);
    const noteIds = ["other", "voice"];
    const ids = async (query: string) =>
      JSON.parse((await ask("search_entities", query, { noteIds }))!).map(
        (result: SharedNote) => result.id,
      );
    expect(await ids("the writing voice")).toEqual(["voice", "other"]);
    expect(await ids("dragons")).toEqual([]);
    expect(await ids("st")).toEqual(["other"]);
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
  });
});
