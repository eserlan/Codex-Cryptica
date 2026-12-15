import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { handleArtworkGapsRoute } from "../artwork-gaps";
import type { Env } from "../env";

function createDb() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    readFileSync(
      new URL("../../migrations/0013_artwork_gaps.sql", import.meta.url),
      "utf8",
    ),
  );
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
  return { sqlite, db };
}

function makeEnv(db: ReturnType<typeof createDb>["db"]): Env {
  return {
    GEMINI_API_KEY: "test",
    ANSWER_AGGREGATES: db,
  };
}

describe("POST /api/artwork-gaps (#5977)", () => {
  it("inserts a gap and increments hits on duplicate while preserving resolved/ignored status", async () => {
    const { sqlite, db } = createDb();
    try {
      const env = makeEnv(db);
      let tick = 0;
      const deps = {
        now: () => `2026-12-15T00:0${tick++}:00.000Z`,
      };
      const payload = {
        genre: "fantasy",
        type: "npc",
        requestedCues: ["farmer", "human"],
        demographicCues: ["female", "adult"],
        outcome: "missing",
        identityHints: { nationality: ["filipino"], complexion: "olive" },
      };

      const first = await handleArtworkGapsRoute(
        new Request("https://worker.test/api/artwork-gaps", {
          method: "POST",
          headers: {
            Origin: "https://codexcryptica.com",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        }),
        env,
        "/api/artwork-gaps",
        deps,
      );
      expect(first?.status).toBe(200);
      const firstBody = (await first!.json()) as {
        ok: boolean;
        gapKey: string;
        environment: string;
      };
      expect(firstBody.ok).toBe(true);
      expect(firstBody.environment).toBe("production");

      // Mark resolved in D1; subsequent repeat must increment hits without reopening.
      sqlite
        .prepare(
          "UPDATE artwork_gaps SET status = 'resolved' WHERE gap_key = ?",
        )
        .run(firstBody.gapKey);

      const second = await handleArtworkGapsRoute(
        new Request("https://worker.test/api/artwork-gaps", {
          method: "POST",
          headers: {
            Origin: "https://www.codexcryptica.com",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            ...payload,
            requestedCues: ["human", "farmer"],
            demographicCues: ["adult", "female"],
          }),
        }),
        env,
        "/api/artwork-gaps",
        deps,
      );
      expect(second?.status).toBe(200);
      const secondBody = (await second!.json()) as { gapKey: string };
      expect(secondBody.gapKey).toBe(firstBody.gapKey);

      const row = sqlite
        .prepare("SELECT * FROM artwork_gaps WHERE gap_key = ?")
        .get(firstBody.gapKey) as Record<string, unknown>;
      expect(row.hits).toBe(2);
      expect(row.status).toBe("resolved");
      expect(row.first_seen_at).toBe("2026-12-15T00:00:00.000Z");
      expect(row.last_seen_at).toBe("2026-12-15T00:01:00.000Z");
      expect(row.requested_cues).toBe('["farmer","human"]');
    } finally {
      sqlite.close();
    }
  });

  it("rejects disallowed origins (403), invalid payloads (400), oversized bodies (413), and rate-limited requests (429)", async () => {
    const { sqlite, db } = createDb();
    try {
      const env = makeEnv(db);
      const badOrigin = await handleArtworkGapsRoute(
        new Request("https://worker.test/api/artwork-gaps", {
          method: "POST",
          headers: { Origin: "https://evil.example" },
          body: JSON.stringify({
            genre: "fantasy",
            type: "npc",
            requestedCues: ["farmer"],
            outcome: "missing",
          }),
        }),
        env,
        "/api/artwork-gaps",
      );
      expect(badOrigin?.status).toBe(403);

      const badCue = await handleArtworkGapsRoute(
        new Request("https://worker.test/api/artwork-gaps", {
          method: "POST",
          headers: { Origin: "https://staging.codexcryptica.com" },
          body: JSON.stringify({
            genre: "fantasy",
            type: "npc",
            requestedCues: ["Farmer John!"],
            outcome: "missing",
          }),
        }),
        env,
        "/api/artwork-gaps",
      );
      expect(badCue?.status).toBe(400);

      const oversized = await handleArtworkGapsRoute(
        new Request("https://worker.test/api/artwork-gaps", {
          method: "POST",
          headers: { Origin: "https://staging.codexcryptica.com" },
          body: JSON.stringify({
            genre: "fantasy",
            type: "npc",
            requestedCues: ["farmer"],
            outcome: "missing",
            pad: "x".repeat(2500),
          }),
        }),
        env,
        "/api/artwork-gaps",
      );
      expect(oversized?.status).toBe(413);

      const rateLimited = await handleArtworkGapsRoute(
        new Request("https://worker.test/api/artwork-gaps", {
          method: "POST",
          headers: { Origin: "https://staging.codexcryptica.com" },
          body: JSON.stringify({
            genre: "fantasy",
            type: "npc",
            requestedCues: ["farmer"],
            outcome: "missing",
          }),
        }),
        {
          ...env,
          PUBLISH_WRITE_RATE_LIMITER: {
            limit: async () => ({ success: false }),
          },
        },
        "/api/artwork-gaps",
      );
      expect(rateLimited?.status).toBe(429);
    } finally {
      sqlite.close();
    }
  });
});
