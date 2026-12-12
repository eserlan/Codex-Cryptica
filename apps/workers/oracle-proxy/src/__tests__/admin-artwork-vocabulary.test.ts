import { describe, expect, it } from "vitest";
import {
  REVIEWER,
  addScarred,
  auditEntries,
  call,
  setup,
  tagGuards,
  tagGuardsTogether,
} from "./vocabulary-admin-fixtures";

const draft = (env: Parameters<typeof call>[0]) => call(env, "GET", "");

describe("vocabulary admin: access and limits", () => {
  it("answers 404 for a wrong token and succeeds with the right one", async () => {
    const { env } = setup();
    expect(
      (await call(env, "GET", "", undefined, { auth: "nope" })).status,
    ).toBe(404);
    expect(
      (await call(env, "PUT", "/words/scarred", {}, { auth: "nope" })).status,
    ).toBe(404);
    expect((await draft(env)).status).toBe(200);
  });

  it("answers 413 for an oversized edit and 400 for invalid JSON", async () => {
    const { env } = setup();
    const big = await call(env, "PUT", "/words/scarred", {
      reviewer: REVIEWER,
      facets: ["feature"],
      synonyms: [],
      padding: "x".repeat(9000),
    });
    expect(big.status).toBe(413);
    const broken = await call(env, "PUT", "/words/scarred", undefined, {
      raw: "{nope",
    });
    expect(broken.status).toBe(400);
  });

  it("answers 500 when D1 is unavailable and never writes", async () => {
    const { env, state, sqlite } = setup();
    state.down = true;
    expect((await addScarred(env)).status).toBe(500);
    state.down = false;
    expect(
      sqlite.prepare("SELECT * FROM artwork_vocabulary_words").all(),
    ).toEqual([]);
  });

  it("requires a reviewer name", async () => {
    const { env } = setup();
    const result = await call(env, "PUT", "/words/scarred", {
      facets: ["feature"],
      synonyms: [],
    });
    expect(result.status).toBe(400);
    expect(result.body.error.code).toBe("reviewer");
  });
});

