import { describe, expect, it, vi } from "vitest";
import { AdventureContextService } from "./adventure-context-service";
import { contextResolver } from "./adventure-context-fixtures";
import { AdventureGroundingService } from "./adventure-grounding-service";
import {
  completeProposal,
  startInput,
} from "#lib/stores/oracle/tests/adventure-fixtures.js";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import {
  buildAdventurePrompt,
  compileAdventureJsonV1Sync,
  createScenarioState,
} from "@codex/adventure-engine";
import {
  packageRef,
  referencePackage,
  referencePackageCache,
} from "#lib/stores/oracle/tests/adventure-fixtures.js";

const session = () =>
  initialSession({
    ...startInput,
    now: "2026-11-03T12:00:00Z",
    idGenerator: () => "session",
  });
function context() {
  return {
    resolveAnchors: vi.fn(async () => [
      {
        recordId: "anchor",
        displayName: "Town",
        content: "Town canon",
        role: "anchor" as const,
      },
    ]),
    resolveOpeningRelevant: vi.fn(async () => []),
    resolveActionRelevant: vi.fn(async () => []),
    verifyRequiredSources: vi.fn(async () => {}),
  };
}

describe("AdventureGroundingService package context", () => {
  const packageSession = (sceneId?: string) => {
    const current = session();
    current.sourcePackage = packageRef;
    if (sceneId) current.packageProgress = { sceneId };
    return current;
  };

  it.each(["opening", "action", "roll-resolution"] as const)(
    "attaches the current scene's excerpts for a %s request",
    async (phase) => {
      const transport = { generate: vi.fn(async () => completeProposal) };
      const grounded = new AdventureGroundingService(
        context(),
        async () => {},
        () => undefined,
        referencePackageCache(),
      ).wrap(transport);
      await grounded.generate({
        session: packageSession("ros-scene-2-yard"),
        phase,
        playerAction: "Look",
        anchors: [],
        relevant: [],
      });
      const sent = (transport.generate.mock.calls[0] as unknown[])[0] as any;
      expect(sent.adventurePackage.playerSafe[0].id).toBe("ros-scene-2-yard");
      expect(
        sent.adventurePackage.gmOnly.every(
          (e: { visibility: string }) => e.visibility === "gm-only",
        ),
      ).toBe(true);
    },
  );

  it("carries a compiled time limit through to the GM prompt, and not to OOC", async () => {
    const compiled = compileAdventureJsonV1Sync({
      title: "Timed Siege",
      summary: "Hold the pier.",
      content: [
        "## Initial Situation",
        "**Cold Open:** Fog settles.",
        "",
        "## Primary Objective & Pressure",
        "Hold the causeway.",
        "",
        "| Clock | Value |",
        "|---|---|",
        "| Mode | Time |",
        "| Length | 4 watches (2 hours each) |",
        "| Long delay | 1 watch |",
        "",
        "## Key Locations",
        "- **West Gate**: Stone arch.",
      ].join("\n"),
    });
    if (!compiled.ok) throw new Error("fixture did not compile");
    const current = packageSession();
    current.worldTime = { version: 1, elapsedMinutes: 480, events: [] };
    const transport = { generate: vi.fn(async () => completeProposal) };
    const service = new AdventureGroundingService(
      context(),
      async () => {},
      () => undefined,
      { load: async () => compiled.package },
    );
    await service.wrap(transport).generate({
      session: current,
      phase: "action",
      playerAction: "Rest",
      anchors: [],
      relevant: [],
    });
    const sent = (transport.generate.mock.calls[0] as unknown[])[0] as any;
    const prompt = buildAdventurePrompt(sent);
    expect(prompt.serialized).toContain("GM-ONLY time limit");
    expect(prompt.serialized).toContain('"left":0');
    expect(prompt.behavior).toContain("When left is 0");

    const ooc = await service.prepareOoc(current, "How long do I have?");
    expect(JSON.stringify(ooc)).not.toContain("time limit");
  });

  describe("with the real Vault lookup", () => {
    const LANDING = "loc-ferry-landing";
    /** After an opening that places the party at the package's own location. */
    const atPackagePlace = () => {
      const current = packageSession("ros-scene-1-landing");
      current.sourceRecords = [];
      current.visibleState.location = {
        id: "location-1",
        text: "The Ferry Landing",
        source: "canonical",
        sourceRecordId: LANDING,
      } as never;
      return current;
    };
    const act = async (
      current: ReturnType<typeof session>,
      resolver = contextResolver(),
    ) => {
      const transport = { generate: vi.fn(async () => completeProposal) };
      await new AdventureGroundingService(
        new AdventureContextService(resolver),
        async () => {},
        () => undefined,
        referencePackageCache(),
      )
        .wrap(transport)
        .generate({
          session: current,
          phase: "action",
          playerAction: "Ask about the mill",
          anchors: [],
          relevant: [],
        });
      return (transport.generate.mock.calls[0] as unknown[])[0] as any;
    };

    it("plays on from a package place the Vault doesn't hold", async () => {
      const sent = await act(atPackagePlace());
      expect(sent.anchors).toEqual([]);
      expect(sent.adventurePackage.playerSafe[0].id).toBe(
        "ros-scene-1-landing",
      );
    });

    it("still grounds the place when the Vault does hold it", async () => {
      const sent = await act(
        atPackagePlace(),
        contextResolver({
          getById: async (vaultId, id) =>
            id === LANDING
              ? ({ id, vaultId, title: "Landing", text: "A jetty." } as never)
              : null,
        }),
      );
      expect(sent.anchors.map((a: any) => a.recordId)).toEqual([LANDING]);
    });

    it("still stops when a source the player chose is missing", async () => {
      const chosen = atPackagePlace();
      chosen.sourceRecords = [
        {
          recordId: LANDING,
          role: "anchor",
          recordType: "location",
          availability: "available",
          displayName: "Landing",
        },
      ];
      await expect(act(chosen)).rejects.toThrow("Unable to load world context");
    });

    it("still stops for a missing place in a session without a package", async () => {
      const plain = atPackagePlace();
      delete plain.sourcePackage;
      await expect(act(plain)).rejects.toThrow("Unable to load world context");
    });
  });

  it("falls back to the entry scene when there is no progress yet", async () => {
    const transport = { generate: vi.fn(async () => completeProposal) };
    await new AdventureGroundingService(
      context(),
      async () => {},
      () => undefined,
      referencePackageCache(),
    )
      .wrap(transport)
      .generate({
        session: packageSession(),
        phase: "action",
        anchors: [],
        relevant: [],
      });
    const sent = (transport.generate.mock.calls[0] as unknown[])[0] as any;
    expect(sent.adventurePackage.playerSafe[0].id).toBe("ros-scene-1-landing");
  });

  it("blocks dispatch with a grounding error when the package cannot load", async () => {
    const transport = { generate: vi.fn(async () => completeProposal) };
    const grounded = new AdventureGroundingService(
      context(),
      async () => {},
      () => undefined,
      referencePackageCache(async () => null as any),
    ).wrap(transport);
    await expect(
      grounded.generate({
        session: packageSession(),
        phase: "opening",
        anchors: [],
        relevant: [],
      }),
    ).rejects.toThrow("adventure-package-unavailable");
    expect(transport.generate).not.toHaveBeenCalled();
  });

  it("blocks dispatch with a grounding error when the package has no scenes", async () => {
    const transport = { generate: vi.fn(async () => completeProposal) };
    const grounded = new AdventureGroundingService(
      context(),
      async () => {},
      () => undefined,
      referencePackageCache(async () => ({
        status: "approved",
        hash: "a".repeat(64),
        package: { ...referencePackage, scenes: [] },
      })),
    ).wrap(transport);
    await expect(
      grounded.generate({
        session: packageSession(),
        phase: "opening",
        anchors: [],
        relevant: [],
      }),
    ).rejects.toThrow("adventure-package-unavailable");
    expect(transport.generate).not.toHaveBeenCalled();
  });

  it("sends no package key and never loads for a session without a package", async () => {
    const loader = vi.fn(async () => null as any);
    const transport = { generate: vi.fn(async () => completeProposal) };
    await new AdventureGroundingService(
      context(),
      async () => {},
      () => undefined,
      referencePackageCache(loader),
    )
      .wrap(transport)
      .generate({
        session: session(),
        phase: "opening",
        anchors: [],
        relevant: [],
      });
    expect(
      (transport.generate.mock.calls[0] as unknown[])[0],
    ).not.toHaveProperty("adventurePackage");
    expect(loader).not.toHaveBeenCalled();
  });
});

