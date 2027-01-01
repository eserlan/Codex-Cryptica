/** @vitest-environment jsdom */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { GuestExporter } from "@codex/vault-engine";
import type { Entity } from "schema";
import { describe, expect, it } from "vitest";
import { renderGmSheet, renderOneShotMarkdown } from "generator-engine";
import type { OneShotAdventure } from "generator-engine/one-shot-types";
import { materialiseOneShotToVault } from "#lib/services/generators/one-shot-materialise-save.js";
import {
  createPendingAdventureEnvelope,
  parsePendingAdventureEnvelope,
  type PendingAdventureKind,
} from "#lib/services/seo/pending-adventure-handoff.js";
import {
  materialisePendingAdventure,
  type PendingAdventureMaterialiseChoices,
} from "#lib/services/seo/pending-adventure-materialise.js";
import { createEntity } from "#lib/stores/vault/entities.js";
import {
  buildGraphElements,
  collectVisibleEntities,
} from "#lib/stores/graph-focus.js";
import { setConnectionGmOnly } from "#lib/stores/vault/connection-gm-only.js";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import {
  assertAllEntitiesRoundTripAndExportSafe,
  createRealVault,
  normalizeGraphSnapshot,
} from "./adventure-graph-contract.fixtures.js";

const readFixture = (name: string) =>
  JSON.parse(
    readFileSync(
      resolve(
        process.cwd(),
        `../../fixtures/adventures/graph-parity/${name}.v1.json`,
      ),
      "utf8",
    ),
  );
const oneShot = (): OneShotAdventure => readFixture("one-shot");

type Vault = ReturnType<typeof createRealVault>;
type Gateway = Vault["gateway"];
type Choices = Pick<
  PendingAdventureMaterialiseChoices,
  "gmOnly" | "parentId" | "confirmedReuse"
>;
const PACKAGE_ID = "graph-parity-1";

/** Through the same JSON text the public page leaves in browser storage. */
function importPublic(
  data: unknown,
  vault: Gateway,
  choices: Choices = {},
  adventureKind: PendingAdventureKind = "one-shot",
) {
  const staged = JSON.stringify(
    createPendingAdventureEnvelope({
      packageId: PACKAGE_ID,
      sourceGeneratorType: "one-shot-adventure-generator",
      adventureKind,
      data: data as Record<string, unknown>,
    }),
  );
  const parsed = parsePendingAdventureEnvelope(staged);
  if (parsed.status !== "ok") throw new Error(parsed.status);
  return materialisePendingAdventure(parsed.envelope, { vault, choices });
}

const saveInVault = (data: unknown, vault: Gateway, choices: Choices = {}) =>
  materialiseOneShotToVault(data as OneShotAdventure, {
    vault,
    choices: { packageId: PACKAGE_ID, ...choices },
  });

const FLOWS = [
  ["public import", importPublic],
  ["in-vault save", saveInVault],
] as const;

/** An existing world: a parent, an NPC and a place the adventure reuses. */
function existingWorld(): Record<string, LocalEntity> {
  const list = [
    createEntity(
      "Cinder Coast",
      "location",
      { id: "coast", labels: ["region"], content: "A hard northern shore." },
      {},
    ),
    createEntity(
      "Ilse Brandt",
      "character",
      {
        id: "ilse",
        labels: ["ally"],
        parent: "coast",
        content: "Harbourmaster for nine years.",
        lore: "Owes the party a favour.",
        connections: [{ target: "coast", type: "located_in" }],
      },
      {},
    ),
    createEntity(
      "Cinder Point Harbour",
      "location",
      { id: "harbour", labels: ["port"], parent: "coast", content: "A quay." },
      {},
    ),
  ];
  return Object.fromEntries(list.map((e) => [e.id, e]));
}
const REUSE: Choices = {
  parentId: "coast",
  confirmedReuse: {
    "npc-ilse": "ilse",
    "loc:cinder-point-harbour": "harbour",
  },
};

const entriesOf = (vault: Vault) => Object.values(vault.getEntities());
const bySource = (vault: Vault, sourceId: string) =>
  entriesOf(vault).find((e) => e.adventureSource?.sourceId === sourceId)!;
const edgesFrom = (vault: Vault, sourceId: string) =>
  normalizeGraphSnapshot(vault.getEntities())
    .find((n) => n.sourceId === sourceId)!
    .edges.map((e) => `${e.type} ${e.targetRef}: ${e.label}`);

