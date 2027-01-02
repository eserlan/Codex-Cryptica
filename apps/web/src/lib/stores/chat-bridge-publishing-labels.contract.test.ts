import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CHAT_BRIDGE_CHANGES_PREFIX } from "../config/chat-bridge";
import { installFakeWebLocks } from "../../tests/mocks/web-locks";
import { entityDb } from "../utils/entity-db";
import {
  bgGet,
  classificationSteps,
  cmd,
  idsOf,
  lblCmd,
  openForegroundBridge,
  openReconcilePage,
  paginateBridge,
  publishingFixture as fixture,
  runBackgroundPush,
  seedBackgroundVault,
} from "./chat-bridge-publishing-labels.fixture";

describe("publishing vault label acceptance (foreground bridge)", () => {
  it("refuses mutations on a read-only grant (canWrite: false) and omits revisions", async () => {
    const { bridge, pair, call } = openForegroundBridge();
    try {
      await pair(false);
      const note = await call("get_entity", "etsy-listing-checklist");
      expect(note.revision).toBeUndefined();
      expect(
        await call("update_entity_labels", {
          id: "etsy-listing-checklist",
          revision: "rev-1",
          requestId: "ro-1",
          add: ["Publishing"],
        }),
      ).toEqual({ refused: true });
      expect(await call("create_entity", fixture.plan.newDeliverable)).toEqual({
        refused: true,
      });
    } finally {
      bridge.disconnect();
    }
  });

  it("runs Scenarios 1–4 end-to-end across foreground bridge", async () => {
    const { bridge, pair, call, entities } = openForegroundBridge();
    try {
      await pair(true);

      // Scenario 1: paginated inventory, deduplicated legacy labels, vault isolation
      const initialLabels = await paginateBridge(
        (args) => call("list_labels", args),
        { limit: 2 },
        "labels",
      );
      expect(initialLabels).toEqual(fixture.plan.expected.initialLabels);
      expect(initialLabels.map((l) => l.label)).not.toContain(
        "other-vault-only",
      );

      const draftPages = await paginateBridge(
        (args) => call("search_entities", args),
        { labels: ["draft-copy"], limit: 1 },
        "results",
      );
      expect(draftPages.map((r) => r.id)).toEqual(
        fixture.plan.expected.initialDraftCopyIds,
      );

      const notePages = await paginateBridge(
        (args) => call("search_entities", args),
        { type: "note", limit: 2 },
        "results",
      );
      expect(notePages.map((r) => r.id)).toEqual(
        fixture.plan.expected.initialNoteIds,
      );
      expect(await call("get_entity", "private-other-entry")).toEqual({
        refused: true,
      });

      // Negative label checks before classification
      const copperBefore = await call("get_entity", "the-crooked-copper");
      expect(
        await call("update_entity_labels", {
          id: "the-crooked-copper",
          revision: copperBefore.revision,
          requestId: "bad-overlap",
          add: ["Publishing"],
          remove: [" publishing "],
        }),
      ).toEqual({ status: "invalid" });
      expect(
        await call("update_entity", {
          id: "the-crooked-copper",
          revision: copperBefore.revision,
          requestId: "bad-field-labels",
          field: "labels",
          body: "publishing",
        }),
      ).toEqual({ status: "invalid" });
      expect(
        await call("update_entity_labels", {
          id: "the-crooked-copper",
          revision: "stale-revision",
          requestId: "bad-stale",
          add: ["Publishing"],
        }),
      ).toEqual({ status: "conflict" });

      // Scenario 2: safe additive classification + idempotent requestId replay
      for (const step of classificationSteps()) {
        for (const targetId of step.targets) {
          const before = await call("get_entity", targetId);
          const reqId = `fg-${targetId}`;
          const res = await call("update_entity_labels", {
            id: targetId,
            revision: before.revision,
            requestId: reqId,
            add: step.add,
          });
          expect(res.status).toBe("saved");
          if (targetId === "the-crooked-copper") {
            expect(
              await call("update_entity_labels", {
                id: targetId,
                revision: before.revision,
                requestId: reqId,
                add: ["worldbuilding", "publishing"],
              }),
            ).toEqual(res);
            expect(
              await call("update_entity_labels", {
                id: targetId,
                revision: before.revision,
                requestId: reqId,
                add: ["Reference"],
              }),
            ).toEqual({ status: "conflict" });
          }
        }
      }

      const dualBefore = await call("search_entities", {
        labels: ["publishing", "worldbuilding"],
        labelMatch: "all",
      });
      expect(idsOf(dualBefore)).toEqual(
        fixture.plan.expected.dualBeforeCreationIds,
      );

      // Scenario 3: invalid & valid dual-labelled creation
      expect(
        await call("create_entity", {
          requestId: "bad-create-lbl",
          title: "Broken Entry",
          labels: ["  "],
        }),
      ).toEqual({ status: "invalid" });
      expect(await call("create_entity", fixture.plan.newDeliverable)).toEqual({
        status: "saved",
        id: "crooked-copper-handout-map",
      });

      // Scenario 4: full readback & query verification
      for (const seed of fixture.entities.slice(0, 6)) {
        const read = await call("get_entity", seed.id);
        expect(Object.hasOwn(read, "content")).toBe(false);
        expect(read.title).toBe(seed.title);
        expect(read.text).toBe(seed.content);
        if (seed.lore) expect(read.gmOnlyLore).toBe(seed.lore);
        expect(entities[seed.id].visibility).toBe(seed.visibility);
      }
      const createdRead = await call(
        "get_entity",
        "crooked-copper-handout-map",
      );
      expect(Object.hasOwn(createdRead, "content")).toBe(false);
      expect(createdRead).toMatchObject({
        id: "crooked-copper-handout-map",
        title: fixture.plan.newDeliverable.title,
        labels: ["publishing", "worldbuilding"],
        text: fixture.plan.newDeliverable.content,
        gmOnlyLore: fixture.plan.newDeliverable.gmOnlyLore,
      });
      expect(await call("get_entity", "the-crooked-copper")).toMatchObject({
        labels: ["tavern", "zine-issue-1", "publishing", "worldbuilding"],
        connections: [
          {
            id: "agatha-whitcombe",
            direction: "to",
            relation: "related_to",
            label: "owned by",
          },
        ],
      });

      expect(
        idsOf(
          await call("search_entities", {
            labels: ["publishing", "worldbuilding"],
            labelMatch: "all",
          }),
        ),
      ).toEqual(fixture.plan.expected.dualAllIds);
      expect(
        idsOf(
          await call("search_entities", {
            labels: ["publishing", "worldbuilding"],
            labelMatch: "any",
          }),
        ),
      ).toEqual(fixture.plan.expected.dualAnyIds);

      const loreHit = await call("search_entities", {
        query: "smuggler",
        labels: ["publishing", "worldbuilding"],
        type: "note",
      });
      expect(loreHit.results).toEqual([
        expect.objectContaining({
          id: "crooked-copper-scenario",
          gmOnlyExcerpt: expect.stringContaining("smuggler"),
        }),
      ]);
      expect(Object.hasOwn(loreHit.results[0], "excerpt")).toBe(false);

      const publicHit = await call("search_entities", {
        query: "harbour",
        labels: ["publishing", "worldbuilding"],
        type: "location",
      });
      expect(publicHit.results).toEqual([
        expect.objectContaining({
          id: "the-crooked-copper",
          excerpt: expect.stringContaining("harbour"),
        }),
      ]);

      expect(
        await call("search_entities", {
          query: "smuggler",
          labels: ["publishing"],
          type: "character",
        }),
      ).toEqual({ results: [], truncated: false });
      expect(await call("list_labels", {})).toEqual({
        labels: fixture.plan.expected.finalLabels,
        truncated: false,
      });
    } finally {
      bridge.disconnect();
    }
  });

  it("preserves visibility: hidden precedence when hidden/revealed labels change", async () => {
    const { bridge, pair, call, entities } = openForegroundBridge();
    try {
      await pair(true);
      const broker = await call("get_entity", "harbour-ledger-broker");
      expect(
        await call("update_entity_labels", {
          id: "harbour-ledger-broker",
          revision: broker.revision,
          requestId: "vis-1",
          add: ["revealed"],
          remove: ["hidden"],
        }),
      ).toEqual({
        status: "saved",
        id: "harbour-ledger-broker",
        labels: ["npc", "plot-twist", "revealed"],
      });
      expect(await call("get_entity", "harbour-ledger-broker")).toMatchObject({
        labels: ["npc", "plot-twist", "revealed"],
        hiddenFromPlayers: true,
      });
      expect(entities["harbour-ledger-broker"].visibility).toBe("hidden");
    } finally {
      bridge.disconnect();
    }
  });
});

