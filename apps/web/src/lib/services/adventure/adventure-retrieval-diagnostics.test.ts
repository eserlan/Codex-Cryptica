import { describe, expect, it, vi } from "vitest";
import {
  retrievalDiagnosticsSchema,
  createScenarioState,
  type ScenarioItem,
} from "@codex/adventure-engine";
import {
  AdventureContextService,
  type AdventureSearchHydrationOutcome,
} from "./adventure-context-service";
import { AdventureGroundingService } from "./adventure-grounding-service";
import { startInput } from "#lib/stores/oracle/tests/adventure-fixtures.js";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import {
  AdventureRetrievalDiagnostics,
  recordSearch,
} from "./adventure-retrieval-diagnostics";
import { contextRecord } from "./adventure-context-fixtures";

const session = () =>
  initialSession({
    ...startInput,
    now: "2026-11-03T12:00:00Z",
    idGenerator: () => "diagnostic-session",
  });
const question = "What is the capital of Aster?";
const capital = {
  id: "capital",
  title: "Haven",
  type: "location",
  text: "Haven is the capital of Aster.",
};

describe("search result diagnostics", () => {
  it("records sizes and distinguishes filtering from unavailable ranked hits", () => {
    const trace = new AdventureRetrievalDiagnostics("ooc");
    const records = [
      contextRecord("selected", { lore: "GM lore" }),
      contextRecord("anchor"),
      contextRecord("explicitly-unavailable"),
    ];
    recordSearch(
      trace,
      ["selected", "anchor", "filtered", "missing", "explicitly-unavailable"],
      [
        { id: "filtered", status: "filtered" },
        { id: "explicitly-unavailable", status: "unavailable" },
      ],
      records,
      ["selected"],
      ["anchor"],
    );
    const snapshot = trace.snapshot([], []);
    expect(
      snapshot.candidates.map(({ recordId, disposition }) => [
        recordId,
        disposition,
      ]),
    ).toEqual([
      ["selected", "selected"],
      ["anchor", "already-anchored"],
      ["filtered", "filtered"],
      ["missing", "unavailable"],
      ["explicitly-unavailable", "unavailable"],
    ]);
    expect(snapshot.candidates[0]).toMatchObject({
      rawContentChars: records[0].text.length,
      rawLoreChars: 7,
    });
    expect(JSON.stringify(snapshot)).not.toContain("GM lore");
  });

  it("uses loaded IDs only when ranked candidates are absent", () => {
    const trace = new AdventureRetrievalDiagnostics("action");
    recordSearch(
      trace,
      undefined,
      undefined,
      [contextRecord("loaded")],
      [],
      [],
    );
    expect(trace.snapshot([], []).candidates).toEqual([
      expect.objectContaining({
        recordId: "loaded",
        disposition: "limit",
        rawLoreChars: 0,
      }),
    ]);
    const empty = new AdventureRetrievalDiagnostics("action");
    recordSearch(empty, [], undefined, [contextRecord("loaded")], [], []);
    expect(empty.snapshot([], [])).toMatchObject({
      search: "empty",
      candidates: [],
    });
    expect(() =>
      recordSearch(undefined, ["missing"], undefined, [], [], []),
    ).not.toThrow();
  });
});

