import { describe, it, expect, vi } from "vitest";
import { ImportEngine } from "./engine";
import type {
  CCImportPackage,
  EntityDraft,
  RelationshipDraft,
} from "./package";
import type {
  Connection,
  EntityPatch,
  ExistingEntityFields,
  VaultWriter,
} from "./ports";
import { findPrivacyChanges } from "./privacy-changes";
import {
  countLeftOutLinks,
  hasLinksToImport,
  setItemDecision,
  setMatchDecision,
  setPrivacyChangeConfirmed,
  setRelationshipRevealConfirmed,
} from "./session";

const SECRET = "The abbot is a doppelganger.";

type Stored = ExistingEntityFields & { connections?: Connection[] };

function entry(extra: Partial<Stored> = {}): Stored {
  return { title: "Abbot", content: "", type: "note", labels: [], ...extra };
}

/** Two entities, "a" and "b", already in the vault. */
class FakeVault implements VaultWriter {
  entities: Record<string, Stored>;
  created: unknown[] = [];
  unreadable = false;

  constructor(a: Partial<Stored> = {}) {
    this.entities = { a: entry(a), b: entry({ title: "Bell" }) };
  }
  async findBySourceRef(ref: string) {
    const id = ref.split(":").at(-1)!;
    return this.entities[id] ? { id } : null;
  }
  async createEntity(input: any) {
    this.created.push(input);
    return { id: `new-${this.created.length}` };
  }
  async updateEntity(id: string, patch: EntityPatch) {
    Object.assign(this.entities[id], patch);
  }
  async getEntityFields(id: string) {
    return this.unreadable ? null : structuredClone(this.entities[id] ?? null);
  }
  private link(id: string, c: Connection) {
    return this.entities[id]?.connections?.find(
      (x) => x.target === c.target && x.type === c.type && x.label === c.label,
    );
  }
  async appendConnection(id: string, connection: Connection) {
    if (this.link(id, connection)) return { created: false };
    (this.entities[id].connections ??= []).push(connection);
    return { created: true };
  }
  async findConnection(id: string, c: Connection) {
    return this.link(id, c) ?? null;
  }
  async setConnectionHidden(id: string, c: Connection, hidden: boolean) {
    this.link(id, c)!.hidden = hidden;
  }
  async saveAsset(): Promise<{ ref: string }> {
    throw new Error("not used");
  }
}

function pkgOf(
  a: Partial<EntityDraft>,
  links: Partial<RelationshipDraft>[] = [],
): CCImportPackage {
  const draft = (id: string, extra: Partial<EntityDraft> = {}) => ({
    sourceId: id,
    title: id,
    content: "",
    labels: [],
    ...extra,
  });
  return {
    version: "1.1",
    sourceSystem: "t",
    sourceLabel: "T",
    entityDrafts: [draft("a", a), draft("b")],
    relationshipDrafts: links.map((link) => ({
      fromRef: "t:a",
      toRef: "t:b",
      type: "knows",
      ...link,
    })),
    assetDrafts: [],
    warnings: [],
  };
}

const engineFor = (writer: VaultWriter) =>
  new ImportEngine(
    { writer },
    {
      updatePolicy: "cif",
      acceptedVersions: ["1.1"],
      sourceRefBuilder: (_system, draft) => `t:${draft.sourceId}`,
    },
  );

async function prepareUpdate(vault: FakeVault, pkg: CCImportPackage) {
  const engine = engineFor(vault);
  const session = await engine.prepare(pkg);
  return { engine, session: setMatchDecision(session, "a", "update") };
}

const withheld = (report: { warnings: { code: string }[] }) =>
  report.warnings.filter((w) => w.code === "privacy-change-withheld");

