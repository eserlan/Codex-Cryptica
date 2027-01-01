import { describe, expect, it } from "bun:test";
import * as M from "../../src/adventure-json/materialise";
import { loadJson } from "./materialise.fixtures";

const DIR = "fixtures/adventures/graph-parity";
const SNAPSHOT_HEADING = "## Canonical Source Snapshot";

/**
 * Text fields that are bookkeeping, not adventure content. Everything else must
 * be readable on an entry: the raw snapshot alone does not count.
 */
const BOOKKEEPING: Record<string, RegExp[]> = {
  "one-shot": [
    /^(clues|endings|resources|theories)\[\]\.id$/, // shown by name
    /^scenes\[\]\.(kind|clueIds\[\])$/, // order, and the clue's own line
    /^(clues\[\]\.(supports|contradicts)\[\])$/, // shown by theory name
    /^clock\.schedule\[\]$/, // `advances` is written from it
    /^solution\.requirements\[\]\.kind$/,
    /^(threads|scenes\[\]\.(whereabouts|exit))\[\]\.kind$/, // clear from the name
  ],
  "adventure-json-v1": [
    /\.(visibility|fieldVisibility\.\w+)$/, // becomes entry and field visibility
    /^(encounters|endings|unresolved)\[\]\.id$/, // shown by title or code
    /^actors\[\]\.kind$/, // becomes the entry type
  ],
};

