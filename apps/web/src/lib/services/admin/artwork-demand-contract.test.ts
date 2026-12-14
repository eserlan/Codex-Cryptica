import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { parseCatalogue } from "@codex/adventure-artwork-engine";
import {
  buildArtworkBacklog,
  prepareArtworkDemand,
  rankPreparedDemand,
  readyArtworkCatalogue,
} from "@codex/adventure-artwork-engine/curation";
import { ARTWORK_MATCHER_VERSION } from "@codex/adventure-artwork-engine/demand";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { handleAdminArtworkDemand } from "../../../../../workers/oracle-proxy/src/admin-artwork-demand";
import { ArtworkCurationService } from "./artwork-curation";

const MIGRATIONS = [
  "0002_artwork_cue_demand.sql",
  "0003_artwork_demand_versions.sql",
  "0004_artwork_demand_outcomes.sql",
  "0005_artwork_demand_origin.sql",
  "0007_artwork_demand_vocabulary.sql",
] as const;

function createSqliteD1() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of MIGRATIONS) {
    sqlite.exec(
      readFileSync(
        new URL(
          `../../../../../workers/oracle-proxy/migrations/${name}`,
          import.meta.url,
        ),
        "utf8",
      ),
    );
  }
  const db = {
    prepare: (query: string) => ({
      bind: (...values: unknown[]) => ({
        run: async () => ({ success: true }),
        all: async <T>() => ({
          results: sqlite
            .prepare(query)
            .all(...(values as SQLInputValue[])) as T[],
        }),
      }),
    }),
  };
  return { sqlite, db };
}

function createContractService(
  db: ReturnType<typeof createSqliteD1>["db"],
): ArtworkCurationService {
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) =>
    handleAdminArtworkDemand(new Request(input, init), {
      ANSWER_AGGREGATES: db,
      BUCKET: { get: async () => null } as never,
    });
  return new ArtworkCurationService(
    fetchImpl as unknown as typeof fetch,
    "https://worker.test",
  );
}

