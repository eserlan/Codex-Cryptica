import { describe, expect, it, vi } from "vitest";
import type { RequestEnvelope } from "schema";
import { edgeRefsOf, edgeTokensOf, type EdgeLink } from "../src/edges";
import { Receipts } from "../src/edits";
import { connectionsOf, type VaultEntry } from "../src/entries";
import {
  planRelationshipEdit,
  RelationshipEdits,
  type CommitRelationship,
} from "../src/relationship-edits";

const tokens = (links: EdgeLink[], at: number, sourceId = "king") =>
  edgeTokensOf(edgeRefsOf(sourceId, links)[at].edge);

async function change(links: EdgeLink[], at: number, fields: object) {
  return planRelationshipEdit(
    {
      name: "update_relationship",
      requestId: "r",
      sourceId: "king",
      targetId: links[at].target,
      ...(await tokens(links, at)),
      ...fields,
    },
    links,
  );
}

async function remove(links: EdgeLink[], at: number, from = links) {
  return planRelationshipEdit(
    {
      name: "delete_relationship",
      requestId: "r",
      sourceId: "king",
      targetId: links[at].target,
      ...(await tokens(links, at)),
    },
    from,
  );
}

const enemy = { target: "duke", type: "enemy", label: "Rival" };
const knows = { target: "duke", type: "knows" };
const ally = { target: "queen", type: "friendly" };

describe("edge tokens", () => {
  it("are the same from either end of a link", async () => {
    const entries: VaultEntry[] = [
      { id: "king", title: "King", type: "npc", connections: [ally, enemy] },
      {
        id: "duke",
        title: "Duke",
        type: "npc",
        parent: "king",
        connections: [{ target: "king", type: "enemy", label: "Rival" }],
      },
    ];
    const read = (id: string) =>
      connectionsOf(
        id,
        (other) => entries.find((entry) => entry.id === other),
        entries,
        () => false,
      );
    const king = read("king");
    const duke = read("duke");
    const find = (links: typeof king, direction: string) =>
      links.find((link) => link.direction === direction && link.edge)!.edge!;
    expect(find(king, "to")).toEqual(find(duke, "from"));
    expect(find(king, "from")).toEqual(find(duke, "to"));
    expect(await edgeTokensOf(find(king, "to"))).not.toEqual(
      await edgeTokensOf(find(king, "from")),
    );
    // Nesting is not a link, so there is nothing to edit.
    const nested = king.filter((link) => link.relation === "is inside");
    expect(nested).toHaveLength(1);
    expect(nested[0].edge).toBeUndefined();
  });

  it("are still given when another entry is damaged", () => {
    for (const damaged of [null, "text", {}]) {
      const entries = [
        { id: "king", title: "King", type: "npc", connections: [enemy] },
        { id: "duke", title: "Duke", type: "npc", connections: damaged },
      ] as VaultEntry[];
      const find = (id: string) => entries.find((entry) => entry.id === id);
      for (const id of ["king", "duke"])
        expect(connectionsOf(id, find, entries, () => false)).toHaveLength(1);
    }
  });

  it("differ for every link, whatever its label contains", async () => {
    const links = [
      enemy,
      enemy,
      { ...enemy, label: "rival" },
      { target: "duke", type: "enemy", label: 'Rival","x' },
      { target: "duke", type: 'enemy","Rival', label: "" },
      knows,
    ];
    const all = await Promise.all(links.map((_, at) => tokens(links, at)));
    expect(new Set(all.map(({ edgeId }) => edgeId)).size).toBe(links.length);
  });

  it("keep the ID but not the revision when a link is hidden", async () => {
    const before = await tokens([enemy], 0);
    for (const secret of [{ hidden: true }, { gmOnly: true }]) {
      const after = await tokens([{ ...enemy, ...secret }], 0);
      expect(after.edgeId).toBe(before.edgeId);
      expect(after.revision).not.toBe(before.revision);
    }
  });
});

