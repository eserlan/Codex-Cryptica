import { describe, expect, it, vi } from "vitest";
import {
  MyStuffService,
  ANSWER_FEEDBACK_PREFIX,
  LOCAL_SHARES_KEY,
  MANAGEMENT_TOKENS_KEY,
} from "./my-stuff-service";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
import type { AnswerConfig } from "#lib/content/answers/schema.js";

class MockStorage implements StorageLike {
  private map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  get length(): number {
    return this.map.size;
  }
  key(index: number): string | null {
    const keys = Array.from(this.map.keys());
    return keys[index] ?? null;
  }
}

const mockAnswer: AnswerConfig = {
  slug: "how-do-you-run-a-mystery-without-railroading",
  kind: "how-to",
  category: "session-prep",
  question: "How do you run a mystery without railroading?",
  shortAnswer: "Use the three-clue rule.",
  publishedAt: "2026-09-08",
  seo: {
    title: "How to Run a Mystery Without Railroading",
    description:
      "Structure RPG investigations with multiple clues per deduction.",
  },
  sections: [
    {
      kind: "list",
      heading: "The Three Clue Rule",
      items: [{ term: "Redundancy", text: "Always provide multiple leads." }],
    },
  ],
  codexConnection: {
    heading: "Visualise clues",
    paragraphs: ["Map clues on the graph."],
    linkText: "Try the campaign manager",
    href: "/solutions/campaign-manager",
  },
  relatedAnswers: [],
  relatedTopics: [],
  relatedTools: [],
  relatedForPages: [],
  labels: [],
};

