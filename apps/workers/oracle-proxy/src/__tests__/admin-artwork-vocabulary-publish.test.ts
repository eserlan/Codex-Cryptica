import { describe, expect, it } from "vitest";
import { handleArtworkVocabularyRoute } from "../artwork-vocabulary";
import {
  REVIEWER,
  addScarred,
  auditEntries,
  call,
  setup,
  tagGuards,
} from "./vocabulary-admin-fixtures";

type Fixture = ReturnType<typeof setup>;

const publish = (
  { env }: Fixture,
  environment: "staging" | "prod",
  source: "draft" | number,
  expectedPointer: string | null = null,
  extra: object = {},
) =>
  call(env, "POST", "/publish", {
    environment,
    source,
    expectedPointer,
    reviewer: REVIEWER,
    ...extra,
  });
const rollback = (
  { env }: Fixture,
  environment: "staging" | "prod",
  release: number | "bundled",
  expectedPointer: string | null,
) =>
  call(env, "POST", "/rollback", {
    environment,
    release,
    expectedPointer,
    reviewer: REVIEWER,
  });

async function drafted() {
  const fixture = setup();
  await addScarred(fixture.env);
  await tagGuards(fixture.env);
  return fixture;
}

const pointer = (f: Fixture, name: "staging" | "prod") => {
  const object = f.bucket.store.get(`artwork-vocabulary/active-${name}.json`);
  return object ? JSON.parse(String(object.body)) : null;
};
const publicRead = async (f: Fixture, name: string) => {
  const response = await handleArtworkVocabularyRoute(
    new Request(`https://example.test/api/artwork-vocabulary?env=${name}`),
    f.env as never,
    "/api/artwork-vocabulary",
  );
  return { status: response!.status, body: await response!.json() };
};