describe("planRelationshipEdit", () => {
  it("changes one link and keeps everything else about it", async () => {
    const stored = { ...enemy, strength: 0.4 };
    const links = [ally, stored, knows];
    const plan = await change(links, 1, { label: "Old rival", hidden: true });
    expect(plan).toMatchObject({
      ok: true,
      changed: true,
      links: [ally, { ...stored, label: "Old rival", hidden: true }, knows],
      saved: { relation: "enemy", label: "Old rival", hidden: true },
    });
    if (!plan.ok) return;
    // The answer names the link as the next read will.
    expect(plan.saved).toMatchObject(await tokens(plan.links, 1));
    expect(links).toEqual([ally, stored, knows]);
  });

  it("clears a label, and drops the flag of a link it shows", async () => {
    const plan = await change([{ ...enemy, hidden: true }], 0, {
      label: null,
      hidden: false,
    });
    expect(plan.ok && plan.links).toEqual([{ target: "duke", type: "enemy" }]);
  });

  it("has nothing to save when the link is already as asked", async () => {
    const plan = await change([enemy], 0, { label: "Rival", hidden: false });
    expect(plan).toMatchObject({
      ok: true,
      changed: false,
      links: [enemy],
      saved: await tokens([enemy], 0),
    });
  });

  it("never shows players a link marked GM-only", async () => {
    const plan = await change([{ ...enemy, gmOnly: true }], 0, {
      hidden: false,
    });
    expect(plan).toEqual({
      ok: false,
      refusal: { status: "invalid", reason: "gm_only" },
    });
  });

  it("leaves a GM-only link on the GM's graph when asked to hide it", async () => {
    const secret = { ...enemy, gmOnly: true };
    expect(await change([secret], 0, { hidden: true })).toMatchObject({
      changed: false,
      links: [secret],
      saved: { hidden: true, ...(await tokens([secret], 0)) },
    });
    const plan = await change([secret], 0, { label: "New", hidden: true });
    expect(plan.ok && plan.links).toEqual([{ ...secret, label: "New" }]);
  });

  it("refuses to make a copy of a parallel link", async () => {
    const links = [enemy, { ...enemy, label: "Cousin" }];
    expect(await change(links, 1, { label: "RIVAL" })).toMatchObject({
      refusal: { status: "conflict", reason: "duplicate_relationship" },
    });
    const cased = [enemy, { ...enemy, label: "RIVAL" }];
    expect(await change(cased, 1, { label: "Rival" })).toMatchObject({
      refusal: { status: "conflict", reason: "duplicate_relationship" },
    });
    expect(await change(cased, 1, { label: "rival" })).toMatchObject({
      ok: true,
    });
    // Copies that are there already can still be told apart and hidden.
    const plan = await change([enemy, enemy], 1, { hidden: true });
    expect(plan.ok && plan.links).toEqual([enemy, { ...enemy, hidden: true }]);
  });

  it("deletes one of several parallel links", async () => {
    const links = [enemy, knows, { ...enemy, label: "Cousin" }, ally];
    const plan = await remove(links, 2);
    expect(plan.ok && plan.links).toEqual([enemy, knows, ally]);
  });

  it("does not delete the next copy when a delete is repeated", async () => {
    const copies = [enemy, { ...enemy }];
    const first = await remove(copies, 0);
    expect(first.ok && first.links).toEqual([enemy]);
    expect(await remove(copies, 0, [enemy])).toEqual({
      ok: false,
      refusal: { status: "conflict", reason: "stale_revision" },
    });
  });

  it("refuses a link that changed or went away", async () => {
    const { ok: _, ...stale } = await remove([enemy], 0, [
      { ...enemy, hidden: true },
    ]);
    expect(stale).toEqual({
      refusal: { status: "conflict", reason: "stale_revision" },
    });
    for (const links of [[], [knows], [{ ...enemy, label: "New" }]])
      expect(await remove([enemy], 0, links)).toMatchObject({
        refusal: { status: "conflict", reason: "missing_relationship" },
      });
  });
});

