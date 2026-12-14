import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import type { AdminArtworkEnv } from "../admin-artwork";
import { handleAdminArtworkCandidates } from "../admin-artwork-candidates";
import { handleAdminRoutes } from "../admin-routes";
import { Bucket } from "./r2-memory-bucket";

const TOKEN = "admin-secret";
const open: DatabaseSync[] = [];
afterEach(() => open.splice(0).forEach((db) => db.close()));

function setup() {
  const sqlite = new DatabaseSync(":memory:");
  open.push(sqlite);
  for (const name of [
    "0006_artwork_candidate_words.sql",
    "0011_artwork_candidate_source.sql",
  ]) {
    sqlite.exec(
      readFileSync(
        new URL(`../../migrations/${name}`, import.meta.url),
        "utf8",
      ),
    );
  }
  const db = {
    prepare: (query: string) => {
      const stmt = sqlite.prepare(query);
      return {
        bind: (...values: unknown[]) => ({
          run: async () => {
            stmt.run(...(values as SQLInputValue[]));
            return { success: true };
          },
          all: async <T>() => ({
            results: stmt.all(...(values as SQLInputValue[])) as T[],
          }),
        }),
      };
    },
  };
  const env = {
    BUCKET: new Bucket(),
    CLOUD_BACKUP_ADMIN_TOKEN: TOKEN,
    ANSWER_AGGREGATES: db,
  } as unknown as AdminArtworkEnv & { BUCKET: Bucket };
  const seed = (
    word: string,
    day: string,
    runs: number,
    extra: {
      type?: string;
      genre?: string;
      environment?: string;
      source?: string;
    } = {},
  ) =>
    sqlite
      .prepare(
        "INSERT INTO artwork_candidate_words (word,type,genre,environment,day,run_count,source) VALUES (?,?,?,?,?,?,?)",
      )
      .run(
        word,
        extra.type ?? "npc",
        extra.genre ?? "fantasy",
        extra.environment ?? "production",
        day,
        runs,
        extra.source ?? "unknown",
      );
  return { sqlite, env, seed };
}

async function call(
  env: AdminArtworkEnv,
  method: string,
  path: string,
  json?: unknown,
  auth = TOKEN,
) {
  const url = new URL(`https://example.test${path}`);
  const response = await handleAdminRoutes(
    new Request(url, {
      method,
      headers: { Authorization: `Bearer ${auth}` },
      body: json === undefined ? undefined : JSON.stringify(json),
    }),
    env,
    url.pathname,
  );
  const text = await response!.text();
  return { status: response!.status, body: text ? JSON.parse(text) : null };
}
const list = (env: AdminArtworkEnv, query = "") =>
  call(env, "GET", "/api/admin/artwork/candidates" + query);
const audit = (env: { BUCKET: Bucket }) =>
  [...env.BUCKET.store.entries()]
    .filter(([key]) => key.startsWith("moderation/audit/"))
    .map(([, value]) => JSON.parse(String(value.body)));
const today = new Date().toISOString().slice(0, 10);
const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

