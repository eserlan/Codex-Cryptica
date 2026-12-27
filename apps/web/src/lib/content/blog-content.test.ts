import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadBlogArticle,
  loadBlogIndex,
  loadLocalBlogArticles,
} from "./blog-content";

describe("blog content loader", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("loads local blog articles when no remote base is configured", async () => {
    const articles = loadLocalBlogArticles();
    expect(articles.length).toBeGreaterThan(0);

    const index = await loadBlogIndex();
    expect(index.length).toBeGreaterThan(0);
    expect(index[0]).toHaveProperty("slug");
  });

  it("loads introducing-the-canvas article with complete metadata", async () => {
    const article = await loadBlogArticle("introducing-the-canvas");
    expect(article).not.toBeNull();
    expect(article?.slug).toBe("introducing-the-canvas");
    expect(article?.title).toContain("Introducing the Canvas");
    expect(article?.description).toBeTruthy();
    expect(article?.keywords.length).toBeGreaterThan(0);
    expect(article?.image).toContain("canvas-announcement.png");
    expect(article?.content).toContain("Spatial Canvas");
    expect(article?.content).toContain("Building an Investigation Board");
  });

  it("loads remote blog index and articles when a base URL is configured", async () => {
    vi.stubEnv("VITE_BLOG_CONTENT_BASE_URL", "https://example.com/blog");

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/index.json")) {
        return new Response(
          JSON.stringify([
            {
              id: "remote-1",
              slug: "remote-post",
              title: "Remote Post",
              description: "Remote description",
              publishedAt: "2026-04-05T00:00:00.000Z",
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (url.endsWith("/remote-post.md")) {
        return new Response(
          `---
id: remote-1
slug: remote-post
title: Remote Post
description: Remote description
keywords: ["One", "Two"]
publishedAt: 2026-04-05T00:00:00Z
---
# Remote Content`,
          { status: 200, headers: { "content-type": "text/plain" } },
        );
      }

      return new Response("", { status: 404 });
    });

    vi.stubGlobal("fetch", fetchMock);

    await expect(loadBlogIndex()).resolves.toEqual([
      {
        id: "remote-1",
        slug: "remote-post",
        title: "Remote Post",
        description: "Remote description",
        publishedAt: "2026-04-05T00:00:00.000Z",
      },
    ]);

    await expect(loadBlogArticle("remote-post")).resolves.toMatchObject({
      slug: "remote-post",
      title: "Remote Post",
      content: "# Remote Content",
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://example.com/blog/index.json",
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  describe("when a download fails", () => {
    const post = `---
id: remote-1
slug: remote-post
title: Remote Post
description: Remote description
keywords: ["One"]
publishedAt: 2026-04-05T00:00:00Z
---
# Remote Content`;

    /** Loads the post while `fetch` gives these answers, one per attempt. */
    async function load(...answers: (number | Error)[]) {
      vi.useFakeTimers();
      vi.stubEnv("VITE_BLOG_CONTENT_BASE_URL", "https://example.com/blog");
      const fetchMock = vi.fn(async () => {
        const answer = answers.shift() ?? 500;
        if (answer instanceof Error) throw answer;
        return new Response(answer === 200 ? post : "", { status: answer });
      });
      vi.stubGlobal("fetch", fetchMock);
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const loading = loadBlogArticle("remote-post");
      await vi.runAllTimersAsync();
      return { article: await loading, fetchMock, warn };
    }

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it("tries again after a network or server error", async () => {
      const { article, fetchMock, warn } = await load(
        new TypeError("fetch failed"),
        503,
        200,
      );
      expect(article?.title).toBe("Remote Post");
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(warn).not.toHaveBeenCalled();
    });

    it("gives up after three attempts and says why", async () => {
      const { article, fetchMock, warn } = await load(500, 500, 503, 200);
      expect(article).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(warn).toHaveBeenCalledWith(
        expect.stringMatching(/remote-post\.md: HTTP 503/),
      );
    });

    it("does not retry a post that does not exist", async () => {
      const { article, fetchMock } = await load(404, 200);
      expect(article).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });
});
