import { loadBlogIndex } from "#lib/content/blog-content.js";
import { getAnswerCategory } from "#lib/content/answers/categories.js";
import {
  getAllAnswerSummaries,
  answerPath,
} from "#lib/content/answers/metadata-registry.js";
import { buildAbsoluteUrl } from "./site";
import { renderAtomFeed, type FeedEntry, type FeedMeta } from "./feed";

const DEFAULT_BLOG_AUTHOR = "Codex Cryptica";

export const answerFeedEntries = (): FeedEntry[] =>
  getAllAnswerSummaries().map((answer) => {
    const category = getAnswerCategory(answer.category)?.title;
    return {
      title: answer.question,
      url: buildAbsoluteUrl(answerPath(answer)),
      publishedAt: answer.publishedAt,
      summary: answer.seo.description,
      contentType: "answer",
      categories: [...(category ? [category] : []), ...answer.labels],
    };
  });

export const blogFeedEntries = async (): Promise<FeedEntry[]> =>
  (await loadBlogIndex()).map((article) => ({
    title: article.title,
    url: buildAbsoluteUrl(`/blog/${article.slug}`),
    publishedAt: article.publishedAt,
    ...(article.updatedAt ? { updatedAt: article.updatedAt } : {}),
    summary: article.description,
    contentType: "blog",
    categories: article.topic ? [article.topic] : [],
    author: article.author ?? DEFAULT_BLOG_AUTHOR,
  }));

const feed = (
  path: string,
  sitePath: string,
  title: string,
  subtitle: string,
  entries: FeedEntry[],
): string => {
  const meta: FeedMeta = {
    title,
    subtitle,
    author: DEFAULT_BLOG_AUTHOR,
    selfUrl: buildAbsoluteUrl(path),
    siteUrl: buildAbsoluteUrl(sitePath),
  };
  return renderAtomFeed(meta, entries);
};

export const renderCombinedFeed = async () =>
  feed(
    "/feed.xml",
    "/",
    "Codex Cryptica: Answers and blog",
    "New RPG and worldbuilding answers and articles from Codex Cryptica.",
    [...answerFeedEntries(), ...(await blogFeedEntries())],
  );

export const renderAnswersFeed = () =>
  feed(
    "/answers/feed.xml",
    "/answers",
    "Codex Cryptica: RPG and worldbuilding answers",
    "Short, practical answers to questions that come up while running and building tabletop campaigns.",
    answerFeedEntries(),
  );

export const renderBlogFeed = async () =>
  feed(
    "/blog/feed.xml",
    "/blog",
    "Codex Cryptica: Blog",
    "Articles, guides and news from Codex Cryptica.",
    await blogFeedEntries(),
  );
