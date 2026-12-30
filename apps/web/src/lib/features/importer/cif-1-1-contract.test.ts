import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Ajv2020 from "ajv/dist/2020";
import { GuestExporter } from "@codex/vault-engine";
import {
  CIF_MAPPING_RULES,
  CifManifestV1_1Schema,
  SUPPORTED_CIF_VERSIONS,
  ImportEngine,
  cifSourceRefBuilder,
  normalizeCifPackage,
  parseCifFile,
  setMatchDecision,
  setPrivacyChangeConfirmed,
  setRelationshipRevealConfirmed,
} from "@codex/importer";
import { isEntityVisible, isPlayerSafeEntity, type Entity } from "schema";
import { describe, expect, it } from "vitest";
import { buildSharedGraphPayload } from "#lib/cloud-bridge/p2p/p2p-helpers.js";
import * as vaultEntities from "#lib/stores/vault/entities.js";
import { createWebVaultWriter } from "./web-vault-writer";

const ROOT = resolve(import.meta.dirname, "../../../../../../schemas/cif/1.1");
const read = (path: string) =>
  JSON.parse(readFileSync(resolve(ROOT, path), "utf-8"));
const example = () => read("examples/valid-gm-only.cif.json");

/** A vault in memory, on top of the real entity functions. */
class MemoryVault {
  entities: Record<string, any> = {};

  async createEntity(type: string, title: string, initial = {}) {
    const entity = vaultEntities.createEntity(
      title,
      type as never,
      initial,
      this.entities,
    );
    this.entities = { ...this.entities, [entity.id]: entity };
    return entity.id;
  }
  async updateEntity(id: string, updates: object) {
    this.entities = {
      ...this.entities,
      [id]: { ...this.entities[id], ...updates },
    };
    return true;
  }
  async bulkUpdate(updates: Record<string, object>) {
    for (const [id, update] of Object.entries(updates)) {
      await this.updateEntity(id, update);
    }
    return { succeededIds: Object.keys(updates), failedIds: [] };
  }
  async addConnection(
    ...[source, target, type, label, strength, options]: [
      string,
      string,
      string,
      string?,
      number?,
      { hidden?: boolean }?,
    ]
  ) {
    const result = vaultEntities.addConnection(
      this.entities,
      source,
      target,
      type,
      label,
      strength,
      options,
    );
    this.entities = result.entities;
    return result.updatedSource !== null;
  }
  async setConnectionHidden(
    source: string,
    target: string,
    type: string,
    hidden: boolean,
    label?: string,
  ) {
    const result = vaultEntities.setConnectionHidden(
      this.entities,
      source,
      target,
      type,
      hidden,
      label,
    );
    this.entities = result.entities;
    return result.updatedConnection !== null;
  }
  get list() {
    return Object.values(this.entities) as Entity[];
  }
  byTitle(part: string) {
    return this.list.find(({ title }) => title.includes(part))!;
  }
}

async function importInto(
  vault: MemoryVault,
  manifest: unknown,
  decision: "skip" | "update" | "create" = "skip",
  confirmReveals = false,
) {
  const text = JSON.stringify(manifest);
  const result = await parseCifFile({
    fileName: "w.cif.json",
    size: text.length,
    text: async () => text,
  });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  const engine = new ImportEngine(
    { writer: createWebVaultWriter(vault as never, { titleFallback: false }) },
    {
      mappingRules: CIF_MAPPING_RULES,
      sourceRefBuilder: cifSourceRefBuilder,
      updatePolicy: "cif",
      acceptedVersions: [...SUPPORTED_CIF_VERSIONS],
    },
  );
  let session = await engine.prepare(normalizeCifPackage(result.manifest).pkg);
  for (const { draft } of session.items) {
    session = setMatchDecision(session, draft.sourceId!, decision);
  }
  session.relationships.forEach(({ reveals }, index) => {
    if (reveals && confirmReveals)
      session = setRelationshipRevealConfirmed(session, index, true);
  });
  for (const { sourceRef, privacyChanges } of session.items) {
    if (privacyChanges?.includes("reveal") && confirmReveals)
      session = setPrivacyChangeConfirmed(session, sourceRef, "reveal", true);
  }
  const report = await engine.commit(session);
  expect(report.failures).toEqual([]);
  return report;
}