describe("MyStuffService", () => {
  it("discovers liked answers from localStorage and sorts them", () => {
    const storage = new MockStorage();
    storage.setItem(
      `${ANSWER_FEEDBACK_PREFIX}how-do-you-run-a-mystery-without-railroading`,
      JSON.stringify({ value: "yes" }),
    );
    storage.setItem(
      `${ANSWER_FEEDBACK_PREFIX}unliked-slug`,
      JSON.stringify({ value: "no", reason: "Too long" }),
    );
    storage.setItem("unrelated_key", "value");

    const service = new MyStuffService({
      storage,
      getAnswerFn: (slug) =>
        slug === mockAnswer.slug ? mockAnswer : undefined,
    });

    const liked = service.getLikedAnswers();
    expect(liked).toHaveLength(1);
    expect(liked[0].slug).toBe("how-do-you-run-a-mystery-without-railroading");
    expect(liked[0].question).toBe(
      "How do you run a mystery without railroading?",
    );
    expect(liked[0].categoryLabel).toBe("Session Prep");
    expect(liked[0].href).toBe(
      "/answers/how-do-you-run-a-mystery-without-railroading",
    );
  });

  it("gracefully ignores unparseable storage values or missing answers", () => {
    const storage = new MockStorage();
    storage.setItem(`${ANSWER_FEEDBACK_PREFIX}corrupted`, "not valid json");
    storage.setItem(
      `${ANSWER_FEEDBACK_PREFIX}missing-answer`,
      JSON.stringify({ value: "yes" }),
    );

    const service = new MyStuffService({
      storage,
      getAnswerFn: () => undefined,
    });

    const liked = service.getLikedAnswers();
    expect(liked).toEqual([]);
  });

  it("removes a liked answer from storage", () => {
    const storage = new MockStorage();
    const key = `${ANSWER_FEEDBACK_PREFIX}how-do-you-run-a-mystery-without-railroading`;
    storage.setItem(key, JSON.stringify({ value: "yes" }));

    const service = new MyStuffService({ storage });
    service.removeLikedAnswer("how-do-you-run-a-mystery-without-railroading");

    expect(storage.getItem(key)).toBeNull();
  });

  it("records and retrieves shared generator results", () => {
    const storage = new MockStorage();
    const service = new MyStuffService({ storage });

    service.recordSharedGenerator({
      shareId: "share-123",
      title: "Cursed Crypt of Moria",
      generatorId: "dungeon-generator",
      generatorTitle: "Dungeon Generator",
      createdAt: "2026-09-14T00:00:00.000Z",
      url: "https://codexcryptica.com/share/share-123",
      managementToken: "tok-abc",
    });

    const shares = service.getSharedGenerators();
    expect(shares).toHaveLength(1);
    expect(shares[0].shareId).toBe("share-123");
    expect(shares[0].title).toBe("Cursed Crypt of Moria");
    expect(shares[0].managementToken).toBe("tok-abc");
  });

  it("includes shares discovered via management tokens from #2916", () => {
    const storage = new MockStorage();
    storage.setItem(
      MANAGEMENT_TOKENS_KEY,
      JSON.stringify({ "legacy-share-999": "secret-token-xyz" }),
    );

    const service = new MyStuffService({ storage });
    const shares = service.getSharedGenerators();

    expect(shares).toHaveLength(1);
    expect(shares[0].shareId).toBe("legacy-share-999");
    expect(shares[0].managementToken).toBe("secret-token-xyz");
    expect(shares[0].hasDescriptiveMetadata).toBe(false);

    service.recordSharedGenerator(shares[0]);
    expect(service.getSharedGenerators()[0].hasDescriptiveMetadata).toBe(false);
  });

  it("does not treat incomplete local share metadata as descriptive", () => {
    const storage = new MockStorage();
    storage.setItem(
      LOCAL_SHARES_KEY,
      JSON.stringify([{ shareId: "incomplete-share", managementToken: "tok" }]),
    );

    const service = new MyStuffService({ storage });

    expect(service.getSharedGenerators()[0]).toMatchObject({
      title: "Shared Generator Snapshot",
      generatorId: "generator",
      hasDescriptiveMetadata: false,
    });
  });

  it("revokes shared generator remotely and cleans up locally", async () => {
    const storage = new MockStorage();
    storage.setItem(
      LOCAL_SHARES_KEY,
      JSON.stringify([
        {
          shareId: "share-to-revoke",
          title: "Abandoned Mine",
          generatorId: "dungeon",
          createdAt: "2026-09-14T00:00:00.000Z",
          url: "https://codexcryptica.com/share/share-to-revoke",
          managementToken: "token-revoke-123",
        },
      ]),
    );
    storage.setItem(
      MANAGEMENT_TOKENS_KEY,
      JSON.stringify({ "share-to-revoke": "token-revoke-123" }),
    );

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true }),
    });

    const service = new MyStuffService({
      storage,
      fetch: fetchMock as any,
      baseUrl: "https://mock-proxy.workers.dev",
    });

    const success = await service.revokeSharedGenerator("share-to-revoke");
    expect(success).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://mock-proxy.workers.dev/api/generator-shares/share-to-revoke",
      expect.objectContaining({
        method: "DELETE",
        headers: { Authorization: "Bearer token-revoke-123" },
      }),
    );

    expect(service.getSharedGenerators()).toHaveLength(0);
    const tokens = JSON.parse(storage.getItem(MANAGEMENT_TOKENS_KEY) || "{}");
    expect(tokens["share-to-revoke"]).toBeUndefined();
  });

  it("keeps a share and token when remote revocation is rejected", async () => {
    const storage = new MockStorage();
    storage.setItem(
      LOCAL_SHARES_KEY,
      JSON.stringify([
        {
          shareId: "share-fail",
          title: "Failed Share",
          generatorId: "dungeon",
          createdAt: "2026-09-14T00:00:00.000Z",
          url: "https://codexcryptica.com/share/share-fail",
          managementToken: "tok",
        },
      ]),
    );

    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 401 });

    const service = new MyStuffService({
      storage,
      fetch: fetchMock as any,
    });

    const success = await service.revokeSharedGenerator("share-fail");
    expect(success).toBe(false);
    expect(service.getSharedGenerators()).toHaveLength(1);
  });

  it("keeps a share when remote revocation cannot reach the service", async () => {
    const storage = new MockStorage();
    storage.setItem(
      LOCAL_SHARES_KEY,
      JSON.stringify([
        {
          shareId: "share-offline",
          title: "Offline Share",
          generatorId: "dungeon",
          createdAt: "2026-09-14T00:00:00.000Z",
          managementToken: "tok-offline",
        },
      ]),
    );
    const fetchMock = vi.fn().mockRejectedValue(new Error("Network offline"));
    const service = new MyStuffService({ storage, fetch: fetchMock as any });

    await expect(service.revokeSharedGenerator("share-offline")).resolves.toBe(
      false,
    );
    expect(service.getSharedGenerators()).toHaveLength(1);
  });

  it("keeps an unmanaged share instead of claiming it was revoked", async () => {
    const storage = new MockStorage();
    storage.setItem(
      LOCAL_SHARES_KEY,
      JSON.stringify([
        {
          shareId: "share-without-token",
          title: "Unmanaged Share",
          generatorId: "dungeon",
          createdAt: "2026-09-14T00:00:00.000Z",
        },
      ]),
    );
    const fetchMock = vi.fn();
    const service = new MyStuffService({ storage, fetch: fetchMock as any });

    await expect(
      service.revokeSharedGenerator("share-without-token"),
    ).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(service.getSharedGenerators()).toHaveLength(1);
  });

  it("ignores malformed stored fields instead of crashing sorting", () => {
    const storage = new MockStorage();
    storage.setItem(
      LOCAL_SHARES_KEY,
      JSON.stringify([
        {
          shareId: "malformed-share",
          title: { unexpected: true },
          generatorId: 42,
          createdAt: { unexpected: true },
          url: "javascript:alert(1)",
          excerpt: ["not text"],
        },
      ]),
    );
    const service = new MyStuffService({ storage });

    expect(() => service.getSharedGenerators()).not.toThrow();
    expect(service.getSharedGenerators()[0]).toMatchObject({
      shareId: "malformed-share",
      title: "Shared Generator Snapshot",
      generatorId: "generator",
      url: expect.stringContaining("/share/malformed-share"),
    });
  });

  it("toggles share visibility remotely and updates local share metadata without losing concurrent records", async () => {
    const storage = new MockStorage();
    storage.setItem(
      LOCAL_SHARES_KEY,
      JSON.stringify([
        {
          shareId: "share-1",
          title: "Alder Forge",
          generatorId: "tavern",
          createdAt: "2026-12-16T10:00:00.000Z",
          url: "https://codexcryptica.com/share/share-1",
          isPublic: false,
          moderationStatus: "none",
        },
      ]),
    );
    storage.setItem(
      MANAGEMENT_TOKENS_KEY,
      JSON.stringify({ "share-1": "tok-1" }),
    );

    const fetchMock = vi
      .fn()
      .mockImplementationOnce(async () => {
        // Simulate another share being saved while PATCH is in flight
        const existing = JSON.parse(storage.getItem(LOCAL_SHARES_KEY) || "[]");
        existing.push({
          shareId: "share-concurrent",
          title: "Concurrent Share",
          generatorId: "npc",
          createdAt: "2026-12-16T11:00:00.000Z",
          url: "https://codexcryptica.com/share/share-concurrent",
        });
        storage.setItem(LOCAL_SHARES_KEY, JSON.stringify(existing));
        return new Response(
          JSON.stringify({
            shareId: "share-1",
            isPublic: true,
            moderationStatus: "approved",
          }),
          { status: 200 },
        );
      })
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { message: "Share not found" } }),
          { status: 404 },
        ),
      );

    const service = new MyStuffService({
      storage,
      fetch: fetchMock as any,
      baseUrl: "https://mock-proxy.workers.dev",
    });

    const updated = await service.toggleShareVisibility("share-1", true);
    expect(updated).toEqual({
      ok: true,
      isPublic: true,
      moderationStatus: "approved",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://mock-proxy.workers.dev/api/generator-shares/share-1",
      expect.objectContaining({
        method: "PATCH",
        headers: expect.objectContaining({
          Authorization: "Bearer tok-1",
        }),
        body: JSON.stringify({ isPublic: true }),
      }),
    );

    const shares = service.getSharedGenerators();
    expect(shares.map((s) => s.shareId)).toEqual([
      "share-concurrent",
      "share-1",
    ]);
    expect(shares.find((s) => s.shareId === "share-1")).toMatchObject({
      isPublic: true,
      moderationStatus: "approved",
    });

    const failed = await service.toggleShareVisibility("share-1", false);
    expect(failed).toEqual({
      ok: false,
      error: "Share not found",
    });
    expect(
      service.getSharedGenerators().find((s) => s.shareId === "share-1")
        ?.isPublic,
    ).toBe(true);
  });

  it("syncs descriptive metadata and live visibility for token-only or unhydrated shares with preview=1", async () => {
    const storage = new MockStorage();
    storage.setItem(
      MANAGEMENT_TOKENS_KEY,
      JSON.stringify({
        "token-only-1": "tok-legacy",
        "missing-share-2": "tok-missing",
      }),
    );

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("token-only-1")) {
        return new Response(
          JSON.stringify({
            shareId: "token-only-1",
            generatorId: "bbeg-generator",
            title: "Lord Malakor",
            content: "# Body",
            createdAt: "2026-12-10T10:00:00.000Z",
            isPublic: true,
            moderationStatus: "approved",
            metadata: {
              generatorPath: "/generators/bbeg-generator",
              description: "A scheming necromancer.",
            },
          }),
          { status: 200 },
        );
      }
      return new Response("Not found", { status: 404 });
    });

    const service = new MyStuffService({
      storage,
      fetch: fetchMock as any,
      baseUrl: "https://mock-proxy.workers.dev",
    });

    const changed = await service.syncSharedMetadata();
    expect(changed).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://mock-proxy.workers.dev/api/generator-shares/token-only-1?preview=1",
    );

    const shares = service.getSharedGenerators();
    expect(shares.find((s) => s.shareId === "token-only-1")).toMatchObject({
      title: "Lord Malakor",
      generatorId: "bbeg-generator",
      excerpt: "A scheming necromancer.",
      isPublic: true,
      moderationStatus: "approved",
      hasDescriptiveMetadata: true,
    });
  });

  it("refreshes moderation state for already-hydrated shares without rewriting unchanged records", async () => {
    const storage = new MockStorage();
    const initialRecord = {
      shareId: "hydrated-1",
      title: "Misty Keep",
      generatorId: "dungeon",
      generatorTitle: "Dungeon Generator",
      hasDescriptiveMetadata: true,
      createdAt: "2026-12-16T10:00:00.000Z",
      url: "https://codexcryptica.com/share/hydrated-1",
      excerpt: "A fog-wrapped fortress.",
      isPublic: true,
      moderationStatus: "approved",
    };
    storage.setItem(LOCAL_SHARES_KEY, JSON.stringify([initialRecord]));

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            shareId: "hydrated-1",
            generatorId: "dungeon",
            title: "Misty Keep",
            content: "# Misty Keep",
            createdAt: "2026-12-16T10:00:00.000Z",
            isPublic: true,
            moderationStatus: "approved",
            metadata: {
              generatorPath: "/generators/dungeon",
              description: "A fog-wrapped fortress.",
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            shareId: "hydrated-1",
            generatorId: "dungeon",
            title: "Misty Keep",
            content: "# Misty Keep",
            createdAt: "2026-12-16T10:00:00.000Z",
            isPublic: true,
            moderationStatus: "hidden",
            metadata: {
              generatorPath: "/generators/dungeon",
              description: "A fog-wrapped fortress.",
            },
          }),
          { status: 200 },
        ),
      );

    const setItemSpy = vi.spyOn(storage, "setItem");
    const service = new MyStuffService({
      storage,
      fetch: fetchMock as any,
      baseUrl: "https://mock-proxy.workers.dev",
    });

    // First sync: remote matches local -> returns false without unnecessary write
    await expect(service.syncSharedMetadata()).resolves.toBe(false);
    expect(setItemSpy).not.toHaveBeenCalled();

    // Second sync: moderator hid the share -> updates local moderationStatus
    await expect(service.syncSharedMetadata()).resolves.toBe(true);
    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(service.getSharedGenerators()[0]).toMatchObject({
      shareId: "hydrated-1",
      isPublic: true,
      moderationStatus: "hidden",
    });
  });

  it("does not overwrite a concurrent toggleShareVisibility commit when an older preview resolves later", async () => {
    const storage = new MockStorage();
    storage.setItem(
      LOCAL_SHARES_KEY,
      JSON.stringify([
        {
          shareId: "race-share-1",
          title: "Placeholder",
          generatorId: "npc",
          hasDescriptiveMetadata: false,
          createdAt: "2026-12-16T10:00:00.000Z",
          url: "https://codexcryptica.com/share/race-share-1",
          managementToken: "tok-race-1",
          isPublic: false,
          moderationStatus: "none",
        },
      ]),
    );

    let releasePreview!: (response: Response) => void;
    let patchCount = 0;
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        patchCount += 1;
        const body = JSON.parse(String(init.body ?? "{}")) as {
          isPublic: boolean;
        };
        return Promise.resolve(
          new Response(
            JSON.stringify({
              shareId: "race-share-1",
              isPublic: body.isPublic,
              moderationStatus: body.isPublic ? "approved" : "none",
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes("?preview=1")) {
        return new Promise<Response>((resolve) => {
          releasePreview = resolve;
        });
      }
      return Promise.resolve(new Response("Not found", { status: 404 }));
    });

    const service = new MyStuffService({
      storage,
      fetch: fetchMock as any,
      baseUrl: "https://mock-proxy.workers.dev",
    });

    const syncPromise = service.syncSharedMetadata();
    await expect(
      service.toggleShareVisibility("race-share-1", true),
    ).resolves.toMatchObject({
      ok: true,
      isPublic: true,
      moderationStatus: "approved",
    });

    // Even a rapid round-trip toggle (false -> true -> false) before preview resolves stays protected.
    await expect(
      service.toggleShareVisibility("race-share-1", false),
    ).resolves.toMatchObject({
      ok: true,
      isPublic: false,
      moderationStatus: "none",
    });
    expect(patchCount).toBe(2);

    releasePreview(
      new Response(
        JSON.stringify({
          shareId: "race-share-1",
          generatorId: "npc",
          title: "Kaelen the Ash-Sworn",
          content: "# Kaelen",
          createdAt: "2026-12-16T10:00:00.000Z",
          isPublic: true,
          moderationStatus: "approved",
          metadata: {
            generatorPath: "/generators/npc",
            description: "An oathbound ranger.",
          },
        }),
        { status: 200 },
      ),
    );

    await expect(syncPromise).resolves.toBe(true);
    expect(service.getSharedGenerators()[0]).toMatchObject({
      shareId: "race-share-1",
      title: "Kaelen the Ash-Sworn",
      excerpt: "An oathbound ranger.",
      hasDescriptiveMetadata: true,
      isPublic: false,
      moderationStatus: "none",
    });
  });

  it("leaves visibility undefined for legacy R2-only previews that omit gallery metadata", async () => {
    const storage = new MockStorage();
    storage.setItem(
      MANAGEMENT_TOKENS_KEY,
      JSON.stringify({ "r2-legacy-1": "tok-r2" }),
    );

    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            shareId: "r2-legacy-1",
            generatorId: "npc",
            title: "Legacy Guide",
            content: "# Legacy Guide",
            createdAt: "2026-10-01T00:00:00.000Z",
            metadata: {
              generatorPath: "/generators/npc",
              description: "Stored only in R2.",
            },
          }),
          { status: 200 },
        ),
    );

    const service = new MyStuffService({
      storage,
      fetch: fetchMock as any,
      baseUrl: "https://mock-proxy.workers.dev",
    });

    await expect(service.syncSharedMetadata()).resolves.toBe(true);
    const synced = service.getSharedGenerators()[0];
    expect(synced).toMatchObject({
      shareId: "r2-legacy-1",
      title: "Legacy Guide",
      excerpt: "Stored only in R2.",
      hasDescriptiveMetadata: true,
    });
    expect(synced.isPublic).toBeUndefined();
    expect(synced.moderationStatus).toBeUndefined();
  });
});
