import { describe, expect, it, vi } from "vitest";
import { computeImageRevision, type EntityImageAttachment } from "schema";
import { answerCommand, MAX_REPLY_CHARS } from "../src/answer";
import { storedVault } from "../src/background";
import { addRevision } from "../src/edits";
import { connectionsOf, toSharedNote, type VaultEntry } from "../src/entries";
import { formatListEntityImagesPage } from "../src/image-discovery";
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
      parentId: null,
      hasImage: false,
      imageCount: 0,
      text: content,
      connections: [],
    });
    expect(voiceAnswer).not.toHaveProperty("labelsOmitted");
    expect(voiceAnswer).not.toHaveProperty("hiddenImageCount");
    const { lore, hidden: _secret, content: body, ...open } = king;
    expect(JSON.parse((await ask("get_entity", "king"))!)).toEqual({
      ...open,
      parentId: null,
      hasImage: false,
      imageCount: 0,
      text: body,
      hiddenFromPlayers: true,
      gmOnlyLore: lore,
      connections: [],
    });
    expect(await ask("get_entity", "missing")).toBeNull();
  });

  it("exposes canonical parentId for root, child, dangling parents, independent located_in links, and secret parents", async () => {
    const rawEntries: VaultEntry[] = [
      {
        id: "ashford",
        title: "Ashford",
        type: "location",
        visibility: "hidden",
      },
      {
        id: "winebridge",
        title: "Winebridge District",
        type: "location",
        parent: "ashford",
      },
      {
        id: "legacy-child",
        title: "Old Ward",
        type: "location",
        parent: "  Ashford ",
      },
      {
        id: "crooked-copper",
        title: "The Crooked Copper",
        type: "location",
        parent: "winebridge",
        connections: [{ target: "winebridge", type: "located_in" }],
      },
      {
        id: "orphan",
        title: "Orphan Post",
        type: "location",
        parent: "Missing-District",
      },
    ];
    const byId = new Map(rawEntries.map((entry) => [entry.id, entry]));
    const shared = rawEntries.map((entry) =>
      toSharedNote(
        entry,
        { content: `${entry.title} body.` },
        entry.visibility === "hidden",
      ),
    );
    const links = Object.fromEntries(
      rawEntries.map((entry) => [
        entry.id,
        connectionsOf(
          entry.id,
          (id) => byId.get(id),
          rawEntries,
          (item) => item.visibility === "hidden",
        ),
      ]),
    );
    const { ask } = setup(shared, links);

    const root = JSON.parse((await ask("get_entity", "ashford"))!);
    expect(root.parentId).toBeNull();

    const child = JSON.parse((await ask("get_entity", "winebridge"))!);
    expect(child.parentId).toBe("ashford");
    // Secret parent is marked hidden in connections; parentId does not leak parent title/lore.
    expect(child.connections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "ashford",
          direction: "to",
          relation: "is inside",
          hiddenFromPlayers: true,
        }),
      ]),
    );

    const legacyChild = JSON.parse((await ask("get_entity", "legacy-child"))!);
    expect(legacyChild.parentId).toBe("ashford");

    const tavern = JSON.parse((await ask("get_entity", "crooked-copper"))!);
    expect(tavern.parentId).toBe("winebridge");
    expect(tavern.connections).toEqual([
      expect.objectContaining({
        id: "winebridge",
        direction: "to",
        relation: "is inside",
      }),
      expect.objectContaining({
        id: "winebridge",
        direction: "to",
        relation: "located_in",
      }),
    ]);

    const orphan = JSON.parse((await ask("get_entity", "orphan"))!);
    expect(orphan.parentId).toBe("missing-district");
    expect(orphan.connections).toEqual([]);
  });

  it("returns a bounded overflow response instead of looping when fixed metadata such as parentId exceeds the reply budget", async () => {
    const hugeParent = "a".repeat(MAX_REPLY_CHARS);
    const oversizedPublic: SharedNote = {
      ...voice,
      id: "oversized-public",
      parentId: hugeParent,
      content: "Short body.",
    };
    const oversizedHidden: SharedNote = {
      ...king,
      id: "oversized-hidden",
      parentId: hugeParent,
      content: "Secret body.",
    };
    const { ask } = setup([oversizedPublic, oversizedHidden]);

    const rawPublic = (await ask("get_entity", "oversized-public"))!;
    expect(JSON.stringify(rawPublic).length).toBeLessThanOrEqual(
      MAX_REPLY_CHARS - 200,
    );
    expect(JSON.parse(rawPublic)).toEqual({
      id: "oversized-public",
      error: "reply_too_large",
      message: "Entity metadata exceeds the reply size limit.",
    });
    // Overflow replies have no text, so addRevision leaves them non-editable.
    expect(await addRevision(rawPublic)).toBe(rawPublic);

    const rawHidden = (await ask("get_entity", "oversized-hidden"))!;
    expect(JSON.stringify(rawHidden).length).toBeLessThanOrEqual(
      MAX_REPLY_CHARS - 200,
    );
    expect(JSON.parse(rawHidden)).toEqual({
      id: "oversized-hidden",
      hiddenFromPlayers: true,
      error: "reply_too_large",
      message: "Entity metadata exceeds the reply size limit.",
    });
  });

  it("finds GM-only lore and marks where the excerpt came from", async () => {
    const { ask } = setup();
    const found = async (query: string) =>
      JSON.parse((await ask("search_entities", query))!);
    const named = {
      id: "king",
      title: "The King",
      type: "character",
      aliases: [],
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
            aliases: ["House style"],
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
            aliases: [],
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
            aliases: [],
            labels: ["royalty"],
            gmOnlyExcerpt: king.lore,
          },
          {
            id: "queen",
            title: "The Queen",
            type: "Character",
            hiddenFromPlayers: true,
            aliases: [],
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
            aliases: [],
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
            aliases: [],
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
          aliases: ["House style"],
          labels: ["publishing", "worldbuilding"],
          matchedBy: "title",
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

  describe("list_entity_images & get_entity image summary", () => {
    function makeImageEntry(overrides: Partial<VaultEntry> = {}): VaultEntry {
      return {
        id: "tavern",
        title: "The Crooked Copper",
        type: "place",
        labels: ["location"],
        ...overrides,
      };
    }

    function makeAttachment(
      overrides: Partial<EntityImageAttachment> = {},
    ): EntityImageAttachment {
      return {
        id: "img_1",
        image: "images/tavern_1.webp",
        thumbnail: "images/tavern_1_thumb.webp",
        role: "exterior",
        label: "Exterior",
        caption: "Rain-slicked frontage",
        alt: "Timber tavern with green copper sign",
        visibility: "visible",
        mimeType: "image/webp",
        width: 1600,
        height: 1000,
        sha256: "a".repeat(64),
        createdAt: 1000,
        updatedAt: 2000,
        ...overrides,
      };
    }

    function setupVault(
      entries: VaultEntry[],
      isSecret: (entry: VaultEntry) => boolean = () => false,
    ) {
      let vaultId: string | null = "vault-a";
      let time = 0;
      const texts = new Map(
        entries.map((entry) => [
          entry.id,
          { content: `Body for ${entry.id}`, lore: "GM secret" },
        ]),
      );
      const base = storedVault("vault-a", entries, texts, isSecret);
      const source: NoteSource = {
        ...base,
        activeVaultId: () => vaultId,
      };
      const grant: ShareGrant = { vaultId: "vault-a", expiresAt: 1000 };
      const ask = (name: string, value: string) =>
        answerCommand({ name, value }, grant, source, () => time);
      return {
        ask,
        source,
        openVault: (id: string | null) => (vaultId = id),
        advanceTo: (at: number) => (time = at),
      };
    }

    it("handles empty, legacy single-image, and multi-image entities without leaking paths or internalNotes", async () => {
      const empty = makeImageEntry({ id: "empty-note", type: "note" });
      const legacy = makeImageEntry({
        id: "hero",
        type: "character",
        image: "images/hero.webp",
        thumbnail: "images/hero_thumb.webp",
        imageFocus: "top",
        imageArtDirection: {
          prompt: "Secret villain prompt",
          negativePrompt: "blurry",
          provider: "gemini",
          model: "imagen-3",
        },
        createdAt: 10,
        updatedAt: 20,
      });
      const multi = makeImageEntry({
        id: "tavern",
        type: "place",
        image: "images/exterior.webp",
        images: [
          makeAttachment({
            id: "img_ext",
            image: "images/exterior.webp",
            role: "exterior",
            label: "Exterior",
            provenance: {
              kind: "commissioned",
              creator: "A. Artist",
              license: "All rights reserved",
              sourceSha256: "b".repeat(64),
              seed: "seed-9",
              internalNotes: "Private commission brief",
            },
          }),
          makeAttachment({
            id: "img_fp1",
            image: "images/floor_1.webp",
            role: "floorplan",
            label: "Ground floor",
          }),
          makeAttachment({
            id: "img_fp2",
            image: "images/floor_2.webp",
            role: "floorplan",
            label: "Cellar",
          }),
          makeAttachment({
            id: "img_port",
            image: "images/innkeeper.webp",
            role: "portrait",
            label: "Innkeeper portrait",
          }),
          makeAttachment({
            id: "img_handout",
            image: "images/smuggler_map.webp",
            role: "handout",
            label: "Smuggler ledger",
            visibility: "hidden",
            provenance: {
              kind: "generated",
              generator: "gemini",
              internalNotes: "Do not reveal prompt",
            },
          }),
          makeAttachment({
            id: "img_priv",
            image: "images/artwork_private.webp",
            role: "other",
            visibility: "visible",
          }),
        ],
      });

      const { ask } = setupVault([empty, legacy, multi]);

      const emptyEntity = JSON.parse((await ask("get_entity", "empty-note"))!);
      expect(emptyEntity).toMatchObject({ hasImage: false, imageCount: 0 });
      expect(emptyEntity).not.toHaveProperty("hiddenImageCount");
      const emptyList = JSON.parse(
        (await ask(
          "list_entity_images",
          JSON.stringify({ id: "empty-note" }),
        ))!,
      );
      expect(emptyList).toEqual({
        entityId: "empty-note",
        imageRevision: await computeImageRevision(empty),
        total: 0,
        truncated: false,
        primaryImageId: null,
        images: [],
      });

      const legacyEntity = JSON.parse((await ask("get_entity", "hero"))!);
      expect(legacyEntity).toMatchObject({ hasImage: true, imageCount: 1 });
      expect(legacyEntity).not.toHaveProperty("hiddenImageCount");
      const legacyRaw = (await ask(
        "list_entity_images",
        JSON.stringify({ id: "hero" }),
      ))!;
      const legacyList = JSON.parse(legacyRaw);
      expect(legacyList).toEqual({
        entityId: "hero",
        imageRevision: await computeImageRevision(legacy),
        total: 1,
        truncated: false,
        primaryImageId: "legacy-primary",
        images: [
          {
            id: "legacy-primary",
            role: "portrait",
            isPrimary: true,
            visibility: "visible",
            hiddenFromPlayers: false,
            imageFocus: "top",
            provenance: {
              kind: "generated",
              generator: "gemini",
              generatorVersion: "imagen-3",
            },
            createdAt: 10,
            updatedAt: 20,
          },
        ],
      });
      expect(legacyRaw).not.toContain("images/hero.webp");
      expect(legacyRaw).not.toContain("Secret villain prompt");
      expect(Object.hasOwn(legacyList, "content")).toBe(false);

      const multiEntity = JSON.parse((await ask("get_entity", "tavern"))!);
      expect(multiEntity).toMatchObject({
        hasImage: true,
        imageCount: 6,
        hiddenImageCount: 2,
      });
      const multiRaw = (await ask(
        "list_entity_images",
        JSON.stringify({ id: "tavern" }),
      ))!;
      const multiList = JSON.parse(multiRaw);
      expect(multiList.imageRevision).toBe(await computeImageRevision(multi));
      expect(multiList.primaryImageId).toBe("img_ext");
      expect(multiList.total).toBe(6);
      expect(multiList.truncated).toBe(false);
      expect(multiList.images.map((i: { id: string }) => i.id)).toEqual([
        "img_ext",
        "img_fp1",
        "img_fp2",
        "img_port",
        "img_handout",
        "img_priv",
      ]);
      expect(multiList.images[0].isPrimary).toBe(true);
      expect(multiList.images[0].provenance).toEqual({
        kind: "commissioned",
        creator: "A. Artist",
        license: "All rights reserved",
        seed: "seed-9",
        sourceSha256: "b".repeat(64),
      });
      expect(multiList.images[4]).toMatchObject({
        id: "img_handout",
        visibility: "hidden",
        hiddenFromPlayers: true,
      });
      expect(multiList.images[5]).toMatchObject({
        id: "img_priv",
        hiddenFromPlayers: true,
      });
      for (const img of multiList.images) {
        expect(img).not.toHaveProperty("image");
        expect(img).not.toHaveProperty("thumbnail");
        expect(img).not.toHaveProperty("content");
        expect(img.provenance).not.toHaveProperty("internalNotes");
      }
      expect(multiRaw).not.toContain("images/");
      expect(multiRaw).not.toContain("Private commission brief");
      expect(multiRaw).not.toContain("Do not reveal prompt");
    });

    it("marks every attachment hiddenFromPlayers when the parent entity is hidden", async () => {
      const secret = makeImageEntry({
        id: "secret-keep",
        images: [
          makeAttachment({ id: "img_pub", visibility: "visible" }),
          makeAttachment({ id: "img_hid", visibility: "hidden" }),
        ],
      });
      const { ask } = setupVault([secret], () => true);

      const entity = JSON.parse((await ask("get_entity", "secret-keep"))!);
      expect(entity).toMatchObject({
        hiddenFromPlayers: true,
        hasImage: true,
        imageCount: 2,
        hiddenImageCount: 1,
      });
      const list = JSON.parse(
        (await ask(
          "list_entity_images",
          JSON.stringify({ id: "secret-keep" }),
        ))!,
      );
      expect(
        list.images.map(
          (i: { hiddenFromPlayers: boolean }) => i.hiddenFromPlayers,
        ),
      ).toEqual([true, true]);
    });

    it("paginates deterministically and enforces MAX_REPLY_CHARS", async () => {
      const many = Array.from({ length: 12 }, (_, idx) =>
        makeAttachment({
          id: `img_${idx}`,
          image: `images/floor_${idx}.webp`,
          role: "floorplan",
          label: `Floor ${idx}`,
          caption: "x".repeat(350),
        }),
      );
      const tower = makeImageEntry({
        id: "tower",
        image: "images/floor_0.webp",
        images: many,
      });
      const { ask } = setupVault([tower]);

      const collected: string[] = [];
      let cursor: string | undefined;
      for (;;) {
        const page = JSON.parse(
          (await ask(
            "list_entity_images",
            JSON.stringify({
              id: "tower",
              limit: 5,
              ...(cursor ? { cursor } : {}),
            }),
          ))!,
        );
        collected.push(...page.images.map((i: { id: string }) => i.id));
        if (!page.truncated) {
          expect(page.nextCursor).toBeUndefined();
          break;
        }
        cursor = page.nextCursor;
      }
      expect(collected).toEqual(many.map((m) => m.id));

      const pastEnd = JSON.parse(
        (await ask(
          "list_entity_images",
          JSON.stringify({ id: "tower", cursor: "12" }),
        ))!,
      );
      expect(pastEnd.images).toEqual([]);
      expect(pastEnd.truncated).toBe(false);
      expect(pastEnd.total).toBe(12);

      // Byte budget truncation when items exceed tight maxReplyChars
      const boundedRaw = await formatListEntityImagesPage(
        { ...tower, hidden: false },
        { limit: 12, offset: 0 },
        1800,
      );
      expect(JSON.stringify(boundedRaw).length).toBeLessThanOrEqual(1800);
      const bounded = JSON.parse(boundedRaw);
      expect(bounded.truncated).toBe(true);
      expect(bounded.images.length).toBeGreaterThan(0);
      expect(bounded.images.length).toBeLessThan(12);
      expect(bounded.nextCursor).toBe(String(bounded.images.length));
    });

    it("enforces argument validation, missing entity refusal, expiry, and vault isolation", async () => {
      const entry = makeImageEntry({ id: "tavern" });
      const { ask, source, openVault, advanceTo } = setupVault([entry]);

      for (const bad of [
        "",
        "tavern",
        "{}",
        JSON.stringify({ id: "  " }),
        JSON.stringify({ id: 123 }),
        JSON.stringify({ id: "x".repeat(301) }),
        JSON.stringify({ id: "tavern", limit: 0 }),
        JSON.stringify({ id: "tavern", limit: 51 }),
        JSON.stringify({ id: "tavern", limit: 1.5 }),
        JSON.stringify({ id: "tavern", cursor: "01" }),
        JSON.stringify({ id: "tavern", cursor: "-1" }),
        JSON.stringify({ id: "tavern", vault: "other" }),
      ]) {
        expect(await ask("list_entity_images", bad)).toBeNull();
      }

      expect(
        await ask("list_entity_images", JSON.stringify({ id: "missing" })),
      ).toBeNull();

      openVault("vault-b");
      expect(
        await ask("list_entity_images", JSON.stringify({ id: "tavern" })),
      ).toBeNull();
      openVault("vault-a");

      advanceTo(1000);
      expect(
        await ask("list_entity_images", JSON.stringify({ id: "tavern" })),
      ).toBeNull();
      advanceTo(0);

      // Vault switch mid-flight drops reply
      const origRead = source.readEntityImages!;
      source.readEntityImages = async (id) => {
        const res = await origRead(id);
        openVault("vault-b");
        return res;
      };
      expect(
        await ask("list_entity_images", JSON.stringify({ id: "tavern" })),
      ).toBeNull();
      openVault("vault-a");

      // Stale / mismatched entity ID drops reply
      source.readEntityImages = async () => ({
        id: "wrong-id",
        hidden: false,
      });
      expect(
        await ask("list_entity_images", JSON.stringify({ id: "tavern" })),
      ).toBeNull();

      delete source.readEntityImages;
      expect(
        await ask("list_entity_images", JSON.stringify({ id: "tavern" })),
      ).toBeNull();
    });

    it("changes imageRevision when legacy Art Direction provider or model changes and omits credential-bearing sourceUrl", async () => {
      const legacyBase = makeImageEntry({
        id: "knight",
        type: "character",
        image: "images/knight.webp",
        imageArtDirection: {
          provider: "gemini",
          model: "imagen-3",
        },
        createdAt: 10,
        updatedAt: 20,
      });
      const legacyUpdatedModel = makeImageEntry({
        ...legacyBase,
        imageArtDirection: {
          provider: "gemini",
          model: "imagen-4",
        },
      });

      const firstReply = JSON.parse(
        await formatListEntityImagesPage(
          { ...legacyBase, hidden: false },
          { limit: 20, offset: 0 },
        ),
      );
      const secondReply = JSON.parse(
        await formatListEntityImagesPage(
          { ...legacyUpdatedModel, hidden: false },
          { limit: 20, offset: 0 },
        ),
      );
      expect(firstReply.imageRevision).not.toBe(secondReply.imageRevision);

      const withCreds = makeImageEntry({
        id: "cred-map",
        image: "images/map.webp",
        images: [
          makeAttachment({
            id: "img_cred",
            image: "images/map.webp",
            provenance: {
              kind: "external",
              sourceUrl: "https://user:secretpass@cdn.example.com/map.webp",
              sourceLabel: "Private CDN",
            },
          }),
          makeAttachment({
            id: "img_query",
            image: "images/map2.webp",
            provenance: {
              kind: "external",
              sourceUrl: "https://cdn.example.com/map2.webp?token=secret-jwt",
              sourceLabel: "Signed CDN",
            },
          }),
          makeAttachment({
            id: "img_clean",
            image: "images/map3.webp",
            provenance: {
              kind: "external",
              sourceUrl: "https://watabou.itch.io/one-page-dungeon",
              sourceLabel: "Watabou",
            },
          }),
        ],
      });
      const { ask } = setupVault([withCreds]);
      const raw = (await ask(
        "list_entity_images",
        JSON.stringify({ id: "cred-map" }),
      ))!;
      const parsed = JSON.parse(raw);
      expect(raw).not.toContain("secretpass");
      expect(raw).not.toContain("secret-jwt");
      expect(parsed.images[0].provenance).toEqual({
        kind: "external",
        sourceLabel: "Private CDN",
      });
      expect(parsed.images[1].provenance).toEqual({
        kind: "external",
        sourceLabel: "Signed CDN",
      });
      expect(parsed.images[2].provenance).toEqual({
        kind: "external",
        sourceUrl: "https://watabou.itch.io/one-page-dungeon",
        sourceLabel: "Watabou",
      });
    });
  });

  describe("alias reads, matching, and ambiguity (#6748)", () => {
    it("normalises, deduplicates, and bounds aliases with aliasesOmitted on get_entity and search_entities", async () => {
      const manyAliases = [
        "  Edith  Marchbank ",
        "edith marchbank",
        "E\u0301dith",
        "\u00c9dith",
        "Bad\nAlias",
        "",
        "a".repeat(241),
        ...Array.from({ length: 16 }, (_, i) => `Alias ${i + 1}`),
      ];
      const edith: SharedNote = {
        id: "edith",
        title: "Edith Fellward",
        type: "character",
        aliases: manyAliases,
        labels: ["npc"],
        content: "Archivist of the north.",
        lore: "",
        hidden: false,
      };
      const { ask } = setup([edith]);

      const got = JSON.parse((await ask("get_entity", "edith"))!);
      expect(got.aliases).toHaveLength(16);
      expect(got.aliases[0]).toBe("Edith Marchbank");
      expect(got.aliases[1]).toBe("\u00c9dith");
      expect(got.aliasesOmitted).toBe(2);
      expect(got).not.toHaveProperty("content");

      // Alias #18 ("Alias 16") is omitted from display output but still matches
      const found = JSON.parse(
        (await ask("search_entities", "  alias   16  "))!,
      );
      expect(found).toHaveLength(1);
      expect(found[0].id).toBe("edith");
      expect(found[0].matchedBy).toBe("alias");
      expect(found[0].matchedAlias).toBe("Alias 16");
      expect(found[0].aliasesOmitted).toBe(2);
      expect(found[0]).not.toHaveProperty("ambiguousMatch");
    });

    it("matches short 1-2 character exact aliases and avoids cross-boundary matches", async () => {
      const bo: SharedNote = {
        id: "bo",
        title: "Robert",
        type: "character",
        aliases: ["Bo", "A", "B"],
        labels: [],
        content: "Short alias bearer.",
        lore: "",
        hidden: false,
      };
      const { ask } = setup([bo]);

      const hit = JSON.parse((await ask("search_entities", "bo"))!);
      expect(hit).toHaveLength(1);
      expect(hit[0]).toMatchObject({
        id: "bo",
        matchedBy: "alias",
        matchedAlias: "Bo",
      });

      const crossBoundary = JSON.parse((await ask("search_entities", "a b"))!);
      expect(crossBoundary).toEqual([]);
    });

    it("finds exact alias hits ranked past FlexSearch top 30 and deduplicates IDs", async () => {
      const decoys: SharedNote[] = Array.from({ length: 35 }, (_, i) => ({
        id: `d-${i}`,
        title: `Decoy ${i}`,
        type: "note",
        aliases: [],
        labels: [],
        content: "Marchbank appears in passing.",
        lore: "",
        hidden: false,
      }));
      const target: SharedNote = {
        id: "hester",
        title: "Hester Deepwell",
        type: "character",
        aliases: ["Hester Malkin"],
        labels: [],
        content: "Quiet villager.",
        lore: "",
        hidden: true,
      };
      const { ask, source } = setup([...decoys, target]);
      source.findNotes = async (_q, limit) =>
        decoys.slice(0, limit).map((n) => n.id);
      source.listNotes = async () =>
        [...decoys, target].map((n) => ({
          id: n.id,
          title: n.title,
          type: n.type,
          labels: n.labels,
          aliases: n.aliases,
          hidden: n.hidden,
        }));

      const res = JSON.parse(
        (await ask("search_entities", "  hester   malkin "))!,
      );
      expect(res).toHaveLength(1);
      expect(res[0]).toMatchObject({
        id: "hester",
        hiddenFromPlayers: true,
        matchedBy: "alias",
        matchedAlias: "Hester Malkin",
      });
    });

    it("flags ambiguous exact matches across pages and clears ambiguity when filtered to one", async () => {
      const fellward: SharedNote = {
        id: "fellward",
        title: "Edith Fellward",
        type: "character",
        aliases: ["Edith Marchbank"],
        labels: ["ancestral"],
        content: "True name hidden in the archive.",
        lore: "",
        hidden: true,
      };
      const marchbank: SharedNote = {
        id: "marchbank",
        title: "Edith Marchbank",
        type: "character",
        aliases: [],
        labels: ["published"],
        content: "Published name in the town ledger.",
        lore: "",
        hidden: false,
      };
      const { ask } = setup([fellward, marchbank]);

      const page1 = JSON.parse(
        (await ask(
          "search_entities",
          JSON.stringify({ query: "Edith Marchbank", limit: 1 }),
        ))!,
      );
      expect(page1.ambiguousMatch).toBe(true);
      expect(page1.ambiguousCount).toBe(2);
      expect(page1.truncated).toBe(true);
      expect(page1.results[0]).toMatchObject({
        id: "marchbank",
        matchedBy: "title",
        ambiguousMatch: true,
      });

      const page2 = JSON.parse(
        (await ask(
          "search_entities",
          JSON.stringify({
            query: "Edith Marchbank",
            limit: 1,
            cursor: page1.nextCursor,
          }),
        ))!,
      );
      expect(page2.ambiguousMatch).toBe(true);
      expect(page2.ambiguousCount).toBe(2);
      expect(page2.truncated).toBe(false);
      expect(page2.results[0]).toMatchObject({
        id: "fellward",
        hiddenFromPlayers: true,
        matchedBy: "alias",
        matchedAlias: "Edith Marchbank",
        ambiguousMatch: true,
      });

      const narrowed = JSON.parse(
        (await ask(
          "search_entities",
          JSON.stringify({
            query: "Edith Marchbank",
            labels: ["ancestral"],
          }),
        ))!,
      );
      expect(narrowed.results).toHaveLength(1);
      expect(narrowed.results[0].id).toBe("fellward");
      expect(narrowed).not.toHaveProperty("ambiguousMatch");
      expect(narrowed).not.toHaveProperty("ambiguousCount");
      expect(narrowed.results[0]).not.toHaveProperty("ambiguousMatch");
    });

    it("falls back when listNotes is absent and drops reply on mid-flight vault switch", async () => {
      const edith: SharedNote = {
        id: "edith",
        title: "Edith Fellward",
        type: "character",
        aliases: ["Edith Marchbank"],
        labels: [],
        content: "Archive keeper.",
        lore: "",
        hidden: false,
      };
      const noList = setup([edith]);
      noList.source.listNotes = undefined;
      const legacy = JSON.parse(
        (await noList.ask("search_entities", "Edith Marchbank"))!,
      );
      expect(legacy).toHaveLength(1);
      expect(legacy[0]).toMatchObject({
        id: "edith",
        matchedBy: "alias",
        matchedAlias: "Edith Marchbank",
      });

      // Vault switch during listNotes drops the reply
      let currentVault: string | null = "vault-a";
      const switched: NoteSource = {
        activeVaultId: () => currentVault,
        findNotes: async () => ["edith"],
        readNote: async () => edith,
        connectionsOf: () => [],
        listNotes: async () => {
          currentVault = "vault-b";
          return [];
        },
      };
      const res = await answerCommand(
        { name: "search_entities", value: "Edith Marchbank" },
        { vaultId: "vault-a", expiresAt: 10_000 },
        switched,
        () => 1_000,
      );
      expect(res).toBeNull();
    });

    it("matches canonically equivalent NFD and NFC Unicode titles and queries", async () => {
      const decomposedTitle: SharedNote = {
        id: "nfd-title",
        title: "E\u0301dith Fellward",
        type: "character",
        aliases: [],
        labels: [],
        content: "Archivist.",
        lore: "",
        hidden: false,
      };
      const composedTitle: SharedNote = {
        id: "nfc-title",
        title: "Rene\u0301".normalize("NFC"),
        type: "character",
        aliases: ["Ame\u0301lie"],
        labels: [],
        content: "Cartographer.",
        lore: "",
        hidden: false,
      };
      const { ask } = setup([decomposedTitle, composedTitle]);

      // Composed NFC query matches decomposed NFD canonical title
      const hit1 = JSON.parse(
        (await ask("search_entities", "\u00c9dith Fellward"))!,
      );
      expect(hit1).toHaveLength(1);
      expect(hit1[0]).toMatchObject({
        id: "nfd-title",
        matchedBy: "title",
      });

      // Decomposed NFD query matches composed NFC canonical title
      const hit2 = JSON.parse((await ask("search_entities", "Rene\u0301"))!);
      expect(hit2).toHaveLength(1);
      expect(hit2[0]).toMatchObject({
        id: "nfc-title",
        matchedBy: "title",
      });

      // Composed NFC query matches decomposed alias
      const hit3 = JSON.parse((await ask("search_entities", "Am\u00e9lie"))!);
      expect(hit3).toHaveLength(1);
      expect(hit3[0]).toMatchObject({
        id: "nfc-title",
        matchedBy: "alias",
        matchedAlias: "Am\u00e9lie",
      });
    });

    it("prefers findExactNotes over listNotes and fails closed on mid-flight vault switch", async () => {
      const edith: SharedNote = {
        id: "edith",
        title: "Edith Fellward",
        type: "character",
        aliases: ["Edith Marchbank"],
        labels: [],
        content: "Archive keeper.",
        lore: "",
        hidden: false,
      };
      let listNotesCalls = 0;
      let findExactCalls = 0;
      let currentVault: string | null = "vault-a";
      const source: NoteSource = {
        activeVaultId: () => currentVault,
        findNotes: async () => [],
        findExactNotes: async () => {
          findExactCalls += 1;
          return [
            {
              id: edith.id,
              title: edith.title,
              type: edith.type,
              labels: edith.labels,
              aliases: edith.aliases,
              hidden: edith.hidden,
            },
          ];
        },
        listNotes: async () => {
          listNotesCalls += 1;
          throw new Error(
            "listNotes must not be called when findExactNotes is provided",
          );
        },
        readNote: async (id) => (id === edith.id ? edith : null),
        connectionsOf: () => [],
      };

      const res = JSON.parse(
        (await answerCommand(
          {
            name: "search_entities",
            value: JSON.stringify({ query: "Edith Marchbank", limit: 10 }),
          },
          { vaultId: "vault-a", expiresAt: 10_000 },
          source,
          () => 1_000,
        ))!,
      );
      expect(findExactCalls).toBe(1);
      expect(listNotesCalls).toBe(0);
      expect(res.results).toHaveLength(1);
      expect(res.results[0]).toMatchObject({
        id: "edith",
        matchedBy: "alias",
        matchedAlias: "Edith Marchbank",
      });

      // Vault switch during findExactNotes drops reply
      source.findExactNotes = async () => {
        currentVault = "vault-b";
        return [];
      };
      expect(
        await answerCommand(
          {
            name: "search_entities",
            value: JSON.stringify({ query: "Edith Marchbank" }),
          },
          { vaultId: "vault-a", expiresAt: 10_000 },
          source,
          () => 1_000,
        ),
      ).toBeNull();
    });

    it("preserves exact matches beyond MAX_UNFILTERED_CANDIDATES with bounded per-page hydration", async () => {
      const exactCount = 205;
      const exactNotes: SharedNote[] = Array.from(
        { length: exactCount },
        (_, idx) => ({
          id: `g-${String(idx).padStart(3, "0")}`,
          title: `Goblin Scout ${String(idx).padStart(3, "0")}`,
          type: "creature",
          aliases: ["Goblin"],
          labels: [],
          content: "Lurks near the pass.",
          lore: "",
          hidden: false,
        }),
      );
      const fuzzyNotes: SharedNote[] = [
        {
          id: "fuzzy-1",
          title: "Creek Ambush",
          type: "note",
          aliases: [],
          labels: [],
          content: "A goblin patrol crossed the creek.",
          lore: "",
          hidden: false,
        },
        {
          id: "fuzzy-2",
          title: "Watchtower Log",
          type: "note",
          aliases: [],
          labels: [],
          content: "Another goblin sighting at dusk.",
          lore: "",
          hidden: false,
        },
      ];
      const allNotes = [...exactNotes, ...fuzzyNotes];
      const byId = new Map(allNotes.map((note) => [note.id, note]));
      let readCount = 0;

      const source: NoteSource = {
        activeVaultId: () => "vault-a",
        findNotes: async () => fuzzyNotes.map((n) => n.id),
        findExactNotes: async () =>
          exactNotes.map((n) => ({
            id: n.id,
            title: n.title,
            type: n.type,
            labels: n.labels,
            aliases: n.aliases,
            hidden: n.hidden,
          })),
        readNote: async (id) => {
          readCount += 1;
          return byId.get(id) ?? null;
        },
        connectionsOf: () => [],
      };
      const grant = { vaultId: "vault-a", expiresAt: 10_000 };

      // Page 1: complete ambiguity count (205), bounded reads (only 10)
      const page1 = JSON.parse(
        (await answerCommand(
          {
            name: "search_entities",
            value: JSON.stringify({ query: "Goblin", limit: 10 }),
          },
          grant,
          source,
          () => 1_000,
        ))!,
      );
      expect(readCount).toBe(10);
      expect(page1.ambiguousMatch).toBe(true);
      expect(page1.ambiguousCount).toBe(205);
      expect(page1.truncated).toBe(true);
      expect(page1.nextCursor).toBe("10");
      expect(page1.results).toHaveLength(10);
      expect(page1.results[0]).toMatchObject({
        id: "g-000",
        matchedBy: "alias",
        matchedAlias: "Goblin",
        ambiguousMatch: true,
      });

      // Tail page at offset 200 reaches exact matches 200..204 plus the 2 fuzzy matches
      readCount = 0;
      const tailPage = JSON.parse(
        (await answerCommand(
          {
            name: "search_entities",
            value: JSON.stringify({
              query: "Goblin",
              limit: 10,
              cursor: "200",
            }),
          },
          grant,
          source,
          () => 1_000,
        ))!,
      );
      expect(readCount).toBe(7);
      expect(tailPage.ambiguousMatch).toBe(true);
      expect(tailPage.ambiguousCount).toBe(205);
      expect(tailPage.truncated).toBe(false);
      expect(tailPage.results.map((r: { id: string }) => r.id)).toEqual([
        "g-200",
        "g-201",
        "g-202",
        "g-203",
        "g-204",
        "fuzzy-1",
        "fuzzy-2",
      ]);
      expect(tailPage.results[4].ambiguousMatch).toBe(true);
      expect(tailPage.results[5]).not.toHaveProperty("ambiguousMatch");
    });
  });

  it("returns full-note revision on truncated get_entity replies and stays within MAX_REPLY_CHARS (#6799)", async () => {
    const { makeEntityRevision } = await import("../src/edits");
    const longNote: SharedNote = {
      id: "the-upstream-bell",
      title: "The Upstream Bell",
      type: "note",
      content: `${'Line "quoted"\n'.repeat(3_500)}END_OF_CONTENT_MARKER`,
      lore: `${"GM secret \\path\n".repeat(900)}END_OF_LORE_MARKER`,
      labels: ["one-shot", "mystery"],
      aliases: ["Upstream Bell"],
      parentId: null,
      hidden: false,
    };
    const source: NoteSource = {
      activeVaultId: () => "v1",
      readNote: async (id) => (id === longNote.id ? longNote : null),
      findNotes: async () => [],
      connectionsOf: () => [],
    };
    const grant: ShareGrant = {
      vaultId: "v1",
      expiresAt: 10_000,
    };
    const raw = await answerCommand(
      { name: "get_entity", value: longNote.id },
      grant,
      source,
      () => 1_000,
      () => true,
      { includeRevision: true },
    );
    expect(raw).not.toBeNull();
    expect(JSON.stringify(raw!).length).toBeLessThanOrEqual(MAX_REPLY_CHARS);
    const parsed = JSON.parse(raw!);
    expect(parsed.truncated).toBe(true);
    expect(parsed.revision).toBe(
      await makeEntityRevision(longNote, undefined, "c"),
    );
    expect(parsed.id).toBe("the-upstream-bell");
    expect(parsed.title).toBe("The Upstream Bell");
    expect(parsed.text.length).toBeLessThan(longNote.content.length);
  });

  it("emits structured invalid_arguments and app_outdated only when structuredErrors is true, and still returns null when not current", async () => {
    const source: NoteSource = {
      activeVaultId: () => "v1",
      readNote: async () => null,
      findNotes: async () => [],
      connectionsOf: () => [],
    };
    const grant: ShareGrant = { vaultId: "v1", expiresAt: 10_000 };
    const diagnostics = {
      clientVersion: "0.40.1+abc123",
      protocolVersion: 2,
      responder: "foreground" as const,
    };

    // Omitting structuredErrors preserves legacy null behavior
    expect(
      await answerCommand(
        { name: "analyze_graph", value: "{bad json" },
        grant,
        source,
        () => 1_000,
      ),
    ).toBeNull();

    // Missing listNotes capability with structuredErrors: true
    const missingCap = JSON.parse(
      (await answerCommand(
        { name: "analyze_graph", value: "{}" },
        grant,
        source,
        () => 1_000,
        () => true,
        { structuredErrors: true, diagnostics },
      ))!,
    );
    expect(missingCap).toMatchObject({
      status: "unavailable",
      errorCode: "app_outdated",
      diagnostics: {
        clientVersion: "0.40.1+abc123",
        protocolVersion: 2,
        responder: "foreground",
        reason: "source_capability_missing",
      },
    });

    // Invalid args with listNotes present returns invalid_arguments
    const withList: NoteSource = { ...source, listNotes: async () => [] };
    const badArgs = JSON.parse(
      (await answerCommand(
        { name: "analyze_graph", value: "{bad json" },
        grant,
        withList,
        () => 1_000,
        () => true,
        { structuredErrors: true, diagnostics },
      ))!,
    );
    expect(badArgs).toMatchObject({
      status: "invalid",
      errorCode: "invalid_arguments",
      diagnostics: { reason: "argument_validation_failed" },
    });

    // Invalid args on audit_vault and search_entities
    for (const [name, value] of [
      ["audit_vault", "{bad json"],
      ["search_entities", JSON.stringify({ limit: -1 })],
    ] as const) {
      const reply = JSON.parse(
        (await answerCommand(
          { name, value },
          grant,
          withList,
          () => 1_000,
          () => true,
          { structuredErrors: true, diagnostics },
        ))!,
      );
      expect(reply.errorCode).toBe("invalid_arguments");
    }

    // Revoked / not-current guard still returns null even with structuredErrors: true
    expect(
      await answerCommand(
        { name: "analyze_graph", value: "{bad json" },
        grant,
        withList,
        () => 1_000,
        () => false,
        { structuredErrors: true, diagnostics },
      ),
    ).toBeNull();
  });
});
