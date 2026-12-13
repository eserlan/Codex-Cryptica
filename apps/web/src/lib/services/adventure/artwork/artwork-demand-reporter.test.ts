import { describe, expect, it, vi } from "vitest";
import {
  ARTWORK_MATCHER_VERSION,
  type ArtworkCatalogueReadiness,
} from "@codex/adventure-artwork-engine/demand";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import type { ArtworkGenre } from "@codex/adventure-artwork-engine";
import { assessArtworkSummary } from "./artwork-cue-assessment";
import { ArtworkDemandReporter } from "./artwork-demand-reporter";
import type { ArtworkCueIndicator } from "./artwork-cue-summary";

const ready: ArtworkCatalogueReadiness = {
  status: "ready",
  catalogueVersion: "a".repeat(64),
  publicAssets: new Map(seedArtwork.map((asset) => [asset.id, asset])),
  publicAssetIds: new Set([
    "npc-fantasy-scholar-01",
    "atmo-fantasy-ominous-01",
  ]),
};
const acknowledgement = () =>
  new Response(JSON.stringify({ ok: true, protocolVersion: 4 }));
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

function report(
  reporter: ArtworkDemandReporter,
  summary: ArtworkCueIndicator | null,
  session: string | null,
  catalogue: ArtworkCatalogueReadiness,
) {
  reporter.reportFromSummary(
    summary
      ? assessArtworkSummary(
          structuredClone(summary),
          summary.genre as ArtworkGenre,
          seedArtwork,
          !summary.reportingDisabled,
        )
      : null,
    session,
    catalogue,
  );
}