describe("vocabulary publish", () => {
  it("publishes the draft to staging: snapshot, release row, pointer, event and audit", async () => {
    const f = await drafted();
    const result = await publish(f, "staging", "draft");
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ environment: "staging", release: 1 });
    const { fingerprint } = result.body;
    const snapshot = JSON.parse(
      String(
        f.bucket.store.get(`artwork-vocabulary/snapshots/${fingerprint}.json`)!
          .body,
      ),
    );
    expect(snapshot).toMatchObject({
      schemaVersion: 2,
      label: "admin-r1",
      fingerprint,
    });
    expect(JSON.stringify(snapshot)).not.toContain(REVIEWER);
    expect(pointer(f, "staging")).toMatchObject({ fingerprint, recent: [] });
    expect(
      f.sqlite
        .prepare(
          "SELECT release, fingerprint, created_by FROM artwork_vocabulary_releases",
        )
        .all(),
    ).toEqual([{ release: 1, fingerprint, created_by: REVIEWER }]);
    expect(
      f.sqlite
        .prepare(
          "SELECT environment, action, release, by FROM artwork_vocabulary_events",
        )
        .all(),
    ).toEqual([
      { environment: "staging", action: "publish", release: 1, by: REVIEWER },
    ]);
    expect(
      auditEntries(f.bucket).find(
        (e) => e.action === "artwork.release-publish",
      ),
    ).toMatchObject({
      actor: REVIEWER,
      target: { id: "release:1@staging" },
    });
    // The public endpoint serves it with no reviewer name.
    const served = await publicRead(f, "staging");
    expect(served.status).toBe(200);
    expect(JSON.stringify(served.body)).not.toContain("Mira");
  });

  it("refuses an invalid draft with the issues and writes nothing", async () => {
    const f = setup();
    // Direct D1 row with two facets bypasses edit-time checks.
    f.sqlite
      .prepare(
        "INSERT INTO artwork_vocabulary_words (word,facets,synonyms,status,origin,seq,updated_at,updated_by) VALUES ('twofold','[\"feature\",\"mood\"]','[]','active','admin',1,'t','x')",
      )
      .run();
    const result = await publish(f, "staging", "draft");
    expect(result.status).toBe(400);
    expect(result.body.error.issues.map((i: any) => i.code)).toContain(
      "facet-count",
    );
    expect(
      [...f.bucket.store.keys()].filter((k) => k.includes("snapshots")),
    ).toEqual([]);
    expect(pointer(f, "staging")).toBeNull();
  });

  it("keeps the release number for identical content and does not move the pointer", async () => {
    const f = await drafted();
    const first = await publish(f, "staging", "draft");
    const again = await publish(f, "staging", "draft", first.body.fingerprint);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ unchanged: true, release: 1 });
    expect(
      f.sqlite
        .prepare("SELECT COUNT(*) AS n FROM artwork_vocabulary_events")
        .get(),
    ).toEqual({ n: 1 });
    expect(
      f.sqlite
        .prepare("SELECT COUNT(*) AS n FROM artwork_vocabulary_releases")
        .get(),
    ).toEqual({ n: 1 });
  });

  it("numbers each new content and keeps replaced releases accepted for 7 days", async () => {
    const f = await drafted();
    const r1 = await publish(f, "staging", "draft");
    await call(f.env, "PUT", "/words/scarred", {
      facets: ["feature"],
      synonyms: ["scar-faced", "scarfaced"],
      reviewer: REVIEWER,
      expectedRevision: 1,
    });
    const r2 = await publish(f, "staging", "draft", r1.body.fingerprint);
    expect(r2.body.release).toBe(2);
    const stored = pointer(f, "staging");
    expect(stored.fingerprint).toBe(r2.body.fingerprint);
    expect(stored.previous.fingerprint).toBe(r1.body.fingerprint);
    expect(stored.recent).toHaveLength(1);
    const grace = Date.parse(stored.recent[0].acceptUntil) - Date.now();
    expect(grace).toBeGreaterThan(6.9 * 86_400_000);
    expect(grace).toBeLessThanOrEqual(7 * 86_400_000);
  });

  it("never overwrites a snapshot that already exists", async () => {
    const f = await drafted();
    const r1 = await publish(f, "staging", "draft");
    const key = `artwork-vocabulary/snapshots/${r1.body.fingerprint}.json`;
    const original = String(f.bucket.store.get(key)!.body);
    // Roll away, then publish the same draft again: same content address.
    await rollback(f, "staging", "bundled", r1.body.fingerprint);
    const again = await publish(f, "staging", "draft", null);
    expect(again.body.release).toBe(1);
    expect(String(f.bucket.store.get(key)!.body)).toBe(original);
  });

  it("answers 409 when the pointer moved under the reviewer", async () => {
    const f = await drafted();
    const result = await publish(f, "staging", "draft", "a".repeat(64));
    expect(result.status).toBe(409);
    expect(pointer(f, "staging")).toBeNull();
    // The first conditional put is the snapshot (already-exists is fine); the
    // second is the pointer, which loses the race.
    f.bucket.injectConflicts(2);
    const raced = await publish(f, "staging", "draft", null);
    expect(raced.status).toBe(409);
  });

  it("answers 409 for a stale draft revision", async () => {
    const f = await drafted();
    const result = await publish(f, "staging", "draft", null, {
      expectedDraftRevision: 1,
    });
    expect(result.status).toBe(409);
  });

  it("leaves the pointer unchanged when the snapshot write fails", async () => {
    const f = await drafted();
    f.bucket.failPrefix = "artwork-vocabulary/snapshots/";
    const result = await publish(f, "staging", "draft");
    expect(result.status).toBe(500);
    expect(pointer(f, "staging")).toBeNull();
    expect(
      f.sqlite
        .prepare("SELECT COUNT(*) AS n FROM artwork_vocabulary_releases")
        .get(),
    ).toEqual({ n: 0 });
  });

  it("answers 500 and leaves the pointer when D1 is down at publish", async () => {
    const f = await drafted();
    f.state.down = true;
    const result = await publish(f, "staging", "draft");
    f.state.down = false;
    expect(result.status).toBe(500);
    expect(pointer(f, "staging")).toBeNull();
  });

  it("answers 200 with historyFailed when the event cannot be recorded after the pointer moved", async () => {
    const f = await drafted();
    f.sqlite.exec("DROP TABLE artwork_vocabulary_events");
    const result = await publish(f, "staging", "draft");
    expect(result.status).toBe(200);
    expect(result.body.historyFailed).toBe(true);
    expect(pointer(f, "staging")).not.toBeNull();
  });

  it("answers 200 with auditFailed when the audit write fails", async () => {
    const f = await drafted();
    f.bucket.failPrefix = "moderation/";
    const result = await publish(f, "staging", "draft");
    expect(result.status).toBe(200);
    expect(result.body.auditFailed).toBe(true);
  });

  it("validates the request: environment, source, reviewer", async () => {
    const f = await drafted();
    expect((await publish(f, "nowhere" as never, "draft")).status).toBe(400);
    expect((await publish(f, "staging", "latest" as never)).status).toBe(400);
    expect(
      (await publish(f, "staging", "draft", null, { reviewer: "" })).status,
    ).toBe(400);
    expect(
      (
        await call(f.env, "POST", "/publish", {
          environment: "staging",
          source: "draft",
          reviewer: REVIEWER,
        })
      ).status,
    ).toBe(400);
    expect(
      (await call(f.env, "POST", "/publish", undefined, { auth: "bad" }))
        .status,
    ).toBe(404);
  });
});