describe("artwork demand cross-layer contract (D1 -> Worker -> Client Service -> Engine)", () => {
  it("preserves unmet demand, matcher exclusions, and full totals across D1, Worker, Service, and Engine under >5,000 exact+delivery rows", async () => {
    const assets = parseCatalogue(seedArtwork);
    const catalogue = await readyArtworkCatalogue(assets);
    if (catalogue.status !== "ready") throw new Error("catalogue");

    const { sqlite, db } = createSqliteD1();
    try {
      const insertV4 = sqlite.prepare(
        `INSERT INTO artwork_cue_demand_v4 (
          signature,type,genre,known_cues,unmapped_cues,demographic_cues,matched_asset_id,
          hit_count,last_seen_at,catalogue_version,matcher_version,resolution_status,
          outcome,gap,candidate_quality,selection_source,selected_asset_type,display_status,
          origin,signal_kind,requested_genre,matched_genre,environment
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      );
      const insertLegacy = sqlite.prepare(
        `INSERT INTO artwork_cue_demand (
          signature,type,genre,known_cues,unmapped_cues,demographic_cues,matched_asset_id,
          hit_count,last_seen_at,catalogue_version,matcher_version,resolution_status,
          outcome,gap,candidate_quality,selection_source,selected_asset_type,display_status
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      );
      const exactAsset = assets.find((asset) => asset.type === "npc")!;
      const sig = (prefix: string, i: number) =>
        `${prefix}${i.toString(16).padStart(64 - prefix.length, "0")}`;

      sqlite.exec("BEGIN");
      try {
        // 5,020 high-volume exact rows.
        for (let i = 0; i < 5020; i++) {
          insertV4.run(
            sig("1", i),
            "npc",
            exactAsset.genres[0]!,
            JSON.stringify(exactAsset.primaryCues.slice(0, 2)),
            "[]",
            JSON.stringify(exactAsset.demographicCues ?? []),
            exactAsset.id,
            100 + (i % 50),
            "2026-12-01T10:00:00.000Z",
            catalogue.catalogueVersion,
            ARTWORK_MATCHER_VERSION,
            "catalogue-match",
            "exact",
            "none",
            "exact",
            "catalogue",
            "npc",
            "not-observed",
            "public-generator",
            "generated",
            exactAsset.genres[0]!,
            exactAsset.genres[0]!,
            "production",
          );
        }
        // High-volume delivery rows (excluded from rows, retained in totals.delivered).
        insertV4.run(
          sig("2", 1),
          "npc",
          exactAsset.genres[0]!,
          JSON.stringify(exactAsset.primaryCues.slice(0, 2)),
          "[]",
          "[]",
          exactAsset.id,
          9500,
          "2026-12-01T10:00:00.000Z",
          catalogue.catalogueVersion,
          ARTWORK_MATCHER_VERSION,
          "catalogue-match",
          "exact",
          "none",
          "exact",
          "catalogue",
          "npc",
          "loaded",
          "adventure",
          "encountered",
          exactAsset.genres[0]!,
          exactAsset.genres[0]!,
          "production",
        );
        // Current-matcher unmet demand row (low hit count).
        insertV4.run(
          sig("3", 1),
          "npc",
          "pirate",
          JSON.stringify(["human", "official"]),
          "[]",
          JSON.stringify(["adult", "female"]),
          null,
          7,
          "2026-12-06T14:00:00.000Z",
          catalogue.catalogueVersion,
          ARTWORK_MATCHER_VERSION,
          "no-match",
          "catalogue-gap",
          "catalogue-gap",
          "none",
          "none",
          null,
          "not-observed",
          "public-generator",
          "generated",
          "pirate",
          null,
          "production",
        );
        // Older-matcher unmet demand row (excluded from Proposals, ranked in Unmet demand).
        insertV4.run(
          sig("4", 1),
          "npc",
          "pirate",
          JSON.stringify(["human", "merchant"]),
          "[]",
          JSON.stringify(["adult", "male"]),
          null,
          5,
          "2026-12-05T14:00:00.000Z",
          catalogue.catalogueVersion,
          ARTWORK_MATCHER_VERSION - 1,
          "no-match",
          "catalogue-gap",
          "catalogue-gap",
          "none",
          "none",
          null,
          "not-observed",
          "adventure",
          "encountered",
          "pirate",
          null,
          "production",
        );
        // Legacy unclassified row.
        insertLegacy.run(
          sig("5", 1),
          "npc",
          "fantasy",
          JSON.stringify(["smith"]),
          "[]",
          "[]",
          null,
          11,
          "2026-11-20T10:00:00.000Z",
          null,
          null,
          "legacy",
          "unclassified",
          null,
          null,
          null,
          null,
          null,
        );
        sqlite.exec("COMMIT");
      } catch (cause) {
        sqlite.exec("ROLLBACK");
        throw cause;
      }

      const service = createContractService(db);
      const demand = await service.demand("admin");
      expect(demand.items).toHaveLength(5000);
      expect(demand.truncated).toBe(true);
      expect(demand.unmetTruncated).toBe(false);
      expect(demand.totals).toMatchObject({
        encountered: 5,
        unknown: 11,
        delivered: 9500,
      });

      const backlog = buildArtworkBacklog(demand.items, assets, catalogue);
      expect(backlog.proposals.map((proposal) => proposal.archetype)).toContain(
        "official",
      );
      expect(backlog.summary.matcherExclusion).toEqual({
        staleMatcherRows: 1,
        staleMatcherObservations: 5,
        staleMatcherVersions: [ARTWORK_MATCHER_VERSION - 1],
        legacyRows: 1,
        legacyObservations: 11,
      });

      const prepared = prepareArtworkDemand(demand.items, assets, catalogue);
      expect(prepared.matcherVersions).toEqual([
        ARTWORK_MATCHER_VERSION - 1,
        ARTWORK_MATCHER_VERSION,
      ]);
      expect(prepared.matcherBreakdown).toMatchObject({
        currentVersion: ARTWORK_MATCHER_VERSION,
        olderRows: 1,
        olderObservations: 5,
        olderVersions: [ARTWORK_MATCHER_VERSION - 1],
      });

      const olderOnly = rankPreparedDemand(prepared, {
        filters: { matcherVersion: ARTWORK_MATCHER_VERSION - 1 },
      });
      expect(olderOnly.top.map((item) => item.key)).toEqual([
        "npc:pirate:adult+human+male+merchant",
      ]);
      expect(olderOnly.totals.observations).toEqual({
        generated: 0,
        encountered: 5,
        total: 5,
      });
    } finally {
      sqlite.close();
    }
  });

  it("propagates unmetTruncated=true across D1 -> Worker -> Service when unmet rows exceed 5,000", async () => {
    const assets = parseCatalogue(seedArtwork);
    const catalogue = await readyArtworkCatalogue(assets);
    if (catalogue.status !== "ready") throw new Error("catalogue");

    const { sqlite, db } = createSqliteD1();
    try {
      const insertV4 = sqlite.prepare(
        `INSERT INTO artwork_cue_demand_v4 (
          signature,type,genre,known_cues,unmapped_cues,demographic_cues,matched_asset_id,
          hit_count,last_seen_at,catalogue_version,matcher_version,resolution_status,
          outcome,gap,candidate_quality,selection_source,selected_asset_type,display_status,
          origin,signal_kind,requested_genre,matched_genre,environment
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      );
      const sig = (i: number) => i.toString(16).padStart(64, "0");

      sqlite.exec("BEGIN");
      try {
        for (let i = 1; i <= 5003; i++) {
          insertV4.run(
            sig(i),
            "npc",
            "pirate",
            JSON.stringify(["human", "official"]),
            "[]",
            "[]",
            null,
            i,
            "2026-12-06T14:00:00.000Z",
            catalogue.catalogueVersion,
            ARTWORK_MATCHER_VERSION,
            "no-match",
            "catalogue-gap",
            "catalogue-gap",
            "none",
            "none",
            null,
            "not-observed",
            "public-generator",
            "generated",
            "pirate",
            null,
            "production",
          );
        }
        sqlite.exec("COMMIT");
      } catch (cause) {
        sqlite.exec("ROLLBACK");
        throw cause;
      }

      const service = createContractService(db);
      const demand = await service.demand("admin");
      expect(demand.items).toHaveLength(5000);
      expect(demand.truncated).toBe(true);
      expect(demand.unmetTruncated).toBe(true);
      expect(
        (demand.items[0] as { observationCount: number }).observationCount,
      ).toBe(5003);
    } finally {
      sqlite.close();
    }
  });
});