const guestBundle = (vault: MemoryVault) =>
  JSON.stringify(
    GuestExporter.export({
      entities: vault.list,
      defaultVisibility: "visible",
      publishId: "p",
      vaultTitle: "T",
      publisherVersion: "1",
    }),
  );

describe("CIF 1.1 from file to vault to players (#6679)", () => {
  it("stores the example in the native fields", async () => {
    const vault = new MemoryVault();
    await importInto(vault, example());

    const ferry = vault.byTitle("Ferry");
    const odile = vault.byTitle("Odile");
    const site = vault.byTitle("SECRET-SITE");
    const ambush = vault.byTitle("SECRET-ENCOUNTER");
    expect(odile.lore).toContain("SECRET-LORE");
    expect(odile.parent).toBe(ferry.id);
    expect(site).toMatchObject({ visibility: "hidden", parent: ferry.id });
    expect(ambush).toMatchObject({ visibility: "hidden", parent: site.id });
    expect(odile.connections).toEqual([
      expect.objectContaining({ type: "blackmails", hidden: true }),
    ]);
    expect(vault.byTitle("Tobin").connections[0].hidden).toBeUndefined();
  });

  it("gives players the public text and none of the secrets", async () => {
    const vault = new MemoryVault();
    await importInto(vault, example());

    expect(JSON.stringify(vault.list)).toContain("SECRET-LINK");
    const bundle = guestBundle(vault);
    expect(bundle).toContain("Odile runs the ferry");
    expect(bundle).toContain("Hired hand");
    expect(bundle).not.toContain("SECRET");

    const live = buildSharedGraphPayload(vault.entities, "visible", "t");
    expect(JSON.stringify(live)).toContain("Odile runs the ferry");
    expect(JSON.stringify(live)).not.toContain("SECRET");

    const inPlayerView = vault.list.filter((entity) =>
      isEntityVisible(entity, {
        sharedMode: true,
        defaultVisibility: "visible",
      }),
    );
    expect(inPlayerView.map(({ title }) => title).sort()).toEqual([
      "Odile Marsh",
      "The Lantern Ferry",
      "Tobin Reed",
    ]);
  });

  it("hides an entry whose hidden label has spaces around it", async () => {
    const vault = new MemoryVault();
    const manifest = example();
    manifest.entities.push({
      key: "vault-door",
      kind: "location",
      title: "SECRET-DOOR",
      content: { format: "markdown", body: "A door." },
      labels: [" Hidden ", " old ", "old"],
    });
    await importInto(vault, manifest);

    expect(
      isEntityVisible(vault.byTitle("SECRET-DOOR"), {
        sharedMode: true,
        defaultVisibility: "visible",
      }),
    ).toBe(false);
    expect(guestBundle(vault)).not.toContain("SECRET");
    expect(
      JSON.stringify(buildSharedGraphPayload(vault.entities, "visible", "t")),
    ).not.toContain("SECRET");
    expect(vault.byTitle("SECRET-DOOR").labels).toEqual(["Hidden", "old"]);
  });

  it("neither duplicates nor reveals on a repeat import that says visible", async () => {
    const vault = new MemoryVault();
    await importInto(vault, example());
    const revealing = example();
    for (const record of [...revealing.entities, ...revealing.relationships]) {
      record.visibility = "visible";
    }
    const before = vault.list.length;
    const report = await importInto(vault, revealing, "update");

    expect(vault.list).toHaveLength(before);
    expect(guestBundle(vault)).not.toContain("SECRET");
    expect(
      report.warnings.filter((w) => w.code === "privacy-change-withheld"),
    ).toHaveLength(3);
  });

  it.each([false, true])(
    "shows an entry that also has a hidden label only once confirmed (%s)",
    async (confirmed) => {
      const vault = new MemoryVault();
      await importInto(vault, example());
      const { id } = vault.list.find((e) => e.visibility === "hidden")!;
      await vault.updateEntity(id, { labels: ["hidden", "old"] });
      const revealing = example();
      for (const entity of revealing.entities) entity.visibility = "visible";
      await importInto(vault, revealing, "update", confirmed);

      expect(isPlayerSafeEntity(vault.entities[id])).toBe(confirmed);
      expect(vault.entities[id].labels).toContain("old");
    },
  );

  it.each([false, true])(
    "asks before a second copy shows a hidden link (confirmed: %s)",
    async (confirmed) => {
      const vault = new MemoryVault();
      await importInto(vault, example());
      const revealing = example();
      for (const link of revealing.relationships) link.visibility = "visible";
      await importInto(vault, revealing, "create", confirmed);
      expect(guestBundle(vault).includes("SECRET-LINK")).toBe(confirmed);
    },
  );

  it("keeps GM Notes when a CIF 1.0 file updates the same entries", async () => {
    const vault = new MemoryVault();
    await importInto(vault, example());
    const older = example();
    older.version = "1.0";
    older.relationships = [];
    for (const entity of older.entities) {
      delete entity.visibility;
      delete entity.gmOnlyLore;
    }
    await importInto(vault, older, "update");

    expect(vault.byTitle("Odile").lore).toContain("SECRET-LORE");
    expect(vault.byTitle("SECRET-SITE").visibility).toBe("hidden");
  });
});