const unescape = (text: string) =>
  text
    .replace(/\\(?=[^\w\s])|\*\*|`/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\n> /g, " ")
    .replace(/\s+/g, " ");

function textFields(value: unknown, path = ""): Array<[string, string]> {
  if (typeof value === "string") return [[path, value]];
  if (Array.isArray(value))
    return value.flatMap((v) => textFields(v, `${path}[]`));
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([k, v]) =>
    textFields(v, path ? `${path}.${k}` : k),
  );
}

async function plan(kind: string, data: unknown, opts: M.PlanOptions = {}) {
  const res = await M.createAdventureMaterialisationPlan(
    { kind, data } as M.AdventureMaterialisationInput,
    opts,
  );
  if (!res.ok) throw new Error(res.errors.map((e) => e.message).join("; "));
  return res.plan;
}

const readable = (n: M.PlannedEntityNode) =>
  unescape(
    [n.title, ...n.aliases, n.content, n.lore.split(SNAPSHOT_HEADING)[0]].join(
      "\n",
    ),
  );
const loreOf = (p: M.AdventureMaterialisationPlan, key: string) =>
  readable(p.nodes.find((n) => n.nodeKey === key)!);

describe("Adventure graph source fidelity (#6810)", () => {
  it.each([
    ["one-shot", "one-shot.v1.json"],
    ["adventure-json-v1", "adventure.v1.json"],
  ])("keeps every %s text field readable on an entry", async (kind, file) => {
    const data = loadJson(`${DIR}/${file}`);
    const p = await plan(kind, data);
    const text = unescape(
      [
        ...p.nodes.flatMap((n) => [
          n.sourceId,
          readable(n),
          ...n.labels,
          ...(n.adventureSource.sourceAuthors ?? []),
        ]),
        p.sourceFormat,
      ].join("\n"),
    );
    const lost = textFields(data)
      .filter(([path]) => !BOOKKEEPING[kind]!.some((re) => re.test(path)))
      // An unmarked entry is explicit; only uncertain facts are labelled.
      .filter(([path, v]) => !(path.endsWith("Status") && v === "explicit"))
      .filter(([, value]) => !text.includes(unescape(value)))
      .map(([path, value]) => `${path}: ${value}`);
    expect(lost).toEqual([]);
  });

  it("puts each one-shot fact on the entry where the GM needs it", async () => {
    const p = await plan("one-shot", loadJson(`${DIR}/one-shot.v1.json`));
    const harbour = loreOf(p, "scene:scene-harbour");
    for (const s of [
      "30 min, essential",
      "Ilse is arguing with two stranded oil merchants",
      "Ilse lends the party her storm key.",
      "Compare signatures in the tally book.",
    ])
      expect(harbour).toContain(s);

    const store = loreOf(p, "scene:scene-store");
    expect(store).toContain("45 min, optional");
    expect(store).toContain("Tide -2 (Searching every cask by hand)");
    expect(store).toContain("Hold two seals against the light.");
    // A clue found in two scenes shows each scene only its own way in.
    expect(store).not.toContain("Find the copied die in Sable's coat.");
    expect(loreOf(p, "scene:scene-lamp")).toContain(
      "Find the copied die in Sable's coat.",
    );

    const briefing = loreOf(p, "gm-briefing:gm-briefing");
    expect(briefing).toContain(
      "Delivery ledger: essential; supports Sabotage; rules out Neglect",
    );
    for (const s of [
      "4 players, Third level",
      "Sable go once the lamp is lit? (only if decision-light is yes)",
      "Neglect (false; the obvious guess)",
      "Starts at step: 1",
      "Good oil: One unspoiled cask from the store. _(The Emptied Oil Store)_",
    ])
      expect(briefing).toContain(s);
    expect(loreOf(p, "actor:npc-sable")).toContain("Antagonist: Yes");
    expect(loreOf(p, "actor:npc-tam")).not.toContain("Antagonist");
  });

  it("writes scene notes in names, never raw data or IDs", async () => {
    const p = await plan("one-shot", loadJson(`${DIR}/one-shot.v1.json`));
    const harbour = loreOf(p, "scene:scene-harbour");
    expect(harbour).toContain(
      "### Who is where - Ilse Brandt: here, behind the tally desk",
    );
    expect(harbour).toContain("- The Emptied Oil Store: ");
    // The adventure entry carries the original JSON as a backup.
    for (const n of p.nodes.filter((n) => n.nodeKey !== p.rootNodeKey)) {
      expect(n.lore).not.toMatch(/[[{]"|\b(npc|scene)-[a-z]+\b/);
      expect(n.lore).not.toContain("**Requires:**");
    }
  });

  it("names who each Adventure JSON record is about and marks uncertain facts", async () => {
    const p = await plan(
      "adventure-json-v1",
      loadJson(`${DIR}/adventure.v1.json`),
    );
    const briefing = loreOf(p, "gm-briefing:gm-briefing");
    for (const s of [
      "About: Anselm Pike, The Salt Wardens",
      "Heard from: Anselm Pike, Morrow Fen",
      "About: The Warden's Bargain",
      "Two passages disagree on the warden's age.",
      "Location: Morrow Fen",
    ])
      expect(briefing).toContain(s);

    const causeway = loreOf(p, "scene:scene-causeway");
    expect(causeway).toContain("If: The party leaves before the tide turns.");
    expect(causeway).toContain("optional");
    expect(causeway).toContain("Certainty: inferred");
    expect(loreOf(p, "scene:scene-gatehouse")).toContain("Optional scene: Yes");
    expect(loreOf(p, "scene:scene-vault")).toContain("avoids the fight");
    expect(loreOf(p, "actor:actor-eel")).toContain("Certainty: ambiguous");
    expect(loreOf(p, "location:loc-fen")).not.toContain("Certainty");
    expect(loreOf(p, "root:root")).toContain("3-5 players, levels 2-4");
  });

  it("keeps the added GM detail out of every player-facing field", async () => {
    for (const [kind, file, secrets] of [
      [
        "one-shot",
        "one-shot.v1.json",
        ["storm key", "Compare signatures", "Antagonist", "Searching every"],
      ],
      [
        "adventure-json-v1",
        "adventure.v1.json",
        ["Certainty", "winter grain", "tide turns", "low water", "Oath Vault"],
      ],
    ] as const) {
      const p = await plan(kind, loadJson(`${DIR}/${file}`), {
        gmOnlyDefault: false,
      });
      const content = unescape(p.nodes.map((n) => n.content).join("\n"));
      for (const s of secrets) expect(content).not.toContain(s);
    }
  });

  it("notes a link between two reused entries once, not on every save", async () => {
    const data = loadJson(`${DIR}/adventure.v1.json`);
    const confirmedReuse = { "actor-anselm": "pike", "loc-fen": "fen" };
    const world = (labels: string[]): M.ExistingEntitySummary[] => [
      { id: "pike", type: "character", title: "Reeve Pike", labels },
      { id: "fen", type: "location", title: "The Fen", labels },
    ];
    const first = await plan("adventure-json-v1", data, {
      confirmedReuse,
      existingEntities: world([]),
    });
    const line = "Reeve Pike (located_in: located at) -> The Fen";
    expect(loreOf(first, "gm-briefing:gm-briefing")).toContain(line);

    const idOf = (key: string) =>
      ({ "actor:actor-anselm": "pike", "location:loc-fen": "fen" })[key] ?? key;
    const saved: M.ExistingEntitySummary[] = [
      ...world([first.adventureLabel]),
      ...first.nodes.map((n) => ({
        id: n.nodeKey,
        type: n.type,
        title: n.title,
        labels: n.labels,
        adventureSource: { ...n.adventureSource },
        connections: first.edges
          .filter((e) => e.sourceNodeKey === n.nodeKey)
          .map((e) => ({
            target: idOf(e.targetNodeKey),
            type: e.type,
            label: e.label,
          })),
      })),
    ];
    const again = await plan("adventure-json-v1", data, {
      confirmedReuse,
      existingEntities: saved,
    });
    expect([again.nodes.length, again.edges.length]).toEqual([0, 0]);

    // If the briefing was deleted, the new one still carries the link.
    const rebuilt = await plan("adventure-json-v1", data, {
      confirmedReuse,
      existingEntities: saved.filter((e) => e.id !== "gm-briefing:gm-briefing"),
    });
    expect(rebuilt.nodes.map((n) => n.nodeKey)).toEqual([
      "gm-briefing:gm-briefing",
    ]);
    const lore = loreOf(rebuilt, "gm-briefing:gm-briefing");
    expect(lore).toContain(line);
    expect(lore).not.toContain("starts with");
  });
});