function drawnLinks(vault: Vault, forPlayers: boolean) {
  const visible = collectVisibleEntities(
    entriesOf(vault) as Entity[],
    () => true,
  );
  return buildGraphElements(visible, null, forPlayers).elements.filter(
    (e) => e.group === "edges",
  );
}

function textFields(value: unknown, path = ""): Array<[string, string]> {
  if (typeof value === "string") return [[path, value]];
  if (Array.isArray(value))
    return value.flatMap((v) => textFields(v, `${path}[]`));
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([k, v]) =>
    textFields(v, path ? `${path}.${k}` : k),
  );
}

/** The only one-shot text a guest may ever see, once the GM shares it. */
const PLAYER_SAFE =
  /^(title|genre|system|emphasis|structure|tone|briefing\.(premise|hook)|opening\.readAloud|scenes\[\]\.(id|title|location)|npcs\[\]\.(id|name|role|cues))$/;

describe("Adventure graph parity across both save flows (#6810)", () => {
  it("writes the same entries, text, links and labels from either flow", async () => {
    const viaPublic = createRealVault(existingWorld());
    const viaVault = createRealVault(existingWorld());
    const a = await importPublic(oneShot(), viaPublic.gateway, REUSE);
    const b = await saveInVault(oneShot(), viaVault.gateway, REUSE);

    expect({ ...a, ...ids(a, viaPublic) }).toEqual({
      ...b,
      ...ids(b, viaVault),
    });
    expect(normalizeGraphSnapshot(viaPublic.getEntities())).toEqual(
      normalizeGraphSnapshot(viaVault.getEntities()),
    );
  });

  it.each(FLOWS)("builds the expected graph: %s", async (_name, save) => {
    const vault = createRealVault(existingWorld());
    const before = existingWorld();
    const out = await save(oneShot(), vault.gateway, REUSE);

    const created = entriesOf(vault).filter((e) => e.adventureSource);
    const counts: Record<string, number> = {};
    for (const e of created) {
      const key = e.kind ?? e.type;
      counts[key] = (counts[key] ?? 0) + 1;
    }
    expect(counts).toEqual({
      adventure: 1,
      "gm-briefing": 1,
      ending: 1,
      scene: 3,
      character: 2,
      location: 1,
    });
    expect([out.createdCount, out.reusedCount]).toEqual([9, 2]);

    // Hierarchy: the root under the chosen parent, everything else under it.
    const root = bySource(vault, "root");
    expect(root.parent).toBe("coast");
    for (const e of created) if (e !== root) expect(e.parent).toBe(root.id);

    // Scene order, branches and both endings.
    const scenes = created
      .filter((e) => e.kind === "scene")
      .sort((x, y) => x.adventureSource!.order! - y.adventureSource!.order!);
    expect(scenes.map((e) => e.title)).toEqual([
      "The Harbour Office",
      "The Emptied Oil Store",
      "The Dark Lamp Room",
    ]);
    expect(edgesFrom(vault, "scene-harbour")).toEqual([
      "located_in ext:harbour: set in",
      "related_to ext:ilse: features",
      "related_to scene-lamp: leads to: The causeway is icing over. / A quicker climb to the lamp.",
      "related_to scene-store: leads to: It costs an hour of tide. / Proof of who took the oil.",
    ]);
    expect(edgesFrom(vault, "scene-lamp")).toContain(
      "related_to endings: resolves to",
    );
    const endings = bySource(vault, "endings").lore!;
    for (const e of oneShot().endings) expect(endings).toContain(e.title);

    // One shared label on every entry, and nothing else changed on reused ones.
    for (const e of [...created, ...["ilse", "harbour"].map(get(vault))])
      expect(e.labels).toContain(out.adventureLabel);
    for (const id of ["ilse", "harbour"]) {
      const {
        labels,
        updatedAt: _u,
        modified: _m,
        ...now
      } = get(vault)(id) as LocalEntity & {
        updatedAt?: unknown;
        modified?: unknown;
      };
      const { labels: oldLabels, ...old } = before[id]!;
      expect(labels).toEqual([...oldLabels, out.adventureLabel]);
      expect(now).toMatchObject({
        title: old.title,
        parent: old.parent,
        content: old.content,
        connections: old.connections,
      });
      expect(now.lore).toBe(old.lore);
    }
  });

  it.each([
    ["public import", importPublic, saveInVault],
    ["in-vault save", saveInVault, importPublic],
  ] as const)(
    "adds nothing when a %s is retried, even through the other flow",
    async (_name, first, second) => {
      const vault = createRealVault(existingWorld());
      const one = await first(oneShot(), vault.gateway, REUSE);
      const saved = structuredClone(labelsAndText(vault));
      for (const retry of [first, second]) {
        const again = await retry(oneShot(), vault.gateway, REUSE);
        expect(again.rootEntityId).toBe(one.rootEntityId);
        expect([again.createdCount, again.edgesCreated]).toEqual([0, 0]);
        expect(labelsAndText(vault)).toEqual(saved);
      }
    },
  );

  it.each(FLOWS)(
    "leaves the vault as it was when a write fails part-way: %s",
    async (_name, save) => {
      // Creation dies on the fifth entry.
      const onCreate = createRealVault(existingWorld(), {
        onCreate: (n) => {
          if (n === 5) throw new Error("disk full");
        },
      });
      const before = labelsAndText(onCreate);
      await expect(save(oneShot(), onCreate.gateway, REUSE)).rejects.toThrow(
        /disk full/,
      );
      expect(labelsAndText(onCreate)).toEqual(before);

      // Linking dies after some links have been written.
      const onLink = createRealVault(existingWorld());
      let calls = 0;
      const failing: Gateway = {
        ...onLink.gateway,
        get activeVaultId() {
          return onLink.gateway.activeVaultId;
        },
        get entities() {
          return onLink.getEntities();
        },
        addConnectionsForSource: async (...args) =>
          ++calls > 2
            ? false
            : onLink.gateway.addConnectionsForSource!(...args),
      };
      await expect(save(oneShot(), failing, REUSE)).rejects.toThrow(
        /Failed to add/,
      );
      expect(calls).toBe(3);
      expect(labelsAndText(onLink)).toEqual(before);

      // The same vault then accepts a clean retry.
      const retry = await save(oneShot(), onLink.gateway, REUSE);
      expect(retry.createdCount).toBe(9);
    },
  );

  it.each(
    FLOWS.flatMap(([name, save]) =>
      [true, false].map((gmOnly) => ({ name, save, gmOnly })),
    ),
  )(
    "keeps every GM field out of a guest copy: $name, gmOnly $gmOnly",
    async ({ save, gmOnly }) => {
      const vault = createRealVault();
      const out = await save(oneShot(), vault.gateway, { gmOnly });
      const gmText = textFields(oneShot())
        .filter(([path, text]) => !PLAYER_SAFE.test(path) && text.length > 12)
        .map(([, text]) => text);
      expect(gmText.length).toBeGreaterThan(80);
      const guest = assertAllEntitiesRoundTripAndExportSafe(
        vault.getEntities(),
        out.rootEntityId,
        gmText,
      );
      // Guard against passing only because nothing was exported.
      expect(guest.entities.length).toBe(gmOnly ? 1 : 9);
    },
  );

  it.each(
    FLOWS.flatMap(([name, save]) =>
      [true, false].map((gmOnly) => ({ name, save, gmOnly })),
    ),
  )(
    "draws every link for the GM and no private one for players: $name, gmOnly $gmOnly",
    async ({ save, gmOnly }) => {
      const vault = createRealVault(existingWorld());
      await save(oneShot(), vault.gateway, { ...REUSE, gmOnly });
      const links = entriesOf(vault).flatMap((e) => e.connections ?? []);
      const isPrivate = links.filter((c) => c.gmOnly).length;
      expect(isPrivate).toBeGreaterThan(0);
      expect(drawnLinks(vault, false)).toHaveLength(links.length);
      expect(drawnLinks(vault, true)).toHaveLength(links.length - isPrivate);
    },
  );

  it("keeps route text from players after both scenes are revealed, until the GM shares the link", async () => {
    const vault = createRealVault();
    await saveInVault(oneShot(), vault.gateway, { gmOnly: true });
    const from = bySource(vault, "scene-harbour");
    const to = bySource(vault, "scene-store");
    for (const e of [from, to])
      await vault.gateway.updateEntity!(e.id, {
        visibility: "visible",
        labels: e.labels!.filter((l) => l !== "hidden"),
      });
    const guestLinks = () =>
      GuestExporter.export({
        entities: entriesOf(vault) as Entity[],
        defaultVisibility: "visible",
        publishId: "p",
        vaultTitle: "v",
        publisherVersion: "1",
      }).relationships.map((r) => r.label);
    expect(guestLinks()).toEqual([]);

    const link = get(vault)(from.id).connections!.find(
      (c) => c.target === to.id,
    )!;
    const store = {
      get entities() {
        return vault.getEntities();
      },
      updateEntity: async (id: string, updates: Partial<Entity>) =>
        (await vault.gateway.updateEntity!(id, updates as never)) !== false,
    };
    expect(
      await setConnectionGmOnly(store, from.id, { ...link, label: "x" }, false),
    ).toBe(false);
    expect(guestLinks()).toEqual([]);
    expect(await setConnectionGmOnly(store, from.id, link, false)).toBe(true);
    expect(guestLinks()).toEqual([link.label]);
    expect(await setConnectionGmOnly(store, from.id, link, true)).toBe(true);
    expect(guestLinks()).toEqual([]);
  });

  it("imports full Adventure JSON with its nesting, factions, items and secrets intact", async () => {
    const data = readFixture("adventure");
    const vault = createRealVault();
    const out = await importPublic(
      data,
      vault.gateway,
      { gmOnly: false },
      "adventure-json-v1",
    );
    const entries = entriesOf(vault);
    expect(out.createdCount).toBe(13);
    expect(entries.every((e) => e.labels.includes(out.adventureLabel))).toBe(
      true,
    );
    expect(bySource(vault, "loc-vault").parent).toBe(
      bySource(vault, "loc-gatehouse").id,
    );
    expect(bySource(vault, "loc-gatehouse").parent).toBe(
      bySource(vault, "loc-fen").id,
    );
    expect(edgesFrom(vault, "actor-eel")).toEqual([
      "part_of faction-wardens: member of",
      "located_in loc-vault: located at",
    ]);

    assertAllEntitiesRoundTripAndExportSafe(
      vault.getEntities(),
      out.rootEntityId,
      [
        "The Oath Vault",
        "The Grey Eel",
        "The Scored Tablets",
        "Hide that he sold",
        "Recover the stolen grain",
        "winter grain",
        "opened the sluice by hand",
        "Lost Wader",
        "before the tide turns",
        "The Road Lost",
        "never named in the source",
      ],
    );
  });

  it("still saves older one-shots that lack the newer sections", async () => {
    const old = structuredClone(oneShot()) as unknown as Record<
      string,
      unknown
    >;
    for (const key of [
      "turn",
      "threads",
      "decisions",
      "resources",
      "theories",
      "solution",
      "clock",
      "antagonistId",
      "epilogueHook",
      "tone",
      "partyLevel",
    ])
      delete old[key];
    const viaPublic = createRealVault();
    const viaVault = createRealVault();
    const out = await importPublic(old, viaPublic.gateway);
    await saveInVault(old, viaVault.gateway);
    expect(out.createdCount).toBe(11);
    expect(normalizeGraphSnapshot(viaPublic.getEntities())).toEqual(
      normalizeGraphSnapshot(viaVault.getEntities()),
    );
    const text = entriesOf(viaPublic)
      .map((e) => `${e.content}\n${e.lore ?? ""}`)
      .join("\n");
    expect(text).not.toMatch(/undefined|\[object Object\]/);
  });

  it("does not change the adventure the public page is showing", async () => {
    const shown = oneShot();
    const page = () => [renderOneShotMarkdown(shown), renderGmSheet(shown)];
    const before = page();
    expect(before.join("\n")).toContain("Compare signatures in the tally book");
    for (const [, save] of FLOWS) await save(shown, createRealVault().gateway);
    expect(shown).toEqual(oneShot());
    expect(page()).toEqual(before);
  });
});

function get(vault: Vault) {
  return (id: string) => vault.getEntities()[id]!;
}

/** Vault-generated IDs differ between vaults, so compare them as source IDs. */
function ids(
  out: Awaited<ReturnType<typeof saveInVault>>,
  vault: Vault,
): Record<string, unknown> {
  const name = (id: string) => get(vault)(id).adventureSource?.sourceId ?? id;
  return {
    rootEntityId: name(out.rootEntityId),
    createdEntityIds: out.createdEntityIds.map(name),
    reusedEntityIds: out.reusedEntityIds.map(name),
  };
}

const labelsAndText = (vault: Vault) =>
  entriesOf(vault).map(
    ({ id, title, parent, labels, content, lore, connections }) => ({
      id,
      title,
      parent,
      labels,
      content,
      lore,
      connections,
    }),
  );