describe("RelationshipEdits", () => {
  const command = {
    requestId: "r",
    sourceId: "king",
    targetId: "duke",
    edgeId: "e_0123456789abcdef",
    revision: "0123456789abcdef",
  };
  const saved = {
    status: "saved",
    id: "king",
    targetId: "duke",
    edgeId: command.edgeId,
    deleted: true,
  } as const;
  const envelope: RequestEnvelope = {
    contractVersion: 2,
    requestId: "r",
    connectionId: "c",
    clientId: "chat",
    grantId: "g",
    vaultId: "vault",
    scope: "read_write",
    grantVersion: 1,
    admittedAt: 0,
    expiresAt: 1000,
  };
  const scope = { envelope, now: () => 1 };
  const scoped = { ...command, expectedVaultId: "vault" };
  const run = (
    edits: RelationshipEdits,
    args: object,
    options: { current?: () => boolean; scope?: typeof scope } = {},
  ) =>
    edits
      .apply(
        "delete_relationship",
        JSON.stringify(args),
        options.current ?? (() => true),
        options.scope,
      )
      .then((text) => JSON.parse(text));

  it("answers a repeat once, and a reused ID with a conflict", async () => {
    const commit = vi.fn<CommitRelationship>(async () => saved);
    // A vault that is not open gets a new queue for each request.
    const receipts = new Receipts();
    const edits = () => new RelationshipEdits(commit, receipts);
    expect(await run(edits(), scoped, { scope })).toEqual({
      ...saved,
      vaultId: "vault",
    });
    expect(await run(edits(), scoped, { scope })).toMatchObject(saved);
    expect(
      await run(edits(), { ...scoped, targetId: "queen" }, { scope }),
    ).toMatchObject({ status: "conflict" });
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("does not answer a new share from an older one without a scope", async () => {
    const commit = vi.fn<CommitRelationship>(async () => saved);
    const receipts = new Receipts();
    await run(new RelationshipEdits(commit, receipts), command);
    await run(new RelationshipEdits(commit, receipts), command);
    expect(commit).toHaveBeenCalledTimes(2);
  });

  it("lets a refused request be tried again", async () => {
    const commit = vi
      .fn<CommitRelationship>()
      .mockResolvedValueOnce({ status: "editing" })
      .mockResolvedValueOnce(saved);
    const edits = new RelationshipEdits(commit);
    expect(await run(edits, command)).toEqual({ status: "editing" });
    expect(await run(edits, command)).toEqual(saved);
  });

  it("refuses a read-only grant, another vault and a bad request", async () => {
    const commit = vi.fn<CommitRelationship>(async () => saved);
    const edits = new RelationshipEdits(commit);
    const readOnly = {
      ...scope,
      envelope: { ...envelope, scope: "read" as const },
    };
    expect(await run(edits, scoped, { scope: readOnly })).toMatchObject({
      errorCode: "insufficient_scope",
    });
    expect(
      await run(edits, { ...scoped, expectedVaultId: "other" }, { scope }),
    ).toMatchObject({ errorCode: "vault_mismatch" });
    expect(await run(edits, command, { scope })).toMatchObject({
      errorCode: "expected_vault_required",
    });
    expect(await run(edits, { ...command, edgeId: "x" })).toEqual({
      status: "invalid",
    });
    expect(commit).not.toHaveBeenCalled();
  });

  it("does not start a queued edit after the share has ended", async () => {
    let active = true;
    const commit = vi.fn<CommitRelationship>(async () => {
      active = false;
      return saved;
    });
    const edits = new RelationshipEdits(commit);
    const current = () => active;
    const first = run(edits, command, { current });
    const second = run(edits, { ...command, requestId: "s" }, { current });
    expect(await first).toEqual(saved);
    expect(await second).toEqual({ status: "unavailable" });
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("claims nothing after an uncertain save, and does not repeat it", async () => {
    const commit = vi.fn<CommitRelationship>(async () => {
      throw new Error("storage");
    });
    const edits = new RelationshipEdits(commit);
    for (let i = 0; i < 2; i++)
      expect(await run(edits, command)).toEqual({ status: "unknown" });
    expect(commit).toHaveBeenCalledTimes(1);
  });
});
