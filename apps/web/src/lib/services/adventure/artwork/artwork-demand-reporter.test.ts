import { describe, expect, it, vi } from "vitest";
import { type ArtworkCatalogueReadiness } from "@codex/adventure-artwork-engine/demand";
import { ArtworkDemandReporter } from "./artwork-demand-reporter";
import type { ArtworkCueIndicator } from "./artwork-cue-summary";

const ready: ArtworkCatalogueReadiness = {
  status: "ready",
  catalogueVersion: "a".repeat(64),
  publicAssetIds: new Set([
    "npc-fantasy-scholar-01",
    "atmo-fantasy-ominous-01",
  ]),
};
const acknowledgement = () =>
  new Response(JSON.stringify({ ok: true, protocolVersion: 2 }));
const sampleSummary: ArtworkCueIndicator = {
  genre: "fantasy",
  place: {
    name: "Twelve-Reed Court",
    cues: ["coast", "exterior", "ominous", "day"],
    unmappedCues: ["salt garden"],
    match: null,
  },
  npcs: [
    {
      name: "Ivenna Surr",
      cues: ["human", "scholar"],
      unmappedCues: ["ledger-keeper", "tide ledgers"],
      demographicCues: ["female"],
      match: "npc-fantasy-scholar-01",
    },
  ],
};

