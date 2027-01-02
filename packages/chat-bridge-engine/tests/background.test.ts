import { describe, expect, it } from "vitest";
import { VaultGraphAnalysisLimitError } from "schema";
import { answerCommand } from "../src/answer";
import {
  answerInBackground,
  storedVault,
  type BackgroundShare,
  type OpenedVault,
} from "../src/background";
import type { AddResult, StoredChange } from "../src/changes";
import type { NoteSource } from "../src/types";

const share: BackgroundShare = {
  key: "k1",
  relayUrl: "https://relay",
  grant: { vaultId: "v", expiresAt: 1000 },
};
const entries = [
  {
    id: "king",
    title: "The King",
    type: "character",
    aliases: ["Rex"],
    labels: ["Royalty", "royalty", "hidden"],
  },
  {
    id: "duke",
    title: "The Duke",
    type: "character",
    labels: ["Nobility"],
    connections: [{ target: "king", type: "enemy" }],
  },
  { id: "lost", title: "Lost text", type: "note", labels: ["orphan-only"] },
];
const texts = new Map([
  ["king", { content: "Rules the north.", lore: "Poisoned his brother." }],
  ["duke", { content: "Serves the king.", lore: "" }],
]);
const isSecret = (entry: { id: string }) => entry.id === "king";
const source = () => storedVault("v", entries, texts, isSecret);

const read = (id: string, name: string, value: string) => ({ id, name, value });

/** A relay that hands over each batch once, then has nothing more. */
function setup(batches: (object | number)[], start = 0) {
  const calls: { path: string; fields: Record<string, string> }[] = [];
  const forgotten: string[] = [];
  const renewed: [string, number][] = [];
  const state = {
    saved: share as BackgroundShare | null,
    time: start,
    answerStatus: 204,
  };
  let writes = 0;
  let pictures = 0;
  let pauses = 0;
  const changes: StoredChange[] = [];
  const told: [string, number][] = [];
  const vault = () => ({ entries, texts, isSecret, changes: [...changes] });
  const run = (
    openVault: () => Promise<OpenedVault> = async () => vault(),
    addChange = async (_share: BackgroundShare, change: StoredChange) => {
      changes.push(change);
      return "added" as AddResult;
    },
  ) =>
    answerInBackground({
      loadShare: async () => state.saved,
      forgetShare: async (key) => void forgotten.push(key),
      renewShare: async (key, expiresAt) => void renewed.push([key, expiresAt]),
      openVault,
      addChange,
      onStored: async ({ title }, waiting) => void told.push([title, waiting]),
      onWaitingWrite: async () => void writes++,
      onWaitingPicture: async () => void pictures++,
      onPaused: async () => void pauses++,
      now: () => state.time,
      fetch: async (url, init) => {
        const { key, ...fields } = Object.fromEntries(
          init.body as URLSearchParams,
        ) as Record<string, string>;
        expect(key).toBe("k1");
        const path = url.replace("https://relay", "");
        if (path !== "/take") {
          calls.push({ path, fields });
          return new Response(null, { status: state.answerStatus });
        }
        const next = batches.shift() ?? { reads: [], writes: 0 };
        if (next instanceof Error) throw next;
        return typeof next === "number"
          ? new Response(null, { status: next })
          : Response.json(next);
      },
    });
  const answers = () => calls.map(({ fields }) => JSON.parse(fields.text));
  return {
    calls,
    answers,
    changes,
    told,
    vault,
    forgotten,
    renewed,
    state,
    run,
    writes: () => writes,
    pictures: () => pictures,
    pauses: () => pauses,
  };
}

const create = (id: string) =>
  read(
    id,
    "create_entity",
    JSON.stringify({ title: "Queen " + id, requestId: "r" + id }),
  );
const paused = { refused: "true", paused: "true" };

describe("answerInBackground while another vault opens", () => {
  it("refuses what the relay hands over after the pause", async () => {
    const s = setup([
      {
        reads: [read("1", "get_entity", "king")],
        writes: 0,
        changes: [create("2")],
      },
    ]);
    // The switch happens while the worker waits for work.
    let loads = 0;
    Object.defineProperty(s.state, "saved", {
      get: () => (loads++ === 0 ? share : { ...share, paused: true }),
    });
    await s.run();
    expect(s.calls.map(({ fields }) => fields)).toEqual([
      { id: "2", ...paused },
      { id: "1", ...paused },
    ]);
    expect(s.changes).toEqual([]);
  });

  it("refuses what waits for the page, and says so (#6658)", async () => {
    const s = setup([
      { reads: [], writes: 1, pictures: 1, forPage: ["1", "2"] },
    ]);
    s.state.saved = { ...share, paused: true };
    await s.run();
    expect(s.calls.map(({ fields }) => fields)).toEqual([
      { id: "1", ...paused },
      { id: "2", ...paused },
    ]);
    expect(s.pauses()).toBe(2);
    expect([s.writes(), s.pictures()]).toEqual([0, 0]);
  });

  it("does not say so when the page already has the request", async () => {
    const s = setup([{ reads: [], writes: 1, forPage: ["1"] }]);
    s.state.saved = { ...share, paused: true };
    s.state.answerStatus = 404;
    await s.run();
    expect(s.calls).toHaveLength(1);
    expect(s.pauses()).toBe(0);
  });

  it("leaves those to the page when not paused, and accepts an older relay", async () => {
    const open = setup([{ reads: [], writes: 1, forPage: ["1"] }]);
    await open.run();
    expect([open.calls, open.writes(), open.pauses()]).toEqual([[], 1, 0]);

    const older = setup([{ reads: [], writes: 1 }]);
    older.state.saved = { ...share, paused: true };
    await older.run();
    expect(older.calls).toEqual([]);
  });

  it("stops between changes, and says truthfully which one was stored", async () => {
    const s = setup([
      { reads: [], writes: 0, changes: [create("1"), create("2")] },
    ]);
    await s.run(undefined, async (_share, change) => {
      s.changes.push(change);
      s.state.saved = { ...share, paused: true };
      return "added";
    });
    expect(s.changes).toHaveLength(1);
    expect(JSON.parse(s.calls[0].fields.text).status).toBe("stored");
    expect(s.calls[1].fields).toEqual({ id: "2", ...paused });
  });
});

