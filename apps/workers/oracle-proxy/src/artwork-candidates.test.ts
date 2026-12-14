import { afterEach, describe, expect, it, vi } from "vitest";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { handleArtworkDemandRoute } from "./artwork-demand";
import worker from "./index";
import type { D1DatabaseLike } from "./answer-aggregates";
import type { Env } from "./env";

const migration = (name: string) =>
  readFileSync(new NodeURL(`../migrations/${name}`, import.meta.url), "utf8");
const databases: DatabaseSync[] = [];
afterEach(() => databases.splice(0).forEach((db) => db.close()));

function createD1(fail = false): D1DatabaseLike & { sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(":memory:");
  databases.push(sqlite);
  sqlite.exec(migration("0006_artwork_candidate_words.sql"));
  sqlite.exec(migration("0011_artwork_candidate_source.sql"));
  return {
    sqlite,
    prepare(query) {
      const stmt = sqlite.prepare(query);
      return {
        bind(...values) {
          return {
            async run() {
              if (fail) throw Error("D1 down");
              stmt.run(...(values as SQLInputValue[]));
              return { success: true };
            },
            async all<T>() {
              return {
                results: stmt.all(...(values as SQLInputValue[])) as T[],
              };
            },
          };
        },
      };
    },
  };
}

const path = "/api/artwork-demand/candidates";
const origin = "https://staging.codexcryptica.com";
const report = {
  protocol: 1,
  type: "npc",
  requestedGenre: "fantasy",
  words: ["scarred", "hooded"],
};
let today = "2026-12-01T10:00:00.000Z";

function setup(db = createD1()) {
  const limit = vi.fn(async () => ({ success: true }));
  const env = {
    GEMINI_API_KEY: "test",
    ANSWER_AGGREGATES: db,
    PUBLISH_WRITE_RATE_LIMITER: { limit },
  } as Env;
  const send = async (
    body: unknown,
    options: { from?: string; method?: string } = {},
  ) =>
    (await handleArtworkDemandRoute(
      new Request("https://worker.test" + path, {
        method: options.method ?? "POST",
        headers: { Origin: options.from ?? origin },
        body:
          options.method === "GET"
            ? undefined
            : typeof body === "string"
              ? body
              : JSON.stringify(body),
      }),
      env,
      path,
      { now: () => today },
    ))!;
  const rows = () =>
    (db as ReturnType<typeof createD1>).sqlite
      .prepare("select * from artwork_candidate_words order by word, day")
      .all();
  return { env, limit, send, rows };
}