describe("CIF 1.1 family links (#6679)", () => {
  /** The vault stores a visible "Mother of" link as a family link both ways. */
  async function withFamilyLink() {
    const vault = new MemoryVault();
    const manifest = example();
    manifest.relationships = [];
    await importInto(vault, manifest);
    const odile = vault.byTitle("Odile").id;
    const tobin = vault.byTitle("Tobin").id;
    await vault.addConnection(tobin, odile, "parent_of", "Mother");
    await vault.addConnection(odile, tobin, "child_of");
    const reimport = (visibility: string) => {
      manifest.relationships = [
        {
          from: "tobin-reed",
          to: "odile-marsh",
          kind: "related_to",
          label: "Mother of",
          visibility,
        },
      ];
      return importInto(vault, manifest, "update");
    };
    const hidden = () =>
      [tobin, odile].map((id) =>
        vault.entities[id].connections.map((c: any) => Boolean(c.hidden)),
      );
    return { reimport, hidden };
  }

  it("hides both sides and adds no second link", async () => {
    const { reimport, hidden } = await withFamilyLink();
    const report = await reimport("hidden");
    expect(hidden()).toEqual([[true], [true]]);
    expect(report.relationshipsUpdated).toBe(1);
  });

  it("stays hidden when a later file says visible, and says so", async () => {
    const { reimport, hidden } = await withFamilyLink();
    await reimport("hidden");
    const report = await reimport("visible");
    expect(hidden()).toEqual([[true], [true]]);
    expect(report.warnings.map(({ code }) => code)).toContain(
      "privacy-change-withheld",
    );
  });
});

describe("CIF 1.1 family links stored on one side only (#6679)", () => {
  /** Only Odile's entry holds the link, hidden. The file names it from Tobin's. */
  async function reimportVisible(rel: object, confirmReveals: boolean) {
    const vault = new MemoryVault();
    const manifest = example();
    manifest.relationships = [];
    await importInto(vault, manifest);
    for (const { id } of vault.list) {
      await vault.updateEntity(id, { visibility: "visible" });
    }
    const odile = vault.byTitle("Odile").id;
    const tobin = vault.byTitle("Tobin").id;
    await vault.addConnection(odile, tobin, "child_of", "Secret heir", 1, {
      hidden: true,
    });
    manifest.relationships = [
      { from: "tobin-reed", to: "odile-marsh", visibility: "visible", ...rel },
    ];
    const report = await importInto(vault, manifest, "update", confirmReveals);
    const links = [tobin, odile].map((id) =>
      (vault.entities[id].connections ?? []).map((c: any) => Boolean(c.hidden)),
    );
    return { report, links, players: guestBundle(vault) };
  }
  const phrase = { kind: "related_to", label: "Mother of" };

  it.each([
    ["a family phrase", phrase],
    ["a family type", { kind: "parent_of" }],
  ])("keeps %s from players until confirmed", async (_what, rel) => {
    const { report, links, players } = await reimportVisible(rel, false);
    expect(links).toEqual([[], [true]]);
    expect(players).not.toMatch(/Secret heir|Mother of|parent_of|child_of/);
    expect(report.warnings.map(({ code }) => code)).toContain(
      "privacy-change-withheld",
    );
  });

  it("shows it once confirmed", async () => {
    const { links, players } = await reimportVisible(phrase, true);
    expect(links).toEqual([[], [false]]);
    expect(players).toContain("Secret heir");
  });
});