describe("AdventureGroundingService", () => {
  it("overwrites caller excerpts, freshly resolves every request and accepts empty matches", async () => {
    const sources = context();
    const transport = { generate: vi.fn(async () => completeProposal) };
    const grounded = new AdventureGroundingService(sources).wrap(transport);
    const request = {
      session: session(),
      phase: "opening" as const,
      anchors: [],
      relevant: [],
    };
    await grounded.generate(request);
    await grounded.generate(request);
    expect(sources.resolveAnchors).toHaveBeenCalledTimes(2);
    expect(sources.verifyRequiredSources).toHaveBeenCalledTimes(2);
    expect(transport.generate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        anchors: [expect.objectContaining({ recordId: "anchor" })],
        relevant: [],
      }),
    );
  });

  it("passes the Vault's world style to the model and omits it when none is set", async () => {
    const style = { name: "Neon Night", description: "Cyberpunk neon-noir." };
    const request = {
      session: session(),
      phase: "opening" as const,
      anchors: [],
      relevant: [],
    };
    const styled = { generate: vi.fn(async () => completeProposal) };
    await new AdventureGroundingService(
      context(),
      async () => {},
      () => style,
    )
      .wrap(styled)
      .generate(request);
    expect(styled.generate).toHaveBeenCalledWith(
      expect.objectContaining({ worldStyle: style }),
    );
    const plain = {
      generate: vi.fn(async (_request: unknown) => completeProposal),
    };
    await new AdventureGroundingService(context())
      .wrap(plain)
      .generate(request);
    expect(
      (plain.generate.mock.calls[0]![0] as { worldStyle?: unknown }).worldStyle,
    ).toBeUndefined();
  });

  it("uses persisted roll action and preserves the supplied outcome", async () => {
    const sources = context();
    const current = session();
    current.pendingRoll = {
      playerAction: "Ask the keeper",
      suppliedOutcome: { kind: "numeric", value: 16 },
    } as any;
    const transport = { generate: vi.fn(async () => completeProposal) };
    await new AdventureGroundingService(sources).wrap(transport).generate({
      session: current,
      phase: "roll-resolution",
      anchors: [],
      relevant: [],
      rollResolution: current.pendingRoll!.suppliedOutcome,
    });
    expect(sources.resolveActionRelevant).toHaveBeenCalledWith(
      current,
      "Ask the keeper",
      expect.anything(),
    );
    expect(transport.generate).toHaveBeenCalledWith(
      expect.objectContaining({
        rollResolution: { kind: "numeric", value: 16 },
      }),
    );
  });

  it("blocks dispatch on retrieval failure without exposing the raw error", async () => {
    const sources = context();
    sources.resolveOpeningRelevant.mockRejectedValue(
      new Error("secret world text"),
    );
    const transport = { generate: vi.fn(async () => completeProposal) };
    await expect(
      new AdventureGroundingService(sources).wrap(transport).generate({
        session: session(),
        phase: "opening",
        anchors: [],
        relevant: [],
      }),
    ).rejects.toThrow(
      "Unable to load world context. Please retry, or restore a missing source or edit your selection.",
    );
    expect(transport.generate).not.toHaveBeenCalled();
  });

  it("blocks a cancelled lookup and does not verify or dispatch its late result", async () => {
    const sources = context();
    const controller = new AbortController();
    sources.resolveOpeningRelevant.mockImplementation(async () => {
      controller.abort();
      return [];
    });
    const transport = { generate: vi.fn(async () => completeProposal) };
    await expect(
      new AdventureGroundingService(sources)
        .wrap(transport)
        .generate(
          { session: session(), phase: "opening", anchors: [], relevant: [] },
          { signal: controller.signal },
        ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(transport.generate).not.toHaveBeenCalled();
  });

  it("rejects stale session/control before dispatch", async () => {
    const sources = context();
    const verify = vi.fn(async () => {
      throw new Error("control-lost");
    });
    const transport = { generate: vi.fn(async () => completeProposal) };
    await expect(
      new AdventureGroundingService(sources, verify).wrap(transport).generate({
        session: session(),
        phase: "opening",
        anchors: [],
        relevant: [],
      }),
    ).rejects.toThrow("control-lost");
    expect(transport.generate).not.toHaveBeenCalled();
  });

  it("prepares background with bounded current-session knowledge", async () => {
    const current = session();
    const result = await new AdventureGroundingService(context()).prepare({
      session: current,
      purpose: "background",
    });
    expect(result).toMatchObject({
      vaultId: current.vaultId,
      sessionId: current.id,
      purpose: "background",
      anchors: [expect.objectContaining({ recordId: "anchor" })],
    });
    expect(result.sessionKnowledge).toContain("provisionalFacts");
  });

  it("grounds the whole scenario collection while keeping unheard details out of the player projection", async () => {
    const current = session();
    const known = createScenarioState({
      id: "known",
      origin: {
        kind: "rumour",
        batchId: "batch-a",
        batchTitle: "Town",
        index: 1,
      },
      playerVisible: { rumour: "A bridge is closed", lead: "The north bridge" },
      gmOnly: { truth: "The bridge keeper is hiding a forged order" },
    });
    const unheard = createScenarioState({
      id: "unheard-private-id",
      origin: {
        kind: "rumour",
        batchId: "batch-b",
        batchTitle: "Town",
        index: 2,
      },
      playerVisible: { rumour: "A sealed room", lead: "The cellar" },
      gmOnly: { truth: "A prisoner waits below" },
    });
    current.scenarioCollection = {
      version: 1,
      focusedScenarioId: "known",
      items: [
        {
          ...known,
          knowledge: "heard",
          anchorRefs: [],
          revealedSecretIds: [],
          secretBindings: { truth: "truth-known", eventIds: {} },
        },
        {
          ...unheard,
          knowledge: "unheard",
          anchorRefs: [],
          revealedSecretIds: [],
          secretBindings: { truth: "truth-unheard", eventIds: {} },
        },
      ],
    };
    const result = await new AdventureGroundingService(context()).prepare({
      session: current,
      purpose: "opening",
    });
    const prepared = JSON.parse(result.sessionKnowledge);
    expect(prepared.playerScenarios.items).toHaveLength(1);
    expect(JSON.stringify(prepared.playerScenarios)).not.toContain(
      "unheard-private-id",
    );
    expect(JSON.stringify(prepared["GM-ONLY scenarios"])).toContain(
      "A prisoner waits below",
    );
  });
});

