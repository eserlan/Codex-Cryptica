/** @vitest-environment jsdom */
/**
 * Cross-Layer Share Topology Contract Test (#6421):
 * AdventureScenarioDocument -> useGeneratorSharing.prepareCurrentOutputShare() ->
 * GeneratorShareService -> real oracle-proxy handleGeneratorSharesRoute +
 * SQLite D1 (0014 + 0018 migrations) -> raw metadata_json spoiler audit ->
 * GET /api/generator-shares/:id + GET /api/generator-shares/public ->
 * /share/[shareId]/+page.svelte pre-reveal & post-reveal.
 */
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import migration0014 from "../../../../../../apps/workers/oracle-proxy/migrations/0014_generator_shares.sql?raw";
import migration0018 from "../../../../../../apps/workers/oracle-proxy/migrations/0018_generator_shares_public_gallery.sql?raw";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GENERATOR_SHARE_ADVENTURE_LIMITS,
  GENERATOR_SHARE_LIMITS,
  PublicShareGalleryResponseSchema,
} from "schema";
import { renderAdventureOutput } from "generator-engine/adventure/adventure-local-renderer";
import type { AdventureScenarioDocument } from "generator-engine/adventure";
import { handleGeneratorSharesRoute } from "../../../../../../apps/workers/oracle-proxy/src/generator-shares";
import type { Env } from "../../../../../../apps/workers/oracle-proxy/src/env";
import { getGeneratorDocumentLayout } from "./generator-document-layout";
import { ADVENTURE_SPOILER_COPY } from "./adventure-module-sections";
import { useGeneratorSharing } from "./layout/use-generator-sharing.svelte";

const workerFetchRef = vi.hoisted(() => ({
  handler: null as typeof fetch | null,
}));

vi.hoisted(() => {
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (!workerFetchRef.handler) {
      throw new Error("Worker fetch handler was not initialized for test");
    }
    return workerFetchRef.handler(input, init);
  }) as typeof fetch;
});

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("$app/environment", () => ({
  browser: true,
}));

vi.mock(
  "#lib/services/adventure/artwork/artwork-catalogue-loader",
  async () => {
    const { seedArtwork } =
      await import("@codex/adventure-artwork-engine/seed");
    return {
      artworkCatalogueLoader: {
        resolve: async () => ({ source: "seed" as const, assets: seedArtwork }),
      },
    };
  },
);

vi.mock("#lib/services/sharing/generator-share-tracking.js", () => ({
  trackGeneratorShareCreated: vi.fn(),
  trackGeneratorShareClicked: vi.fn(),
  trackGeneratorShareGenerateClicked: vi.fn(),
  trackGeneratorShareLinkCopied: vi.fn(),
  trackGeneratorShareOpened: vi.fn(),
  trackGeneratorShareRemixClicked: vi.fn(),
  trackGeneratorShareCompleted: vi.fn(),
}));

import SharePage from "../../../routes/(marketing)/share/[shareId]/+page.svelte";

