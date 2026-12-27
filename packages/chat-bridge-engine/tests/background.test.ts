import { describe, expect, it } from "vitest";
import {
  answerInBackground,
  storedVault,
  type BackgroundShare,
} from "../src/background";

const share: BackgroundShare = {
  key: "k1",
  relayUrl: "https://relay",
  grant: { vaultId: "v", expiresAt: 1000 },
};
const entries = [
  { id: "king", title: "The King", type: "character", aliases: ["Rex"] },
  {
    id: "duke",
    title: "The Duke",
    type: "character",
    connections: [{ target: "king", type: "enemy" }],
  },
  { id: "lost", title: "Lost text", type: "note" },
];
const texts = new Map([
  ["king", { content: "Rules the north.", lore: "Poisoned his brother." }],
  ["duke", { content: "Serves the king.", lore: "" }],
]);
const vault = () =>
  storedVault("v", entries, texts, (entry) => entry.id === "king");

const read = (id: string, name: string, value: string) => ({ id, name, value });

/** A relay that hands over each batch once, then has nothing more. */
function setup(batches: (object | number)[], start = 0) {
  const calls: { path: string; fields: Record<string, string> }[] = [];
  const forgotten: string[] = [];
  const state = { saved: share as BackgroundShare | null, time: start };
  let writes = 0;
  const run = (openVault = async () => vault()) =>
    answerInBackground({
      loadShare: async () => state.saved,
      forgetShare: async (key) => void forgotten.push(key),
      openVault,
      onWaitingWrite: async () => void writes++,
      now: () => state.time,
      fetch: async (url, init) => {
        const { key, ...fields } = Object.fromEntries(
          init.body as URLSearchParams,
        ) as Record<string, string>;
        expect(key).toBe("k1");
        const path = url.replace("https://relay", "");
        if (path !== "/take") {
          calls.push({ path, fields });
          return new Response(null, { status: 204 });
        }
        const next = batches.shift() ?? { reads: [], writes: 0 };
        return typeof next === "number"
          ? new Response(null, { status: next })
          : Response.json(next);
      },
    });
  return { calls, forgotten, state, run, writes: () => writes };
}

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
      note: expect.stringContaining("cannot be edited"),
    });
    expect(entry.revision).toBeUndefined();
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
    expect(calls.map((call) => call.fields)).toEqual([
      { id: "1", refused: "true" },
      { id: "2", refused: "true" },
    ]);
  });

  it("reports a waiting change without opening the vault", async () => {
    const { calls, run, writes } = setup([{ reads: [], writes: 1 }]);
    await run(async () => {
      throw new Error("not needed");
    });
    expect(writes()).toBe(1);
    expect(calls).toEqual([]);
  });

  it("sends nothing once the user ends the share during a read", async () => {
    const { calls, run, state } = setup([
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
});

describe("storedVault", () => {
  it("ranks a name above a mention, and finds nothing for a blank query", async () => {
    expect(await vault().findNotes("king", 10)).toEqual(["king", "duke"]);
    expect(await vault().findNotes("king", 1)).toEqual(["king"]);
    expect(await vault().findNotes("rex", 10)).toEqual(["king"]);
    expect(await vault().findNotes("  ", 10)).toEqual([]);
    expect(await vault().findNotes("dragon", 10)).toEqual([]);
  });
});
