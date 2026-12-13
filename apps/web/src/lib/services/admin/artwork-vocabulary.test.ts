import { describe, expect, it, vi } from "vitest";
import { AdminConsoleError } from "./admin-console";
import {
  ArtworkVocabularyService,
  CONFLICT_MESSAGE,
  rowVocabularyVersions,
} from "./artwork-vocabulary";
import {
  isReviewerName,
  readReviewerName,
  saveReviewerName,
  wordsForField,
} from "./artwork-vocabulary-labels";
import { getBundledArtworkVocabulary } from "@codex/adventure-artwork-engine/vocabulary";

function service(response: () => Response) {
  const fetchImpl = vi.fn(async (..._args: unknown[]) => response());
  return {
    fetchImpl,
    service: new ArtworkVocabularyService(
      fetchImpl as unknown as typeof fetch,
      "https://w.test",
    ),
  };
}
const ok = (body: unknown = {}) =>
  new Response(JSON.stringify(body), { status: 200 });
const sent = (fetchImpl: ReturnType<typeof vi.fn>) => {
  const [url, init] = fetchImpl.mock.calls[0] as unknown as [
    string,
    RequestInit,
  ];
  return {
    url,
    method: init.method,
    body: init.body ? JSON.parse(String(init.body)) : undefined,
    auth: (init.headers as Record<string, string>).Authorization,
  };
};

describe("ArtworkVocabularyService requests", () => {
  it("reads the draft with the admin token", async () => {
    const { service: s, fetchImpl } = service(() => ok());
    await s.draft("tok");
    expect(sent(fetchImpl)).toMatchObject({
      url: "https://w.test/api/admin/artwork/vocabulary",
      method: "GET",
      auth: "Bearer tok",
    });
  });

  it("adds a word from a candidate with the reviewer and row revision", async () => {
    const { service: s, fetchImpl } = service(() => ok());
    await s.saveWord("tok", "scarred", {
      facets: ["feature"],
      synonyms: ["scar-faced"],
      reviewer: "Mira",
      fromCandidate: true,
    });
    expect(sent(fetchImpl)).toEqual({
      url: "https://w.test/api/admin/artwork/vocabulary/words/scarred",
      method: "PUT",
      auth: "Bearer tok",
      body: {
        facets: ["feature"],
        synonyms: ["scar-faced"],
        reviewer: "Mira",
        fromCandidate: true,
      },
    });
  });

  it("posts rename, retire and reinstate to their own routes", async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      calls.push(
        url.replace("https://w.test/api/admin/artwork/vocabulary", ""),
      );
      return ok();
    });
    const s = new ArtworkVocabularyService(
      fetchImpl as unknown as typeof fetch,
      "https://w.test",
    );
    const who = { reviewer: "Mira", expectedRevision: 2 };
    await s.renameWord("t", "scarred", {
      ...who,
      to: "scar",
      keepAsSynonym: true,
    });
    await s.retireWord("t", "scarred", { ...who, confirmRemoveFrom: 3 });
    await s.reinstateWord("t", "scarred", who);
    expect(calls).toEqual([
      "/words/scarred/rename",
      "/words/scarred/retire",
      "/words/scarred/reinstate",
    ]);
  });

  it("resets tags with the version in the query", async () => {
    const { service: s, fetchImpl } = service(() => ok());
    await s.resetTags("t", "npc-guard-01", 1, {
      reviewer: "Mira",
      expectedRevision: 4,
    });
    expect(sent(fetchImpl)).toMatchObject({
      url: "https://w.test/api/admin/artwork/vocabulary/tags/npc-guard-01?version=1",
      method: "DELETE",
      body: { reviewer: "Mira", expectedRevision: 4 },
    });
  });

  it("publishes and rolls back with the pointer the reviewer saw", async () => {
    const { service: s, fetchImpl } = service(() => ok());
    await s.publish("t", {
      environment: "staging",
      source: "draft",
      expectedPointer: null,
      expectedDraftRevision: 7,
      reviewer: "Mira",
    });
    expect(sent(fetchImpl).body).toEqual({
      environment: "staging",
      source: "draft",
      expectedPointer: null,
      expectedDraftRevision: 7,
      reviewer: "Mira",
    });
    await s.rollback("t", {
      environment: "prod",
      release: "bundled",
      expectedPointer: "a".repeat(64),
      reviewer: "Mira",
    });
    expect(String(fetchImpl.mock.calls[1]?.[0])).toContain("/rollback");
  });
});

