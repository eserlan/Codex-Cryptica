import { expect, it } from "bun:test";
import { Database, type SQLQueryBindings } from "bun:sqlite";
import { readFileSync } from "node:fs";
import {
  handleArtworkDemandGet,
  handleArtworkDemandRoute,
} from "../apps/workers/oracle-proxy/src/artwork-demand";
import type { D1DatabaseLike } from "../apps/workers/oracle-proxy/src/answer-aggregates";
import type { Env } from "../apps/workers/oracle-proxy/src/env";
import { classifyArtworkOutcome } from "../packages/adventure-artwork-engine/src/artwork-outcomes";
import { readyArtworkCatalogue } from "../packages/adventure-artwork-engine/src/demand-telemetry";
import { collectArtworkDemandPayloads } from "../packages/adventure-artwork-engine/src/demand-payload";
import { buildArtworkBacklog } from "../packages/adventure-artwork-engine/src/curation-backlog";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";

const now = () => "2026-11-24T00:00:00.000Z";

function disposableD1(sqlite: Database): D1DatabaseLike {
  for (const name of [
    "0002_artwork_cue_demand.sql",
    "0003_artwork_demand_versions.sql",
    "0004_artwork_demand_outcomes.sql",
  ]) {
    sqlite.exec(
      readFileSync(
        new URL(
          `../apps/workers/oracle-proxy/migrations/${name}`,
          import.meta.url,
        ),
        "utf8",
      ),
    );
  }
  return {
    prepare(query) {
      const stmt = sqlite.prepare(query);
      return {
        bind(...values) {
          return {
            async run() {
              stmt.run(...(values as SQLQueryBindings[]));
              return { success: true };
            },
            async all<T>() {
              return {
                results: stmt.all(...(values as SQLQueryBindings[])) as T[],
              };
            },
          };
        },
      };
    },
  };
}
async function post(db: D1DatabaseLike, body: unknown) {
  const path = "/api/artwork-demand/v3";
  return handleArtworkDemandRoute(
    new Request(`https://oracle-proxy.test${path}`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
    { ANSWER_AGGREGATES: db, GEMINI_API_KEY: "test" } as Env,
    path,
    { now },
  );
}
async function get(db: D1DatabaseLike, query: string) {
  return handleArtworkDemandGet(
    new Request(`https://oracle-proxy.test/api/artwork-demand?${query}`),
    { ANSWER_AGGREGATES: db, GEMINI_API_KEY: "test" } as Env,
  );
}
it("replays classified GET rows from disposable D1 into a deterministic curation report", async () => {
  const catalogue = await readyArtworkCatalogue(seedArtwork);
  if (catalogue.status !== "ready") throw new Error("fixture");
  const sqlite = new Database(":memory:");
  try {
    const db = disposableD1(sqlite);
    const assessment = classifyArtworkOutcome({
      type: "monster",
      genre: "fantasy",
      primaryCues: ["wolf"],
      unmapped: false,
      selection: { source: "none" },
    });
    const [payload] = collectArtworkDemandPayloads(
      {
        genre: "fantasy",
        place: null,
        npcs: [],
        monsters: [{ cues: ["wolf"], match: null, assessment }],
      },
      catalogue,
    );
    expect(payload).toMatchObject({
      type: "monster",
      gap: "catalogue-gap",
      displayStatus: "not-observed",
    });
    for (let i = 0; i < 5; i++)
      expect((await post(db, payload))?.status).toBe(200);
    const response = await get(
      db,
      "source=versioned&status=all&displayStatus=not-observed",
    );
    const exported = (await response.json()) as { items: unknown[] };
    expect(exported.items).toHaveLength(1);
    const report = buildArtworkBacklog(exported.items, seedArtwork, catalogue);
    expect(report.proposals).toEqual([
      expect.objectContaining({
        archetype: "wolf",
        action: "generate",
        coverableObservations: 5,
        lastSeenAt: now(),
      }),
    ]);
    expect(
      buildArtworkBacklog(
        [...exported.items, ...exported.items],
        seedArtwork,
        catalogue,
      ),
    ).toEqual(report);
    expect(await (await get(db, "source=versioned&status=all")).json()).toEqual(
      exported,
    );
    expect(
      sqlite
        .prepare("SELECT SUM(hit_count) AS count FROM artwork_cue_demand")
        .get(),
    ).toMatchObject({ count: 5 });
  } finally {
    sqlite.close();
  }
});