it("does not silently trim essential required source text", async () => {
  const sources = context();
  sources.resolveAnchors.mockResolvedValue([
    {
      recordId: "a",
      displayName: "Anchor",
      content: "x".repeat(25_000),
      role: "anchor",
    },
  ]);
  const transport = { generate: vi.fn(async () => completeProposal) };
  await expect(
    new AdventureGroundingService(sources).wrap(transport).generate({
      session: session(),
      phase: "opening",
      anchors: [],
      relevant: [],
    }),
  ).rejects.toThrow("Unable to load world context");
  expect(transport.generate).not.toHaveBeenCalled();
});

it("keeps the persisted uncertainty, stakes and action available after clearing provider history", async () => {
  const current = session();
  current.pendingRoll = {
    inputId: "roll-input",
    playerAction: "Cross the bridge",
    uncertainty: "Will the bridge hold?",
    stakes: "A fall into the river",
    suppliedOutcome: { kind: "numeric", value: 16 },
  } as any;
  const prepared = await new AdventureGroundingService(context()).prepare({
    session: current,
    purpose: "roll-resolution",
  });
  expect(JSON.parse(prepared.sessionKnowledge).pendingRoll).toMatchObject({
    playerAction: "Cross the bridge",
    stakes: "A fall into the river",
    suppliedOutcome: { value: 16 },
  });
});