describe("ArtworkDemandReporter", () => {
  it("does nothing when disabled or offline", () => {
    const fetchFn = vi.fn();
    const disabled = new ArtworkDemandReporter({
      fetchFn,
      resolveProxyUrl: () => "https://oracle-proxy.test",
      isEnabled: () => false,
      isOnline: () => true,
    });
    report(disabled, sampleSummary, "session-1", ready);
    report(disabled, sampleSummary, null, ready);
    expect(fetchFn).not.toHaveBeenCalled();

    const offline = new ArtworkDemandReporter({
      fetchFn,
      resolveProxyUrl: () => "https://oracle-proxy.test",
      isEnabled: () => true,
      isOnline: () => false,
    });
    report(offline, sampleSummary, "session-1", ready);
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

    report(reporter, sampleSummary, "session-1", ready);
    report(reporter, sampleSummary, "session-1", ready);

    expect(fetchFn).toHaveBeenCalledTimes(2);
    const firstCallBody = JSON.parse(
      String(fetchFn.mock.calls[0]?.[1]?.body),
    ) as Record<string, unknown>;
    const secondCallBody = JSON.parse(
      String(fetchFn.mock.calls[1]?.[1]?.body),
    ) as Record<string, unknown>;

    expect(firstCallBody).toEqual({
      origin: "adventure",
      signalKind: "encountered",
      requestedGenre: "fantasy",
      matchedGenre: null,
      type: "location",
      genre: "fantasy",
      knownCues: ["coast", "day", "exterior", "ominous"],
      unmappedCues: [],
      demographicCues: [],
      matchedAssetId: null,
      catalogueVersion: ready.catalogueVersion,
      matcherVersion: ARTWORK_MATCHER_VERSION,
      resolutionStatus: "no-match",
      outcome: "catalogue-gap",
      gap: "catalogue-gap",
      candidateQuality: "none",
      selectionSource: "none",
      selectedAssetType: null,
      displayStatus: "not-observed",
    });
    expect(secondCallBody).toEqual({
      origin: "adventure",
      signalKind: "encountered",
      requestedGenre: "fantasy",
      matchedGenre: "fantasy",
      type: "npc",
      genre: "fantasy",
      knownCues: ["human", "scholar"],
      unmappedCues: [],
      demographicCues: ["female"],
      matchedAssetId: "npc-fantasy-scholar-01",
      catalogueVersion: ready.catalogueVersion,
      matcherVersion: ARTWORK_MATCHER_VERSION,
      resolutionStatus: "catalogue-match",
      outcome: "fallback",
      gap: "catalogue-gap",
      candidateQuality: "none",
      selectionSource: "catalogue",
      selectedAssetType: "npc",
      displayStatus: "not-observed",
    });
    expect(JSON.stringify(firstCallBody)).not.toContain("Twelve-Reed");
    expect(JSON.stringify(secondCallBody)).not.toContain("Ivenna");
  });

  it("names a non-bundled vocabulary on every payload and omits it otherwise", () => {
    const bodies = (catalogue: ArtworkCatalogueReadiness) => {
      const fetchFn = vi.fn<
        (input: string, init?: RequestInit) => Promise<Response>
      >(async () => acknowledgement());
      const reporter = new ArtworkDemandReporter({
        fetchFn,
        resolveProxyUrl: () => "https://oracle-proxy.test/",
        isEnabled: () => true,
        isOnline: () => true,
      });
      report(reporter, sampleSummary, "session-1", catalogue);
      return fetchFn.mock.calls.map(
        ([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>,
      );
    };
    const named = bodies({ ...ready, vocabularyVersion: "b".repeat(64) });
    expect(named.length).toBeGreaterThan(0);
    for (const body of named)
      expect(body.vocabularyVersion).toBe("b".repeat(64));
    const plain = bodies(ready);
    expect(plain.length).toBeGreaterThan(0);
    for (const body of plain) expect("vocabularyVersion" in body).toBe(false);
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

    report(
      reporter,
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

    report(
      reporter,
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

    report(reporter, sampleSummary, "session-1", ready);
    report(reporter, sampleSummary, "session-1", ready);
    report(reporter, sampleSummary, "session-2", ready);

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
  report(reporter, { ...summary, reportingDisabled: true }, "session", ready);
  expect(fetchFn).not.toHaveBeenCalled();
  report(reporter, summary, "session", ready);
  expect(fetchFn).toHaveBeenCalledTimes(3);
  const payloads = fetchFn.mock.calls.map((call) =>
    JSON.parse(String(call[1]?.body)),
  );
  expect(payloads.map((payload) => payload.matchedAssetId)).toEqual([
    "vault-custom",
    null,
    null,
  ]);
  expect(payloads.map((p) => p.outcome)).toEqual([
    "private",
    "detection-failure",
    "catalogue-gap",
  ]);
  expect(JSON.stringify(payloads)).not.toMatch(
    /private-record|private.webp|"candidateId"|Hidden place/,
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
    report(reporter, sampleSummary, "private-session", { status });
  }
  expect(fetchFn).not.toHaveBeenCalled();
  report(reporter, sampleSummary, "private-session", ready);
  report(reporter, sampleSummary, "private-session", ready);
  expect(fetchFn).toHaveBeenCalledTimes(2);
  report(reporter, sampleSummary, "private-session", {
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
  report(reporter, sampleSummary, "a", ready);
  await vi.waitFor(() =>
    expect(reporter.deliveryCounts).toMatchObject({
      retryable: 1,
      uncertain: 1,
      acknowledged: 0,
    }),
  );
  report(reporter, sampleSummary, "a", ready);
  expect(fetchFn).toHaveBeenCalledTimes(2);
  now = 60_000;
  report(reporter, sampleSummary, "a", ready);
  await vi.waitFor(() =>
    expect(reporter.deliveryCounts).toMatchObject({
      acknowledged: 1,
      uncertain: 1,
    }),
  );
  expect(fetchFn).toHaveBeenCalledTimes(3);
  report(reporter, sampleSummary, "a", ready);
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
  report(reporter, sampleSummary, "a", ready);
  report(reporter, sampleSummary, "b", ready);
  report(reporter, sampleSummary, "a", ready);
  expect(fetchFn).toHaveBeenCalledTimes(4);
  report(
    reporter,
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
      new Response(JSON.stringify({ protocolVersion: 4, retryable: true }), {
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
    report(reporter, one, "a", ready);
    await vi.waitFor(() => expect(reporter.deliveryCounts.pending).toBe(0));
    now += 60_000;
  }
  expect(reporter.deliveryCounts.exhausted).toBe(1);
  report(reporter, one, "a", ready);
  expect(fetchFn).toHaveBeenCalledTimes(3);
  fetchFn
    .mockImplementationOnce(
      async () =>
        new Response(JSON.stringify({ ok: true, protocolVersion: 3 })),
    )
    .mockImplementationOnce(async () => new Response(null, { status: 400 }))
    .mockImplementationOnce(
      async () =>
        new Response(JSON.stringify({ protocolVersion: 4, retryable: false }), {
          status: 500,
        }),
    );
  for (const id of ["legacy", "invalid", "unknown-write"])
    report(reporter, one, id, ready);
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
    report(reporter, one, id, ready);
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
    report(reporter, { ...sampleSummary, genre }, "session-1", ready);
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
  report(
    reporter,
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
    matcherVersion: ARTWORK_MATCHER_VERSION,
    resolutionStatus: "no-match",
  });
  expect(body).not.toMatch(
    /PrivateCampaignName|private-id|private-session|secret-name|scholar/,
  );
});

it("separates semantic and terminal delivery observations without leaking local vocabulary", () => {
  const fetchFn = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async () => acknowledgement(),
  );
  const reporter = new ArtworkDemandReporter({
    fetchFn,
    resolveProxyUrl: () => "https://test",
    isOnline: () => true,
    isEnabled: () => true,
  });
  const summary = assessArtworkSummary(
    {
      genre: "fantasy",
      place: null,
      npcs: [
        {
          name: "Zerrel Nox",
          cues: ["scholar"],
          match: "npc-fantasy-scholar-01",
          settingCues: ["forest"],
          unmappedCues: ["secret pact"],
          demographicCues: ["sensitive phrase"],
        },
        {
          name: "Hidden identity",
          cues: [],
          match: null,
          unmappedCues: ["private title"],
        },
      ],
    },
    "fantasy",
    seedArtwork,
    true,
  );
  reporter.reportFromSummary(summary, "local-session", ready);
  summary.npcs[0]!.assessment!.displayStatus = "failed";
  reporter.reportFromSummary(summary, "local-session", ready);
  reporter.reportFromSummary(summary, "local-session", ready);
  expect(fetchFn).toHaveBeenCalledTimes(3);
  const payloads = fetchFn.mock.calls.map(([, req]) =>
    JSON.parse(String(req?.body)),
  );
  expect(payloads.map((p) => [p.outcome, p.gap, p.displayStatus])).toEqual([
    ["partial", "none", "not-observed"],
    ["vocabulary-gap", "vocabulary-gap", "not-observed"],
    ["partial", "none", "failed"],
  ]);
  expect(JSON.stringify(payloads)).not.toMatch(
    /Zerrel Nox|secret pact|sensitive phrase|private title|local-session/,
  );
});

it("aborts pending v4 requests on opt-out and never retries revoked work", async () => {
  let enabled = true;
  const fetchFn = vi
    .fn<(url: string, init?: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockImplementation(() => new Promise(() => {}));
  let now = 0;
  const reporter = new ArtworkDemandReporter({
    fetchFn,
    resolveProxyUrl: () => "https://test",
    isEnabled: () => enabled,
    isOnline: () => true,
    now: () => now,
  });
  report(reporter, sampleSummary, "private", ready);
  expect(fetchFn.mock.calls[0][0]).toBe("https://test/api/artwork-demand/v4");
  await vi.waitFor(() => expect(reporter.deliveryCounts.retryable).toBe(1));
  enabled = false;
  report(reporter, sampleSummary, "private", ready);
  expect(fetchFn.mock.calls[1][1]?.signal?.aborted).toBe(true);
  now = 90000;
  enabled = true;
  report(reporter, sampleSummary, "private", ready);
  expect(fetchFn).toHaveBeenCalledTimes(2);
});

it("blocks reporting and suspends queued retries on globalPrivacyControl or webdriver", async () => {
  let allowed = true;
  const fetchFn = vi
    .fn<(url: string, init?: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockImplementation(() => new Promise(() => {}));
  let now = 0;
  const reporter = new ArtworkDemandReporter({
    fetchFn,
    resolveProxyUrl: () => "https://test",
    isEnabled: () => true,
    isOnline: () => true,
    isAllowed: () => allowed,
    now: () => now,
  });
  report(reporter, sampleSummary, "gpc-session", ready);
  expect(fetchFn).toHaveBeenCalledTimes(2);
  await vi.waitFor(() => expect(reporter.deliveryCounts.retryable).toBe(1));
  allowed = false;
  report(reporter, sampleSummary, "gpc-session", ready);
  expect(fetchFn.mock.calls[1][1]?.signal?.aborted).toBe(true);
  now = 90_000;
  allowed = true;
  report(reporter, sampleSummary, "gpc-session", ready);
  expect(fetchFn).toHaveBeenCalledTimes(2);

  // Default navigator.globalPrivacyControl and navigator.webdriver checks
  const origNav = globalThis.navigator;
  try {
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { onLine: true, webdriver: false, globalPrivacyControl: true },
    });
    const gpcReporter = new ArtworkDemandReporter({
      fetchFn,
      resolveProxyUrl: () => "https://test",
      isEnabled: () => true,
    });
    report(gpcReporter, sampleSummary, "gpc-nav", ready);
    expect(fetchFn).toHaveBeenCalledTimes(2);

    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { onLine: true, webdriver: true, globalPrivacyControl: false },
    });
    const botReporter = new ArtworkDemandReporter({
      fetchFn,
      resolveProxyUrl: () => "https://test",
      isEnabled: () => true,
    });
    report(botReporter, sampleSummary, "bot-nav", ready);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  } finally {
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: origNav,
    });
  }
});