describe("findPrivacyChanges", () => {
  it.each<
    [string, Partial<EntityDraft>, ExistingEntityFields | undefined, string[]]
  >([
    ["nothing given", {}, entry({ lore: SECRET, visibility: "hidden" }), []],
    ["same notes", { lore: SECRET }, entry({ lore: SECRET }), []],
    ["first notes", { lore: SECRET }, entry(), []],
    [
      "other notes",
      { lore: "x" },
      entry({ lore: SECRET }),
      ["replace-gm-notes"],
    ],
    [
      "a reveal the stored label doesn't give",
      { labels: ["revealed"] },
      entry({ labels: [" revealed "] }),
      ["reveal"],
    ],
    ["empty notes", { lore: " " }, entry({ lore: SECRET }), ["clear-gm-notes"]],
    [
      "reveal",
      { visibility: "visible" },
      entry({ visibility: "hidden" }),
      ["reveal"],
    ],
    ["hide", { visibility: "hidden" }, entry({ visibility: "visible" }), []],
    ["already visible", { visibility: "visible" }, entry(), []],
    ["revealing label", { labels: ["Revealed"] }, entry(), ["reveal"]],
    [
      "label it has",
      { labels: ["revealed"] },
      entry({ labels: ["Revealed"] }),
      [],
    ],
    [
      "unreadable entity",
      { lore: "x", visibility: "visible" },
      undefined,
      ["reveal", "replace-gm-notes"],
    ],
  ])("%s", (_name, draft, existing, expected) => {
    expect(findPrivacyChanges({ labels: [], ...draft }, existing)).toEqual(
      expected as any,
    );
  });
});

describe("guarded updates", () => {
  const hiddenAbbot = { lore: SECRET, visibility: "hidden" as const };

  it("keeps notes and visibility the package doesn't mention", async () => {
    const vault = new FakeVault(hiddenAbbot);
    const { engine, session } = await prepareUpdate(
      vault,
      pkgOf({ content: "New public text" }),
    );
    const report = await engine.commit(session);
    expect(vault.entities.a).toMatchObject({
      ...hiddenAbbot,
      content: "New public text",
    });
    expect(withheld(report)).toEqual([]);
  });

  it("applies the rest but withholds unconfirmed private changes", async () => {
    const vault = new FakeVault(hiddenAbbot);
    const { engine, session } = await prepareUpdate(
      vault,
      pkgOf({
        title: "Renamed",
        lore: "other",
        visibility: "visible",
        labels: ["monk", "revealed"],
      }),
    );
    expect(session.items[0].privacyChanges).toEqual([
      "reveal",
      "replace-gm-notes",
    ]);
    const report = await engine.commit(session);
    expect(vault.entities.a).toMatchObject({
      ...hiddenAbbot,
      title: "Renamed",
      labels: ["monk"],
    });
    expect(withheld(report)).toHaveLength(2);
    expect(JSON.stringify(report)).not.toContain(SECRET);
  });

  it.each([
    ["removes a hidden label once confirmed", true, ["monk"], ["monk"]],
    ["keeps it when not confirmed", false, ["monk"], [" Hidden ", "monk"]],
    ["keeps one from the file", true, ["hidden"], ["monk", "hidden"]],
  ])("showing an entry: %s", async (_name, confirmed, labels, expected) => {
    const vault = new FakeVault({
      visibility: "hidden",
      labels: [" Hidden ", "monk"],
    });
    const { engine, session } = await prepareUpdate(
      vault,
      pkgOf({ visibility: "visible", labels }),
    );
    const ref = session.items[0].sourceRef;
    await engine.commit(
      setPrivacyChangeConfirmed(session, ref, "reveal", confirmed),
    );
    expect(vault.entities.a.labels).toEqual(expected);
    expect(vault.entities.a.visibility).toBe(confirmed ? "visible" : "hidden");
  });

  it("applies exactly the change that was confirmed", async () => {
    const vault = new FakeVault(hiddenAbbot);
    const { engine, session } = await prepareUpdate(
      vault,
      pkgOf({ lore: "", visibility: "visible" }),
    );
    await engine.commit(
      setPrivacyChangeConfirmed(session, "t:a", "clear-gm-notes", true),
    );
    expect(vault.entities.a).toMatchObject({ lore: "", visibility: "hidden" });

    const undone = setPrivacyChangeConfirmed(
      setPrivacyChangeConfirmed(session, "t:a", "reveal", true),
      "t:a",
      "reveal",
      false,
    );
    await engine.commit(undone);
    expect(vault.entities.a.visibility).toBe("hidden");

    await engine.commit(
      setPrivacyChangeConfirmed(session, "t:a", "reveal", true),
    );
    expect(vault.entities.a.visibility).toBe("visible");
  });

  it("protects notes written while the review was open", async () => {
    const vault = new FakeVault();
    const { engine, session } = await prepareUpdate(
      vault,
      pkgOf({ lore: "x" }),
    );
    expect(session.items[0].privacyChanges).toEqual([]);
    vault.entities.a.lore = SECRET;
    const report = await engine.commit(session);
    expect(vault.entities.a.lore).toBe(SECRET);
    expect(withheld(report)).toHaveLength(1);
  });

  it("changes nothing private when the entity can't be read", async () => {
    const vault = new FakeVault({ ...hiddenAbbot, labels: ["hidden"] });
    vault.unreadable = true;
    const { engine, session } = await prepareUpdate(
      vault,
      pkgOf({ lore: "x", visibility: "visible", labels: ["monk"] }),
    );
    await engine.commit(session);
    expect(vault.entities.a).toMatchObject({
      ...hiddenAbbot,
      labels: ["hidden"],
    });
  });

  it("hides without asking", async () => {
    const vault = new FakeVault();
    const { engine, session } = await prepareUpdate(
      vault,
      pkgOf({ visibility: "hidden" }),
    );
    await engine.commit(session);
    expect(vault.entities.a.visibility).toBe("hidden");
  });

  it("changes nothing on skip, and creates hidden from the first write", async () => {
    const vault = new FakeVault(hiddenAbbot);
    const before = structuredClone(vault.entities);
    const engine = engineFor(vault);
    const pkg = pkgOf({ lore: "x", visibility: "hidden" });
    const session = await engine.prepare(pkg);
    await engine.commit(session);
    expect(vault.entities).toEqual(before);

    await engine.commit(setMatchDecision(session, "a", "create"));
    expect(vault.created).toEqual([
      expect.objectContaining({ lore: "x", visibility: "hidden" }),
    ]);
  });
});