describe("CIF 1.1 family links beside other links (#6679)", () => {
  async function withoutLinks() {
    const vault = new MemoryVault();
    const manifest = example();
    manifest.relationships = [];
    await importInto(vault, manifest);
    const importLinks = (...links: object[]) => {
      manifest.relationships = links.map((link) => ({
        from: "tobin-reed",
        to: "odile-marsh",
        ...link,
      }));
      return importInto(vault, manifest, "update");
    };
    const tobin = vault.byTitle("Tobin").id;
    const odile = vault.byTitle("Odile").id;
    return { vault, importLinks, tobin, odile };
  }

  it("keeps an ordinary link and a family link on the same entry", async () => {
    const { vault, importLinks, tobin } = await withoutLinks();
    await importLinks(
      { kind: "knows", visibility: "visible" },
      { kind: "parent_of", visibility: "visible" },
    );
    expect(
      vault.entities[tobin].connections.map(({ type }: any) => type),
    ).toEqual(["knows", "parent_of"]);
  });

  it.each([
    ["the family type", { kind: "parent_of" }],
    ["another label", { kind: "parent_of", label: "Mum" }],
    ["a phrase", { kind: "related_to", label: "Mother of" }],
  ])("adds no second family link when named by %s", async (_what, link) => {
    const { vault, importLinks, tobin, odile } = await withoutLinks();
    await vault.addConnection(tobin, odile, "parent_of", "Mother");
    const report = await importLinks({ ...link, visibility: "visible" });
    expect(vault.entities[tobin].connections).toEqual([
      expect.objectContaining({ type: "parent_of", label: "Mother" }),
    ]);
    expect(report.relationshipsCreated).toBe(0);
    expect(report.duplicatesSkipped).toHaveLength(1);
  });

  it("hides the other side when it has its own label", async () => {
    const { vault, importLinks, tobin, odile } = await withoutLinks();
    await vault.addConnection(tobin, odile, "parent_of", "Mother");
    await vault.addConnection(odile, tobin, "child_of", "Daughter");
    await importLinks({ kind: "parent_of", visibility: "hidden" });
    expect(vault.entities[tobin].connections[0].hidden).toBe(true);
    expect(vault.entities[odile].connections[0].hidden).toBe(true);
    expect(guestBundle(vault)).not.toContain("Daughter");
  });
});