if (typeof Element !== "undefined" && !Element.prototype.animate) {
  Element.prototype.animate = () =>
    ({
      cancel: () => {},
      finish: () => {},
      pause: () => {},
      play: () => {},
      reverse: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as unknown as Animation;
}

const CANARIES = [
  "GM_CANARY_SITUATION_6421",
  "GM_CANARY_HIDDEN_TRUTH_6421",
  "GM_CANARY_VILLAIN_MOTIVE_6421",
  "GM_CANARY_MIDPOINT_TURN_6421",
  "GM_CANARY_HORIZON_HOOK_6421",
  "GM_CANARY_HORIZON_STAKES_6421",
  "GM_CANARY_HORIZON_FACTION_6421",
  "GM_CANARY_NPC_SECRET_6421",
  "GM_CANARY_NPC_TACTIC_6421",
  "GM_CANARY_NPC_DILEMMA_6421",
  "GM_CANARY_CLUE_PROSE_6421",
  "GM_CANARY_OUTCOME_NODE_6421",
  "GM_CANARY_THREAT_6421",
  "GM_CANARY_ESCALATION_6421",
  "GM_CANARY_CLIMAX_6421",
] as const;

function createContractEnv() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(migration0014);
  sqlite.exec(migration0018);
  const db = {
    prepare: (query: string) => ({
      bind: (...values: unknown[]) => ({
        run: async () => {
          const res = sqlite.prepare(query).run(...(values as SQLInputValue[]));
          return { success: true, meta: { changes: Number(res.changes) } };
        },
        all: async <T>() => ({
          results: sqlite
            .prepare(query)
            .all(...(values as SQLInputValue[])) as T[],
        }),
      }),
    }),
  };

  const env = {
    ANSWER_AGGREGATES: db,
    ALLOWED_ORIGINS: "https://codexcryptica.com",
  } as unknown as Env;

  return { sqlite, env };
}

function createWorkerFetch(env: Env): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req =
      input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(req.url);
    const headers = new Headers(req.headers);
    if (!headers.has("Origin")) {
      headers.set("Origin", "https://codexcryptica.com");
    }
    const response = await handleGeneratorSharesRoute(
      new Request(req, { headers }),
      env,
      url.pathname,
    );
    if (!response) {
      throw new Error(`Unhandled route ${url.pathname}`);
    }
    return response;
  }) as typeof fetch;
}