describe("vocabulary admin: words", () => {
  it("adds a word with a change row, a revision bump and an audit entry with the actor", async () => {
    const { env, bucket, sqlite } = setup();
    const result = await addScarred(env);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ word: "scarred", draftRevision: 1 });
    const got = (await draft(env)).body;
    expect(got.words[0]).toMatchObject({
      word: "scarred",
      origin: "admin",
      revision: 1,
      updatedBy: REVIEWER,
    });
    expect(got.entries.find((e: any) => e.word === "scarred")).toMatchObject({
      facets: ["feature"],
      synonyms: ["scar-faced"],
      origin: "admin",
    });
    expect(got.changes[0]).toMatchObject({
      targetId: "scarred",
      action: "add",
      by: REVIEWER,
    });
    expect(
      sqlite.prepare("SELECT value FROM artwork_vocabulary_meta").get(),
    ).toEqual({
      value: 1,
    });
    expect(auditEntries(bucket)).toEqual([
      expect.objectContaining({
        action: "artwork.vocabulary-edit",
        actor: REVIEWER,
        target: { kind: "artwork", id: "word:scarred" },
      }),
    ]);
  });

  it("keeps the reviewer out of the built document", async () => {
    const { env } = setup();
    await addScarred(env);
    const { document } = (await draft(env)).body;
    expect(JSON.stringify(document)).not.toContain(REVIEWER);
    expect(JSON.stringify(document)).not.toContain("Mira");
  });

  it("refuses a two-facet new word, a synonym equal to a word, and a bad shape", async () => {
    const { env } = setup();
    const two = await addScarred(env, { facets: ["feature", "mood"] });
    expect(two.status).toBe(400);
    expect(two.body.error.issues.map((i: any) => i.code)).toContain(
      "facet-count",
    );
    const clash = await addScarred(env, { synonyms: ["forest"] });
    expect(clash.status).toBe(400);
    expect(clash.body.error.issues.map((i: any) => i.code)).toContain(
      "synonym-is-word",
    );
    const shape = await call(env, "PUT", "/words/scarred", {
      facets: ["feature"],
      synonyms: ["Not Valid!"],
      reviewer: REVIEWER,
    });
    expect(shape.body.error.code).toBe("synonym-shape");
    const word = await call(env, "PUT", "/words/it%27s", {
      facets: ["feature"],
      reviewer: REVIEWER,
    });
    expect(word.status).toBe(400);
    expect(word.body.error.code).toBe("word-shape");
    expect((await draft(env)).body.words).toEqual([]);
  });

  it("refuses a synonym owned by two words", async () => {
    const { env } = setup();
    await addScarred(env);
    const other = await call(env, "PUT", "/words/scored", {
      facets: ["feature"],
      synonyms: ["scar-faced"],
      reviewer: REVIEWER,
    });
    expect(other.status).toBe(400);
    expect(other.body.error.issues.map((i: any) => i.code)).toContain(
      "synonym-collision",
    );
  });

  it("refuses changing the facets of a bundled word and keeps its synonyms", async () => {
    const { env } = setup();
    const locked = await call(env, "PUT", "/words/guard", {
      facets: ["mood"],
      reviewer: REVIEWER,
    });
    expect(locked.status).toBe(400);
    expect(locked.body.error.issues.map((i: any) => i.code)).toContain(
      "facet-locked",
    );
    const ok = await call(env, "PUT", "/words/guard", {
      synonyms: ["sentry"],
      reviewer: REVIEWER,
    });
    expect(ok.status).toBe(200);
    const guard = (await draft(env)).body.entries.find(
      (e: any) => e.word === "guard",
    );
    expect(guard.synonyms).toEqual(["guards", "sentry"]);
    expect(guard.origin).toBe("bundled");
  });

  it("answers 409 for a stale or missing revision and does not write", async () => {
    const { env, sqlite } = setup();
    await addScarred(env);
    const missing = await addScarred(env, {
      synonyms: ["scar-faced", "scarfaced"],
    });
    expect(missing.status).toBe(409);
    const stale = await addScarred(env, { expectedRevision: 7 });
    expect(stale.status).toBe(409);
    const fine = await addScarred(env, {
      synonyms: ["scar-faced", "scarfaced"],
      expectedRevision: 1,
    });
    expect(fine.status).toBe(200);
    expect(
      sqlite.prepare("SELECT revision FROM artwork_vocabulary_words").get(),
    ).toEqual({ revision: 2 });
    expect(
      sqlite
        .prepare("SELECT COUNT(*) AS n FROM artwork_vocabulary_changes")
        .get(),
    ).toEqual({ n: 2 });
  });

  it("renames to a new word keeping the old as a synonym and refuses rule words", async () => {
    const { env } = setup();
    await addScarred(env);
    const renamed = await call(env, "POST", "/words/scarred/rename", {
      to: "scar-marked",
      keepAsSynonym: true,
      reviewer: REVIEWER,
      expectedRevision: 1,
    });
    expect(renamed.status).toBe(200);
    const entries = (await draft(env)).body.entries;
    expect(entries.find((e: any) => e.word === "scarred")).toBeUndefined();
    expect(entries.find((e: any) => e.word === "scar-marked").synonyms).toEqual(
      ["scar-faced", "scarred"],
    );
    const rule = await call(env, "POST", "/words/human/rename", {
      to: "person",
      keepAsSynonym: true,
      reviewer: REVIEWER,
    });
    expect(rule.body.error.code).toBe("rule-word-locked");
    const onto = await call(env, "POST", "/words/guard/rename", {
      to: "forest",
      keepAsSynonym: true,
      reviewer: REVIEWER,
    });
    expect(onto.status).toBe(400);
  });

  it("retires a word: confirms the asset count, refuses rule and ancestry words, reinstates", async () => {
    const { env } = setup();
    await addScarred(env);
    await tagGuards(env);
    const unconfirmed = await call(env, "POST", "/words/scarred/retire", {
      reviewer: REVIEWER,
      expectedRevision: 1,
    });
    expect(unconfirmed.body.error).toMatchObject({
      code: "retired-in-use",
      count: 2,
    });
    const retired = await call(env, "POST", "/words/scarred/retire", {
      reviewer: REVIEWER,
      expectedRevision: 1,
      confirmRemoveFrom: 2,
    });
    expect(retired.status).toBe(200);
    const got = (await draft(env)).body;
    expect(got.retired).toContain("scarred");
    expect(
      got.document.assetTags.every(
        (tag: any) => !(tag.featureCues ?? []).includes("scarred"),
      ),
    ).toBe(true);
    expect(
      (await call(env, "POST", "/words/human/retire", { reviewer: REVIEWER }))
        .body.error.code,
    ).toBe("rule-word-locked");
    const ancestry = await call(env, "POST", "/words/elf/retire", {
      reviewer: REVIEWER,
      confirmRemoveFrom: (got.entries.find((e: any) => e.word === "elf") ?? {})
        .usage,
    });
    expect(ancestry.status).toBe(400);
    expect(ancestry.body.error.issues.map((i: any) => i.code)).toContain(
      "ancestry-in-use",
    );
    const back = await call(env, "POST", "/words/scarred/reinstate", {
      reviewer: REVIEWER,
      expectedRevision: 2,
    });
    expect(back.status).toBe(200);
    expect((await draft(env)).body.retired).not.toContain("scarred");
  });

  it("drops an operator row and refuses when none exists", async () => {
    const { env } = setup();
    await addScarred(env);
    expect(
      (
        await call(env, "DELETE", "/words/scarred", {
          reviewer: REVIEWER,
          expectedRevision: 1,
        })
      ).status,
    ).toBe(200);
    expect((await draft(env)).body.words).toEqual([]);
    expect(
      (await call(env, "DELETE", "/words/scarred", { reviewer: REVIEWER }))
        .status,
    ).toBe(404);
  });
});