describe("vocabulary production gate", () => {
  it("refuses production for the draft and for a release never on staging", async () => {
    const f = await drafted();
    const draftToProd = await publish(f, "prod", "draft");
    expect(draftToProd.status).toBe(400);
    expect(draftToProd.body.error.code).toBe("not-on-staging");
    // A release row that was never live on staging.
    f.sqlite
      .prepare(
        "INSERT INTO artwork_vocabulary_releases (release,fingerprint,matcher_version,word_count,override_count,created_at,created_by) VALUES (7,?,11,1,0,'t','x')",
      )
      .run("b".repeat(64));
    const never = await publish(f, "prod", 7);
    expect(never.status).toBe(400);
    expect(never.body.error.code).toBe("not-on-staging");
    expect(pointer(f, "prod")).toBeNull();
    expect((await publish(f, "prod", 99)).status).toBe(404);
  });

  it("promotes a release that was live on staging, keeping the same number", async () => {
    const f = await drafted();
    const staged = await publish(f, "staging", "draft");
    const promoted = await publish(f, "prod", staged.body.release);
    expect(promoted.status).toBe(200);
    expect(promoted.body).toMatchObject({
      environment: "prod",
      release: 1,
      fingerprint: staged.body.fingerprint,
    });
    expect(pointer(f, "prod").fingerprint).toBe(staged.body.fingerprint);
    expect((await publicRead(f, "prod")).status).toBe(200);
    expect(auditEntries(f.bucket).map((e) => e.target.id)).toContain(
      "release:1@prod",
    );
  });
});