describe("GM-only retrieval diagnostics", () => {
  it("distinguishes missing and filtered ranked hits through Play and Ask GM", async () => {
    const current = session();
    const search = vi.fn(
      async (
        _vault: string,
        _query: string,
        _limit: number,
        onCandidates?: (
          ids: string[],
          hydration?: AdventureSearchHydrationOutcome[],
        ) => void,
      ) => {
        onCandidates?.(
          ["missing", "blank", capital.id],
          [
            { id: "missing", status: "unavailable" },
            { id: "blank", status: "filtered" },
            { id: capital.id, status: "loaded" },
          ],
        );
        return [capital];
      },
    );
    const context = new AdventureContextService({
      getById: async () => null,
      search,
    });
    const service = new AdventureGroundingService(context);
    const prepared = await service.prepare({
      session: current,
      purpose: "action",
      playerAction: question,
    });
    expect(prepared.retrievalDiagnostics.candidates).toMatchObject([
      {
        recordId: "missing",
        rank: 1,
        origin: "search",
        disposition: "unavailable",
      },
      {
        recordId: "blank",
        rank: 2,
        origin: "search",
        disposition: "filtered",
      },
      {
        recordId: "capital",
        rank: 3,
        origin: "search",
        disposition: "selected",
      },
    ]);
    expect(
      retrievalDiagnosticsSchema.parse(prepared.retrievalDiagnostics),
    ).toEqual(prepared.retrievalDiagnostics);
    const request = await service.prepareOoc(current, question);
    expect(request.retrievalDiagnostics).toMatchObject({
      purpose: "ooc",
      selected: ["capital"],
    });
    expect(JSON.parse(request.serializedPrompt).relevant[0].recordId).toBe(
      "capital",
    );
    expect(request.serializedPrompt).not.toContain("retrievalDiagnostics");
    expect(JSON.stringify(request.retrievalDiagnostics)).not.toContain(
      question,
    );
    expect(JSON.stringify(request.retrievalDiagnostics)).not.toContain(
      capital.text,
    );
  });

  it("distinguishes empty searches and errors, without leaking the resolver's message", async () => {
    const trace = new AdventureRetrievalDiagnostics("action");
    const current = session();
    const context = new AdventureContextService({
      getById: async () => null,
      search: async () => [],
    });
    expect(
      await context.resolveActionRelevant(current, question, trace),
    ).toEqual([]);
    expect(trace.snapshot([], []).search).toBe("empty");
    const failing = new AdventureGroundingService(
      new AdventureContextService({
        getById: async () => null,
        search: async () => {
          throw new Error("PRIVATE ERROR");
        },
      }),
    );
    await expect(failing.prepareOoc(current, question)).rejects.toMatchObject({
      name: "AdventureGroundingError",
      retrievalDiagnostics: { search: "failed", purpose: "ooc" },
    });
  });

  it("bounds candidate metadata and differentiates a filtered anchor from a budget-excluded record", () => {
    const trace = new AdventureRetrievalDiagnostics("action");
    const candidates = Array.from({ length: 400 }, (_, i) => "record-" + i);
    trace.record("search", candidates, ["record-1"], ["record-0"]);
    const result = trace.snapshot([], []);
    expect(retrievalDiagnosticsSchema.parse(result)).toEqual(result);
    expect(result.candidates).toHaveLength(96);
    expect(result.candidateCount).toBe(400);
    expect(result.candidates.slice(0, 3).map((c) => c.disposition)).toEqual([
      "already-anchored",
      "selected",
      "limit",
    ]);
  });
});

it("identifies a canonical record retrieved but omitted by the prompt budget", async () => {
  const noisyRecords = Array.from({ length: 3 }, (_, index) => ({
    id: "noise-" + index,
    title: "Noise",
    type: "location",
    text: "x".repeat(4000),
  }));
  const context = new AdventureContextService({
    getById: async () => null,
    search: async () => [...noisyRecords, capital],
  });
  const service = new AdventureGroundingService(context);
  const prepared = await service.prepare({
    session: session(),
    purpose: "action",
    playerAction: question,
  });
  expect(prepared.retrievalDiagnostics.selected).toContain("capital");
  expect(prepared.relevant.map((record) => record.recordId)).not.toContain(
    "capital",
  );
  expect(
    prepared.retrievalDiagnostics.candidates.find(
      (candidate) => candidate.recordId === "capital",
    ),
  ).toMatchObject({ rank: 4, disposition: "selected" });
});

it("isolates direct capital queries from unrelated unheard/resolved scenario text", async () => {
  const current = session();
  const noise: ScenarioItem = {
    ...createScenarioState({
      id: "noise",
      origin: { kind: "rumour" },
      playerVisible: {
        rumour: "Remote caravan " + "grain ".repeat(70),
        lead: "Caravan",
      },
      gmOnly: { truth: "Distant merchant" },
    }),
    knowledge: "unheard",
    anchorRefs: [],
    revealedSecretIds: [],
    secretBindings: { truth: "truth-noise", eventIds: {} },
  };
  current.scenarioCollection = {
    version: 1,
    focusedScenarioId: null,
    items: [noise],
  };
  const context = new AdventureContextService({
    getById: async () => null,
    search: async (_vault, query) =>
      query.includes("Remote caravan")
        ? [
            {
              id: "noise-record",
              title: "Merchant",
              type: "character",
              text: "A merchant.",
            },
          ]
        : [capital],
  });
  const service = new AdventureGroundingService(context);
  const play = await service.prepare({
    session: current,
    purpose: "action",
    playerAction: question,
  });
  const ooc = await service.prepareOoc(current, question);
  for (const trace of [play.retrievalDiagnostics, ooc.retrievalDiagnostics!]) {
    expect(trace.scenarioQueryChars).toBe(0);
    expect(trace.selected).toContain("capital");
    expect(trace.selected).not.toContain("noise-record");
  }
  expect(
    JSON.parse(ooc.serializedPrompt).relevant.map(
      (source: { recordId: string }) => source.recordId,
    ),
  ).toContain("capital");
});