describe("CIF 1.1 family links saved in more than one way (#6679)", () => {
  const PHRASE = { type: "related_to", label: "Mother of" };
  const TYPE = { type: "parent_of", label: "Mother" };
  const DAUGHTER = { type: "child_of", label: "Daughter" };

  /** Tobin's entry holds `own` and Odile's holds `other`; then a file is imported. */
  async function importOver(
    [own, ownHidden]: [typeof TYPE, boolean],
    [other, otherHidden]: [typeof TYPE, boolean] | [null, false],
    link: object,
    confirmReveals = false,
    type = "character",
  ) {
    const vault = new MemoryVault();
    const manifest = example();
    manifest.relationships = [];
    await importInto(vault, manifest);
    const tobin = vault.byTitle("Tobin").id;
    const odile = vault.byTitle("Odile").id;
    for (const id of [tobin, odile]) {
      await vault.updateEntity(id, { type, visibility: "visible" });
    }
    const add = (from: string, to: string, l: typeof TYPE, hidden: boolean) =>
      vault.addConnection(from, to, l.type, l.label, 1, { hidden });
    await add(tobin, odile, own, ownHidden);
    if (other) await add(odile, tobin, other, otherHidden);
    manifest.relationships = [
      { from: "tobin-reed", to: "odile-marsh", ...link },
    ];
    const report = await importInto(vault, manifest, "update", confirmReveals);
    const hidden = [tobin, odile].flatMap((id) =>
      (vault.entities[id].connections ?? []).map((c: any) => Boolean(c.hidden)),
    );
    return { report, hidden, players: guestBundle(vault) };
  }

  const file = {
    phrase: { kind: "related_to", label: "Mother of" },
    type: { kind: "parent_of" },
  };

  it.each([
    ["a phrase, over a visible one", file.phrase, PHRASE, false],
    ["a phrase, over a hidden one", file.phrase, PHRASE, true],
    ["a type, over a phrase", file.type, PHRASE, false],
    ["a phrase, over a type", file.phrase, TYPE, false],
  ])("hides both sides when named by %s", async (_what, link, own, was) => {
    const { hidden, players } = await importOver(
      [own, was],
      [DAUGHTER, false],
      { ...link, visibility: "hidden" },
    );
    expect(hidden).toEqual([true, true]);
    expect(players).not.toMatch(/Mother|Daughter/);
  });

  it.each([
    [false, [true]],
    [true, [false]],
  ])(
    "asks before a type shows a hidden phrase (confirmed: %s)",
    async (confirmed, expected) => {
      const { hidden, report } = await importOver(
        [PHRASE, true],
        [null, false],
        { ...file.type, visibility: "visible" },
        confirmed,
      );
      expect(hidden).toEqual(expected);
      expect(
        report.warnings.some(({ code }) => code === "privacy-change-withheld"),
      ).toBe(!confirmed);
    },
  );

  it("asks when only one of the two sides is hidden", async () => {
    const { hidden } = await importOver([TYPE, false], [DAUGHTER, true], {
      ...file.type,
      visibility: "visible",
    });
    expect(hidden).toEqual([false, true]);
  });

  it("keeps such phrases apart between entries that aren't characters", async () => {
    const { hidden } = await importOver(
      [{ type: "related_to", label: "Child of" }, false],
      [null, false],
      { ...file.phrase, visibility: "hidden" },
      false,
      "faction",
    );
    expect(hidden).toEqual([false, true]);
  });
});

describe("CIF 1.1 published schema", () => {
  const validate = new Ajv2020({
    strict: false,
    validateFormats: false,
  }).compile(read("manifest.schema.json"));
  const edited = (change: (manifest: any) => void) => {
    const manifest = example();
    change(manifest);
    return manifest;
  };

  it.each<[string, unknown, boolean]>([
    ["the example", example(), true],
    [
      "the invalid example",
      read("examples/invalid-unknown-visibility.cif.json"),
      false,
    ],
    [
      "empty GM text",
      edited((m) => (m.entities[1].gmOnlyLore.body = "")),
      true,
    ],
    [
      "repeated labels",
      edited((m) => (m.entities[1].labels = ["a", "a"])),
      true,
    ],
    [
      "GM text as a string",
      edited((m) => (m.entities[1].gmOnlyLore = "x")),
      false,
    ],
    [
      "null visibility",
      edited((m) => (m.entities[1].visibility = null)),
      false,
    ],
    [
      "unknown link visibility",
      edited((m) => (m.relationships[0].visibility = "gm")),
      false,
    ],
    [
      "unknown entity field",
      edited((m) => (m.entities[0].secret = "x")),
      false,
    ],
    [
      "unknown link field",
      edited((m) => (m.relationships[0].hidden = true)),
      false,
    ],
    ["unknown world field", edited((m) => (m.world.gmOnlyLore = "x")), false],
    ["unknown top-level field", edited((m) => (m.hidden = true)), false],
    ["unknown source field", edited((m) => (m.source.secret = "x")), false],
    [
      "unknown date field",
      edited((m) => (m.entities[0].dates = { from: {} })),
      false,
    ],
    [
      "producer extensions",
      edited((m) => (m.extensions = { "acme.x": { a: 1 } })),
      true,
    ],
    [
      "an asset with no location",
      edited((m) => (m.assets = [{ key: "a", mediaType: "image/png" }])),
      false,
    ],
    ["version 1.0", edited((m) => (m.version = "1.0")), false],
  ])("agrees with the importer on %s", (_name, manifest, valid) => {
    expect(validate(manifest)).toBe(valid);
    expect(CifManifestV1_1Schema.safeParse(manifest).success).toBe(valid);
  });
});