describe("vocabulary rollback", () => {
  async function twoReleases() {
    const f = await drafted();
    const r1 = await publish(f, "staging", "draft");
    await call(f.env, "PUT", "/words/scarred", {
      facets: ["feature"],
      synonyms: ["scar-faced", "scarfaced"],
      reviewer: REVIEWER,
      expectedRevision: 1,
    });
    const r2 = await publish(f, "staging", "draft", r1.body.fingerprint);
    return { f, r1, r2 };
  }

  it("moves back to an earlier release and keeps the replaced one accepted", async () => {
    const { f, r1, r2 } = await twoReleases();
    const result = await rollback(f, "staging", 1, r2.body.fingerprint);
    expect(result.status).toBe(200);
    const stored = pointer(f, "staging");
    expect(stored.fingerprint).toBe(r1.body.fingerprint);
    expect(stored.recent.map((r: any) => r.fingerprint)).toEqual([
      r2.body.fingerprint,
    ]);
    expect(
      f.sqlite
        .prepare(
          "SELECT action, release FROM artwork_vocabulary_events ORDER BY id DESC LIMIT 1",
        )
        .get(),
    ).toEqual({ action: "rollback", release: 1 });
    expect(
      auditEntries(f.bucket).some(
        (e) => e.action === "artwork.release-rollback",
      ),
    ).toBe(true);
  });

  it("rolls back to bundled: the public endpoint answers 404 and the replaced release stays accepted", async () => {
    const { f, r2 } = await twoReleases();
    const result = await rollback(f, "staging", "bundled", r2.body.fingerprint);
    expect(result.status).toBe(200);
    const stored = pointer(f, "staging");
    expect(stored.bundled).toBe(true);
    expect(stored.fingerprint).toBeUndefined();
    expect(stored.recent[0].fingerprint).toBe(r2.body.fingerprint);
    const served = await publicRead(f, "staging");
    expect(served).toEqual({ status: 404, body: { bundled: true } });
    expect(
      f.sqlite
        .prepare(
          "SELECT action, release FROM artwork_vocabulary_events ORDER BY id DESC LIMIT 1",
        )
        .get(),
    ).toEqual({ action: "rollback", release: null });
    // Rolling back to bundled again changes nothing.
    const again = await rollback(f, "staging", "bundled", null);
    expect(again.body.unchanged).toBe(true);
  });

  it("refuses a release that was never live there, an unknown release and a stale pointer", async () => {
    const { f, r2 } = await twoReleases();
    f.sqlite
      .prepare(
        "INSERT INTO artwork_vocabulary_releases (release,fingerprint,matcher_version,word_count,override_count,created_at,created_by) VALUES (9,?,11,1,0,'t','x')",
      )
      .run("c".repeat(64));
    const never = await rollback(f, "staging", 9, r2.body.fingerprint);
    expect(never.status).toBe(400);
    expect(never.body.error.code).toBe("not-previously-live");
    expect((await rollback(f, "staging", 42, r2.body.fingerprint)).status).toBe(
      404,
    );
    expect((await rollback(f, "staging", 1, null)).status).toBe(409);
    expect(pointer(f, "staging").fingerprint).toBe(r2.body.fingerprint);
    const bad = await call(f.env, "POST", "/rollback", {
      environment: "staging",
      release: "x",
      expectedPointer: null,
      reviewer: REVIEWER,
    });
    expect(bad.status).toBe(400);
  });

  it("answers 409 when the pointer write loses a race", async () => {
    const { f, r2 } = await twoReleases();
    f.bucket.injectConflicts(1);
    const result = await rollback(f, "staging", 1, r2.body.fingerprint);
    expect(result.status).toBe(409);
    expect(pointer(f, "staging").fingerprint).toBe(r2.body.fingerprint);
  });
});

describe("vocabulary read endpoints", () => {
  it("lists every release an environment served, past the capped event list", async () => {
    const f = await drafted();
    await publish(f, "staging", "draft");
    const insert = f.sqlite.prepare(
      "INSERT INTO artwork_vocabulary_events (environment,action,release,replaced_fingerprint,at,by) VALUES ('staging','rollback',?,NULL,'t','x')",
    );
    f.sqlite
      .prepare(
        "INSERT INTO artwork_vocabulary_releases (release,fingerprint,matcher_version,word_count,override_count,created_at,created_by) VALUES (5,?,11,1,0,'t','x')",
      )
      .run("e".repeat(64));
    insert.run(5);
    for (let i = 0; i < 60; i++) insert.run(1);
    const got = (await call(f.env, "GET", "")).body;
    expect(got.events).toHaveLength(50);
    expect(got.events.some((e: any) => e.release === 5)).toBe(false);
    expect(got.liveReleases).toEqual({ staging: [5, 1], prod: [] });
  });

  it("reports each environment, its health and the history", async () => {
    const f = await drafted();
    const staged = await publish(f, "staging", "draft");
    const got = (await call(f.env, "GET", "")).body;
    const staging = got.environments.find(
      (e: any) => e.environment === "staging",
    );
    expect(staging).toMatchObject({
      release: 1,
      healthy: true,
      bundled: false,
    });
    expect(
      got.environments.find((e: any) => e.environment === "prod"),
    ).toMatchObject({ bundled: true, release: null });
    expect(got.releases).toHaveLength(1);
    expect(got.events).toHaveLength(1);
    expect(got.valid).toBe(true);
    const snapshot = await call(
      f.env,
      "GET",
      `/snapshots/${staged.body.fingerprint}`,
    );
    expect(snapshot.status).toBe(200);
    expect(snapshot.body.fingerprint).toBe(staged.body.fingerprint);
    expect(
      (await call(f.env, "GET", `/snapshots/${"d".repeat(64)}`)).status,
    ).toBe(404);
    expect(
      (await call(f.env, "GET", "/snapshots/not-a-fingerprint")).status,
    ).toBe(400);
  });
});