describe("ArtworkDemandReporter", () => {
  it("does nothing when disabled or offline", () => {
    const fetchFn = vi.fn();
    const disabled = new ArtworkDemandReporter({
      fetchFn,
      resolveProxyUrl: () => "https://oracle-proxy.test",
      isEnabled: () => false,
      isOnline: () => true,
    });
    disabled.reportFromSummary(sampleSummary, "session-1", ready);
    disabled.reportFromSummary(sampleSummary, null, ready);
    expect(fetchFn).not.toHaveBeenCalled();

    const offline = new ArtworkDemandReporter({
      fetchFn,
      resolveProxyUrl: () => "https://oracle-proxy.test",
      isEnabled: () => true,
      isOnline: () => false,
    });
    offline.reportFromSummary(sampleSummary, "session-1", ready);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("sends cue-only payloads without names and deduplicates repeated summaries", () => {
    const fetchFn = vi.fn<
      (input: string, init?: RequestInit) => Promise<Response>
    >(async () => acknowledgement());
    const reporter = new ArtworkDemandReporter({
      fetchFn,
      resolveProxyUrl: () => "https://oracle-proxy.test/",
      isEnabled: () => true,
      isOnline: () => true,
    });

    reporter.reportFromSummary(sampleSummary, "session-1", ready);
    reporter.reportFromSummary(sampleSummary, "session-1", ready);

    expect(fetchFn).toHaveBeenCalledTimes(2);
    const firstCallBody = JSON.parse(
      String(fetchFn.mock.calls[0]?.[1]?.body),
    ) as Record<string, unknown>;
    const secondCallBody = JSON.parse(
      String(fetchFn.mock.calls[1]?.[1]?.body),
    ) as Record<string, unknown>;

    expect(firstCallBody).toEqual({
      type: "location",
      genre: "fantasy",
      knownCues: ["coast", "day", "exterior", "ominous"],
      unmappedCues: [],
      demographicCues: [],
      matchedAssetId: null,
      catalogueVersion: ready.catalogueVersion,
      matcherVersion: 4,
      resolutionStatus: "no-match",
    });
    expect(secondCallBody).toEqual({
      type: "npc",
      genre: "fantasy",
      knownCues: ["human", "scholar"],
      unmappedCues: [],
      demographicCues: ["female"],
      matchedAssetId: "npc-fantasy-scholar-01",
      catalogueVersion: ready.catalogueVersion,
      matcherVersion: 4,
      resolutionStatus: "catalogue-match",
    });
    expect(JSON.stringify(firstCallBody)).not.toContain("Twelve-Reed");
    expect(JSON.stringify(secondCallBody)).not.toContain("Ivenna");
  });

  it("forwards scene, atmosphere, and monster payloads without leaking names", () => {
    const fetchFn = vi.fn<
      (input: string, init?: RequestInit) => Promise<Response>
    >(async () => acknowledgement());
    const reporter = new ArtworkDemandReporter({
      fetchFn,
      resolveProxyUrl: () => "https://oracle-proxy.test",
      isEnabled: () => true,
      isOnline: () => true,
    });

    reporter.reportFromSummary(
      {
        genre: "fantasy",
        place: null,
        npcs: [],
        scene: { cues: ["ruins", "night"], unmappedCues: [], match: null },
        atmosphere: {
          cues: ["ominous", "rain"],
          unmappedCues: [],
          match: "atmo-fantasy-ominous-01",
        },
        monsters: [
          {
            name: "Salt Stalker",
            cues: ["creature", "forest"],
            unmappedCues: [],
            match: null,
          },
        ],
      },
      "session-1",
      ready,
    );

    expect(fetchFn).toHaveBeenCalledTimes(3);
    const types = fetchFn.mock.calls.map(
      (call) => (JSON.parse(String(call[1]?.body)) as { type: string }).type,
    );
    expect(types).toEqual(["scene", "atmosphere", "monster"]);
    expect(JSON.stringify(fetchFn.mock.calls)).not.toContain("Salt Stalker");
    expect(JSON.stringify(fetchFn.mock.calls)).not.toContain("salt stalker");
    expect(JSON.stringify(fetchFn.mock.calls)).not.toContain("salt-stalker");
  });

  it("bounds cue arrays to the worker limits before sending", () => {
    const fetchFn = vi.fn<
      (input: string, init?: RequestInit) => Promise<Response>
    >(async () => acknowledgement());
    const reporter = new ArtworkDemandReporter({
      fetchFn,
      resolveProxyUrl: () => "https://oracle-proxy.test",
      isEnabled: () => true,
      isOnline: () => true,
    });

    reporter.reportFromSummary(
      {
        genre: "fantasy",
        place: {
          name: "Private place name",
          cues: [
            "forest",
            "river",
            "coast",
            "mountain",
            "hills",
            "plains",
            "desert",
            "swamp",
            "ocean",
            "island",
            "snow",
            "cave",
            "ruins",
            "village",
            "town",
            "city",
            "harbour",
          ],
          unmappedCues: Array.from(
            { length: 17 },
            (_, index) => `unknown ${index}`,
          ),
          match: null,
        },
        npcs: [
          {
            name: "Private character name",
            cues: [],
            unmappedCues: [],
            demographicCues: ["female", "adult", "private-id"],
            match: null,
          },
        ],
      },
      "session-1",
      ready,
    );

    const location = JSON.parse(
      String(fetchFn.mock.calls[0]?.[1]?.body),
    ) as Record<string, string[]>;
    const npc = JSON.parse(String(fetchFn.mock.calls[1]?.[1]?.body)) as Record<
      string,
      string[]
    >;
    expect(location.knownCues).toHaveLength(16);
    expect(location.unmappedCues).toEqual([]);
    expect(npc.demographicCues).toEqual(["adult", "female"]);
  });

  it("deduplicates within a session and reports again in a new session", () => {
    const fetchFn = vi.fn<
      (input: string, init?: RequestInit) => Promise<Response>
    >(async () => acknowledgement());
    const reporter = new ArtworkDemandReporter({
      fetchFn,
      resolveProxyUrl: () => "https://oracle-proxy.test",
      isEnabled: () => true,
      isOnline: () => true,
    });

    reporter.reportFromSummary(sampleSummary, "session-1", ready);
    reporter.reportFromSummary(sampleSummary, "session-1", ready);
    reporter.reportFromSummary(sampleSummary, "session-2", ready);

    expect(fetchFn).toHaveBeenCalledTimes(4);
    expect(String(fetchFn.mock.calls[2]?.[1]?.body)).toContain(
      '"type":"location"',
    );
  });
});

it("suppresses operational abstentions and never includes local identity, candidate or image path", () => {
  const fetchFn = vi.fn<
    (input: string, init?: RequestInit) => Promise<Response>
  >(async () => acknowledgement());
  const reporter = new ArtworkDemandReporter({
    fetchFn,
    resolveProxyUrl: () => "https://oracle-proxy.test",
    isEnabled: () => true,
    isOnline: () => true,
  });
  const summary: ArtworkCueIndicator = {
    genre: "fantasy",
    place: {
      name: "Hidden place",
      cues: ["forest"],
      match: null,
      reason: "dismissed",
      candidateId: "candidate",
    },
    npcs: [
      { name: "Stale", cues: ["witch"], match: null, reason: "invalid-source" },
      {
        name: "Unavailable",
        cues: ["wizard"],
        match: null,
        reason: "missing-source",
      },
      {
        name: "Private",
        cues: ["scholar"],
        match: "vault:images/private.webp",
        reason: "vault-image",
        subjectKey: "entity:private-record",
        candidateId: "candidate",
      },
      {
        name: "Undescribed",
        cues: [],
        match: null,
        reason: "insufficient-cues",
      },
      { name: "Gap", cues: ["smith"], match: null, reason: "no-match" },
    ],
  };
  reporter.reportFromSummary(
    { ...summary, reportingDisabled: true },
    "session",
    ready,
  );
  expect(fetchFn).not.toHaveBeenCalled();
  reporter.reportFromSummary(summary, "session", ready);
  expect(fetchFn).toHaveBeenCalledTimes(2);
  const payloads = fetchFn.mock.calls.map((call) =>
    JSON.parse(String(call[1]?.body)),
  );
  expect(payloads.map((payload) => payload.matchedAssetId)).toEqual([
    "vault-custom",
    null,
  ]);
  expect(JSON.stringify(payloads)).not.toMatch(
    /private-record|private.webp|candidate|Hidden place/,
  );
});

it("waits for a ready catalogue and retains separate observations across public versions", () => {
  const fetchFn = vi.fn(async () => acknowledgement());
  const reporter = new ArtworkDemandReporter({
    fetchFn,
    resolveProxyUrl: () => "https://test",
    isOnline: () => true,
    isEnabled: () => true,
  });
  for (const status of ["loading", "failed", "disabled"] as const) {
    reporter.reportFromSummary(sampleSummary, "private-session", { status });
  }
  expect(fetchFn).not.toHaveBeenCalled();
  reporter.reportFromSummary(sampleSummary, "private-session", ready);
  reporter.reportFromSummary(sampleSummary, "private-session", ready);
  expect(fetchFn).toHaveBeenCalledTimes(2);
  reporter.reportFromSummary(sampleSummary, "private-session", {
    ...ready,
    catalogueVersion: "b".repeat(64),
  });
  expect(fetchFn).toHaveBeenCalledTimes(4);
});

it("retries only definitively-unwritten failures with a bounded delay and does not replay uncertain writes", async () => {
  let now = 0;
  const fetchFn = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockRejectedValueOnce(new Error("response lost"))
    .mockResolvedValue(acknowledgement());
  const reporter = new ArtworkDemandReporter({
    fetchFn,
    resolveProxyUrl: () => "https://test",
    isOnline: () => true,
    isEnabled: () => true,
    now: () => now,
  });
  reporter.reportFromSummary(sampleSummary, "a", ready);
  await vi.waitFor(() =>
    expect(reporter.deliveryCounts).toMatchObject({
      retryable: 1,
      uncertain: 1,
      acknowledged: 0,
    }),
  );
  reporter.reportFromSummary(sampleSummary, "a", ready);
  expect(fetchFn).toHaveBeenCalledTimes(2);
  now = 60_000;
  reporter.reportFromSummary(sampleSummary, "a", ready);
  await vi.waitFor(() =>
    expect(reporter.deliveryCounts).toMatchObject({
      acknowledged: 1,
      uncertain: 1,
    }),
  );
  expect(fetchFn).toHaveBeenCalledTimes(3);
  reporter.reportFromSummary(sampleSummary, "a", ready);
  expect(fetchFn).toHaveBeenCalledTimes(3);
});

it("retains dedup when revisiting a session and ignores unknown private match IDs", () => {
  const fetchFn = vi.fn(async () => acknowledgement());
  const reporter = new ArtworkDemandReporter({
    fetchFn,
    resolveProxyUrl: () => "https://test",
    isOnline: () => true,
    isEnabled: () => true,
  });
  reporter.reportFromSummary(sampleSummary, "a", ready);
  reporter.reportFromSummary(sampleSummary, "b", ready);
  reporter.reportFromSummary(sampleSummary, "a", ready);
  expect(fetchFn).toHaveBeenCalledTimes(4);
  reporter.reportFromSummary(
    {
      genre: "fantasy",
      place: {
        name: "Name",
        cues: ["forest"],
        unmappedCues: ["secret phrase"],
        match: "private-record-id",
      },
      npcs: [],
    },
    "a",
    ready,
  );
  expect(fetchFn).toHaveBeenCalledTimes(4);
});

it("limits safe retries and never counts an old-protocol success, 400 or unconfirmed 500 as acknowledged", async () => {
  let now = 0;
  const fetchFn = vi.fn().mockImplementation(
    async () =>
      new Response(JSON.stringify({ protocolVersion: 2, retryable: true }), {
        status: 503,
      }),
  );
  const reporter = new ArtworkDemandReporter({
    fetchFn,
    resolveProxyUrl: () => "https://test",
    isOnline: () => true,
    isEnabled: () => true,
    now: () => now,
  });
  const one = { ...sampleSummary, npcs: [] };
  for (let i = 0; i < 3; i++) {
    reporter.reportFromSummary(one, "a", ready);
    await vi.waitFor(() => expect(reporter.deliveryCounts.pending).toBe(0));
    now += 60_000;
  }
  expect(reporter.deliveryCounts.exhausted).toBe(1);
  reporter.reportFromSummary(one, "a", ready);
  expect(fetchFn).toHaveBeenCalledTimes(3);
  fetchFn
    .mockImplementationOnce(
      async () => new Response(JSON.stringify({ ok: true })),
    )
    .mockImplementationOnce(async () => new Response(null, { status: 400 }))
    .mockImplementationOnce(
      async () =>
        new Response(JSON.stringify({ protocolVersion: 2, retryable: false }), {
          status: 500,
        }),
    );
  for (const id of ["legacy", "invalid", "unknown-write"])
    reporter.reportFromSummary(one, id, ready);
  await vi.waitFor(() =>
    expect(reporter.deliveryCounts).toMatchObject({
      acknowledged: 0,
      exhausted: 1,
      rejected: 1,
      uncertain: 2,
    }),
  );
  now += 60_000;
  for (const id of ["legacy", "invalid", "unknown-write"])
    reporter.reportFromSummary(one, id, ready);
  expect(fetchFn).toHaveBeenCalledTimes(6);
});

it.each(["unknown", "unsupported"])(
  "does not report demand for %s genre",
  (genre) => {
    const fetchFn = vi.fn(async () => acknowledgement());
    const reporter = new ArtworkDemandReporter({
      fetchFn,
      resolveProxyUrl: () => "https://oracle-proxy.test",
      isEnabled: () => true,
      isOnline: () => true,
    });
    reporter.reportFromSummary({ ...sampleSummary, genre }, "session-1", ready);
    expect(fetchFn).not.toHaveBeenCalled();
  },
);

it("sends only reviewed creature facets, not campaign names, raw cues, NPC roles or IDs", () => {
  const fetchFn = vi.fn<
    (input: string, init?: RequestInit) => Promise<Response>
  >(async () => acknowledgement());
  const reporter = new ArtworkDemandReporter({
    fetchFn,
    resolveProxyUrl: () => "https://test",
    isOnline: () => true,
    isEnabled: () => true,
  });
  reporter.reportFromSummary(
    {
      genre: "fantasy",
      place: null,
      npcs: [],
      monsters: [
        {
          name: "PrivateCampaignName",
          subjectKey: "private-id",
          cues: ["spider", "giant", "cave", "secret-name", "scholar"],
          unmappedCues: ["secret-name"],
          match: null,
          reason: "no-match",
        },
      ],
    },
    "private-session",
    ready,
  );
  expect(fetchFn).toHaveBeenCalledTimes(1);
  const body = String(fetchFn.mock.calls[0]?.[1]?.body);
  expect(JSON.parse(body)).toMatchObject({
    type: "monster",
    knownCues: ["cave", "giant", "spider"],
    unmappedCues: [],
    demographicCues: [],
    matcherVersion: 4,
    resolutionStatus: "no-match",
  });
  expect(body).not.toMatch(
    /PrivateCampaignName|private-id|private-session|secret-name|scholar/,
  );
});