function buildContractOutput() {
  const output = renderAdventureOutput({
    title: "The Sunken Floodgate",
    summary: "Save the lower harbour before the tide-seal breaks.",
    genre: "Classic Fantasy",
    archetype: "Investigation & Mystery",
    coldOpen:
      "PLAYER_COLD_OPEN Salt spray lashes Ash Pier as the warning bell tolls twice.",
    initialSituation:
      "GM_CANARY_SITUATION_6421 Harbourmaster Pell sabotaged the sluice.",
    primaryObjective:
      "PLAYER_OBJECTIVE Reach Tide Vault and seal the floodgate before midnight.",
    clockSpec: {
      mode: "time",
      unit: "hours",
      length: 8,
      fastestRouteCost: 4,
      spareBudget: 4,
      delayCost: 1,
      midpointCost: 2,
      hasTravelTimes: true,
    },
    routeSummary: {
      hasTravelTimes: true,
      unit: "hours",
      entryPlace: "Ash Pier",
      climaxPlace: "Tide Vault",
      fastestRouteCost: 4,
      entries: [
        {
          from: "Ash Pier",
          to: "Lantern Gate",
          twoWay: true,
          cost: 2,
          unit: "hours",
          status: "open",
        },
        {
          from: "Lantern Gate",
          to: "Tide Vault",
          twoWay: false,
          cost: 2,
          unit: "hours",
          status: "locked",
          gatedBy: "Brass Tide-Key",
          pastLockCost: 3,
        },
      ],
    },
    hiddenTruth: "GM_CANARY_HIDDEN_TRUTH_6421 Pell forged the charter.",
    villainMotive: "GM_CANARY_VILLAIN_MOTIVE_6421 Erase guild debt.",
    midpointTurn: "GM_CANARY_MIDPOINT_TURN_6421 Outer sluice gives way.",
    keyLocations: [
      {
        name: "Ash Pier",
        description: "Flooded wharf.",
        connectsTo: ["Lantern Gate"],
      },
      {
        name: "Lantern Gate",
        description: "Watchtower.",
        connectsTo: ["Ash Pier", "Tide Vault"],
      },
      {
        name: "Tide Vault",
        description: "Drowned vault.",
        connectsTo: ["Lantern Gate"],
        gatedBy: "Brass Tide-Key",
      },
    ],
    npcs: [
      {
        name: "Harbourmaster Pell",
        role: "Port commander",
        agenda: "Seal docks",
        tactic: "GM_CANARY_NPC_TACTIC_6421",
        operatesAt: "Ash Pier",
        secret: "GM_CANARY_NPC_SECRET_6421",
        leverage: "Owes sixty sovereigns",
        dilemma: "GM_CANARY_NPC_DILEMMA_6421",
      },
    ],
    threats: ["**Tidal Surge**: GM_CANARY_THREAT_6421"],
    discoveries: ["**Brass Tide-Key**: GM_CANARY_CLUE_PROSE_6421"],
    discoveryRows: [
      {
        title: "Brass Tide-Key",
        foundAt: ["Ash Pier"],
        opens: "Tide Vault",
      },
    ],
    escalationBeats: [
      {
        phase: "Act II Turn",
        trigger: "Hour four",
        consequence: "GM_CANARY_ESCALATION_6421",
      },
    ],
    climaxSetPieces: [
      {
        title: "Vault Standoff",
        location: "Tide Vault",
        situation: "GM_CANARY_CLIMAX_6421",
        dynamicElements: "Rising surge",
        stakes: "Harbour lock",
      },
    ],
    complications: [],
    rewards: [],
    outcomes: ["Vault sealed"],
    hooks: ["**Sinking Berth**: PLAYER_HOOK Your cutter is chained below."],
  });

  const doc: AdventureScenarioDocument = {
    version: 1,
    prepMode: "horizon",
    themeId: "fantasy",
    genre: "Classic Fantasy",
    archetype: "Investigation & Mystery",
    scale: "Short Arc (2-3 Sessions)",
    tone: "Heroic & High Stakes",
    title: output.title,
    summary: output.summary ?? "",
    throughline: "Break the ward before midnight.",
    lockedTruth: {
      coldOpen: "PLAYER_COLD_OPEN",
      initialSituation: "GM_CANARY_SITUATION_6421",
      primaryObjective: "PLAYER_OBJECTIVE",
      hiddenTruth: "GM_CANARY_HIDDEN_TRUTH_6421",
      villainMotive: "GM_CANARY_VILLAIN_MOTIVE_6421",
      midpointTurn: "GM_CANARY_MIDPOINT_TURN_6421",
      clockSpec: {
        mode: "time",
        unit: "hours",
        length: 8,
        fastestRouteCost: 4,
        spareBudget: 4,
        delayCost: 1,
        midpointCost: 2,
        hasTravelTimes: true,
      },
      routeSummary: {
        hasTravelTimes: true,
        unit: "hours",
        entryPlace: "Ash Pier",
        climaxPlace: "Tide Vault",
        fastestRouteCost: 4,
        entries: [
          {
            from: "Ash Pier",
            to: "Lantern Gate",
            twoWay: true,
            cost: 2,
            unit: "hours",
            status: "open",
          },
          {
            from: "Lantern Gate",
            to: "Tide Vault",
            twoWay: false,
            cost: 2,
            unit: "hours",
            status: "locked",
            gatedBy: "Brass Tide-Key",
            pastLockCost: 3,
          },
        ],
      },
      assets: [],
    },
    locations: [
      {
        id: "loc-0",
        name: "Ash Pier",
        act: 1,
        tier: "entry",
        detailState: "detailed",
        isEntry: true,
        connectsTo: ["Lantern Gate"],
        description: "Pier",
      },
      {
        id: "loc-1",
        name: "Lantern Gate",
        act: 2,
        tier: "core",
        detailState: "horizon",
        connectsTo: ["Ash Pier", "Tide Vault"],
        description: "Gate",
        horizon: {
          hook: "GM_CANARY_HORIZON_HOOK_6421",
          stakes: "GM_CANARY_HORIZON_STAKES_6421",
          factionOwner: "GM_CANARY_HORIZON_FACTION_6421",
        },
      },
      {
        id: "loc-2",
        name: "Tide Vault",
        act: 3,
        tier: "crucible",
        detailState: "detailed",
        isCrucible: true,
        gatedBy: "Brass Tide-Key",
        connectsTo: ["Lantern Gate"],
        description: "Vault",
      },
    ],
    npcs: [
      {
        id: "npc-0",
        name: "Harbourmaster Pell",
        act: 1,
        detailState: "detailed",
        role: "Port commander",
        tactic: "GM_CANARY_NPC_TACTIC_6421",
        secret: "GM_CANARY_NPC_SECRET_6421",
        dilemma: "GM_CANARY_NPC_DILEMMA_6421",
      },
    ],
    threats: [],
    discoveries: [
      {
        id: "clue-0",
        title: "Brass Tide-Key",
        act: 1,
        detailState: "detailed",
        text: "GM_CANARY_CLUE_PROSE_6421",
        foundAt: ["Ash Pier"],
        opens: "Tide Vault",
        involves: ["Harbourmaster Pell"],
        foreshadowsMidpoint: true,
      },
    ],
    escalationBeats: [],
    climaxSetPieces: [],
    complications: [],
    rewards: [],
    outcomes: ["Vault sealed"],
    hooks: [],
    graph: {
      shape: { id: "linear", label: "Guarded Gate" },
      nodes: [
        {
          id: "loc-0",
          kind: "location",
          title: "Ash Pier",
          act: 1,
          tier: "entry",
          detailState: "detailed",
          isEntry: true,
        },
        {
          id: "loc-1",
          kind: "location",
          title: "Lantern Gate",
          act: 2,
          tier: "core",
          detailState: "horizon",
          horizon: {
            hook: "GM_CANARY_HORIZON_HOOK_6421",
            stakes: "GM_CANARY_HORIZON_STAKES_6421",
            factionOwner: "GM_CANARY_HORIZON_FACTION_6421",
          },
        },
        {
          id: "loc-2",
          kind: "location",
          title: "Tide Vault",
          act: 3,
          tier: "crucible",
          detailState: "detailed",
          isCrucible: true,
          gatedBy: "Brass Tide-Key",
        },
        {
          id: "outcome-0",
          kind: "outcome",
          title: "GM_CANARY_OUTCOME_NODE_6421",
          act: 3,
          tier: "crucible",
          detailState: "detailed",
        },
      ],
      edges: [
        {
          from: "loc-0",
          to: "loc-1",
          type: "leads_to",
          cost: 2,
          unit: "hours",
        },
        {
          from: "loc-1",
          to: "loc-2",
          type: "leads_to",
          cost: 2,
          unit: "hours",
          routeStatus: "locked",
        },
      ],
    },
    playUpdates: [],
  };

  return {
    ...output,
    adventureScenario: doc,
  };
}