describe("link visibility on import", () => {
  const link = (hidden?: boolean): Connection => ({
    target: "b",
    type: "knows",
    label: undefined,
    ...(hidden ? { hidden } : {}),
  });

  it("writes a new hidden link hidden", async () => {
    const vault = new FakeVault();
    const { engine, session } = await prepareUpdate(
      vault,
      pkgOf({}, [{ visibility: "hidden" }]),
    );
    const report = await engine.commit(session);
    expect(vault.entities.a.connections).toEqual([link(true)]);
    expect(report.relationshipsCreated).toBe(1);
  });

  it("hides an existing link instead of adding another", async () => {
    const vault = new FakeVault({ connections: [link()] });
    const { engine, session } = await prepareUpdate(
      vault,
      pkgOf({}, [{ visibility: "hidden" }]),
    );
    const report = await engine.commit(session);
    expect(vault.entities.a.connections).toEqual([link(true)]);
    expect(report.relationshipsUpdated).toBe(1);
  });

  it("reveals a hidden link only when confirmed", async () => {
    const vault = new FakeVault({ connections: [link(true)] });
    const { engine, session } = await prepareUpdate(
      vault,
      pkgOf({}, [{ visibility: "visible" }]),
    );
    expect(session.relationships[0].reveals).toBe(true);

    const report = await engine.commit(session);
    expect(vault.entities.a.connections![0].hidden).toBe(true);
    expect(withheld(report)).toHaveLength(1);

    await engine.commit(setRelationshipRevealConfirmed(session, 0, true));
    expect(vault.entities.a.connections![0].hidden).toBe(false);
  });

  it("keeps a hidden link hidden when the package says nothing", async () => {
    const vault = new FakeVault({ connections: [link(true)] });
    const { engine, session } = await prepareUpdate(vault, pkgOf({}, [{}]));
    expect(session.relationships[0]).toMatchObject({
      stored: "same",
      storedHidden: true,
    });
    const report = await engine.commit(session);
    expect(vault.entities.a.connections).toEqual([link(true)]);
    expect(report.duplicatesSkipped).toHaveLength(1);
  });

  it("doesn't touch the links of a skipped entry", async () => {
    const vault = new FakeVault({ connections: [link(true)] });
    const engine = engineFor(vault);
    const session = await engine.prepare(
      pkgOf({}, [{ visibility: "visible" }]),
    );
    const report = await engine.commit(
      setRelationshipRevealConfirmed(session, 0, true),
    );
    expect(vault.entities.a.connections).toEqual([link(true)]);
    expect(report.duplicatesSkipped).toHaveLength(1);
    expect(report.relationshipsSkipped).toBe(0);
  });

  it.each(["t:a", "a"])(
    "adds no new link to a skipped entry, named as %s",
    async (fromRef) => {
      const vault = new FakeVault();
      const engine = engineFor(vault);
      const session = await engine.prepare(pkgOf({}, [{ fromRef }]));
      expect(hasLinksToImport(session)).toBe(false);
      const report = await engine.commit(session);
      expect(vault.entities.a.connections).toBeUndefined();
      expect(report).toMatchObject({
        relationshipsSkipped: 1,
        relationshipsCreated: 0,
        duplicatesSkipped: [],
        failures: [],
      });
    },
  );

  it("reports the links of an unticked entry as skipped, not unresolved", async () => {
    const vault = new FakeVault();
    const engine = engineFor(vault);
    const session = await engine.prepare(pkgOf({}, [{}]));
    const progress: number[] = [];
    const report = await engine.commit(
      setItemDecision(session, "a", "ignore"),
      (stage, current) => {
        if (stage === "connection") progress.push(current);
      },
    );
    expect(report).toMatchObject({
      relationshipsSkipped: 1,
      unresolvedReferences: [],
    });
    expect(progress).toEqual([1]);
  });

  it("lets the page respond while it checks thousands of links", async () => {
    const vault = new FakeVault({ connections: [link(true)] });
    let responded = false;
    setTimeout(() => (responded = true));
    const { session } = await prepareUpdate(
      vault,
      pkgOf(
        {},
        Array.from({ length: 2001 }, () => ({ visibility: "visible" })),
      ),
    );
    expect(responded).toBe(true);
    expect(session.relationships.filter((r) => r.reveals)).toHaveLength(2001);
  });

  it("stops checking links once the import is cancelled", async () => {
    const vault = new FakeVault({ connections: [link(true)] });
    const looksUp = vi.spyOn(vault, "findConnection");
    const cancel = new AbortController();
    setTimeout(() => cancel.abort());
    const links = Array.from({ length: 6000 }, () => ({
      visibility: "visible" as const,
    }));
    await expect(
      engineFor(vault).prepare(pkgOf({}, links), cancel.signal),
    ).rejects.toThrow("Import aborted");
    expect(looksUp).toHaveBeenCalledTimes(2000);
  });

  it.each(["getEntityFields", "findConnection"] as const)(
    "changes nothing more when cancelled during %s",
    async (lookup) => {
      const vault = new FakeVault({ connections: [link(true)] });
      const { engine, session } = await prepareUpdate(
        vault,
        pkgOf({}, [{ visibility: "visible" }]),
      );
      const cancel = new AbortController();
      const original = vault[lookup].bind(vault) as (...args: any[]) => any;
      vi.spyOn(vault, lookup).mockImplementation(async (...args: any[]) => {
        cancel.abort();
        return original(...args);
      });
      const updates = vi.spyOn(vault, "updateEntity");
      await expect(
        engine.commit(
          setRelationshipRevealConfirmed(session, 0, true),
          undefined,
          cancel.signal,
        ),
      ).rejects.toThrow("Import aborted");
      expect(updates).toHaveBeenCalledTimes(
        lookup === "getEntityFields" ? 0 : 1,
      );
      expect(vault.entities.a.connections).toEqual([link(true)]);
    },
  );

  it("asks before revealing a link named by raw ids", async () => {
    const vault = new FakeVault({ connections: [link(true)] });
    const { session } = await prepareUpdate(
      vault,
      pkgOf({}, [{ fromRef: "a", toRef: "b", visibility: "visible" }]),
    );
    expect(session.relationships[0].reveals).toBe(true);
  });

  it("asks before revealing a link to an entry that isn't in the package", async () => {
    const vault = new FakeVault({
      connections: [{ ...link(true), target: "c" }],
    });
    vault.entities.c = entry({ title: "Crypt" });
    const { engine, session } = await prepareUpdate(
      vault,
      pkgOf({}, [{ toRef: "t:c", visibility: "visible" }]),
    );
    expect(session.relationships[0].reveals).toBe(true);
    await engine.commit(setRelationshipRevealConfirmed(session, 0, true));
    expect(vault.entities.a.connections![0].hidden).toBe(false);
  });

  it.each([
    ["skip", "my-own-place"],
    ["update", "b"],
  ] as const)("on %s, the parent becomes %s", async (decision, parent) => {
    const vault = new FakeVault();
    Object.assign(vault.entities.a, { parent: "my-own-place" });
    const engine = engineFor(vault);
    const session = await engine.prepare(pkgOf({ parentRef: "t:b" }));
    await engine.commit(setMatchDecision(session, "a", decision));
    expect(vault.entities.a).toMatchObject({ parent });
  });

  it("still links an updated entry to a skipped one", async () => {
    const vault = new FakeVault();
    const { engine, session } = await prepareUpdate(vault, pkgOf({}, [{}]));
    const onlyA = setMatchDecision(session, "b", "skip");
    expect(hasLinksToImport(onlyA)).toBe(true);
    const report = await engine.commit(onlyA);
    expect(vault.entities.a.connections).toHaveLength(1);
    expect(report.relationshipsSkipped).toBe(0);
  });

  it.each([
    ["starts from an unknown entry", { fromRef: "t:gone" }],
    ["leads to an unknown entry", { toRef: "t:gone" }],
  ])("offers no import for a link that %s", async (_what, ends) => {
    const vault = new FakeVault();
    const { engine, session } = await prepareUpdate(vault, pkgOf({}, [ends]));
    expect(hasLinksToImport(session)).toBe(false);
    const report = await engine.commit(session);
    expect(report.relationshipsCreated).toBe(0);
    expect(report.unresolvedReferences).toHaveLength(1);
  });

  it("counts a stored link as neither left out nor new", async () => {
    const vault = new FakeVault({ connections: [link(false)] });
    const engine = engineFor(vault);
    const session = await engine.prepare(pkgOf({}, [{}]));
    expect(countLeftOutLinks(session)).toBe(0);
    expect(hasLinksToImport(setMatchDecision(session, "a", "update"))).toBe(
      false,
    );
    expect(hasLinksToImport(setMatchDecision(session, "a", "create"))).toBe(
      true,
    );
    const report = await engine.commit(session);
    expect(report.relationshipsSkipped).toBe(0);
    expect(report.duplicatesSkipped).toHaveLength(1);
  });

  it.each([
    ["stays away unless confirmed", "update", false, 0],
    ["is added once confirmed", "update", true, 1],
    ["stays off a new copy unless confirmed", "create", false, 0],
    ["is added to a new copy once confirmed", "create", true, 1],
  ] as const)(
    "a hidden link removed during the review %s",
    async (_what, decision, confirmed, added) => {
      const vault = new FakeVault({ connections: [link(true)] });
      const { engine, session } = await prepareUpdate(
        vault,
        pkgOf({}, [{ visibility: "visible" }]),
      );
      vault.entities.a.connections = [];
      vault.entities["new-1"] = entry();
      const report = await engine.commit(
        setRelationshipRevealConfirmed(
          setMatchDecision(session, "a", decision),
          0,
          confirmed,
        ),
      );
      expect(report.failures).toEqual([]);
      expect(report.relationshipsCreated).toBe(added);
      expect(report.duplicatesSkipped).toEqual([]);
      expect(withheld(report)).toHaveLength(1 - added);
      expect(vault.entities.a.connections).toHaveLength(
        decision === "update" ? added : 0,
      );
    },
  );

  it("offers to hide a stored link", async () => {
    const vault = new FakeVault({ connections: [link(false)] });
    const { engine, session } = await prepareUpdate(
      vault,
      pkgOf({}, [{ visibility: "hidden" }]),
    );
    expect(hasLinksToImport(session)).toBe(true);
    const report = await engine.commit(session);
    expect(report.relationshipsUpdated).toBe(1);
  });

  it("offers no import for a link to an unticked entry", async () => {
    const vault = new FakeVault();
    const { engine, session } = await prepareUpdate(vault, pkgOf({}, [{}]));
    const withoutB = setItemDecision(session, "b", "ignore");
    expect(hasLinksToImport(withoutB)).toBe(false);
    const report = await engine.commit(withoutB);
    expect(report.relationshipsCreated).toBe(0);
  });

  it("links an entry that isn't in the package", async () => {
    const vault = new FakeVault();
    vault.entities.c = entry({ title: "Crypt" });
    const engine = engineFor(vault);
    const session = await engine.prepare(pkgOf({}, [{ fromRef: "t:c" }]));
    expect(hasLinksToImport(session)).toBe(true);
    await engine.commit(session);
    expect(vault.entities.c.connections).toHaveLength(1);
  });
});
