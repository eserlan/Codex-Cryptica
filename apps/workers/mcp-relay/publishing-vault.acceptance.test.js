import { afterEach, describe, expect, it } from "vitest";
import {
  createRelayHarness,
  paginateRpc,
  publishingFixture as fixture,
  startBackgroundRelay,
} from "./publishing-vault.harness.js";

describe("publishing vault MCP wire-layer acceptance (#6567)", () => {
  const activeCleanups = [];

  afterEach(async () => {
    while (activeCleanups.length > 0) {
      await activeCleanups.pop()();
    }
  });

  it("Scenario 6: enforces read-only grant tools/list, allows reads, and rejects writes with -32602 and 403", async () => {
    const h = createRelayHarness();
    activeCleanups.push(h.cleanup);
    const vault = h.createVaultState();
    const { bridge, pair } = h.startForegroundBridge(vault, {
      canWrite: false,
    });
    const session = await pair();
    const roCtx = {
      auth: { scope: ["vault:read"] },
      props: { session, client: "client-1", canWrite: false },
    };
    const rwCtx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session, client: "client-1", canWrite: true },
    };

    try {
      expect(
        (await h.rpc("tools/list", {}, rwCtx)).result.tools.map((t) => t.name),
      ).toEqual([
        "search_entities",
        "get_entity",
        "list_relationships",
        "get_entity_field",
        "list_labels",
        "list_entity_images",
        "get_image_transfer_status",
        "get_entity_image_preview",
        "export_entity_image",
        "list_entity_maps",
        "get_map_preview",
        "export_map_image",
        "audit_vault",
        "analyze_graph",
        "get_subgraph",
        "get_vault_context",
        "update_entity",
        "patch_entity_field",
        "update_entity_labels",
        "update_entity_aliases",
        "move_entity",
        "create_entity",
        "create_relationship",
        "update_relationship",
        "delete_relationship",
        "request_image_transfer",
        "add_entity_image",
        "update_entity_image",
        "detach_entity_image",
        "set_entity_map_image",
      ]);
      expect(
        (await h.rpc("tools/list", {}, roCtx)).result.tools.map((t) => t.name),
      ).toEqual([
        "search_entities",
        "get_entity",
        "list_relationships",
        "get_entity_field",
        "list_labels",
        "list_entity_images",
        "get_image_transfer_status",
        "get_entity_image_preview",
        "export_entity_image",
        "list_entity_maps",
        "get_map_preview",
        "export_map_image",
        "audit_vault",
        "analyze_graph",
        "get_subgraph",
        "get_vault_context",
      ]);

      expect((await h.callTool("list_labels", {}, roCtx)).body.labels).toEqual(
        fixture.plan.expected.initialLabels,
      );
      expect(
        (await h.callTool("get_entity", { id: "the-crooked-copper" }, roCtx))
          .body.revision,
      ).toBeUndefined();
      const roSearch = await h.callTool(
        "search_entities",
        { labels: ["draft-copy"], labelMatch: "all" },
        roCtx,
      );
      expect(roSearch.body.results.map((r) => r.id)).toEqual(
        fixture.plan.expected.initialDraftCopyIds,
      );
      const roAudit = await h.callTool("audit_vault", {}, roCtx);
      expect(roAudit.isError).toBe(false);
      expect(roAudit.body.counts.totalEntities).toBeGreaterThan(0);
      const roGraph = await h.callTool(
        "analyze_graph",
        { sections: ["orphans", "degreeDistribution"] },
        roCtx,
      );
      expect(roGraph.isError).toBe(false);
      expect(roGraph.body.snapshotEntityCount).toBe(
        roAudit.body.snapshotEntityCount,
      );
      expect(
        (await h.callTool("audit_vault", { labelMatch: "any" }, roCtx)).rpcError
          .code,
      ).toBe(-32602);

      for (const [name, args] of [
        [
          "update_entity_labels",
          {
            id: "etsy-listing-checklist",
            revision: "rev-1",
            requestId: "ro-lbl",
            add: ["publishing"],
          },
        ],
        [
          "move_entity",
          {
            id: "etsy-listing-checklist",
            newParentId: "the-crooked-copper",
            revision: "rev-1",
            requestId: "ro-move",
          },
        ],
        ["create_entity", fixture.plan.newDeliverable],
        [
          "update_entity",
          {
            id: "etsy-listing-checklist",
            revision: "rev-1",
            requestId: "ro-edit",
            field: "content",
            body: "No.",
          },
        ],
      ]) {
        const denied = await h.callTool(name, args, roCtx);
        expect(denied.rpcError).toEqual({
          code: -32602,
          message: "Unknown tool",
        });
        const relayRes = await h.env.SESSIONS.get(session).fetch(
          "https://relay.test/read",
          {
            method: "POST",
            body: JSON.stringify({
              client: "client-1",
              command: { name, value: JSON.stringify(args) },
            }),
          },
        );
        expect(relayRes.status).toBe(403);
      }

      const scopeDenied = await h.callTool(
        "update_entity_labels",
        {
          id: "etsy-listing-checklist",
          revision: "rev-1",
          requestId: "ro-scope",
          add: ["publishing"],
        },
        {
          auth: { scope: ["vault:read"] },
          props: { session, client: "client-1", canWrite: true },
        },
      );
      expect(scopeDenied.rpcError).toEqual({
        code: -32602,
        message: "Unknown tool",
      });
    } finally {
      bridge.disconnect();
    }
  });

  it("changes labels without a revision or request ID (#6647)", async () => {
    const h = createRelayHarness();
    activeCleanups.push(h.cleanup);
    const vault = h.createVaultState();
    const { bridge, pair } = h.startForegroundBridge(vault, { canWrite: true });
    const session = await pair();
    const ctx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session, client: "client-1", canWrite: true },
    };
    const id = "etsy-listing-checklist";
    const read = async () => (await h.callTool("get_entity", { id }, ctx)).body;

    try {
      const before = await read();
      // Back to an earlier state and on again: each change has to count.
      for (const [args, isPresent] of [
        [{ add: ["Publishing"] }, true],
        [{ remove: ["publishing"] }, false],
        [{ add: ["Publishing"] }, true],
      ]) {
        const saved = await h.callTool(
          "update_entity_labels",
          { id, ...args },
          ctx,
        );
        expect(saved.body.status).toBe("saved");
        expect(((await read()).labels ?? []).includes("publishing")).toBe(
          isPresent,
        );
      }
      expect((await read()).text).toBe(before.text);

      const missing = await h.callTool(
        "update_entity_labels",
        { id: "private-other-entry", add: ["publishing"] },
        ctx,
      );
      expect(missing.isError).toBe(true);
    } finally {
      bridge.disconnect();
    }
  });

  it("Scenarios 1–4: validates JSON-RPC, classifies additive labels, creates deliverable, and verifies queries", async () => {
    const h = createRelayHarness();
    activeCleanups.push(h.cleanup);
    const vault = h.createVaultState();
    const { bridge, pair } = h.startForegroundBridge(vault, { canWrite: true });
    const session = await pair();
    const ctx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session, client: "client-1", canWrite: true },
    };

    try {
      // Scenario 1: paginated inventory & isolation
      const initialLabels = await paginateRpc(
        h.callTool,
        "list_labels",
        { limit: 2 },
        "labels",
        ctx,
      );
      expect(initialLabels).toEqual(fixture.plan.expected.initialLabels);
      expect(initialLabels.map((l) => l.label)).not.toContain(
        "other-vault-only",
      );

      const draftPages = await paginateRpc(
        h.callTool,
        "search_entities",
        { labels: ["draft-copy"], limit: 1 },
        "results",
        ctx,
      );
      expect(draftPages.map((r) => r.id)).toEqual(
        fixture.plan.expected.initialDraftCopyIds,
      );

      const notePages = await paginateRpc(
        h.callTool,
        "search_entities",
        { type: "note", limit: 2 },
        "results",
        ctx,
      );
      expect(notePages.map((r) => r.id)).toEqual(
        fixture.plan.expected.initialNoteIds,
      );
      expect(
        (await h.callTool("get_entity", { id: "private-other-entry" }, ctx))
          .isError,
      ).toBe(true);

      // Negative validation at apiHandler & engine boundary
      const copperBefore = (
        await h.callTool("get_entity", { id: "the-crooked-copper" }, ctx)
      ).body;
      const overlap = await h.callTool(
        "update_entity_labels",
        {
          id: "the-crooked-copper",
          revision: copperBefore.revision,
          requestId: "bad-overlap",
          add: ["Publishing"],
          remove: [" publishing "],
        },
        ctx,
      );
      expect(overlap.rpcError.code).toBe(-32602);
      const badField = await h.callTool(
        "update_entity",
        {
          id: "the-crooked-copper",
          revision: copperBefore.revision,
          requestId: "bad-field",
          field: "labels",
          body: "publishing",
        },
        ctx,
      );
      expect(badField.rpcError.code).toBe(-32602);
      expect(
        await h.callTool(
          "update_entity_labels",
          {
            id: "the-crooked-copper",
            revision: "stale-rev",
            requestId: "bad-stale",
            add: ["Publishing"],
          },
          ctx,
        ),
      ).toEqual({ isError: true, body: { status: "conflict" } });

      // Scenario 2: safe additive classification + idempotent requestId replay
      for (const step of [
        fixture.plan.classifyOps,
        fixture.plan.classifyWorldbuilding,
        fixture.plan.classifyDual,
      ]) {
        for (const targetId of step.targets) {
          const before = (await h.callTool("get_entity", { id: targetId }, ctx))
            .body;
          const reqId = `wire-${targetId}`;
          const saved = await h.callTool(
            "update_entity_labels",
            {
              id: targetId,
              revision: before.revision,
              requestId: reqId,
              add: step.add,
            },
            ctx,
          );
          expect(saved.isError).toBe(false);
          expect(saved.body.status).toBe("saved");
          if (targetId === "the-crooked-copper") {
            expect(
              await h.callTool(
                "update_entity_labels",
                {
                  id: targetId,
                  revision: before.revision,
                  requestId: reqId,
                  add: ["worldbuilding", "publishing"],
                },
                ctx,
              ),
            ).toEqual(saved);
            expect(
              await h.callTool(
                "update_entity_labels",
                {
                  id: targetId,
                  revision: before.revision,
                  requestId: reqId,
                  add: ["Reference"],
                },
                ctx,
              ),
            ).toEqual({ isError: true, body: { status: "conflict" } });
          }
        }
      }

      // Scenario 3: invalid labels rejected (-32602), valid dual-labelled creation saved
      const badCreate = await h.callTool(
        "create_entity",
        { requestId: "bad-lbl", title: "Broken", labels: ["  "] },
        ctx,
      );
      expect(badCreate.rpcError.code).toBe(-32602);
      expect(
        await h.callTool("create_entity", fixture.plan.newDeliverable, ctx),
      ).toEqual({
        isError: false,
        body: { status: "saved", id: "crooked-copper-handout-map" },
      });

      // Scenario 4: full readback & query verification
      const createdRead = (
        await h.callTool(
          "get_entity",
          { id: "crooked-copper-handout-map" },
          ctx,
        )
      ).body;
      expect(Object.hasOwn(createdRead, "content")).toBe(false);
      expect(createdRead).toMatchObject({
        labels: ["publishing", "worldbuilding"],
        text: fixture.plan.newDeliverable.content,
        gmOnlyLore: fixture.plan.newDeliverable.gmOnlyLore,
      });

      const dualAll = await h.callTool(
        "search_entities",
        { labels: ["publishing", "worldbuilding"], labelMatch: "all" },
        ctx,
      );
      expect(dualAll.body.results.map((r) => r.id)).toEqual(
        fixture.plan.expected.dualAllIds,
      );
      const dualAny = await h.callTool(
        "search_entities",
        { labels: ["publishing", "worldbuilding"], labelMatch: "any" },
        ctx,
      );
      expect(dualAny.body.results.map((r) => r.id)).toEqual(
        fixture.plan.expected.dualAnyIds,
      );

      const loreHit = await h.callTool(
        "search_entities",
        {
          query: "smuggler",
          labels: ["publishing", "worldbuilding"],
          type: "note",
        },
        ctx,
      );
      expect(loreHit.body.results).toEqual([
        expect.objectContaining({
          id: "crooked-copper-scenario",
          gmOnlyExcerpt: expect.stringContaining("smuggler"),
        }),
      ]);
      expect(Object.hasOwn(loreHit.body.results[0], "excerpt")).toBe(false);

      const publicHit = await h.callTool(
        "search_entities",
        {
          query: "harbour",
          labels: ["publishing", "worldbuilding"],
          type: "location",
        },
        ctx,
      );
      expect(publicHit.body.results).toEqual([
        expect.objectContaining({
          id: "the-crooked-copper",
          excerpt: expect.stringContaining("harbour"),
        }),
      ]);

      expect(
        (
          await h.callTool(
            "search_entities",
            { query: "smuggler", labels: ["publishing"], type: "character" },
            ctx,
          )
        ).body,
      ).toEqual({ results: [], truncated: false });

      expect((await h.callTool("list_labels", {}, ctx)).body).toEqual({
        labels: fixture.plan.expected.finalLabels,
        truncated: false,
      });

      // Visibility precedence: removing "hidden" or adding "revealed" preserves hiddenFromPlayers
      const broker = (
        await h.callTool("get_entity", { id: "harbour-ledger-broker" }, ctx)
      ).body;
      expect(
        await h.callTool(
          "update_entity_labels",
          {
            id: "harbour-ledger-broker",
            revision: broker.revision,
            requestId: "wire-vis-1",
            add: ["revealed"],
            remove: ["hidden"],
          },
          ctx,
        ),
      ).toEqual({
        isError: false,
        body: {
          status: "saved",
          id: "harbour-ledger-broker",
          labels: ["npc", "plot-twist", "revealed"],
        },
      });
      expect(
        (await h.callTool("get_entity", { id: "harbour-ledger-broker" }, ctx))
          .body,
      ).toMatchObject({
        labels: ["npc", "plot-twist", "revealed"],
        hiddenFromPlayers: true,
      });
      expect(vault.entries.get("harbour-ledger-broker").visibility).toBe(
        "hidden",
      );
    } finally {
      bridge.disconnect();
    }
  });

  it("Background wire path: answerInBackground stores labels & creates entries, serves readback, and checks stale/idempotency", async () => {
    const h = createRelayHarness();
    activeCleanups.push(h.cleanup);
    const { ctx, stop, running } = await startBackgroundRelay(h);

    try {
      for (const step of [
        fixture.plan.classifyOps,
        fixture.plan.classifyWorldbuilding,
        fixture.plan.classifyDual,
      ]) {
        for (const targetId of step.targets) {
          const before = (await h.callTool("get_entity", { id: targetId }, ctx))
            .body;
          const reqId = `bg-wire-${targetId}`;
          const stored = await h.callTool(
            "update_entity_labels",
            {
              id: targetId,
              revision: before.revision,
              requestId: reqId,
              add: step.add,
            },
            ctx,
          );
          expect(stored.isError).toBe(false);
          expect(stored.body.status).toBe("stored");

          if (targetId === "the-crooked-copper") {
            expect(
              await h.callTool(
                "update_entity_labels",
                {
                  id: targetId,
                  revision: before.revision,
                  requestId: reqId,
                  add: ["worldbuilding", "publishing"],
                },
                ctx,
              ),
            ).toEqual(stored);
            expect(
              await h.callTool(
                "update_entity_labels",
                {
                  id: targetId,
                  revision: before.revision,
                  requestId: "bg-wire-stale",
                  add: ["Reference"],
                },
                ctx,
              ),
            ).toMatchObject({ isError: true, body: { status: "conflict" } });
          }
        }
      }

      const created = await h.callTool(
        "create_entity",
        fixture.plan.newDeliverable,
        ctx,
      );
      expect(created.isError).toBe(false);
      expect(created.body).toMatchObject({
        status: "stored",
        id: "crooked-copper-handout-map",
      });

      const dualAll = await h.callTool(
        "search_entities",
        { labels: ["publishing", "worldbuilding"], labelMatch: "all" },
        ctx,
      );
      expect(dualAll.body.results.map((r) => r.id)).toEqual(
        fixture.plan.expected.dualAllIds,
      );
      const handout = await h.callTool(
        "get_entity",
        { id: "crooked-copper-handout-map" },
        ctx,
      );
      expect(Object.hasOwn(handout.body, "content")).toBe(false);
      expect(handout.body.labels).toEqual(["publishing", "worldbuilding"]);
      expect((await h.callTool("list_labels", {}, ctx)).body).toEqual({
        labels: fixture.plan.expected.finalLabels,
        truncated: false,
      });
      const bgAudit = await h.callTool(
        "audit_vault",
        { categories: ["zeroConnections"], limit: 10 },
        ctx,
      );
      expect(bgAudit.isError).toBe(false);
      expect(bgAudit.body.counts.totalEntities).toBeGreaterThan(0);
      expect(JSON.stringify(bgAudit.body)).not.toContain("smuggler");
      const bgGraph = await h.callTool(
        "analyze_graph",
        { sections: ["orphans", "hubs"], limit: 5 },
        ctx,
      );
      expect(bgGraph.isError).toBe(false);
      expect(bgGraph.body.snapshotEntityCount).toBe(
        bgAudit.body.snapshotEntityCount,
      );
    } finally {
      stop.abort();
      await expect(running).rejects.toThrow(/abort/i);
    }
  });
});