describe("admin artwork candidates: threshold", () => {
  it("returns a word with 5 runs on 2 days, and not 4 runs or 1 day", async () => {
    const { env, seed } = setup();
    seed("scarred", yesterday, 2);
    seed("scarred", today, 3);
    seed("hooded", yesterday, 1);
    seed("hooded", today, 3); // 4 runs on 2 days
    seed("tattooed", today, 9); // 1 day
    const { status, body } = await list(env);
    expect(status).toBe(200);
    expect(body.threshold).toEqual({ minRuns: 5, minDays: 2 });
    expect(body.structuredThreshold).toEqual({ minRuns: 1, minDays: 1 });
    expect(body.items.map((item: any) => item.word)).toEqual(["scarred"]);
    expect(body.items[0]).toMatchObject({ runs: 5, days: 2, decision: null });
    expect(JSON.stringify(body)).not.toContain("hooded");
    expect(JSON.stringify(body)).not.toContain("tattooed");
  });

  it("surfaces 1-run/1-day role and ancestry candidates while hiding sub-threshold visual-cue and unknown candidates", async () => {
    const { env, seed } = setup();
    seed("quartermaster", today, 1, {
      source: "role",
      environment: "staging",
    });
    seed("genasi", today, 1, { source: "ancestry" });
    seed("frostbitten", today, 1, { source: "visual-cue" });
    seed("tarnished", yesterday, 1, { source: "visual-cue" });
    seed("tarnished", today, 3, { source: "visual-cue" }); // 4 runs on 2 days
    seed("runed", today, 5, { source: "visual-cue" }); // 5 runs on 1 day
    seed("legacied", today, 1, { source: "unknown" });
    seed("legacied-four", yesterday, 2, { source: "unknown" });
    seed("legacied-four", today, 2, { source: "unknown" }); // 4 runs on 2 days
    seed("legacied-oneday", today, 5, { source: "unknown" }); // 5 runs on 1 day

    const all = await list(env);
    expect(all.status).toBe(200);
    expect(all.body.structuredThreshold).toEqual({ minRuns: 1, minDays: 1 });
    expect(all.body.threshold).toEqual({ minRuns: 5, minDays: 2 });
    expect(
      all.body.items.map((item: any) => ({
        word: item.word,
        source: item.source,
        runs: item.runs,
        days: item.days,
      })),
    ).toEqual([
      { word: "quartermaster", source: "role", runs: 1, days: 1 },
      { word: "genasi", source: "ancestry", runs: 1, days: 1 },
    ]);

    expect(
      (await list(env, "?source=role")).body.items.map(
        (item: any) => item.word,
      ),
    ).toEqual(["quartermaster"]);
    expect(
      (await list(env, "?source=ancestry")).body.items.map(
        (item: any) => item.word,
      ),
    ).toEqual(["genasi"]);
    expect(
      (await list(env, "?source=structured")).body.items.map(
        (item: any) => item.word,
      ),
    ).toEqual(["quartermaster", "genasi"]);
    expect((await list(env, "?source=visual-cue")).body.items).toEqual([]);
    expect((await list(env, "?source=unknown")).body.items).toEqual([]);
    expect(
      (await list(env, "?environment=staging")).body.items.map(
        (item: any) => item.word,
      ),
    ).toEqual(["quartermaster"]);
  });

  it("sums across type, genre and environment and filters by environment", async () => {
    const { env, seed } = setup();
    seed("scarred", yesterday, 2, { environment: "production" });
    seed("scarred", today, 3, {
      environment: "staging",
      type: "monster",
      genre: "horror",
    });
    let { body } = await list(env);
    expect(body.items[0]).toMatchObject({ runs: 5, days: 2 });
    expect(body.items[0].slices).toHaveLength(2);
    ({ body } = await list(env, "?environment=staging"));
    // Qualified across environments, then shown with its staging slice only.
    expect(body.items.map((item: any) => item.word)).toEqual(["scarred"]);
    expect(body.items[0]).toMatchObject({ runs: 5, days: 2 });
    expect(body.items[0].slices).toEqual([
      {
        type: "monster",
        genre: "horror",
        environment: "staging",
        source: "unknown",
        runs: 3,
      },
    ]);
    seed("veiled", yesterday, 2, { environment: "staging" });
    seed("veiled", today, 3, { environment: "staging" });
    ({ body } = await list(env, "?environment=production"));
    expect(body.items.map((item: any) => item.word)).toEqual(["scarred"]);
    expect((await list(env, "?environment=nope")).status).toBe(400);
  });

  it("purges rows older than the retention window on read", async () => {
    const { env, seed, sqlite } = setup();
    seed("ancient", "2020-01-01", 9);
    seed("scarred", today, 5);
    await list(env);
    expect(
      sqlite.prepare("select word from artwork_candidate_words").all(),
    ).toEqual([{ word: "scarred" }]);
    const now = () => new Date("2026-12-01T00:00:00Z");
    seed("old", "2026-05-01", 3);
    await handleAdminArtworkCandidates(
      new Request("https://x.test/api/admin/artwork/candidates"),
      env,
      now,
    );
    expect(
      sqlite
        .prepare(
          "select count(*) as n from artwork_candidate_words where word='old'",
        )
        .get(),
    ).toEqual({ n: 0 });
  });

  it("handles 200 words with one bound parameter", async () => {
    const { env, seed } = setup();
    for (let i = 0; i < 200; i += 1) {
      const word =
        "w" +
        String.fromCharCode(97 + (i % 26)) +
        String.fromCharCode(97 + Math.floor(i / 26)) +
        "x";
      seed(word, yesterday, 3);
      seed(word, today, 3);
    }
    const { body } = await list(env);
    expect(body.items).toHaveLength(200);
    expect(body.truncated).toBe(false);
    expect(body.items.every((item: any) => item.slices.length === 1)).toBe(
      true,
    );
  });

  it("prioritises structured roles and ancestries before LIMIT 201 and filters by source", async () => {
    const { env, seed } = setup();
    for (let i = 0; i < 205; i += 1) {
      const word =
        "v" +
        String.fromCharCode(97 + (i % 26)) +
        String.fromCharCode(97 + Math.floor(i / 26)) +
        "q";
      seed(word, yesterday, 50, { source: "visual-cue" });
      seed(word, today, 49, { source: "visual-cue" });
    }
    seed("auditor", yesterday, 2, { source: "role" });
    seed("auditor", today, 3, { source: "unknown" });
    seed("aasimar", yesterday, 3, { source: "ancestry" });
    seed("aasimar", today, 3, { source: "ancestry" });
    seed("legacy", yesterday, 4, { source: "unknown" });
    seed("legacy", today, 4, { source: "unknown" });

    const all = await list(env);
    expect(all.status).toBe(200);
    expect(all.body.truncated).toBe(true);
    expect(all.body.items[0]).toMatchObject({
      word: "aasimar",
      source: "ancestry",
      runs: 6,
    });
    expect(all.body.items[1]).toMatchObject({
      word: "auditor",
      source: "role",
      runs: 5,
    });
    expect(all.body.items[0].slices[0].source).toBe("ancestry");
    expect(all.body.items[1].slices[0].source).toBe("role");

    expect(
      (await list(env, "?source=structured")).body.items.map(
        (item: any) => item.word,
      ),
    ).toEqual(["aasimar", "auditor"]);
    expect(
      (await list(env, "?source=role")).body.items.map(
        (item: any) => item.word,
      ),
    ).toEqual(["auditor"]);
    expect(
      (await list(env, "?source=ancestry")).body.items.map(
        (item: any) => item.word,
      ),
    ).toEqual(["aasimar"]);
    expect(
      (await list(env, "?source=unknown")).body.items.map(
        (item: any) => item.word,
      ),
    ).toEqual(["legacy"]);
    expect((await list(env, "?source=visual-cue")).body.items).toHaveLength(
      200,
    );
    expect((await list(env, "?source=bogus")).status).toBe(400);
  });
});