describe("publishing vault label acceptance (background SW & reconciliation)", () => {
  const waiting = async () =>
    (
      await entityDb.appSettings.get(
        CHAT_BRIDGE_CHANGES_PREFIX + fixture.vaultId,
      )
    )?.value ?? [];

  let restoreLocks: (() => void) | undefined;
  beforeEach(async () => {
    restoreLocks = installFakeWebLocks().restore;
    await seedBackgroundVault();
  });
  afterEach(async () => {
    restoreLocks?.();
    restoreLocks = undefined;
    await Promise.all(entityDb.tables.map((table) => table.clear()));
  });

  it("stores background mutations, reads them back via withChanges, reconciles in order, and stays idempotent", async () => {
    const entriesBefore = await entityDb.graphEntities.toArray();
    const textsBefore = await entityDb.entityContent.toArray();

    // Scenario 1 in background
    const {
      reads: [initLabels, draftPage1, otherRead],
    } = await runBackgroundPush(
      [],
      [
        cmd("list_labels", {}),
        cmd("search_entities", { labels: ["draft-copy"], limit: 1 }),
        { name: "get_entity", value: "private-other-entry" },
      ],
    );
    expect(initLabels).toEqual({
      labels: fixture.plan.expected.initialLabels,
      truncated: false,
    });
    expect(draftPage1.results.map((r: { id: string }) => r.id)).toEqual([
      fixture.plan.expected.initialDraftCopyIds[0],
    ]);
    expect(otherRead).toEqual({ refused: true });

    // Scenario 2 & 3 in background (including negative & idempotent checks)
    for (const step of classificationSteps()) {
      for (const targetId of step.targets) {
        const {
          reads: [before],
        } = await runBackgroundPush(
          [],
          [{ name: "get_entity", value: targetId }],
        );
        const reqId = `bg-${targetId}`;
        const {
          changes: [stored],
        } = await runBackgroundPush([
          lblCmd(targetId, before.revision, reqId, step.add),
        ]);
        expect(stored.status).toBe("stored");
        if (targetId === "the-crooked-copper") {
          const {
            changes: [replayed, mismatched, stale],
          } = await runBackgroundPush([
            lblCmd(targetId, before.revision, reqId, [
              "worldbuilding",
              "publishing",
            ]),
            lblCmd(targetId, before.revision, reqId, ["Reference"]),
            lblCmd(targetId, before.revision, "bg-stale", ["Reference"]),
          ]);
          expect(replayed).toEqual(stored);
          expect(mismatched.status).toBe("conflict");
          expect(stale.status).toBe("conflict");
        }
      }
    }
    const {
      changes: [created],
    } = await runBackgroundPush([
      cmd("create_entity", fixture.plan.newDeliverable),
    ]);
    expect(created).toMatchObject({
      status: "stored",
      id: "crooked-copper-handout-map",
    });

    // Dexie entity tables remain untouched while pending
    expect(await entityDb.graphEntities.toArray()).toEqual(entriesBefore);
    expect(await entityDb.entityContent.toArray()).toEqual(textsBefore);
    expect(
      await entityDb.appSettings.get(
        CHAT_BRIDGE_CHANGES_PREFIX + fixture.otherVaultId,
      ),
    ).toBeUndefined();

    // Scenario 4 & 5 immediate readback via withChanges
    const {
      reads: [dualAll, dualAny, loreHit, finalLabels, handoutRead],
    } = await runBackgroundPush(
      [],
      [
        cmd("search_entities", {
          labels: ["publishing", "worldbuilding"],
          labelMatch: "all",
        }),
        cmd("search_entities", {
          labels: ["publishing", "worldbuilding"],
          labelMatch: "any",
        }),
        cmd("search_entities", {
          query: "smuggler",
          labels: ["publishing", "worldbuilding"],
          type: "note",
        }),
        cmd("list_labels", {}),
        { name: "get_entity", value: "crooked-copper-handout-map" },
      ],
    );
    expect(dualAll.results.map((r: { id: string }) => r.id)).toEqual(
      fixture.plan.expected.dualAllIds,
    );
    expect(dualAny.results.map((r: { id: string }) => r.id)).toEqual(
      fixture.plan.expected.dualAnyIds,
    );
    expect(loreHit.results).toEqual([
      expect.objectContaining({
        id: "crooked-copper-scenario",
        gmOnlyExcerpt: expect.stringContaining("smuggler"),
      }),
    ]);
    expect(finalLabels).toEqual({
      labels: fixture.plan.expected.finalLabels,
      truncated: false,
    });
    expect(Object.hasOwn(handoutRead, "content")).toBe(false);
    expect(handoutRead.labels).toEqual(["publishing", "worldbuilding"]);

    // Foreground reconciliation + close-after-save idempotency
    const pendingRow = await waiting();
    const { page, entities, notes } = openReconcilePage();
    await page.save();
    expect(page.problems).toEqual([]);
    expect(await waiting()).toEqual([]);
    expect(entities["the-crooked-copper"].labels).toEqual([
      "tavern",
      "zine-issue-1",
      "publishing",
      "worldbuilding",
    ]);
    expect(entities["crooked-copper-handout-map"]).toMatchObject({
      title: "Crooked Copper Handout Map",
      labels: ["publishing", "worldbuilding"],
      content: fixture.plan.newDeliverable.content,
      lore: fixture.plan.newDeliverable.gmOnlyLore,
    });

    await entityDb.appSettings.put({
      key: CHAT_BRIDGE_CHANGES_PREFIX + fixture.vaultId,
      value: pendingRow,
      updatedAt: 2,
    });
    const writesBefore = notes.updateEntity.mock.calls.length;
    const createsBefore = notes.entityStore.createEntity.mock.calls.length;
    await page.save();
    expect(await waiting()).toEqual([]);
    expect(page.problems).toEqual([]);
    expect(notes.updateEntity).toHaveBeenCalledTimes(writesBefore);
    expect(notes.entityStore.createEntity).toHaveBeenCalledTimes(createsBefore);
  });

  it("merges offline label conflict additively via useTheirs() and preserves visibility: hidden", async () => {
    const [notesBefore, brokerBefore] = await Promise.all([
      bgGet("style-sheet-notes"),
      bgGet("harbour-ledger-broker"),
    ]);
    const {
      changes: [storedNotes, storedBroker],
    } = await runBackgroundPush([
      lblCmd("style-sheet-notes", notesBefore.revision, "bg-conflict-1", [
        "publishing",
      ]),
      cmd("update_entity_labels", {
        id: "harbour-ledger-broker",
        revision: brokerBefore.revision,
        requestId: "bg-vis-1",
        add: ["revealed"],
        remove: ["hidden"],
      }),
    ]);
    expect(storedNotes.status).toBe("stored");
    expect(storedBroker.status).toBe("stored");

    expect(await bgGet("harbour-ledger-broker")).toMatchObject({
      labels: ["npc", "plot-twist", "revealed"],
      hiddenFromPlayers: true,
    });

    const { page, entities } = openReconcilePage();
    entities["style-sheet-notes"].labels = ["local-note"];
    entities["style-sheet-notes"].content = "Local offline draft.";
    await page.save();
    expect(entities["style-sheet-notes"].labels).toEqual(["local-note"]);
    expect(entities["harbour-ledger-broker"].visibility).toBe("hidden");
    expect(page.problems).toMatchObject([
      {
        kind: "labels",
        edit: { id: "style-sheet-notes" },
        problem: "conflict",
      },
    ]);

    await page.useTheirs(page.problems[0]);
    expect(entities["style-sheet-notes"].labels).toEqual([
      "local-note",
      "publishing",
    ]);
    expect(entities["style-sheet-notes"].content).toBe("Local offline draft.");
    expect([page.problems, await waiting()]).toEqual([[], []]);
  });
});