describe("answerInBackground", () => {
  it("answers each batch until nothing is waiting", async () => {
    const { calls, run } = setup([
      { reads: [read("1", "search_entities", "poisoned")], writes: 0 },
      { reads: [read("2", "get_entity", "king")], writes: 0 },
    ]);
    await run();
    expect(calls.map((call) => call.fields.id)).toEqual(["1", "2"]);
    expect(JSON.parse(calls[0].fields.text)).toEqual([
      expect.objectContaining({
        id: "king",
        hiddenFromPlayers: true,
        gmOnlyExcerpt: "Poisoned his brother.",
      }),
    ]);
    const entry = JSON.parse(calls[1].fields.text);
    expect(entry).toMatchObject({
      text: "Rules the north.",
      connections: [{ id: "duke", direction: "from", relation: "enemy" }],
      revision: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it("stores a new end, but not one it already has", async () => {
    const { run, renewed } = setup([
      { reads: [read("1", "get_entity", "king")], writes: 0, expiresAt: 1000 },
      { reads: [], writes: 0, expiresAt: 9000 },
    ]);
    await run();
    expect(renewed).toEqual([["k1", 9000]]);
  });

  it("refuses unknown entries, and one whose text is not stored", async () => {
    const { calls, run } = setup([
      {
        reads: [
          read("1", "get_entity", "nobody"),
          read("2", "get_entity", "lost"),
        ],
        writes: 0,
      },
    ]);
    await run();
    expect(calls.map((call) => call.fields)).toMatchObject([
      { id: "1", refused: "true" },
      { id: "2", refused: "true" },
    ]);
  });

  it("asks again when told to, and after a network error", async () => {
    const work = { reads: [read("1", "get_entity", "king")], writes: 0 };
    const offline = () => new Error("offline");
    const { calls, run } = setup([
      offline(),
      { reads: [], writes: 0, changes: [], again: true },
      offline(),
      work,
    ]);
    await run();
    expect(calls).toHaveLength(1);

    const gone = setup([offline(), offline(), offline(), work]);
    await expect(gone.run()).rejects.toThrow("offline");
    expect(gone.calls).toHaveLength(0);
  });

  it("leaves a dead connection for a fresh one, and stays there", async () => {
    const used: string[] = [];
    const limits: number[] = [];
    let work: object | null = {
      reads: [read("1", "get_entity", "king")],
      writes: 0,
    };
    await answerInBackground({
      loadShare: async () => share,
      forgetShare: async () => {},
      renewShare: async () => {},
      openVault: async () => ({ entries, texts, isSecret, changes: [] }),
      addChange: async () => "added",
      onStored: async () => {},
      onWaitingWrite: async () => {},
      now: () => 0,
      timeLimit: (ms) => {
        limits.push(ms);
        return AbortSignal.timeout(5);
      },
      fetch: async (url, { credentials, signal }) => {
        used.push(`${url.replace("https://relay", "")} ${credentials}`);
        // The browser sends every call without credentials to a dead line.
        if (credentials === "omit")
          return new Promise((_, reject) =>
            signal!.addEventListener("abort", () => reject(signal!.reason)),
          );
        if (url.endsWith("/answer")) return new Response(null, { status: 204 });
        const next = work ?? { reads: [], writes: 0 };
        work = null;
        return Response.json(next);
      },
    });
    expect(used).toEqual([
      "/take omit",
      "/take include",
      "/answer include",
      "/take include",
    ]);
    // Well within the 25 seconds of the relay, but never too short to wait.
    expect(limits).toEqual([5000, 25_000, 5000, 25_000]);
  });

  it("moves a whole batch of answers off a line that died", async () => {
    const answered: string[] = [];
    let taken = false;
    await answerInBackground({
      loadShare: async () => share,
      forgetShare: async () => {},
      renewShare: async () => {},
      openVault: async () => ({ entries, texts, isSecret, changes: [] }),
      addChange: async () => "added",
      onStored: async () => {},
      onWaitingWrite: async () => {},
      now: () => 0,
      timeLimit: () => AbortSignal.timeout(5),
      fetch: async (url, { body, credentials, signal }) => {
        if (url.endsWith("/take")) {
          const reads = taken
            ? []
            : ["1", "2"].map((id) => read(id, "get_entity", "king"));
          taken = true;
          return Response.json({ reads, writes: 0 });
        }
        if (credentials === "omit")
          return new Promise((_, reject) =>
            signal!.addEventListener("abort", () => reject(signal!.reason)),
          );
        answered.push((body as URLSearchParams).get("id")!);
        return new Response(null, { status: 204 });
      },
    });
    expect(answered.sort()).toEqual(["1", "2"]);
  });

  it("reports a waiting change without opening the vault", async () => {
    const { calls, run, writes } = setup([{ reads: [], writes: 1 }]);
    await run(async () => {
      throw new Error("not needed");
    });
    expect(writes()).toBe(1);
    expect(calls).toEqual([]);
  });

  it("reports a wanted picture, and never answers it itself", async () => {
    const { calls, run, writes, pictures } = setup([
      { reads: [], writes: 0, pictures: 2 },
    ]);
    await run(async () => {
      throw new Error("not needed");
    });
    expect(pictures()).toBe(1);
    expect(writes()).toBe(0);
    expect(calls).toEqual([]);
  });

  it("sends nothing once the user ends the share during a read", async () => {
    const { calls, run, state, vault } = setup([
      { reads: [read("1", "get_entity", "king")], writes: 0 },
    ]);
    await run(async () => {
      state.saved = null;
      return vault();
    });
    expect(calls).toEqual([]);
  });

  it("forgets a share that the relay ended or that ran out", async () => {
    for (const status of [410, 403]) {
      const ended = setup([status]);
      await ended.run();
      expect(ended.forgotten).toEqual(["k1"]);
    }
    const late = setup([{ reads: [read("1", "get_entity", "king")] }], 1000);
    await late.run();
    expect(late.forgotten).toEqual(["k1"]);
    expect(late.calls).toEqual([]);
  });

  it("keeps the share when the relay is only having trouble", async () => {
    const { calls, forgotten, run } = setup([500]);
    await run();
    expect([calls, forgotten]).toEqual([[], []]);
  });

  it("refuses list_entity_images and all reads when AI is disabled", async () => {
    const imgEntries = [
      {
        id: "tavern",
        title: "Tavern",
        type: "place",
        image: "images/tavern.webp",
      },
    ];
    const imgTexts = new Map([["tavern", { content: "A tavern.", lore: "" }]]);
    const listRead = read(
      "img-1",
      "list_entity_images",
      JSON.stringify({ id: "tavern" }),
    );

    const beforeTake = { called: false };
    const callsBefore: string[] = [];
    await answerInBackground({
      loadShare: async () => share,
      isAiDisabled: async () => true,
      forgetShare: async () => {},
      renewShare: async () => {},
      openVault: async () => ({
        entries: imgEntries,
        texts: imgTexts,
        isSecret: () => false,
        changes: [],
      }),
      addChange: async () => "added",
      onStored: async () => {},
      onWaitingWrite: async () => {},
      fetch: async (url) => {
        beforeTake.called = true;
        callsBefore.push(url);
        return Response.json({ reads: [listRead], writes: 0 });
      },
    });
    expect(beforeTake.called).toBe(false);
    expect(callsBefore).toEqual([]);

    const midFlight = { disabled: false, sent: [] as string[] };
    await answerInBackground({
      loadShare: async () => share,
      isAiDisabled: async () => midFlight.disabled,
      forgetShare: async () => {},
      renewShare: async () => {},
      openVault: async () => {
        midFlight.disabled = true;
        return {
          entries: imgEntries,
          texts: imgTexts,
          isSecret: () => false,
          changes: [],
        };
      },
      addChange: async () => "added",
      onStored: async () => {},
      onWaitingWrite: async () => {},
      fetch: async (url) => {
        if (url.endsWith("/take"))
          return Response.json({ reads: [listRead], writes: 0 });
        midFlight.sent.push(url);
        return new Response(null, { status: 204 });
      },
    });
    expect(midFlight.sent).toEqual([]);

    const fromVaultFlag: string[] = [];
    await answerInBackground({
      loadShare: async () => share,
      forgetShare: async () => {},
      renewShare: async () => {},
      openVault: async () => ({
        entries: imgEntries,
        texts: imgTexts,
        isSecret: () => false,
        changes: [],
        aiDisabled: true,
      }),
      addChange: async () => "added",
      onStored: async () => {},
      onWaitingWrite: async () => {},
      fetch: async (url) => {
        if (url.endsWith("/take"))
          return Response.json({ reads: [listRead], writes: 0 });
        fromVaultFlag.push(url);
        return new Response(null, { status: 204 });
      },
    });
    expect(fromVaultFlag).toEqual([]);
  });
});

const send = (id: string, name: string, args: object) =>
  read(id, name, JSON.stringify(args));
const created = send("c", "create_entity", {
  requestId: "new",
  title: "Salt Harbour",
  gmOnlyLore: "Sinking.",
});
const linked = send("l", "create_relationship", {
  requestId: "link",
  sourceId: "salt-harbour",
  targetId: "king",
  relation: "knows",
});
const batch = (changes: object[], reads: object[] = []) => ({
  changes,
  reads,
  writes: 0,
});

/** The revision a client gets when it reads the king. */
async function kingRevision() {
  const { answers, run } = setup([
    batch([], [read("r", "get_entity", "king")]),
  ]);
  await run();
  return answers()[0].revision as string;
}
const edit = (revision: string, extra = {}) =>
  send("e", "update_entity", {
    id: "king",
    revision,
    requestId: "edit",
    field: "content",
    body: "Rules the south.",
    ...extra,
  });

describe("changes in the background", () => {
  it("stores each kind and shows them in later answers", async () => {
    const { answers, changes, told, run } = setup([
      batch([edit(await kingRevision()), created]),
      batch([linked]),
      batch(
        [],
        [
          read("1", "get_entity", "king"),
          read("2", "search_entities", "sinking"),
        ],
      ),
    ]);
    await run();
    expect(answers().slice(0, 3)).toMatchObject([
      { status: "stored", id: "king" },
      { status: "stored", id: "salt-harbour" },
      { status: "stored", id: "salt-harbour" },
    ]);
    const [king, found] = answers()
      .slice(3)
      .sort((a, b) => Number(Array.isArray(a)) - Number(Array.isArray(b)));
    expect(king).toMatchObject({
      text: "Rules the south.",
      gmOnlyLore: "Poisoned his brother.",
    });
    expect(king.connections).toContainEqual(
      expect.objectContaining({ id: "salt-harbour", relation: "knows" }),
    );
    expect(king.revision).not.toBe(await kingRevision());
    expect(found).toMatchObject([{ id: "salt-harbour" }]);
    // The page needs the old text, to see whether the user changed it since.
    expect(changes[0]).toMatchObject({
      kind: "edit",
      before: { content: "Rules the north." },
    });
    expect(told).toEqual([
      ["The King", 1],
      ["Salt Harbour", 2],
      ["Salt Harbour", 3],
    ]);
  });

  it("renames an entry without changing anything else", async () => {
    const revision = await kingRevision();
    const rename = { field: "title", body: "Agatha" };
    const { answers, changes, run } = setup([
      batch([
        edit(revision, { ...rename, body: "Two\nlines" }),
        edit(revision, rename),
        edit(revision, rename),
        // Read before the rename, so it has to be read again.
        edit(revision, { requestId: "late" }),
      ]),
      batch([], [read("1", "get_entity", "king")]),
      batch([], [read("2", "search_entities", "agatha")]),
      batch([], [read("3", "get_entity", "duke")]),
    ]);
    await run();
    const [bad, first, again, late, king, found, duke] = answers();
    expect([bad, first, again, late].map(({ status }) => status)).toEqual([
      "invalid",
      "stored",
      "stored",
      "conflict",
    ]);
    expect(changes).toHaveLength(1);
    expect(king).toMatchObject({
      id: "king",
      title: "Agatha",
      aliases: ["Rex"],
      text: "Rules the north.",
      gmOnlyLore: "Poisoned his brother.",
      hiddenFromPlayers: true,
      connections: [{ id: "duke" }],
    });
    expect(found).toMatchObject([{ id: "king", title: "Agatha" }]);
    expect(duke.connections).toMatchObject([{ id: "king", title: "Agatha" }]);
  });

  it("stores a repeated request once, and refuses a reused ID", async () => {
    const revision = await kingRevision();
    const { answers, changes, told, run } = setup([
      batch([
        edit(revision),
        edit(revision),
        edit(revision, { body: "Something else" }),
      ]),
    ]);
    await run();
    expect(answers().map(({ status }) => status)).toEqual([
      "stored",
      "stored",
      "conflict",
    ]);
    expect([changes.length, told.length]).toEqual([1, 1]);
  });

  it("refuses what does not fit the vault", async () => {
    const revision = await kingRevision();
    const link = { sourceId: "duke", targetId: "king", relation: "enemy" };
    const refused = [
      ["conflict", edit("0".repeat(64))],
      ["conflict", edit(revision, { id: "duke" })],
      ["conflict", edit(revision, { id: "nobody" })],
      ["invalid", edit(revision, { field: "labels" })],
      [
        "conflict",
        send("1", "create_entity", { requestId: "1", title: "the king" }),
      ],
      [
        "invalid",
        send("2", "create_entity", {
          requestId: "2",
          title: "New",
          parentId: "nobody",
        }),
      ],
      [
        "conflict",
        send("3", "create_relationship", { requestId: "3", ...link }),
      ],
      [
        "invalid",
        send("4", "create_relationship", {
          requestId: "4",
          ...link,
          targetId: "nobody",
        }),
      ],
      ["unavailable", read("5", "delete_entity", "{}")],
      ["invalid", read("6", "create_entity", "not json")],
    ] as const;
    const { answers, changes, run } = setup([
      batch(refused.map(([, change]) => change)),
    ]);
    await run();
    expect(answers().map(({ status }) => status)).toEqual(
      refused.map(([status]) => status),
    );
    expect(changes).toEqual([]);
  });

  it("leaves out a change that the page could not save", async () => {
    const { answers, changes, run } = setup([
      batch([edit(await kingRevision())]),
      batch([], [read("1", "get_entity", "king")]),
    ]);
    await run(undefined, async (_share, change) => {
      changes.push({ ...change, problem: "conflict" });
      return "added";
    });
    expect(answers()[1].text).toBe("Rules the north.");
  });

  it("checks again when the waiting changes moved, then gives up", async () => {
    let tries = 0;
    const second = setup([batch([created])]);
    await second.run(undefined, async (_share, change) => {
      if (++tries === 1) return "changed";
      second.changes.push(change);
      return "added";
    });
    expect(second.answers()[0].status).toBe("stored");

    const never = setup([batch([created])]);
    await never.run(undefined, async () => "changed");
    expect(never.calls[0].fields).toMatchObject({ id: "c", refused: "true" });
  });

  it("says that nothing changed when there is no room or it fails", async () => {
    const full = setup([batch([created])]);
    await full.run(undefined, async () => "full");
    expect(full.answers()[0]).toMatchObject({
      status: "unavailable",
      message: expect.stringMatching(/^Nothing was changed/),
    });
    const broken = setup([batch([created])]);
    await broken.run(undefined, async () => {
      throw new Error("disk full");
    });
    expect(broken.calls[0].fields).toMatchObject({ id: "c", refused: "true" });
    expect([...full.told, ...broken.told]).toEqual([]);
  });
  it("includes normalised labels and answers list_labels across pending changes", async () => {
    const { calls, run } = setup([
      batch([edit(await kingRevision()), created]),
      batch(
        [],
        [
          read("r1", "list_labels", "{}"),
          read("r2", "get_entity", "king"),
          read("r3", "get_entity", "salt-harbour"),
          read("r4", "search_entities", "nobility"),
        ],
      ),
    ]);
    await run();
    const byId = Object.fromEntries(
      calls.map((call) => [call.fields.id, JSON.parse(call.fields.text)]),
    );
    expect(byId.r1).toEqual({
      labels: [
        { label: "hidden", count: 1, hiddenCount: 1 },
        { label: "nobility", count: 1 },
        { label: "royalty", count: 1, hiddenCount: 1 },
      ],
      truncated: false,
    });
    expect(byId.r2).toMatchObject({
      id: "king",
      labels: ["royalty", "hidden"],
    });
    expect(byId.r3).toMatchObject({
      id: "salt-harbour",
      labels: [],
    });
    // Bare-string text search does not score labels; structured label filter finds duke.
    expect(byId.r4).toEqual([]);
  });

  it("answers label-only and combined search_entities across pending creates, renames, and edits", async () => {
    const revision = await kingRevision();
    const first = setup([
      batch(
        [edit(revision, { field: "title", body: "Agatha" })],
        [read("k", "get_entity", "king")],
      ),
    ]);
    await first.run();
    const renamedRev = JSON.parse(first.calls[1].fields.text)
      .revision as string;
    const { calls, run } = setup([
      batch(
        [
          edit(revision, { field: "title", body: "Agatha" }),
          edit(renamedRev, { requestId: "edit2", body: "Rules the south." }),
          created,
        ],
        [],
      ),
      batch(
        [],
        [
          send("s1", "search_entities", { labels: ["nobility"] }),
          send("s2", "search_entities", {
            query: "agatha",
            labels: ["royalty"],
            type: "character",
          }),
          send("s3", "search_entities", { type: "note" }),
        ],
      ),
    ]);
    await run();
    const byId = Object.fromEntries(
      calls.map((call) => [call.fields.id, JSON.parse(call.fields.text)]),
    );
    expect(byId.s1).toEqual({
      results: [
        {
          id: "duke",
          title: "The Duke",
          type: "character",
          aliases: [],
          labels: ["nobility"],
          excerpt: "Serves the king.",
        },
      ],
      truncated: false,
    });
    expect(byId.s2).toEqual({
      results: [
        {
          id: "king",
          title: "Agatha",
          type: "character",
          hiddenFromPlayers: true,
          aliases: ["Rex"],
          labels: ["royalty", "hidden"],
          matchedBy: "title",
          excerpt: "Rules the south.",
        },
      ],
      truncated: false,
    });
    // Pending create_entity ("Salt Harbour") is visible in type-only listNotes()
    expect(byId.s3).toEqual({
      results: [
        {
          id: "salt-harbour",
          title: "Salt Harbour",
          type: "note",
          aliases: [],
          labels: [],
          gmOnlyExcerpt: "Sinking.",
        },
      ],
      truncated: false,
    });
  });

  it("persists normalised create_entity labels across background readback, hiddenCount, and mixed-case retries", async () => {
    const labelledCreate = send("c1", "create_entity", {
      requestId: "tag-req",
      title: "Smuggler Cove",
      labels: ["  Publishing ", "publishing", "hidden"],
    });
    const replaySame = send("c2", "create_entity", {
      requestId: "tag-req",
      title: "Smuggler Cove",
      labels: ["PUBLISHING", "Hidden"],
    });
    const replayDifferent = send("c3", "create_entity", {
      requestId: "tag-req",
      title: "Smuggler Cove",
      labels: ["publishing", "different"],
    });
    const invalidCreate = send("c4", "create_entity", {
      requestId: "bad-req",
      title: "Bad Cove",
      labels: ["bad\nlabel"],
    });
    const { calls, changes, run } = setup([
      batch([labelledCreate, replaySame, replayDifferent, invalidCreate]),
      batch(
        [],
        [
          read("r1", "get_entity", "smuggler-cove"),
          read("r2", "list_labels", "{}"),
          send("r3", "search_entities", { labels: ["publishing"] }),
        ],
      ),
    ]);
    await run(async () => ({
      entries,
      texts,
      changes: [...changes],
      isSecret: (entry) =>
        entry.id === "king" ||
        entry.visibility === "hidden" ||
        Boolean(entry.labels?.includes("hidden")),
    }));

    const byId = Object.fromEntries(
      calls.map((call) => [call.fields.id, JSON.parse(call.fields.text)]),
    );
    expect(byId.c1).toMatchObject({ status: "stored", id: "smuggler-cove" });
    expect(byId.c2).toMatchObject({ status: "stored", id: "smuggler-cove" });
    expect(byId.c3.status).toBe("conflict");
    expect(byId.c4.status).toBe("invalid");
    expect(changes).toHaveLength(1);
    expect(byId.r1).toMatchObject({
      id: "smuggler-cove",
      labels: ["publishing", "hidden"],
      hiddenFromPlayers: true,
    });
    expect(byId.r2).toEqual({
      labels: [
        { label: "hidden", count: 2, hiddenCount: 2 },
        { label: "nobility", count: 1 },
        { label: "publishing", count: 1, hiddenCount: 1 },
        { label: "royalty", count: 1, hiddenCount: 1 },
      ],
      truncated: false,
    });
    expect(byId.r3).toEqual({
      results: [
        {
          id: "smuggler-cove",
          title: "Smuggler Cove",
          type: "note",
          hiddenFromPlayers: true,
          aliases: [],
          labels: ["publishing", "hidden"],
          excerpt: "",
        },
      ],
      truncated: false,
    });
  });

  it("includes canonical labels in StoredChange before snapshot and detects label drift", async () => {
    const revision = await kingRevision();
    const { changes, run } = setup([batch([edit(revision)])]);
    await run();
    expect(changes[0]).toMatchObject({
      kind: "edit",
      before: {
        id: "king",
        labels: ["royalty", "hidden"],
      },
    });

    const drifted = setup([
      batch([
        {
          ...edit(revision, { requestId: "drift" }),
        },
      ]),
    ]);
    const origKing = entries[0];
    await drifted.run(async () => ({
      entries: [
        { ...origKing, labels: ["royalty", "hidden", "extra"] },
        ...entries.slice(1),
      ],
      texts,
      changes: [],
      isSecret,
    }));
    expect(drifted.answers()[0].status).toBe("conflict");
  });

  it("applies update_entity_labels in background with immediate readback, replay/conflict, and visibility precedence", async () => {
    const labelAwareSecret = (entry: {
      visibility?: string;
      labels?: string[];
    }) => {
      if (entry.visibility === "hidden") return true;
      const normalized = (entry.labels ?? []).map((l) =>
        l.trim().toLowerCase(),
      );
      if (normalized.includes("hidden")) return true;
      return false;
    };
    const localEntries = [
      ...entries,
      {
        id: "vault-secret",
        title: "Vault Secret",
        type: "note",
        visibility: "hidden",
        labels: ["hidden", "lore"],
      },
    ];
    const localTexts = new Map([
      ...texts,
      ["vault-secret", { content: "Eyes only.", lore: "" }],
    ]);
    const setupLocal = (batches: (object | number)[]) => {
      const all = setup(batches);
      const localChanges = all.changes;
      return {
        ...all,
        runLocal: () =>
          all.run(async () => ({
            entries: localEntries,
            texts: localTexts,
            changes: [...localChanges],
            isSecret: labelAwareSecret,
          })),
      };
    };

    // Read initial revisions for duke and vault-secret.
    const initial = setupLocal([
      batch(
        [],
        [
          read("d", "get_entity", "duke"),
          read("v", "get_entity", "vault-secret"),
        ],
      ),
    ]);
    await initial.runLocal();
    // Reads of one batch are answered as each is ready, not in order.
    const revisionOf = (id: string) =>
      initial.answers().find((answer) => answer.id === id)!.revision as string;
    const dukeRev = revisionOf("duke");
    const secretRev = revisionOf("vault-secret");

    const addHiddenToDuke = send("u1", "update_entity_labels", {
      id: "duke",
      revision: dukeRev,
      requestId: "lbl-duke-1",
      add: ["  Hidden ", "Publishing"],
    });
    const replaySame = send("u2", "update_entity_labels", {
      id: "duke",
      revision: dukeRev,
      requestId: "lbl-duke-1",
      add: ["publishing", "hidden"],
    });
    const replayDifferent = send("u3", "update_entity_labels", {
      id: "duke",
      revision: dukeRev,
      requestId: "lbl-duke-1",
      add: ["other"],
    });
    const overlapInvalid = send("u4", "update_entity_labels", {
      id: "duke",
      revision: dukeRev,
      requestId: "lbl-bad",
      add: ["Publishing"],
      remove: [" publishing "],
    });
    const staleAfterLabelEdit = send("u5", "update_entity", {
      id: "duke",
      revision: dukeRev,
      requestId: "stale-edit",
      field: "content",
      body: "Stale edit",
    });
    const editSecretLabels = send("u6", "update_entity_labels", {
      id: "vault-secret",
      revision: secretRev,
      requestId: "lbl-secret-1",
      add: ["Revealed"],
      remove: ["hidden"],
    });

    const first = setupLocal([
      batch([
        addHiddenToDuke,
        replaySame,
        replayDifferent,
        overlapInvalid,
        staleAfterLabelEdit,
        editSecretLabels,
      ]),
      batch(
        [],
        [
          read("r1", "get_entity", "duke"),
          read("r2", "get_entity", "vault-secret"),
          read("r3", "list_labels", "{}"),
          send("r4", "search_entities", { labels: ["publishing"] }),
        ],
      ),
    ]);
    await first.runLocal();

    const byId = Object.fromEntries(
      first.calls.map((call) => [call.fields.id, JSON.parse(call.fields.text)]),
    );
    expect(byId.u1).toMatchObject({
      status: "stored",
      id: "duke",
      labels: ["nobility", "hidden", "publishing"],
    });
    expect(byId.u2).toEqual(byId.u1);
    expect(byId.u3.status).toBe("conflict");
    expect(byId.u4.status).toBe("invalid");
    expect(byId.u5.status).toBe("conflict");
    expect(byId.u6).toMatchObject({
      status: "stored",
      id: "vault-secret",
      labels: ["lore", "revealed"],
    });
    expect(first.changes).toHaveLength(2);
    expect(first.changes[0]).toMatchObject({
      kind: "labels",
      before: { id: "duke", labels: ["nobility"] },
      afterLabels: ["nobility", "hidden", "publishing"],
    });

    // Immediate readback reflects updated labels & visibility precedence.
    expect(byId.r1).toMatchObject({
      id: "duke",
      labels: ["nobility", "hidden", "publishing"],
      hiddenFromPlayers: true,
    });
    // Removing "hidden" and adding "revealed" keeps visibility:"hidden" hidden.
    expect(byId.r2).toMatchObject({
      id: "vault-secret",
      labels: ["lore", "revealed"],
      hiddenFromPlayers: true,
    });
    expect(byId.r3.labels).toContainEqual({
      label: "publishing",
      count: 1,
      hiddenCount: 1,
    });
    expect(byId.r3.labels).toContainEqual({
      label: "hidden",
      count: 2,
      hiddenCount: 2,
    });
    expect(byId.r4.results).toEqual([
      expect.objectContaining({
        id: "duke",
        hiddenFromPlayers: true,
        labels: ["nobility", "hidden", "publishing"],
      }),
    ]);

    // Chained edit using the post-label revision succeeds, and removing "hidden" restores duke's visibility.
    const nextDukeRev = byId.r1.revision as string;
    const unhideDuke = send("u7", "update_entity_labels", {
      id: "duke",
      revision: nextDukeRev,
      requestId: "lbl-duke-2",
      remove: ["hidden"],
    });
    const chained = setupLocal([
      batch([addHiddenToDuke, unhideDuke]),
      batch([], [read("r5", "get_entity", "duke")]),
    ]);
    await chained.runLocal();
    const chainedById = Object.fromEntries(
      chained.calls.map((call) => [
        call.fields.id,
        JSON.parse(call.fields.text),
      ]),
    );
    expect(chainedById.u7).toMatchObject({
      status: "stored",
      id: "duke",
      labels: ["nobility", "publishing"],
    });
    expect(chainedById.r5.hiddenFromPlayers).toBeUndefined();
    expect(chainedById.r5.labels).toEqual(["nobility", "publishing"]);
  });

  it("stores move_entity in background, reflects parentId/connections, enforces cycle/subdir/drift guards, and replays idempotently", async () => {
    const worldEntries = [
      { id: "ashford", title: "Ashford", type: "location" },
      {
        id: "winebridge",
        title: "Winebridge District",
        type: "location",
        parent: "ashford",
      },
      {
        id: "crooked-copper",
        title: "The Crooked Copper",
        type: "location",
        parent: "ashford",
        labels: ["tavern"],
        connections: [{ target: "ashford", type: "located_in" }],
      },
      {
        id: "malkin-stables",
        title: "Malkin's Stables",
        type: "location",
        parent: "ashford",
      },
      {
        id: "copper-cellar",
        title: "Copper Cellar",
        type: "location",
        parent: "crooked-copper",
        visibility: "hidden",
      },
      {
        id: "nested-subdir",
        title: "Nested Subdir",
        type: "note",
        parent: "ashford",
        _path: ["ashford", "nested-subdir.md"],
      },
    ];
    const worldTexts = new Map(
      worldEntries.map((entry) => [
        entry.id,
        { content: `${entry.title} text.`, lore: `${entry.title} lore.` },
      ]),
    );
    const worldSecret = (entry: { visibility?: string }) =>
      entry.visibility === "hidden";

    const sharedChanges: StoredChange[] = [];
    const setupWorld = (batches: (object | number)[]) => {
      const all = setup(batches);
      return {
        ...all,
        runWorld: () =>
          all.run(
            async () => ({
              entries: worldEntries,
              texts: worldTexts,
              changes: [...sharedChanges],
              isSecret: worldSecret,
            }),
            async (_share, change) => {
              sharedChanges.push(change);
              return "added";
            },
          ),
      };
    };

    const init = setupWorld([
      batch(
        [],
        [
          read("g1", "get_entity", "crooked-copper"),
          read("g2", "get_entity", "malkin-stables"),
          read("g3", "get_entity", "winebridge"),
          read("g4", "get_entity", "nested-subdir"),
        ],
      ),
    ]);
    await init.runWorld();
    const byInit = Object.fromEntries(
      init.calls.map((c) => [c.fields.id, JSON.parse(c.fields.text)]),
    );
    const copperRev = byInit.g1.revision as string;
    const stablesRev = byInit.g2.revision as string;
    const winebridgeRev = byInit.g3.revision as string;
    const subdirRev = byInit.g4.revision as string;

    const moveCopper = send("m1", "move_entity", {
      id: "crooked-copper",
      newParentId: "winebridge",
      revision: copperRev,
      requestId: "mv-copper",
    });
    const replayCopper = send("m2", "move_entity", {
      requestId: "mv-copper",
      newParentId: "winebridge",
      revision: copperRev,
      id: "crooked-copper",
    });
    const conflictReplay = send("m3", "move_entity", {
      requestId: "mv-copper",
      newParentId: null,
      revision: copperRev,
      id: "crooked-copper",
    });
    const moveStables = send("m4", "move_entity", {
      id: "malkin-stables",
      newParentId: "winebridge",
      revision: stablesRev,
      requestId: "mv-stables",
    });
    // Cycle across two queued moves: copper is now under winebridge, so moving winebridge under copper-cellar cycles.
    const cyclicWinebridge = send("m5", "move_entity", {
      id: "winebridge",
      newParentId: "copper-cellar",
      revision: winebridgeRev,
      requestId: "mv-cycle",
    });
    const missingParent = send("m6", "move_entity", {
      id: "malkin-stables",
      newParentId: "nonexistent",
      revision: stablesRev,
      requestId: "mv-missing-parent",
    });
    const subdirRoot = send("m7", "move_entity", {
      id: "nested-subdir",
      newParentId: null,
      revision: subdirRev,
      requestId: "mv-subdir-root",
    });
    // Create a new district and immediately move stables into it in one offline batch.
    const createSouthGate = send("c1", "create_entity", {
      requestId: "cr-south",
      title: "South Gate",
      parentId: "ashford",
    });

    const first = setupWorld([
      batch([
        moveCopper,
        replayCopper,
        conflictReplay,
        missingParent,
        moveStables,
        cyclicWinebridge,
        subdirRoot,
        createSouthGate,
      ]),
      batch(
        [],
        [
          read("r1", "get_entity", "crooked-copper"),
          read("r2", "get_entity", "ashford"),
          read("r3", "get_entity", "winebridge"),
          read("r4", "get_entity", "copper-cellar"),
          read("r5", "get_entity", "malkin-stables"),
        ],
      ),
    ]);
    await first.runWorld();
    const res = Object.fromEntries(
      first.calls.map((c) => [c.fields.id, JSON.parse(c.fields.text)]),
    );

    expect(res.m1).toMatchObject({
      status: "stored",
      id: "crooked-copper",
      oldParentId: "ashford",
      newParentId: "winebridge",
    });
    expect(res.m2).toEqual(res.m1);
    expect(res.m3.status).toBe("conflict");
    expect(res.m4).toMatchObject({
      status: "stored",
      id: "malkin-stables",
      oldParentId: "ashford",
      newParentId: "winebridge",
    });
    expect(res.m5).toMatchObject({ status: "invalid", reason: "cycle" });
    expect(res.m6).toMatchObject({
      status: "invalid",
      reason: "missing_parent",
    });
    expect(res.m7).toMatchObject({
      status: "invalid",
      reason: "subdirectory_root",
    });
    expect(res.c1).toMatchObject({ status: "stored", id: "south-gate" });

    // Immediate readback reflects moved parentId, connections, preserved child & located_in.
    expect(res.r1).toMatchObject({
      id: "crooked-copper",
      parentId: "winebridge",
      labels: ["tavern"],
    });
    expect(res.r1.connections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "winebridge",
          direction: "to",
          relation: "is inside",
        }),
        expect.objectContaining({
          id: "ashford",
          direction: "to",
          relation: "located_in",
        }),
        expect.objectContaining({
          id: "copper-cellar",
          direction: "from",
          relation: "is inside",
          hiddenFromPlayers: true,
        }),
      ]),
    );
    expect(res.r1.connections).not.toContainEqual(
      expect.objectContaining({
        id: "ashford",
        direction: "to",
        relation: "is inside",
      }),
    );
    expect(res.r2.connections).not.toContainEqual(
      expect.objectContaining({ id: "crooked-copper", relation: "is inside" }),
    );
    expect(res.r3.connections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "crooked-copper",
          direction: "from",
          relation: "is inside",
        }),
        expect.objectContaining({
          id: "malkin-stables",
          direction: "from",
          relation: "is inside",
        }),
      ]),
    );
    expect(res.r4.parentId).toBe("crooked-copper");

    // Move stables into the newly-created South Gate using its post-move revision, plus root move on copper.
    const movedCopperRev = res.r1.revision as string;
    const movedStablesRev = res.r5.revision as string;
    const second = setupWorld([
      batch([
        send("m8", "move_entity", {
          id: "malkin-stables",
          newParentId: "south-gate",
          revision: movedStablesRev,
          requestId: "mv-to-created",
        }),
        send("m9", "move_entity", {
          id: "crooked-copper",
          newParentId: null,
          revision: movedCopperRev,
          requestId: "mv-root",
        }),
        // Stale revision from initial read conflicts.
        send("m10", "move_entity", {
          id: "crooked-copper",
          newParentId: "ashford",
          revision: copperRev,
          requestId: "mv-stale",
        }),
      ]),
      batch([], [read("r6", "get_entity", "crooked-copper")]),
    ]);
    await second.runWorld();
    const res2 = Object.fromEntries(
      second.calls.map((c) => [c.fields.id, JSON.parse(c.fields.text)]),
    );
    expect(res2.m8).toMatchObject({
      status: "stored",
      id: "malkin-stables",
      oldParentId: "winebridge",
      newParentId: "south-gate",
    });
    expect(res2.m9).toMatchObject({
      status: "stored",
      id: "crooked-copper",
      oldParentId: "winebridge",
      newParentId: null,
    });
    expect(res2.m10.status).toBe("conflict");
    expect(res2.r6.parentId).toBeNull();
  });
});