describe("ArtworkVocabularyService errors", () => {
  it("turns a 409 into one readable sentence", async () => {
    const { service: s } = service(
      () =>
        new Response(JSON.stringify({ error: { message: "raw" } }), {
          status: 409,
        }),
    );
    await expect(s.draft("t")).rejects.toMatchObject({
      status: 409,
      message: CONFLICT_MESSAGE,
    });
  });

  it("keeps the code, issues and count of a refusal", async () => {
    const body = {
      error: {
        message: "Still tagged on 3 assets",
        code: "retired-in-use",
        count: 3,
        issues: [{ code: "retired-in-use", message: "m", target: "scarred" }],
      },
    };
    const { service: s } = service(
      () => new Response(JSON.stringify(body), { status: 400 }),
    );
    const error = (await s
      .retireWord("t", "scarred", { reviewer: "Mira" })
      .catch((e) => e)) as AdminConsoleError;
    expect(error.details).toMatchObject({ code: "retired-in-use", count: 3 });
    expect(error.details?.issues).toHaveLength(1);
  });

  it("refuses a stored release that does not parse", async () => {
    const { service: s } = service(() => ok({ nonsense: true }));
    await expect(s.vocabularyFor("t", "a".repeat(64))).rejects.toThrow(
      "could not be read",
    );
  });

  it("uses bundled for no fingerprint, and skips unreadable snapshots", async () => {
    const { service: s } = service(() => ok({ nonsense: true }));
    expect((await s.vocabularyFor("t", null)).bundled).toBe(true);
    expect((await s.vocabulariesFor("t", ["a".repeat(64)])).size).toBe(0);
  });
});

describe("helpers", () => {
  it("lists the fingerprints rows name", () => {
    expect(
      rowVocabularyVersions([
        { vocabularyVersion: "a" },
        { vocabularyVersion: "a" },
        { vocabularyVersion: null },
        {},
      ]),
    ).toEqual(["a"]);
  });

  it("accepts the names the Worker accepts and refuses the rest", () => {
    expect(isReviewerName("Mira O'Neil-Smith Jr.")).toBe(true);
    expect(isReviewerName("")).toBe(false);
    expect(isReviewerName("<b>x</b>")).toBe(false);
  });

  it("remembers a valid name through the injected storage only", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    expect(saveReviewerName(storage, "  Mira ")).toBe(true);
    expect(readReviewerName(storage)).toBe("Mira");
    expect(saveReviewerName(storage, "<x>")).toBe(false);
    expect(readReviewerName(storage)).toBe("Mira");
  });

  it("offers feature words only to NPCs", () => {
    const bundled = getBundledArtworkVocabulary();
    expect(wordsForField(bundled, "featureCues", "location")).toEqual([]);
    expect(wordsForField(bundled, "settingCues", "location")).toContain("town");
    expect(wordsForField(bundled, "primaryCues", "npc")).not.toContain(
      "female",
    );
    expect(wordsForField(bundled, "demographicCues", "npc")).toContain(
      "female",
    );
  });
});

import {
  compileArtworkVocabulary,
  BUNDLED_ARTWORK_VOCABULARY,
  type ArtworkVocabularyDocumentV2,
} from "@codex/adventure-artwork-engine/vocabulary";
import {
  describeReleaseChanges,
  wordEditIssues,
} from "./artwork-vocabulary-labels";

const bundledDoc = (): ArtworkVocabularyDocumentV2 => ({
  ...BUNDLED_ARTWORK_VOCABULARY,
  schemaVersion: 2,
  retired: [],
  assetTags: [],
});

describe("wordEditIssues", () => {
  const draft = { document: bundledDoc(), issues: [] };

  it("accepts a new feature word with a synonym", () => {
    expect(
      wordEditIssues(draft, {
        word: "scarred",
        facets: ["feature"],
        synonyms: ["scar-faced"],
      }),
    ).toEqual([]);
  });

  it("refuses a synonym that is already a word", () => {
    const issues = wordEditIssues(draft, {
      word: "scarred",
      facets: ["feature"],
      synonyms: ["forest"],
    });
    expect(issues.map((i) => i.code)).toContain("synonym-is-word");
  });

  it("refuses a word with an apostrophe, and a feature word with two facets", () => {
    expect(
      wordEditIssues(draft, {
        word: "it's",
        facets: ["feature"],
        synonyms: [],
      })[0].message,
    ).toContain("letters and hyphens");
    expect(
      wordEditIssues(draft, {
        word: "scarred",
        facets: ["feature", "mood"],
        synonyms: [],
      }).map((i) => i.code),
    ).toContain("facet-count");
  });
});

