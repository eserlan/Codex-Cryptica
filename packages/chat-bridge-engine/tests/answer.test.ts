import { describe, expect, it, vi } from "vitest";
import { answerCommand, MAX_REPLY_CHARS } from "../src/answer";
import { aggregateLabels, formatListLabelsPage } from "../src/labels";
import type {
  NoteSource,
  SharedConnection,
  SharedNote,
  ShareGrant,
  VaultLabelSummary,
} from "../src/types";

const voice: SharedNote = {
  id: "voice",
  title: "Writing Voice",
  type: "note",
  aliases: ["House style"],
  labels: ["publishing", "worldbuilding"],
  content: "Humour should arise naturally from the situation.",
  lore: "",
  hidden: false,
};
const king: SharedNote = {
  id: "king",
  title: "The King",
  type: "character",
  aliases: [],
  labels: ["royalty"],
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
  customListLabels?: () => Promise<VaultLabelSummary[]>,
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
    listLabels:
      customListLabels ??
      (async () =>
        aggregateLabels(
          notes.map((note) => ({ labels: note.labels, hidden: note.hidden })),
        )),
    listNotes: async () =>
      notes.map((note) => ({
        id: note.id,
        title: note.title,
        type: note.type,
        labels: note.labels,
        hidden: note.hidden,
      })),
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
    const voiceAnswer = JSON.parse((await ask("get_entity", "voice"))!);
    expect(voiceAnswer).toEqual({
      ...plain,
      text: content,
      connections: [],
    });
    expect(voiceAnswer).not.toHaveProperty("labelsOmitted");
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
      labels: ["royalty"],
      hiddenFromPlayers: true,
    };
    expect(await found("poisoned")).toEqual([
      { ...named, gmOnlyExcerpt: king.lore },
    ]);
    expect(await found("king north")).toEqual([
      { ...named, excerpt: king.content },
    ]);
    // The index also covers fields text search does not score, such as labels.
    expect(await found("publishing")).toEqual([]);
    expect(await found("royalty")).toEqual([]);
  });

  it("normalises mixed-case duplicate labels and bounds oversized label lists", async () => {
    const manyLabels = Array.from({ length: 70 }, (_, i) => `tag-${i}`);
    const messy: SharedNote = {
      ...voice,
      id: "messy",
      title: "Messy Note",
      labels: ["  Publishing ", "publishing", "Worldbuilding", "bad\nlabel"],
    };
    const tagged: SharedNote = {
      ...king,
      id: "tagged",
      title: "Tagged Note",
      labels: manyLabels,
    };
    const { ask } = setup([messy, tagged]);

    const messyEntity = JSON.parse((await ask("get_entity", "messy"))!);
    expect(messyEntity.labels).toEqual(["publishing", "worldbuilding"]);
    expect(messyEntity).not.toHaveProperty("labelsOmitted");

    const taggedEntity = JSON.parse((await ask("get_entity", "tagged"))!);
    expect(taggedEntity.labels).toEqual(manyLabels.slice(0, 64));
    expect(taggedEntity.labelsOmitted).toBe(6);

    const searchResults = JSON.parse(
      (await ask("search_entities", "note"))!,
    ) as Array<{ id: string; labels: string[]; labelsOmitted?: number }>;
    const byId = Object.fromEntries(searchResults.map((r) => [r.id, r]));
    expect(byId.messy.labels).toEqual(["publishing", "worldbuilding"]);
    expect(byId.messy).not.toHaveProperty("labelsOmitted");
    expect(byId.tagged.labels).toEqual(manyLabels.slice(0, 20));
    expect(byId.tagged.labelsOmitted).toBe(50);
  });

  it("refuses another vault, an expired share and unknown tools", async () => {
    const { ask, openVault, advanceTo, reads } = setup();
    expect(await ask("update_entity", "voice")).toBeNull();
    openVault("vault-b");
    expect(await ask("get_entity", "voice")).toBeNull();
    expect(await ask("search_entities", "voice")).toBeNull();
    expect(await ask("list_labels", "{}")).toBeNull();
    openVault("vault-a");
    advanceTo(1000);
    expect(await ask("get_entity", "voice")).toBeNull();
    expect(await ask("list_labels", "{}")).toBeNull();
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

  describe("list_labels", () => {
    it("returns a non-empty JSON envelope for an empty vault", async () => {
      const { ask } = setup([]);
      const raw = await ask("list_labels", "{}");
      expect(raw).toBe('{"labels":[],"truncated":false}');
      expect(await ask("list_labels", "")).toBe(
        '{"labels":[],"truncated":false}',
      );
    });

    it("deduplicates mixed-case labels per entity, tracks hiddenCount, and sorts by count desc then code-unit label asc", async () => {
      const notes: SharedNote[] = [
        {
          ...voice,
          id: "n1",
          labels: ["Publishing", "publishing", "Alpha", "beta"],
          hidden: false,
        },
        {
          ...king,
          id: "n2",
          labels: ["publishing", "Secret"],
          hidden: true,
        },
        {
          ...voice,
          id: "n3",
          labels: ["Zeta", "alpha"],
          hidden: true,
        },
      ];
      const { ask } = setup(notes);
      const reply = JSON.parse((await ask("list_labels", "{}"))!);
      expect(reply).toEqual({
        labels: [
          { label: "alpha", count: 2, hiddenCount: 1 },
          { label: "publishing", count: 2, hiddenCount: 1 },
          { label: "beta", count: 1 },
          { label: "secret", count: 1, hiddenCount: 1 },
          { label: "zeta", count: 1, hiddenCount: 1 },
        ],
        truncated: false,
      });
      // hiddenCount must be omitted when 0
      const beta = reply.labels.find(
        (item: { label: string }) => item.label === "beta",
      );
      expect(beta).not.toHaveProperty("hiddenCount");
      expect(reply).not.toHaveProperty("nextCursor");
    });

    it("paginates with limit and cursor, and handles past-end cursors", async () => {
      const notes: SharedNote[] = [
        {
          ...voice,
          id: "n1",
          labels: ["a", "b", "c", "d", "e"],
          hidden: false,
        },
      ];
      const { ask } = setup(notes);

      const page1 = JSON.parse(
        (await ask("list_labels", JSON.stringify({ limit: 2 })))!,
      );
      expect(page1).toEqual({
        labels: [
          { label: "a", count: 1 },
          { label: "b", count: 1 },
        ],
        truncated: true,
        nextCursor: "2",
      });

      const page2 = JSON.parse(
        (await ask(
          "list_labels",
          JSON.stringify({ limit: 2, cursor: page1.nextCursor }),
        ))!,
      );
      expect(page2).toEqual({
        labels: [
          { label: "c", count: 1 },
          { label: "d", count: 1 },
        ],
        truncated: true,
        nextCursor: "4",
      });

      const page3 = JSON.parse(
        (await ask(
          "list_labels",
          JSON.stringify({ limit: 2, cursor: page2.nextCursor }),
        ))!,
      );
      expect(page3).toEqual({
        labels: [{ label: "e", count: 1 }],
        truncated: false,
      });
      expect(page3).not.toHaveProperty("nextCursor");

      const pastEnd = JSON.parse(
        (await ask("list_labels", JSON.stringify({ cursor: "500" })))!,
      );
      expect(pastEnd).toEqual({ labels: [], truncated: false });
    });

    it("stops before exceeding MAX_REPLY_CHARS - 200 on double-serialized output", async () => {
      const summaries: VaultLabelSummary[] = Array.from(
        { length: 200 },
        (_, i) => ({
          label: `${String(i).padStart(3, "0")}-${"\u001f".repeat(60)}`,
          count: 1000 - i,
          hiddenCount: 1,
        }),
      );
      const { ask } = setup([], {}, async () => summaries);
      const raw = (await ask("list_labels", JSON.stringify({ limit: 200 })))!;
      expect(JSON.stringify(raw).length).toBeLessThanOrEqual(
        MAX_REPLY_CHARS - 200,
      );
      const parsed = JSON.parse(raw);
      expect(parsed.labels.length).toBeGreaterThan(0);
      expect(parsed.labels.length).toBeLessThan(200);
      expect(parsed.truncated).toBe(true);
      expect(parsed.nextCursor).toBe(String(parsed.labels.length));

      // Also verify bounded truncation with a tight maxReplyChars budget.
      const smallRaw = formatListLabelsPage(
        summaries,
        { limit: 200, offset: 0 },
        1500,
      );
      expect(JSON.stringify(smallRaw).length).toBeLessThanOrEqual(1300);
      const smallParsed = JSON.parse(smallRaw);
      expect(smallParsed.truncated).toBe(true);
      expect(smallParsed.labels.length).toBeGreaterThan(0);
      expect(smallParsed.labels.length).toBeLessThan(200);
      expect(smallParsed.nextCursor).toBe(String(smallParsed.labels.length));
    });

    it("fails closed on invalid arguments, cursors, missing listLabels, and mid-flight vault switches", async () => {
      const { ask } = setup();
      for (const bad of [
        "not json",
        "[]",
        "null",
        "123",
        '"str"',
        '{"vault":"other"}',
        '{"limit":0}',
        '{"limit":201}',
        '{"limit":1.5}',
        '{"limit":"10"}',
        '{"limit":null}',
        '{"cursor":""}',
        '{"cursor":"-1"}',
        '{"cursor":"01"}',
        '{"cursor":"abc"}',
        '{"cursor":0}',
        '{"cursor":"1234567"}',
      ]) {
        expect(await ask("list_labels", bad)).toBeNull();
      }

      // Missing source.listLabels fails closed
      const { ask: askWithout, source: withoutSource } = setup();
      delete withoutSource.listLabels;
      expect(await askWithout("list_labels", "{}")).toBeNull();

      // Vault switch during await drops the reply
      const { ask: askSwitch, source, openVault } = setup();
      const orig = source.listLabels!;
      source.listLabels = async () => {
        const res = await orig();
        openVault("vault-b");
        return res;
      };
      expect(await askSwitch("list_labels", "{}")).toBeNull();
    });
  });

  describe("search_entities filtering and pagination", () => {
    it("matches all labels by default, any label when requested, and returns empty envelope for unknown labels", async () => {
      const notes: SharedNote[] = [
        voice, // labels: ["publishing", "worldbuilding"], type: "note"
        king, // labels: ["royalty"], type: "character", hidden: true
        {
          id: "editor",
          title: "Senior Editor",
          type: "character",
          aliases: [],
          labels: ["Publishing", "publishing", "editorial"],
          content: "Edits manuscripts.",
          lore: "",
          hidden: false,
        },
      ];
      const { ask } = setup(notes);

      // Default labelMatch ("all") requires every requested label
      const both = JSON.parse(
        (await ask(
          "search_entities",
          JSON.stringify({ labels: ["Publishing", "Worldbuilding"] }),
        ))!,
      );
      expect(both).toEqual({
        results: [
          {
            id: "voice",
            title: "Writing Voice",
            type: "note",
            labels: ["publishing", "worldbuilding"],
            excerpt: voice.content,
          },
        ],
        truncated: false,
      });

      // Single label matches both voice and editor, sorted code-unit title asc
      const pubOnly = JSON.parse(
        (await ask(
          "search_entities",
          JSON.stringify({ labels: ["publishing"] }),
        ))!,
      );
      expect(pubOnly.results.map((r: { id: string }) => r.id)).toEqual([
        "editor",
        "voice",
      ]);
      expect(pubOnly.truncated).toBe(false);
      expect(pubOnly).not.toHaveProperty("nextCursor");

      // Unknown label with labelMatch: "all" returns empty envelope
      expect(
        await ask(
          "search_entities",
          JSON.stringify({ labels: ["publishing", "unknown"] }),
        ),
      ).toBe('{"results":[],"truncated":false}');

      // labelMatch: "any" matches when at least one requested label is present
      const anyMatch = JSON.parse(
        (await ask(
          "search_entities",
          JSON.stringify({
            labels: ["royalty", "unknown"],
            labelMatch: "any",
          }),
        ))!,
      );
      expect(anyMatch).toEqual({
        results: [
          {
            id: "king",
            title: "The King",
            type: "character",
            hiddenFromPlayers: true,
            labels: ["royalty"],
            excerpt: king.content,
          },
        ],
        truncated: false,
      });

      // Sole unknown label with labelMatch: "any" returns empty envelope
      expect(
        await ask(
          "search_entities",
          JSON.stringify({ labels: ["unknown"], labelMatch: "any" }),
        ),
      ).toBe('{"results":[],"truncated":false}');
    });

    it("supports label-only (including blank query), type-only, and combined text + label + type queries", async () => {
      const notes: SharedNote[] = [
        voice,
        king,
        {
          id: "queen",
          title: "The Queen",
          type: "Character",
          aliases: [],
          labels: ["Royalty"],
          content: "Rules the south.",
          lore: "Secretly poisoned the wine.",
          hidden: true,
        },
        {
          id: "crown",
          title: "The Crown",
          type: "item",
          aliases: [],
          labels: ["royalty"],
          content: "Poisoned gold.",
          lore: "",
          hidden: false,
        },
      ];
      const { ask, reads } = setup(notes);

      // Blank query + labels triggers label-only search and only reads matching entries
      const labelOnly = JSON.parse(
        (await ask(
          "search_entities",
          JSON.stringify({ query: "   ", labels: ["royalty"] }),
        ))!,
      );
      expect(labelOnly.results.map((r: { id: string }) => r.id)).toEqual([
        "crown",
        "king",
        "queen",
      ]);
      expect(reads).not.toContain("voice");

      reads.length = 0;
      // Type-only query matches case-insensitively
      const typeOnly = JSON.parse(
        (await ask("search_entities", JSON.stringify({ type: "CHARACTER" })))!,
      );
      expect(typeOnly.results.map((r: { id: string }) => r.id)).toEqual([
        "king",
        "queen",
      ]);
      expect(reads).toEqual(["king", "queen"]);

      // Combined query + labels + type filters before scoring and returns gmOnlyExcerpt
      const combined = JSON.parse(
        (await ask(
          "search_entities",
          JSON.stringify({
            query: "poisoned",
            labels: ["royalty"],
            type: "character",
          }),
        ))!,
      );
      expect(combined).toEqual({
        results: [
          {
            id: "king",
            title: "The King",
            type: "character",
            hiddenFromPlayers: true,
            labels: ["royalty"],
            gmOnlyExcerpt: king.lore,
          },
          {
            id: "queen",
            title: "The Queen",
            type: "Character",
            hiddenFromPlayers: true,
            labels: ["royalty"],
            gmOnlyExcerpt: "Secretly poisoned the wine.",
          },
        ],
        truncated: false,
      });
    });

    it("filters before limits so a labelled entry ranked past 30 text hits is still found", async () => {
      const decoys: SharedNote[] = Array.from({ length: 35 }, (_, i) => ({
        id: `decoy-${String(i).padStart(2, "0")}`,
        title: `Voice Decoy ${i}`,
        type: "note",
        aliases: [],
        labels: ["common"],
        content: "Humour and voice in every line.",
        lore: "",
        hidden: false,
      }));
      const rare: SharedNote = {
        id: "rare-hit",
        title: "Obscure Scroll",
        type: "note",
        aliases: [],
        labels: ["rare"],
        content: "Mentions voice once at the bottom.",
        lore: "",
        hidden: false,
      };
      const { ask, source, reads } = setup([...decoys, rare]);
      // Simulate findNotes truncating at 30 with only decoys in top 30
      source.findNotes = async (_query, limit) =>
        decoys.slice(0, limit).map((n) => n.id);

      // Legacy search without filter misses rare-hit
      const legacy = JSON.parse((await ask("search_entities", "voice"))!);
      expect(
        legacy.some((item: { id: string }) => item.id === "rare-hit"),
      ).toBe(false);

      reads.length = 0;
      // Filtered search scans listNotes() before limit and finds rare-hit without reading decoys
      const filtered = JSON.parse(
        (await ask(
          "search_entities",
          JSON.stringify({ query: "voice", labels: ["rare"] }),
        ))!,
      );
      expect(filtered).toEqual({
        results: [
          {
            id: "rare-hit",
            title: "Obscure Scroll",
            type: "note",
            labels: ["rare"],
            excerpt: rare.content,
          },
        ],
        truncated: false,
      });
      expect(reads).toEqual(["rare-hit"]);
    });

    it("sorts deterministically by code-unit title and id and paginates without gaps or duplicates", async () => {
      const notes: SharedNote[] = [
        {
          id: "id-b",
          title: "alpha",
          type: "note",
          aliases: [],
          labels: ["pack"],
          content: "Body",
          lore: "",
          hidden: false,
        },
        {
          id: "id-a",
          title: "Alpha",
          type: "note",
          aliases: [],
          labels: ["pack"],
          content: "Body",
          lore: "",
          hidden: false,
        },
        {
          id: "id-c",
          title: "alpha",
          type: "note",
          aliases: [],
          labels: ["pack"],
          content: "Body",
          lore: "",
          hidden: false,
        },
        {
          id: "id-z",
          title: "Zebra",
          type: "note",
          aliases: [],
          labels: ["pack"],
          content: "Body",
          lore: "",
          hidden: false,
        },
      ];
      const { ask, reads } = setup(notes);

      const page1 = JSON.parse(
        (await ask(
          "search_entities",
          JSON.stringify({ labels: ["pack"], limit: 2 }),
        ))!,
      );
      // Lowercased "alpha" precedes "Zebra"; raw "Alpha" < "alpha"; then id-b < id-c
      expect(page1).toMatchObject({
        results: [{ id: "id-a" }, { id: "id-b" }],
        truncated: true,
        nextCursor: "2",
      });
      expect(reads).toEqual(["id-a", "id-b"]);

      const page2 = JSON.parse(
        (await ask(
          "search_entities",
          JSON.stringify({
            labels: ["pack"],
            limit: 2,
            cursor: page1.nextCursor,
          }),
        ))!,
      );
      expect(page2).toMatchObject({
        results: [{ id: "id-c" }, { id: "id-z" }],
        truncated: false,
      });
      expect(page2).not.toHaveProperty("nextCursor");

      // Past-end cursor returns empty structured envelope
      expect(
        await ask(
          "search_entities",
          JSON.stringify({ labels: ["pack"], cursor: "500" }),
        ),
      ).toBe('{"results":[],"truncated":false}');

      // Unfiltered paginated text query returns structured envelope too
      const textPage = JSON.parse(
        (await ask(
          "search_entities",
          JSON.stringify({ query: "body", limit: 2 }),
        ))!,
      );
      expect(textPage).toMatchObject({
        results: [{ id: "id-a" }, { id: "id-b" }],
        truncated: true,
        nextCursor: "2",
      });
    });

    it("uses gmOnlyExcerpt on label-only hits with blank content and non-blank lore", async () => {
      const secretOnly: SharedNote = {
        id: "secret-only",
        title: "Secret Only",
        type: "note",
        aliases: [],
        labels: ["cult"],
        content: "   ",
        lore: "Hidden ritual under the keep.",
        hidden: true,
      };
      const { ask } = setup([secretOnly]);
      const reply = JSON.parse(
        (await ask("search_entities", JSON.stringify({ labels: ["cult"] })))!,
      );
      expect(reply).toEqual({
        results: [
          {
            id: "secret-only",
            title: "Secret Only",
            type: "note",
            hiddenFromPlayers: true,
            labels: ["cult"],
            gmOnlyExcerpt: "Hidden ritual under the keep.",
          },
        ],
        truncated: false,
      });
      expect(reply.results[0]).not.toHaveProperty("excerpt");
    });

    it("truncates oversized structured pages within MAX_REPLY_CHARS - 200 double-serialised", async () => {
      const notes: SharedNote[] = Array.from({ length: 50 }, (_, i) => ({
        id: `heavy-${String(i).padStart(2, "0")}`,
        title: `Heavy ${i}`,
        type: "note",
        aliases: [],
        labels: Array.from(
          { length: 20 },
          (_, j) => `lbl-${j}-${"\\".repeat(25)}`,
        ),
        content: '"'.repeat(300),
        lore: "",
        hidden: false,
      }));
      const { ask } = setup(notes);
      const raw = (await ask(
        "search_entities",
        JSON.stringify({ labels: ["lbl-0-" + "\\".repeat(25)], limit: 50 }),
      ))!;
      expect(JSON.stringify(raw).length).toBeLessThanOrEqual(
        MAX_REPLY_CHARS - 200,
      );
      const parsed = JSON.parse(raw);
      expect(parsed.results.length).toBeGreaterThan(0);
      expect(parsed.results.length).toBeLessThan(50);
      expect(parsed.truncated).toBe(true);
      expect(parsed.nextCursor).toBe(String(parsed.results.length));
    });

    it("skips vanished entries during paginated reads and avoids infinite cursor loops on tiny budgets", async () => {
      const notes: SharedNote[] = [
        { ...voice, id: "a", title: "A", labels: ["x"] },
        { ...voice, id: "b", title: "B", labels: ["x"] },
        { ...voice, id: "c", title: "C", labels: ["x"] },
      ];
      const { ask, source } = setup(notes);
      const origRead = source.readNote;
      source.readNote = async (id) => (id === "b" ? null : origRead(id));

      const page1 = JSON.parse(
        (await ask(
          "search_entities",
          JSON.stringify({ labels: ["x"], limit: 2 }),
        ))!,
      );
      expect(page1).toMatchObject({
        results: [{ id: "a" }],
        truncated: true,
        nextCursor: "2",
      });
      const page2 = JSON.parse(
        (await ask(
          "search_entities",
          JSON.stringify({ labels: ["x"], limit: 2, cursor: page1.nextCursor }),
        ))!,
      );
      expect(page2).toMatchObject({
        results: [{ id: "c" }],
        truncated: false,
      });

      const { formatSearchPage } = await import("../src/search");
      const tiny = JSON.parse(
        formatSearchPage([{ id: "a", title: "A" }], 0, 5, 220),
      );
      expect(tiny).toEqual({ results: [], truncated: false });
    });

    it("treats malformed brace-prefixed text as legacy literal search and rejects invalid structured args", async () => {
      const braceNote: SharedNote = {
        ...voice,
        id: "brace",
        title: "{draft",
        content: "{draft note",
      };
      const { ask } = setup([braceNote]);

      // Malformed JSON starting with '{' falls back to legacy literal text query
      const literal = JSON.parse((await ask("search_entities", "{draft"))!);
      expect(literal).toEqual([
        {
          id: "brace",
          title: "{draft",
          type: "note",
          labels: ["publishing", "worldbuilding"],
          excerpt: "{draft note",
        },
      ]);

      // Valid JSON violations fail closed with null
      for (const bad of [
        "{}",
        '{"limit":5}',
        '{"cursor":"0"}',
        '{"query":"   "}',
        '{"labelMatch":"any"}',
        '{"query":"voice","labelMatch":"any"}',
        '{"labels":[]}',
        '{"labels":"npc"}',
        '{"labels":[""]}',
        '{"labels":["bad\\nlabel"]}',
        JSON.stringify({ labels: ["x".repeat(65)] }),
        JSON.stringify({ labels: Array.from({ length: 21 }, () => "a") }),
        '{"labels":["a"],"labelMatch":"some"}',
        '{"type":""}',
        '{"type":"  "}',
        '{"type":"a\\nb"}',
        JSON.stringify({ type: "x".repeat(65) }),
        JSON.stringify({ query: "x".repeat(301) }),
        '{"labels":["a"],"limit":0}',
        '{"labels":["a"],"limit":51}',
        '{"labels":["a"],"limit":1.5}',
        '{"labels":["a"],"limit":"10"}',
        '{"labels":["a"],"cursor":"-1"}',
        '{"labels":["a"],"cursor":"01"}',
        '{"labels":["a"],"cursor":"abc"}',
        '{"labels":["a"],"vault":"other"}',
      ]) {
        expect(await ask("search_entities", bad)).toBeNull();
      }
    });

    it("fails closed when listNotes is missing or vault switches mid-flight", async () => {
      const { ask: askWithout, source: without } = setup();
      delete without.listNotes;
      expect(
        await askWithout(
          "search_entities",
          JSON.stringify({ labels: ["publishing"] }),
        ),
      ).toBeNull();
      // Legacy search still works without listNotes
      expect(
        JSON.parse((await askWithout("search_entities", "voice"))!),
      ).toHaveLength(1);

      // Vault switch during listNotes drops reply
      const { ask: askSwitch1, source: s1, openVault: ov1 } = setup();
      const origList = s1.listNotes!;
      s1.listNotes = async () => {
        const res = await origList();
        ov1("vault-b");
        return res;
      };
      expect(
        await askSwitch1(
          "search_entities",
          JSON.stringify({ labels: ["publishing"] }),
        ),
      ).toBeNull();

      // Vault switch between readShared batches drops reply
      const many: SharedNote[] = Array.from({ length: 20 }, (_, i) => ({
        ...voice,
        id: `n-${i}`,
        title: `Note ${i}`,
        labels: ["batch"],
      }));
      const { ask: askSwitch2, source: s2, openVault: ov2 } = setup(many);
      const origRead = s2.readNote;
      let count = 0;
      s2.readNote = async (id) => {
        count += 1;
        if (count === 17) ov2("vault-b");
        return origRead(id);
      };
      expect(
        await askSwitch2(
          "search_entities",
          JSON.stringify({ query: "humour", labels: ["batch"] }),
        ),
      ).toBeNull();
    });
  });
});