describe("storedVault", () => {
  it("ranks a name above a mention, tie-breaks deterministically, and finds nothing for a blank query", async () => {
    expect(await source().findNotes("king", 10)).toEqual(["king", "duke"]);
    expect(await source().findNotes("king", 1)).toEqual(["king"]);
    expect(await source().findNotes("rex", 10)).toEqual(["king"]);
    expect(await source().findNotes("  ", 10)).toEqual([]);
    expect(await source().findNotes("dragon", 10)).toEqual([]);

    const tiedEntries = [
      { id: "id-b", title: "alpha", type: "note" },
      { id: "id-a", title: "Alpha", type: "note" },
      { id: "id-c", title: "alpha", type: "note" },
      { id: "id-z", title: "Zebra", type: "note" },
    ];
    const tiedTexts = new Map(
      tiedEntries.map((e) => [e.id, { content: "shared keyword", lore: "" }]),
    );
    const tied = storedVault("v", tiedEntries, tiedTexts, () => false);
    expect(await tied.findNotes("keyword", 10)).toEqual([
      "id-a",
      "id-b",
      "id-c",
      "id-z",
    ]);
  });

  it("exposes normalised labels on readNote and excludes missing-text entries from listLabels and listNotes", async () => {
    expect((await source().readNote("king"))?.labels).toEqual([
      "royalty",
      "hidden",
    ]);
    expect((await source().readNote("duke"))?.labels).toEqual(["nobility"]);
    expect(await source().listLabels?.()).toEqual([
      { label: "hidden", count: 1, hiddenCount: 1 },
      { label: "nobility", count: 1, hiddenCount: 0 },
      { label: "royalty", count: 1, hiddenCount: 1 },
    ]);
    expect(await source().listNotes?.()).toEqual([
      {
        id: "king",
        title: "The King",
        type: "character",
        labels: ["royalty", "hidden"],
        aliases: ["Rex"],
        hidden: true,
        content: "Rules the north.",
        lore: "Poisoned his brother.",
        textLoaded: true,
      },
      {
        id: "duke",
        title: "The Duke",
        type: "character",
        labels: ["nobility"],
        aliases: [],
        hidden: false,
        content: "Serves the king.",
        lore: "",
        textLoaded: true,
        connections: [{ target: "king", type: "enemy" }],
      },
    ]);
  });

  it("refuses readEntityImages and note reads when aiDisabled is true", async () => {
    const imgEntries = [
      {
        id: "king",
        title: "The King",
        type: "character",
        labels: ["Royalty"],
        image: "images/king.webp",
      },
    ];
    const disabled = storedVault("v", imgEntries, texts, isSecret, true);
    expect(await disabled.readNote("king")).toBeNull();
    expect(await disabled.findNotes("king", 10)).toEqual([]);
    expect(disabled.connectionsOf("king")).toEqual([]);
    expect(await disabled.listLabels?.()).toEqual([]);
    expect(await disabled.listNotes?.()).toEqual([]);
    expect(await disabled.readEntityImages?.("king")).toBeNull();
  });

  it("answers multi-vault enveloped reads using envelope.vaultId for storedVault while still failing closed on expired envelopes", async () => {
    const calls: { path: string; fields: Record<string, string> }[] = [];
    const batches = [
      {
        reads: [
          {
            id: "r-valid",
            name: "get_entity",
            value: "king",
            envelope: {
              contractVersion: 2,
              requestId: "req-1",
              connectionId: "k1",
              clientId: "c1",
              grantId: "g-b",
              vaultId: "vault-b",
              scope: "read",
              grantVersion: 1,
              admittedAt: 0,
              expiresAt: 1000,
            },
          },
          {
            id: "r-expired",
            name: "get_entity",
            value: "king",
            envelope: {
              contractVersion: 2,
              requestId: "req-2",
              connectionId: "k1",
              clientId: "c1",
              grantId: "g-b",
              vaultId: "vault-b",
              scope: "read",
              grantVersion: 1,
              admittedAt: 0,
              expiresAt: 50,
            },
          },
        ],
        writes: 0,
      },
    ];
    await answerInBackground({
      loadShare: async () => ({ ...share, paused: true }),
      forgetShare: async () => {},
      renewShare: async () => {},
      openVault: async (_share, envelope) => {
        expect(envelope?.vaultId).toBe("vault-b");
        return { entries, texts, isSecret, changes: [] };
      },
      addChange: async () => "added",
      onStored: async () => {},
      onWaitingWrite: async () => {},
      now: () => 100,
      multiVaultEnabled: true,
      fetch: async (url, init) => {
        const path = url.replace("https://relay", "");
        const { key: _k, ...fields } = Object.fromEntries(
          init.body as URLSearchParams,
        ) as Record<string, string>;
        if (path === "/take") {
          return Response.json(batches.shift() ?? { reads: [], writes: 0 });
        }
        calls.push({ path, fields });
        return new Response(null, { status: 204 });
      },
    });
    const byId = Object.fromEntries(calls.map((c) => [c.fields.id, c.fields]));
    expect(JSON.parse(byId["r-valid"].text)).toMatchObject({
      text: "Rules the north.",
    });
    expect(byId["r-expired"]).toMatchObject({
      id: "r-expired",
      refused: "true",
    });
  });

  it("checks openVault per grant identity and refuses a revoked grant batched behind a valid grant for the same vault", async () => {
    const calls: { path: string; fields: Record<string, string> }[] = [];
    const openedGrants: (string | undefined)[] = [];
    const batches = [
      {
        reads: [
          {
            id: "r-valid",
            name: "get_entity",
            value: "king",
            envelope: {
              contractVersion: 2,
              requestId: "req-1",
              connectionId: "k1",
              clientId: "c1",
              grantId: "g-valid",
              vaultId: "vault-b",
              scope: "read",
              grantVersion: 1,
              admittedAt: 0,
              expiresAt: 1000,
            },
          },
          {
            id: "r-revoked",
            name: "get_entity",
            value: "king",
            envelope: {
              contractVersion: 2,
              requestId: "req-2",
              connectionId: "k1",
              clientId: "c1",
              grantId: "g-revoked",
              vaultId: "vault-b",
              scope: "read",
              grantVersion: 1,
              admittedAt: 0,
              expiresAt: 1000,
            },
          },
        ],
        writes: 0,
      },
    ];
    await answerInBackground({
      loadShare: async () => ({ ...share, paused: true }),
      forgetShare: async () => {},
      renewShare: async () => {},
      openVault: async (_share, envelope) => {
        openedGrants.push(envelope?.grantId);
        if (envelope?.grantId === "g-revoked") {
          return {
            entries: [],
            texts: new Map(),
            isSecret: () => false,
            changes: [],
          };
        }
        return { entries, texts, isSecret, changes: [] };
      },
      addChange: async () => "added",
      onStored: async () => {},
      onWaitingWrite: async () => {},
      now: () => 100,
      multiVaultEnabled: true,
      fetch: async (url, init) => {
        const path = url.replace("https://relay", "");
        const { key: _k, ...fields } = Object.fromEntries(
          init.body as URLSearchParams,
        ) as Record<string, string>;
        if (path === "/take") {
          return Response.json(batches.shift() ?? { reads: [], writes: 0 });
        }
        calls.push({ path, fields });
        return new Response(null, { status: 204 });
      },
    });
    expect(openedGrants).toEqual(["g-valid", "g-revoked"]);
    const byId = Object.fromEntries(calls.map((c) => [c.fields.id, c.fields]));
    expect(JSON.parse(byId["r-valid"].text)).toMatchObject({
      text: "Rules the north.",
    });
    expect(byId["r-revoked"]).toMatchObject({
      id: "r-revoked",
      refused: "true",
    });
  });

  it("answers graph, orphan, and completeness search_entities queries in background including pending withChanges writes", async () => {
    const bgEntries = [
      {
        id: "keep",
        title: "Stone Keep",
        type: "location",
        labels: ["stronghold"],
        image: "images/keep.webp",
      },
      {
        id: "crypt",
        title: "Hidden Crypt",
        type: "location",
        parent: "keep",
        contentPreview: "Secret vault beneath the keep.",
        visibility: "hidden",
      },
      {
        id: "draft-npc",
        title: "Draft Spy",
        type: "character",
        status: "draft",
        connections: [{ target: "keep", type: "infiltrates" }],
      },
    ];
    const bgTexts = new Map([
      ["keep", { content: "A cold stone keep.", lore: "" }],
      ["crypt", { content: "", lore: "Secret vault beneath the keep." }],
      ["draft-npc", { content: "Draft spy notes.", lore: "" }],
    ]);
    const bgChanges: StoredChange[] = [];
    const runBg = (batches: (object | number)[]) => {
      const s = setup(batches);
      return {
        ...s,
        runCustom: () =>
          s.run(
            async () => ({
              entries: bgEntries,
              texts: bgTexts,
              changes: [...bgChanges],
              isSecret: (entry) => entry.visibility === "hidden",
            }),
            async (_share, change) => {
              bgChanges.push(change);
              return "added";
            },
          ),
      };
    };

    // Pending create_entity (orphan with lore-only) + create_relationship linking keep->shrine
    const createShrine = send("c1", "create_entity", {
      requestId: "cr-shrine",
      title: "Sunken Shrine",
      type: "location",
      gmOnlyLore: "Beneath the marsh.",
    });
    const createHermit = send("c2", "create_entity", {
      requestId: "cr-hermit",
      title: "Marsh Hermit",
      type: "character",
    });
    const linkShrine = send("l1", "create_relationship", {
      requestId: "ln-shrine",
      sourceId: "keep",
      targetId: "sunken-shrine",
      relation: "related_to",
      label: "guards",
    });

    const res = runBg([
      batch([createShrine, createHermit, linkShrine]),
      batch(
        [],
        [
          send("q-orphans", "search_entities", {
            maxConnections: 0,
            includeContainment: true,
            includeConnectionCount: true,
          }),
          send("q-miss-summary", "search_entities", {
            missingSummary: true,
          }),
          send("q-miss-desc", "search_entities", {
            missingDescription: true,
          }),
          send("q-drafts", "search_entities", {
            draftPolicy: "only",
            includeConnectionCount: true,
          }),
        ],
      ),
    ]);
    await res.runCustom();

    const byId = Object.fromEntries(
      res.calls.map((c) => [c.fields.id, JSON.parse(c.fields.text)]),
    );
    // Keep is linked to crypt (containment) + sunken-shrine; crypt is contained in keep; only marsh-hermit is an orphan.
    expect(byId["q-orphans"]).toMatchObject({
      results: [
        {
          id: "marsh-hermit",
          connectionCount: { inbound: 0, outbound: 0, total: 0 },
        },
      ],
      truncated: false,
      totalMatches: 1,
    });
    // missingSummary excludes lore: crypt (lore-only with contentPreview from lore), marsh-hermit (empty), sunken-shrine (lore-only pending create)
    expect(
      byId["q-miss-summary"].results.map((r: { id: string }) => r.id),
    ).toEqual(["crypt", "marsh-hermit", "sunken-shrine"]);
    expect(byId["q-miss-summary"].totalMatches).toBe(3);

    // missingDescription includes lore: only marsh-hermit lacks description
    expect(
      byId["q-miss-desc"].results.map((r: { id: string }) => r.id),
    ).toEqual(["marsh-hermit"]);
    expect(byId["q-miss-desc"].totalMatches).toBe(1);

    // draftPolicy: "only" isolates drafts; edge to non-draft keep is dropped
    expect(byId["q-drafts"]).toMatchObject({
      results: [
        {
          id: "draft-npc",
          connectionCount: { inbound: 0, outbound: 0, total: 0 },
        },
      ],
      truncated: false,
      totalMatches: 1,
    });

    // audit_vault and analyze_graph reflect pending withChanges writes identically to foreground
    const diagRes = runBg([
      batch(
        [],
        [
          send("q-audit", "audit_vault", {
            includeContainment: true,
            categories: ["zeroConnections", "missingDescriptions"],
          }),
          send("q-graph", "analyze_graph", {
            includeContainment: true,
            sections: ["orphans", "disconnectedComponents"],
          }),
        ],
      ),
    ]);
    await diagRes.runCustom();
    const diagById = Object.fromEntries(
      diagRes.calls.map((c) => [c.fields.id, JSON.parse(c.fields.text)]),
    );
    expect(diagById["q-audit"]).toMatchObject({
      snapshotEntityCount: 4,
      scopedEntityCount: 4,
      counts: {
        totalEntities: 4,
        zeroConnections: 1,
        missingDescriptions: 1,
      },
      findings: {
        zeroConnections: {
          total: 1,
          items: [{ id: "marsh-hermit" }],
        },
        missingDescriptions: {
          total: 1,
          items: [{ id: "marsh-hermit" }],
        },
      },
    });
    expect(diagById["q-graph"]).toMatchObject({
      snapshotEntityCount: 4,
      edgeCount: 2,
      orphans: {
        total: 1,
        items: [{ id: "marsh-hermit" }],
      },
      disconnectedComponents: {
        componentCount: 2,
        clusterCount: 1,
        isolatedNodeCount: 1,
      },
    });

    // AI-disabled refuses audit_vault and analyze_graph in storedVault and background
    const disabledSource = storedVault(
      "v",
      bgEntries,
      bgTexts,
      (e) => e.visibility === "hidden",
      true,
    );
    expect(await disabledSource.listNotes?.()).toEqual([]);
    const aiOffSent: string[] = [];
    await answerInBackground({
      loadShare: async () => share,
      isAiDisabled: async () => true,
      forgetShare: async () => {},
      renewShare: async () => {},
      openVault: async () => ({
        entries: bgEntries,
        texts: bgTexts,
        isSecret: () => false,
        changes: [],
      }),
      addChange: async () => "added",
      onStored: async () => {},
      onWaitingWrite: async () => {},
      fetch: async (url) => {
        aiOffSent.push(url);
        return Response.json({
          reads: [send("r-off", "audit_vault", {})],
          writes: 0,
        });
      },
    });
    expect(aiOffSent).toEqual([]);
  });

  it("stops storedVault.listNotes early when maxExamined is exceeded, including missing-text entries", async () => {
    const rawEntries = [
      { id: "missing-1", title: "No Text 1", type: "note" },
      { id: "missing-2", title: "No Text 2", type: "note" },
      { id: "kept-1", title: "Kept 1", type: "note" },
    ];
    let trapAccessed = false;
    const trapIndex = rawEntries.length;
    rawEntries.length += 1;
    Object.defineProperty(rawEntries, trapIndex, {
      enumerable: true,
      get() {
        trapAccessed = true;
        return { id: "trap", title: "Trap", type: "note" };
      },
    });
    const localTexts = new Map([["kept-1", { content: "Body", lore: "" }]]);
    const secretChecks: string[] = [];
    const vaultSource = storedVault("v", rawEntries, localTexts, (entry) => {
      secretChecks.push(entry.id);
      return false;
    });

    await expect(
      vaultSource.listNotes?.({ maxExamined: 3 }),
    ).rejects.toBeInstanceOf(VaultGraphAnalysisLimitError);
    try {
      await vaultSource.listNotes?.({ maxExamined: 3 });
      expect.unreachable("Should have thrown VaultGraphAnalysisLimitError");
    } catch (err) {
      expect(err).toBeInstanceOf(VaultGraphAnalysisLimitError);
      expect((err as VaultGraphAnalysisLimitError).errorCode).toBe(
        "vault_too_large",
      );
      expect((err as VaultGraphAnalysisLimitError).resource).toBe("entities");
      expect((err as VaultGraphAnalysisLimitError).actual).toBe(4);
      expect((err as VaultGraphAnalysisLimitError).limit).toBe(3);
    }
    expect(trapAccessed).toBe(false);
    expect(secretChecks).toEqual(["kept-1", "kept-1"]);

    // Exact boundary passes when total raw entries <= maxExamined
    const boundedEntries = rawEntries.slice(0, 3);
    const atCapSource = storedVault(
      "v",
      boundedEntries,
      localTexts,
      () => false,
    );
    const notes = await atCapSource.listNotes?.({ maxExamined: 3 });
    expect(notes?.map((n) => n.id)).toEqual(["kept-1"]);
  });

  it("omits content and lore and computes hasDescription when storedVault.listNotes receives includeBodies: false", async () => {
    const localEntries = [
      { id: "body", title: "Has Body", type: "note" },
      { id: "lore", title: "Lore Only", type: "note" },
      { id: "sum", title: "Summary Only", type: "note", summary: "Brief" },
      {
        id: "empty-stale",
        title: "Empty With Stale Preview",
        type: "note",
        contentPreview: "Stale preview",
      },
    ];
    const localTexts = new Map([
      ["body", { content: "Full body text", lore: "" }],
      ["lore", { content: "", lore: "GM secret" }],
      ["sum", { content: "", lore: "" }],
      ["empty-stale", { content: "", lore: "" }],
    ]);
    const vaultSource = storedVault("v", localEntries, localTexts, () => false);
    const summaries = await vaultSource.listNotes?.({ includeBodies: false });
    expect(summaries).toEqual([
      expect.objectContaining({
        id: "body",
        textLoaded: true,
        hasDescription: true,
      }),
      expect.objectContaining({
        id: "lore",
        textLoaded: true,
        hasDescription: true,
      }),
      expect.objectContaining({
        id: "sum",
        textLoaded: true,
        hasDescription: true,
      }),
      expect.objectContaining({
        id: "empty-stale",
        textLoaded: true,
        hasDescription: false,
      }),
    ]);
    for (const s of summaries ?? []) {
      expect(Object.hasOwn(s, "content")).toBe(false);
      expect(Object.hasOwn(s, "lore")).toBe(false);
    }
  });

  it("does not post a reply when share.grant or envelope expires before posting", async () => {
    // 1. Share grant expires during answer handling (while loadShare resolves after answerCommand)
    const shareCalls: Array<{ path: string; fields: Record<string, string> }> =
      [];
    let time = 100;
    let loadCalls = 0;
    let batches = [{ reads: [read("r1", "get_entity", "king")], writes: 0 }];
    await answerInBackground({
      loadShare: async () => {
        loadCalls++;
        // Call 1: initial run() loop, Call 2: isPaused() -> no (wait: paused check skipped if multiVault or 2nd load is inside answer())
        if (loadCalls >= 3) time = 1000;
        return share;
      },
      forgetShare: async () => {},
      renewShare: async () => {},
      openVault: async () => ({ entries, texts, isSecret, changes: [] }),
      addChange: async () => "added",
      onStored: async () => {},
      onWaitingWrite: async () => {},
      now: () => time,
      fetch: async (url, init) => {
        const path = url.replace("https://relay", "");
        if (path === "/take") {
          return Response.json(batches.shift() ?? { reads: [], writes: 0 });
        }
        const { key: _k, ...fields } = Object.fromEntries(
          init.body as URLSearchParams,
        ) as Record<string, string>;
        shareCalls.push({ path, fields });
        return new Response(null, { status: 204 });
      },
    });
    expect(shareCalls).toEqual([]);

    // 2. Envelope expires after answerCommand finishes, before reply is posted (multiVaultEnabled: true)
    const envCalls: Array<{ path: string; fields: Record<string, string> }> =
      [];
    let envTime = 100;
    let envLoadCalls = 0;
    batches = [
      {
        reads: [
          {
            id: "r-env",
            name: "get_entity",
            value: "king",
            envelope: {
              contractVersion: 2,
              requestId: "req-exp",
              connectionId: "k1",
              clientId: "c1",
              grantId: "g-b",
              vaultId: "vault-b",
              scope: "read",
              grantVersion: 1,
              admittedAt: 0,
              expiresAt: 500,
            },
          },
        ] as (typeof batches)[number]["reads"],
        writes: 0,
      },
    ];
    await answerInBackground({
      loadShare: async () => {
        envLoadCalls++;
        if (envLoadCalls >= 2) envTime = 500;
        return share;
      },
      forgetShare: async () => {},
      renewShare: async () => {},
      openVault: async () => ({ entries, texts, isSecret, changes: [] }),
      addChange: async () => "added",
      onStored: async () => {},
      onWaitingWrite: async () => {},
      now: () => envTime,
      multiVaultEnabled: true,
      fetch: async (url, init) => {
        const path = url.replace("https://relay", "");
        if (path === "/take") {
          return Response.json(batches.shift() ?? { reads: [], writes: 0 });
        }
        const { key: _k, ...fields } = Object.fromEntries(
          init.body as URLSearchParams,
        ) as Record<string, string>;
        envCalls.push({ path, fields });
        return new Response(null, { status: 204 });
      },
    });
    expect(envCalls).toEqual([]);
  });

  it("stops audit_vault immediately and sends no reply when the stored share is revoked or replaced mid-command", async () => {
    for (const replacement of [null, { ...share, key: "k-other" }]) {
      const calls: Array<{ path: string; fields: Record<string, string> }> = [];
      let saved: BackgroundShare | null = share;
      let loadCalls = 0;
      let secretChecks = 0;
      const batches = [
        { reads: [send("r-audit", "audit_vault", {})], writes: 0 },
      ];
      await answerInBackground({
        loadShare: async () => {
          loadCalls++;
          // Call 1: run() loop, Call 2: isPaused(), Call 3: answerCommand -> isBackgroundShareLive()
          if (loadCalls >= 3) saved = replacement;
          return saved;
        },
        forgetShare: async () => {},
        renewShare: async () => {},
        openVault: async () => ({
          entries,
          texts,
          isSecret: (entry) => {
            secretChecks++;
            return isSecret(entry);
          },
          changes: [],
        }),
        addChange: async () => "added",
        onStored: async () => {},
        onWaitingWrite: async () => {},
        now: () => 100,
        fetch: async (url, init) => {
          const path = url.replace("https://relay", "");
          if (path === "/take") {
            return Response.json(batches.shift() ?? { reads: [], writes: 0 });
          }
          const { key: _k, ...fields } = Object.fromEntries(
            init.body as URLSearchParams,
          ) as Record<string, string>;
          calls.push({ path, fields });
          return new Response(null, { status: 204 });
        },
      });
      expect(secretChecks).toBe(0);
      expect(calls).toEqual([]);
    }
  });

  it("stops multi-batch audit_vault hydration before subsequent batches when async isLive detects share revocation", async () => {
    const totalEntities = 15; // Batch 1 reads up to 8 (8MB total / 1MB perReadCap) -> 2 hydration batches (8 + 7)
    const summaries = Array.from({ length: totalEntities }, (_, i) => ({
      id: `e-${String(i).padStart(2, "0")}`,
      title: `Entry ${i}`,
      type: "note",
      labels: [],
      hidden: false,
      textLoaded: false,
    }));
    let savedShare: BackgroundShare | null = share;
    const readIds: string[] = [];
    const multiBatchSource: NoteSource = {
      activeVaultId: () => share.grant.vaultId,
      findNotes: async () => [],
      connectionsOf: () => [],
      listNotes: async () => summaries,
      readNote: async (id) => {
        readIds.push(id);
        // Revoke stored share during the first hydration batch.
        if (readIds.length === 1) savedShare = null;
        return {
          id,
          title: id,
          type: "note",
          aliases: [],
          labels: [],
          content: "Body",
          lore: "",
          hidden: false,
        };
      },
    };
    const isLive = async () => {
      const latest = await Promise.resolve(savedShare);
      return latest !== null && latest.key === share.key;
    };

    const reply = await answerCommand(
      send("r-multi", "audit_vault", {}),
      share.grant,
      multiBatchSource,
      () => 100,
      isLive,
    );

    expect(reply).toBeNull();
    expect(readIds).toHaveLength(8);
    expect(readIds.some((id) => Number(id.slice(2)) >= 8)).toBe(false);
  });

  it("sends client capability metadata on /take and /answer and returns safe handler_error on thrown errors", async () => {
    const seenCalls: Array<{ path: string; fields: Record<string, string> }> =
      [];
    const batches = [
      batch(
        [],
        [
          read(
            "bg-err-1",
            "analyze_graph",
            JSON.stringify({ sections: ["orphans"] }),
          ),
        ],
      ),
    ];
    let step = 0;
    await answerInBackground({
      clientVersion: "0.40.1+swbuild",
      loadShare: async () => share,
      forgetShare: async () => {},
      renewShare: async () => {},
      openVault: async () => {
        const boomEntry = { id: "boom", title: "Boom", type: "note" };
        Object.defineProperty(boomEntry, "labels", {
          enumerable: true,
          get() {
            throw new RangeError("SECRET_SW_VAULT_DATA");
          },
        });
        return {
          entries: [boomEntry],
          texts: new Map([["boom", { content: "x", lore: "" }]]),
          changes: [],
          isSecret: () => false,
        };
      },
      addChange: async () => ({ kind: "added", waiting: 0 }),
      onStored: async () => {},
      onWaitingWrite: async () => {},
      now: () => 100,
      fetch: async (url, init) => {
        const path = new URL(url).pathname;
        const fields = Object.fromEntries(init.body as URLSearchParams);
        seenCalls.push({ path, fields });
        if (path === "/take") {
          return new Response(
            JSON.stringify(batches[step++] ?? { reads: [], writes: 0 }),
          );
        }
        return new Response(null, { status: 204 });
      },
    });

    const takeCall = seenCalls.find((c) => c.path === "/take");
    expect(takeCall?.fields.protocolVersion).toBe("2");
    expect(takeCall?.fields.clientVersion).toBe("0.40.1+swbuild");
    expect(takeCall?.fields.capabilities).toContain("analyze_graph");

    const answerCall = seenCalls.find(
      (c) => c.path === "/answer" && c.fields.id === "bg-err-1",
    );
    expect(answerCall?.fields.protocolVersion).toBe("2");
    expect(answerCall?.fields.clientVersion).toBe("0.40.1+swbuild");
    expect(answerCall?.fields.text).not.toContain("SECRET_SW_VAULT_DATA");
    expect(JSON.parse(answerCall!.fields.text)).toMatchObject({
      status: "unavailable",
      errorCode: "handler_error",
      diagnostics: {
        clientVersion: "0.40.1+swbuild",
        protocolVersion: 2,
        responder: "background",
        reason: "RangeError",
        stage: "dispatch",
      },
    });
  });

  it("enforces ReadNoteOptions.maxBytes on storedVault.readNote using UTF-8 byte length", async () => {
    const multiByte = "漢".repeat(10); // 30 UTF-8 bytes
    const vaultSource = storedVault(
      "v",
      [{ id: "mb", title: "Multibyte", type: "note" }],
      new Map([["mb", { content: multiByte, lore: "abc" }]]), // 33 UTF-8 bytes
      () => false,
    );

    expect(await vaultSource.readNote("mb")).not.toBeNull();
    expect(await vaultSource.readNote("mb", { maxBytes: 33 })).not.toBeNull();
    await expect(vaultSource.readNote("mb", { maxBytes: 32 })).rejects.toThrow(
      VaultGraphAnalysisLimitError,
    );
  });
});