describe("vocabulary admin: tags", () => {
  it("refuses the second of two edits validated against the same draft", async () => {
    const { env } = setup();
    await addScarred(env);
    const statuses = (await tagGuardsTogether(env)).map((r) => r.status);
    expect(statuses.sort()).toEqual([200, 409]);
    expect((await draft(env)).body.document.assetTags).toHaveLength(1);
  });

  it("tags assets, resets to the seed and refuses invalid tags", async () => {
    const { env, bucket } = setup();
    await addScarred(env);
    const tagged = await tagGuards(env);
    expect(tagged.map((r) => r.status)).toEqual([200, 200]);
    expect((await draft(env)).body.document.assetTags).toHaveLength(2);
    expect(auditEntries(bucket).map((e) => e.action)).toContain(
      "artwork.tags-edit",
    );
    const unknown = await call(env, "PUT", "/tags/npc-fantasy-guard-03", {
      version: 1,
      primaryCues: ["guard", "nonsense"],
      settingCues: [],
      moodCues: [],
      timeCues: [],
      excludes: [],
      reviewer: REVIEWER,
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.issues.map((i: any) => i.code)).toContain(
      "tag-unknown",
    );
    const wrongField = await call(env, "PUT", "/tags/npc-fantasy-guard-03", {
      version: 1,
      primaryCues: ["guard", "scarred"],
      settingCues: [],
      moodCues: [],
      timeCues: [],
      excludes: [],
      reviewer: REVIEWER,
    });
    expect(wrongField.body.error.issues.map((i: any) => i.code)).toContain(
      "tag-field",
    );
    const reset = await call(
      env,
      "DELETE",
      "/tags/npc-fantasy-guard-01?version=1",
      { reviewer: REVIEWER, expectedRevision: 1 },
    );
    expect(reset.status).toBe(200);
    expect((await draft(env)).body.document.assetTags).toHaveLength(1);
  });

  it("refuses a feature tag on a location and a wrong version, and a stale revision", async () => {
    const { env } = setup();
    await addScarred(env);
    const loc = await call(env, "PUT", "/tags/loc-fantasy-castle-02", {
      version: 1,
      primaryCues: ["castle"],
      settingCues: [],
      moodCues: [],
      timeCues: [],
      featureCues: ["scarred"],
      excludes: [],
      reviewer: REVIEWER,
    });
    expect(loc.status).toBe(400);
    expect(loc.body.error.issues.map((i: any) => i.code)).toContain(
      "tag-field",
    );
    const version = await call(env, "PUT", "/tags/npc-fantasy-guard-01", {
      version: 99,
      primaryCues: ["guard"],
      settingCues: [],
      moodCues: [],
      timeCues: [],
      excludes: [],
      reviewer: REVIEWER,
    });
    expect(version.body.error.code).toBe("stale-override");
    await tagGuards(env, ["npc-fantasy-guard-01"]);
    const again = await tagGuards(env, ["npc-fantasy-guard-01"]);
    expect(again[0].status).toBe(409);
  });
});

describe("vocabulary admin: candidate one-step add", () => {
  it("adds the word and marks the candidate added in one request", async () => {
    const { env, sqlite } = setup();
    const result = await addScarred(env, { fromCandidate: true });
    expect(result.status).toBe(200);
    expect(
      sqlite
        .prepare("SELECT word, decision FROM artwork_candidate_word_decisions")
        .all(),
    ).toEqual([{ word: "scarred", decision: "added" }]);
    expect(
      sqlite
        .prepare("SELECT COUNT(*) AS n FROM artwork_vocabulary_words")
        .get(),
    ).toEqual({ n: 1 });
  });

  it("marks the candidate when it is added as a synonym of a base word", async () => {
    const { env, sqlite } = setup();
    const result = await call(env, "PUT", "/words/guard", {
      synonyms: ["sentinel"],
      fromCandidate: "sentinel",
      reviewer: REVIEWER,
    });
    expect(result.status).toBe(200);
    expect(
      sqlite.prepare("SELECT word FROM artwork_candidate_word_decisions").all(),
    ).toEqual([{ word: "sentinel" }]);
  });

  it("refuses a candidate that the write does not add, and writes nothing", async () => {
    const { env, sqlite } = setup();
    const result = await call(env, "PUT", "/words/guard", {
      synonyms: ["warden"],
      fromCandidate: "sentinel",
      reviewer: REVIEWER,
    });
    expect(result.status).toBe(400);
    expect(result.body.error.code).toBe("candidate-not-added");
    expect(
      sqlite
        .prepare("SELECT COUNT(*) AS n FROM artwork_candidate_word_decisions")
        .get(),
    ).toEqual({ n: 0 });
    expect(
      sqlite
        .prepare("SELECT COUNT(*) AS n FROM artwork_vocabulary_words")
        .get(),
    ).toEqual({ n: 0 });
  });

  it("writes neither the word nor the decision when the batch fails", async () => {
    const { env, sqlite } = setup();
    // A decision row that breaks the batch's last statement.
    sqlite.exec("DROP TABLE artwork_candidate_word_decisions");
    const result = await addScarred(env, { fromCandidate: true });
    expect(result.status).toBe(500);
    expect(
      sqlite
        .prepare("SELECT COUNT(*) AS n FROM artwork_vocabulary_words")
        .get(),
    ).toEqual({ n: 0 });
    expect(
      sqlite
        .prepare("SELECT COUNT(*) AS n FROM artwork_vocabulary_changes")
        .get(),
    ).toEqual({ n: 0 });
    expect(
      sqlite.prepare("SELECT value FROM artwork_vocabulary_meta").get(),
    ).toEqual({ value: 0 });
  });

  it("writes nothing, including the decision, when the revision is stale", async () => {
    const { env, sqlite } = setup();
    await addScarred(env);
    const stale = await addScarred(env, {
      fromCandidate: true,
      expectedRevision: 5,
    });
    expect(stale.status).toBe(409);
    expect(
      sqlite
        .prepare("SELECT COUNT(*) AS n FROM artwork_candidate_word_decisions")
        .get(),
    ).toEqual({ n: 0 });
  });

  it("rejects a candidate of the wrong shape", async () => {
    const { env } = setup();
    const result = await addScarred(env, { fromCandidate: "Not Valid" });
    expect(result.status).toBe(400);
  });
});

describe("vocabulary store: guarded batch", () => {
  it("writes nothing when another edit changed the draft after validation", async () => {
    const { env, sqlite } = setup();
    await addScarred(env); // draft revision 0 -> 1
    const { writeWord, vocabularyDb } =
      await import("../admin-artwork-vocabulary-store");
    const db = vocabularyDb(env.ANSWER_AGGREGATES)!;
    const word = (name: string, synonyms: string[]) =>
      ({
        word: name,
        facets: ["feature"],
        synonyms,
        status: "active",
        renamedTo: null,
        keepOldAsSynonym: false,
        origin: "admin",
        seq: 0,
        revision: 0,
        updatedAt: "t",
        updatedBy: "x",
      }) as never;
    // Validated against draft revision 0, which is no longer current.
    const stale = await writeWord(
      db,
      {
        previous: undefined,
        next: word("hooded", ["cowled"]),
        action: "add",
        draftRevision: 0,
      },
      REVIEWER,
      "2026-01-01T00:00:00.000Z",
    );
    expect(stale).toBe(false);
    expect(
      sqlite
        .prepare(
          "SELECT COUNT(*) AS n FROM artwork_vocabulary_words WHERE word = 'hooded'",
        )
        .get(),
    ).toEqual({ n: 0 });
    expect(
      sqlite.prepare("SELECT value FROM artwork_vocabulary_meta").get(),
    ).toEqual({ value: 1 });
    // The same edit against the current revision goes through.
    const fresh = await writeWord(
      db,
      {
        previous: undefined,
        next: word("hooded", ["cowled"]),
        action: "add",
        draftRevision: 1,
      },
      REVIEWER,
      "2026-01-01T00:00:00.000Z",
    );
    expect(fresh).toBe(true);
    expect(
      sqlite.prepare("SELECT value FROM artwork_vocabulary_meta").get(),
    ).toEqual({ value: 2 });
  });

  it("writes nothing when the row revision moved between the read and the batch", async () => {
    const { env, sqlite } = setup();
    await addScarred(env);
    const { writeWord, vocabularyDb } =
      await import("../admin-artwork-vocabulary-store");
    const db = vocabularyDb(env.ANSWER_AGGREGATES)!;
    const previous = {
      word: "scarred",
      facets: ["feature"],
      synonyms: [],
      status: "active",
      renamedTo: null,
      keepOldAsSynonym: true,
      origin: "admin",
      seq: 1,
      revision: 9, // not the stored revision
      updatedAt: "t",
      updatedBy: "x",
    } as const;
    const written = await writeWord(
      db,
      {
        previous: previous as never,
        next: { ...previous, synonyms: ["x"] } as never,
        action: "update",
        candidate: "scarred",
        draftRevision: 1,
      },
      REVIEWER,
      "2026-01-01T00:00:00.000Z",
    );
    expect(written).toBe(false);
    expect(
      sqlite
        .prepare("SELECT COUNT(*) AS n FROM artwork_vocabulary_changes")
        .get(),
    ).toEqual({ n: 1 });
    expect(
      sqlite.prepare("SELECT value FROM artwork_vocabulary_meta").get(),
    ).toEqual({ value: 1 });
    expect(
      sqlite
        .prepare("SELECT COUNT(*) AS n FROM artwork_candidate_word_decisions")
        .get(),
    ).toEqual({ n: 0 });
  });
});