it("rejects a session that becomes stale during lookup", async () => {
  const sources = context();
  let current = true;
  sources.resolveOpeningRelevant.mockImplementation(async () => {
    current = false;
    return [];
  });
  const verify = vi.fn(async () => {
    if (!current) throw new Error("stale-adventure-context");
  });
  const transport = { generate: vi.fn(async () => completeProposal) };
  await expect(
    new AdventureGroundingService(sources, verify).wrap(transport).generate({
      session: session(),
      phase: "opening",
      anchors: [],
      relevant: [],
    }),
  ).rejects.toThrow("stale-adventure-context");
  expect(verify).toHaveBeenCalledTimes(2);
  expect(transport.generate).not.toHaveBeenCalled();
});

it("returns a safe typed unavailable outcome when a required source disappears", async () => {
  const sources = context();
  sources.verifyRequiredSources.mockRejectedValue(
    new Error("required-source-unavailable"),
  );
  const transport = { generate: vi.fn(async () => completeProposal) };
  await expect(
    new AdventureGroundingService(sources).wrap(transport).generate({
      session: session(),
      phase: "opening",
      anchors: [],
      relevant: [],
    }),
  ).rejects.toMatchObject({
    name: "AdventureGroundingError",
    code: "unavailable",
  });
  expect(transport.generate).not.toHaveBeenCalled();
});