describe("artwork candidate words endpoint", () => {
  it("upserts one count per word and starts a new row the next day", async () => {
    const { send, rows } = setup();
    expect(await (await send(report)).json()).toMatchObject({
      ok: true,
      protocol: 1,
      accepted: 2,
    });
    await send({ ...report, words: ["scarred"] });
    today = "2026-12-02T00:00:01.000Z";
    await send({ ...report, words: ["scarred"] });
    expect(rows()).toMatchObject([
      {
        word: "hooded",
        day: "2026-12-01",
        run_count: 1,
        environment: "staging",
        source: "unknown",
      },
      {
        word: "scarred",
        day: "2026-12-01",
        run_count: 2,
        genre: "fantasy",
        source: "unknown",
      },
      { word: "scarred", day: "2026-12-02", run_count: 1, source: "unknown" },
    ]);
    today = "2026-12-01T10:00:00.000Z";
  });

  it("persists tagged sources and upgrades source monotonically without downgrading", async () => {
    const { send, rows } = setup();
    await send({ ...report, words: ["auditor"] });
    await send({
      ...report,
      words: ["auditor", "aasimar"],
      sources: ["visual-cue", "ancestry"],
    });
    await send({
      ...report,
      words: ["auditor", "aasimar"],
      sources: ["role", "visual-cue"],
    });
    await send({
      ...report,
      words: ["auditor", "aasimar"],
    });
    expect(rows()).toMatchObject([
      { word: "aasimar", run_count: 3, source: "ancestry" },
      { word: "auditor", run_count: 4, source: "role" },
    ]);
  });

  it("upgrades existing 0006 rows safely when 0011 migration is applied", async () => {
    const sqlite = new DatabaseSync(":memory:");
    databases.push(sqlite);
    sqlite.exec(migration("0006_artwork_candidate_words.sql"));
    sqlite
      .prepare(
        "INSERT INTO artwork_candidate_words (word,type,genre,environment,day,run_count) VALUES (?,?,?,?,?,?)",
      )
      .run("auditor", "npc", "fantasy", "staging", "2026-12-01", 2);
    sqlite.exec(migration("0011_artwork_candidate_source.sql"));
    const before = sqlite
      .prepare("select word, run_count, source from artwork_candidate_words")
      .all();
    expect(before).toEqual([
      { word: "auditor", run_count: 2, source: "unknown" },
    ]);
    const db: D1DatabaseLike = {
      prepare(query) {
        const stmt = sqlite.prepare(query);
        return {
          bind(...values) {
            return {
              async run() {
                stmt.run(...(values as SQLInputValue[]));
                return { success: true };
              },
              async all<T>() {
                return {
                  results: stmt.all(...(values as SQLInputValue[])) as T[],
                };
              },
            };
          },
        };
      },
    };
    const { send } = setup(db as D1DatabaseLike & { sqlite: DatabaseSync });
    await send({ ...report, words: ["auditor"], sources: ["role"] });
    const after = sqlite
      .prepare("select word, run_count, source from artwork_candidate_words")
      .all();
    expect(after).toEqual([{ word: "auditor", run_count: 3, source: "role" }]);
  });

  it("drops known words silently and writes nothing for an empty report", async () => {
    const { send, rows } = setup();
    const response = await send({ ...report, words: ["elderly"] });
    expect(await response.json()).toMatchObject({ ok: true, accepted: 0 });
    expect(rows()).toEqual([]);
  });

  it("rejects an unknown origin, bad shapes and oversized bodies without writing", async () => {
    const { send, rows } = setup();
    expect((await send(report, { from: "https://evil.example" })).status).toBe(
      403,
    );
    expect(
      (await send(report, { from: "https://preview.codex-cryptica.pages.dev" }))
        .status,
    ).toBe(403);
    for (const bad of [
      { ...report, extra: 1 },
      { ...report, words: ["Bad Word"] },
      { ...report, sources: ["role"] },
      { ...report, sources: ["role", "bogus"] },
      { ...report, words: ["aaa", "bbb", "ccc", "ddd", "eee"] },
      { ...report, requestedGenre: "grimdark" },
      "not json",
    ])
      expect((await send(bad)).status).toBe(400);
    expect((await send({ ...report, pad: "x".repeat(600) })).status).toBe(413);
    expect(rows()).toEqual([]);
  });

  it("rate limits before any write and fails closed when unavailable", async () => {
    const { env, send, rows, limit } = setup();
    limit.mockResolvedValueOnce({ success: false });
    expect((await send(report)).status).toBe(429);
    expect(rows()).toEqual([]);
    expect(limit).toHaveBeenCalledWith({ key: "anonymous:candidates" });
    limit.mockRejectedValueOnce(Error("offline"));
    expect((await send(report)).status).toBe(503);
    delete env.PUBLISH_WRITE_RATE_LIMITER;
    expect((await send(report)).status).toBe(503);
    expect(rows()).toEqual([]);
  });

  it("never serves candidates publicly and reports a write failure as 500", async () => {
    expect((await setup().send(report, { method: "GET" })).status).toBe(405);
    expect((await setup(createD1(true)).send(report)).status).toBe(500);
  });

  it("an old Worker without the route rejects the request and never calls a model", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    // The old Worker has no handler, so the path reaches the Oracle fallback.
    const unrouted = "/api/artwork-demand/candidates-not-routed";
    const response = await worker.fetch(
      new Request("https://worker.test" + unrouted, {
        method: "POST",
        headers: { Origin: origin },
        body: JSON.stringify(report),
      }),
      { GEMINI_API_KEY: "test" } as Env,
      {} as ExecutionContext,
    );
    expect([400, 401, 404, 405]).toContain(response.status);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