describe("Adventure Share Topology Cross-Layer Contract (#6421)", () => {
  let sqlite: DatabaseSync;
  let env: Env;

  beforeEach(() => {
    ({ sqlite, env } = createContractEnv());
    workerFetchRef.handler = createWorkerFetch(env);
    localStorage.clear();
    sessionStorage.clear();
    document.head.innerHTML = "";
  });

  afterEach(() => {
    cleanup();
    sqlite.close();
    workerFetchRef.handler = null;
    localStorage.clear();
    sessionStorage.clear();
    document.head.innerHTML = "";
  });

  it("flows from useGeneratorSharing -> D1 metadata_json (spoiler-free) -> public gallery -> /share/[shareId] pre-reveal & post-reveal", async () => {
    const output = buildContractOutput();
    const layout = getGeneratorDocumentLayout(output);
    const sharing = useGeneratorSharing({
      getGeneratorType: () => "adventure-generator",
      getGeneratorTitle: () => "Adventure Generator",
      getTheme: () => "fantasy",
      getWorldTheme: () => "fantasy",
      getCanonicalPath: () => "/generators/adventure-generator",
      getOgImage: () =>
        "https://assets.codexcryptica.com/screenshots/generator-adventure.jpg",
      getGeneratedData: () => output,
      getDocumentLayout: () => layout,
    });

    const prepared = await sharing.prepareCurrentOutputShare({
      isPublic: true,
    });
    const shareId = prepared.url.split("/").pop()!;

    // Inspect raw D1 metadata_json row
    const row = sqlite
      .prepare("SELECT metadata_json FROM generator_shares WHERE share_id = ?")
      .get(shareId) as { metadata_json: string } | undefined;
    expect(row).toBeDefined();
    for (const canary of CANARIES) {
      expect(row!.metadata_json).not.toContain(canary);
    }
    expect(row!.metadata_json).not.toContain("midpointCost");
    expect(row!.metadata_json).not.toContain("costBadge");
    expect(row!.metadata_json).not.toContain("pastLockCostLabel");

    const parsedMeta = JSON.parse(row!.metadata_json);
    expect(parsedMeta.adventureTopology).toBeDefined();
    expect(
      new TextEncoder().encode(JSON.stringify(parsedMeta.adventureTopology))
        .byteLength,
    ).toBeLessThanOrEqual(GENERATOR_SHARE_ADVENTURE_LIMITS.maxTopologyBytes);

    // Verify GET /api/generator-shares/public validates and returns adventureTopology
    const publicRes = await workerFetchRef.handler!(
      "https://oracle-proxy.test/api/generator-shares/public?generatorId=adventure-generator",
    );
    expect(publicRes.status).toBe(200);
    const publicGallery = PublicShareGalleryResponseSchema.parse(
      await publicRes.json(),
    );
    const galleryItem = publicGallery.items.find((i) => i.shareId === shareId);
    expect(galleryItem?.metadata.adventureTopology).toEqual(
      parsedMeta.adventureTopology,
    );

    // Render /share/[shareId]/+page.svelte
    const { container } = render(SharePage, {
      props: { data: { shareId } },
    });

    await screen.findByTestId("share-spoiler-gate");
    const objective = await screen.findByTestId(
      "share-pitch-primary-objective",
    );
    await waitFor(() => {
      expect(
        objective.querySelector('[data-adventure-badge-group="clock"]'),
      ).toBeTruthy();
      expect(objective.querySelectorAll("table")).toHaveLength(0);
    });
    expect(objective.textContent).toContain("Length: 8 hours");
    expect(objective.textContent).toContain("Fastest route: 4 hours");

    // Pre-reveal DOM hides map, locations, discoveries, and GM canaries
    expect(screen.queryByTestId("adventure-scenario-map")).toBeNull();
    expect(
      container.querySelector('[data-adventure-badge-group="locations"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-adventure-badge-group="discoveries"]'),
    ).toBeNull();
    for (const canary of CANARIES) {
      expect(container.textContent).not.toContain(canary);
    }

    // Reveal GM material -> map + full badges + stripped tables, zero spoilers inside map/badges
    await fireEvent.click(
      screen.getByRole("button", { name: ADVENTURE_SPOILER_COPY.shareReveal }),
    );
    const revealed = await screen.findByTestId("share-adventure-revealed");
    await waitFor(() => {
      expect(
        within(revealed).getByTestId("adventure-scenario-map"),
      ).toBeTruthy();
      expect(
        revealed.querySelector('[data-adventure-badge-group="locations"]'),
      ).toBeTruthy();
      expect(
        revealed.querySelector('[data-adventure-badge-group="discoveries"]'),
      ).toBeTruthy();
      expect(revealed.querySelectorAll("table")).toHaveLength(0);
    });

    const mapHtml = within(revealed).getByTestId(
      "adventure-scenario-map",
    ).innerHTML;
    const badgesHtml = within(revealed).getByTestId(
      "adventure-summary-badges",
    ).innerHTML;
    for (const canary of CANARIES) {
      expect(mapHtml).not.toContain(canary);
      expect(badgesHtml).not.toContain(canary);
    }
    expect(badgesHtml).not.toContain("midpointCost");
    expect(within(revealed).getByText("Horizon sketch — Act 2")).toBeTruthy();
  });

  it("rejects tampered spoiler fields (400), >12 KiB topology (400), >64 KiB payload (413), and renders legacy #6420 shares cleanly", async () => {
    const basePayload = {
      generatorId: "adventure-generator",
      title: "Tamper Test",
      content: "# Tamper Test\n\nBody.",
      metadata: {
        description: "Body.",
        theme: "fantasy",
        generatorPath: "/generators/adventure-generator",
        adventureTopology: {
          hasTravelTimes: false,
          nodes: [
            {
              id: "loc-0",
              title: "Ash Pier",
              act: 1,
              tier: "entry",
              detailState: "detailed",
              isEntry: true,
              isCrucible: false,
              connectsTo: [],
            },
          ],
          edges: [],
          discoveries: [],
        },
      },
    };

    // 400 on injected spoiler key
    const tampered = structuredClone(basePayload);
    (
      tampered.metadata.adventureTopology as Record<string, unknown>
    ).hiddenTruth = "LEAK";
    const res400Spoiler = await workerFetchRef.handler!(
      "https://oracle-proxy.test/api/generator-shares",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(tampered),
      },
    );
    expect(res400Spoiler.status).toBe(400);

    // 400 on > 12 KiB topology
    const oversizedTopo = structuredClone(basePayload);
    oversizedTopo.metadata.adventureTopology.nodes = Array.from(
      { length: 12 },
      (_, idx) => ({
        id: `loc-${idx}`,
        title: `Node ${idx} ${"A".repeat(70)}`,
        act: 1,
        tier: "core" as const,
        detailState: "detailed" as const,
        isEntry: idx === 0,
        isCrucible: false,
        gatedBy: "G".repeat(80),
        connectsTo: Array.from(
          { length: 8 },
          (__, j) => `C${j}${"X".repeat(76)}`,
        ),
      }),
    );
    oversizedTopo.metadata.adventureTopology.discoveries = Array.from(
      { length: 12 },
      (_, idx) => ({
        id: `clue-${idx}`,
        title: `Clue ${idx} ${"D".repeat(70)}`,
        foundAt: Array.from({ length: 6 }, (__, j) => `F${j}${"Y".repeat(76)}`),
        opens: "O".repeat(80),
      }),
    ) as never;
    const res400Size = await workerFetchRef.handler!(
      "https://oracle-proxy.test/api/generator-shares",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(oversizedTopo),
      },
    );
    expect(res400Size.status).toBe(400);

    // 413 on > 64 KiB combined share payload (content <= maxContentLength, total share JSON > maxPayloadBytes)
    const res413 = await workerFetchRef.handler!(
      "https://oracle-proxy.test/api/generator-shares",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...basePayload,
          content: "X".repeat(GENERATOR_SHARE_LIMITS.maxContentLength - 64),
        }),
      },
    );
    expect(res413.status).toBe(413);

    // Legacy #6420 share without metadata.adventureTopology renders intact tables without error
    const output = buildContractOutput();
    const layout = getGeneratorDocumentLayout(output);
    const legacyCreate = await workerFetchRef.handler!(
      "https://oracle-proxy.test/api/generator-shares",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          generatorId: "adventure-generator",
          title: output.title,
          content: layout.content,
          metadata: {
            description: output.summary,
            theme: "fantasy",
            labels: output.labels,
            generatorPath: "/generators/adventure-generator",
          },
        }),
      },
    );
    expect(legacyCreate.status).toBe(201);
    const legacyBody = (await legacyCreate.json()) as {
      share: { shareId: string };
    };

    render(SharePage, {
      props: { data: { shareId: legacyBody.share.shareId } },
    });
    await screen.findByTestId("share-spoiler-gate");
    const legacyObjective = await screen.findByTestId(
      "share-pitch-primary-objective",
    );
    expect(legacyObjective.querySelectorAll("table").length).toBeGreaterThan(0);

    await fireEvent.click(
      screen.getByRole("button", { name: ADVENTURE_SPOILER_COPY.shareReveal }),
    );
    const revealed = await screen.findByTestId("share-adventure-revealed");
    expect(screen.queryByTestId("adventure-scenario-map")).toBeNull();
    expect(revealed.querySelectorAll("table").length).toBeGreaterThan(0);
  });
});