describe("admin artwork candidates: decisions", () => {
  it("ignores, lists by view, adds, resets, and audits each", async () => {
    const { env, seed } = setup();
    seed("scarred", yesterday, 3);
    seed("scarred", today, 3);
    const put = (decision: unknown, word = "scarred") =>
      call(env, "PUT", "/api/admin/artwork/candidates/decision", {
        word,
        decision,
      });
    expect((await put("ignored")).body).toEqual({
      word: "scarred",
      decision: "ignored",
    });
    expect((await list(env)).body.items).toEqual([]);
    expect((await list(env, "?view=ignored")).body.items[0].decision).toBe(
      "ignored",
    );
    await put("added");
    expect((await list(env, "?view=added")).body.items).toHaveLength(1);
    expect((await list(env, "?view=ignored")).body.items).toEqual([]);
    await put(null);
    expect((await list(env)).body.items).toHaveLength(1);
    expect(
      audit(env)
        .map((entry) => entry.action)
        .sort(),
    ).toEqual([
      "artwork.candidate-add",
      "artwork.candidate-ignore",
      "artwork.candidate-reset",
    ]);
    expect(audit(env)[0].target).toMatchObject({ kind: "artwork" });
  });

  it("rejects an invalid word or decision and an oversized body without writing", async () => {
    const { env, sqlite } = setup();
    const url = "/api/admin/artwork/candidates/decision";
    for (const bad of [
      { word: "Two Words", decision: "ignored" },
      { word: "scarred", decision: "banned" },
      { word: "scarred" },
      { word: "x".repeat(300), decision: "ignored" },
    ])
      expect((await call(env, "PUT", url, bad)).status).toBeGreaterThanOrEqual(
        400,
      );
    expect(
      sqlite
        .prepare("select count(*) as n from artwork_candidate_word_decisions")
        .get(),
    ).toEqual({ n: 0 });
    expect(audit(env)).toEqual([]);
  });

  it("answers 404 without the admin token and never audits", async () => {
    const { env } = setup();
    expect(
      (
        await call(
          env,
          "GET",
          "/api/admin/artwork/candidates",
          undefined,
          "wrong",
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await call(
          env,
          "PUT",
          "/api/admin/artwork/candidates/decision",
          { word: "scarred", decision: "ignored" },
          "wrong",
        )
      ).status,
    ).toBe(404);
    expect(audit(env)).toEqual([]);
  });
});