describe("describeReleaseChanges", () => {
  it("lists added, renamed, retired and retagged", () => {
    const base = bundledDoc();
    const from = compileArtworkVocabulary(base);
    const entries = base.entries
      .filter((e) => e.word !== "forest" && e.word !== "woodland")
      .map((e) => ({ ...e }));
    entries.push({ word: "scarred", facets: ["feature"], synonyms: [] });
    entries.push({ word: "wood", facets: ["setting"], synonyms: ["woodland"] });
    const to = compileArtworkVocabulary({
      ...base,
      entries,
      retired: ["forest"],
      assetTags: [
        {
          id: "npc-guard-01",
          version: 1,
          primaryCues: ["guard"],
          settingCues: [],
          moodCues: [],
          timeCues: [],
          excludes: [],
        },
      ],
    });
    const changes = describeReleaseChanges(from, to);
    expect(changes.added).toEqual(["scarred"]);
    expect(changes.retired).toEqual(["forest"]);
    expect(changes.renamed).toEqual([{ from: "woodland", to: "wood" }]);
    expect(changes.retagged).toEqual(["npc-guard-01"]);
    expect(changes.addedAssets).toEqual([]);
    expect(changes.removedAssets).toEqual([]);
  });

  it("reports added and removed release assets", () => {
    const base = bundledDoc();
    const asset = {
      id: "npc-fantasy-bard-99",
      version: 1,
      type: "npc" as const,
      genres: ["fantasy" as const],
      primaryCues: ["bard"],
      settingCues: [],
      moodCues: [],
      timeCues: [],
      demographicCues: ["female"],
      excludes: [],
      alt: "Bard portrait",
      variants: {
        preview: {
          url: "https://assets.codexcryptica.com/adventure-artwork/p.webp",
          mime: "image/webp" as const,
          width: 240,
          height: 320,
          bytes: 1000,
          sha256: "a".repeat(64),
        },
        display: {
          url: "https://assets.codexcryptica.com/adventure-artwork/d.webp",
          mime: "image/webp" as const,
          width: 768,
          height: 1024,
          bytes: 2000,
          sha256: "b".repeat(64),
        },
      },
      origin: "team-generated-ai" as const,
      provenance: {
        tool: "OpenAI image generation",
        model: "gpt-image-2",
        generatedAt: "2026-12-13",
        prompt: "Bard",
        creator: "Codex Cryptica Team",
        distributionBasis: "First-party team-generated artwork",
        referencePermissions: "None required",
        attribution: "Codex Cryptica Team (AI-assisted)",
      },
      review: {
        status: "approved" as const,
        reviewer: "Codex Cryptica Team",
        date: "2026-12-13",
        notes: "Reviewed",
      },
    };
    const bundled = compileArtworkVocabulary(base);
    const withAsset = compileArtworkVocabulary({ ...base, assets: [asset] });
    expect(describeReleaseChanges(bundled, withAsset)).toMatchObject({
      addedAssets: ["npc-fantasy-bard-99"],
      removedAssets: [],
    });
    expect(describeReleaseChanges(withAsset, bundled)).toMatchObject({
      addedAssets: [],
      removedAssets: ["npc-fantasy-bard-99"],
    });
  });

  it("calls asset draft add and remove endpoints with reviewer and revision", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      return new Response(
        JSON.stringify({ assetId: "npc-fantasy-bard-99", draftRevision: 2 }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    const service = new ArtworkVocabularyService(
      fetchMock as unknown as typeof fetch,
      "https://w.test",
    );
    await service.removeAsset("tok", "npc-fantasy-bard-99", {
      reviewer: "Mira",
      expectedRevision: 1,
    });
    expect(calls[0]!.url).toBe(
      "https://w.test/api/admin/artwork/vocabulary/assets/npc-fantasy-bard-99",
    );
    expect(calls[0]!.init.method).toBe("DELETE");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      reviewer: "Mira",
      expectedRevision: 1,
    });
  });
});
