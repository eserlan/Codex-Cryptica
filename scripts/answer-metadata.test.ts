import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  AnswerConfigSchema,
  type AnswerConfig,
} from "../apps/web/src/lib/content/answers/schema";
import { writeAnswerMetadata } from "./answer-metadata";
import { syncAnswerMetadata } from "./sync-answers";

function answer(overrides: Partial<AnswerConfig> = {}): AnswerConfig {
  return AnswerConfigSchema.parse({
    slug: "first-answer",
    question: "Where do I start?",
    kind: "how-to",
    shortAnswer: "Start with one scene.",
    category: "getting-started",
    publishedAt: "2026-10-01",
    sections: [{ kind: "prose", paragraphs: ["Full article body."] }],
    seo: { title: "First answer", description: "A first scene." },
    ...overrides,
  });
}

describe("answer metadata generation", () => {
  let directory: string;
  let metadataPath: string;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "answer-metadata-"));
    metadataPath = path.join(directory, "metadata.ts");
  });

  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it("writes only per-slug metadata modules with authored relatedAnswers", async () => {
    const answers = {
      "zeta-answer": answer({
        slug: "zeta-answer",
        relatedAnswers: ["alpha-answer"],
      }),
      "alpha-answer": answer({
        slug: "alpha-answer",
        category: "worldbuilding",
      }),
    };

    expect(await writeAnswerMetadata(answers, metadataPath)).toEqual({
      changed: true,
      count: 2,
    });
    expect(fs.existsSync(metadataPath)).toBe(false);
    expect(fs.existsSync(path.join(directory, "metadata/categories"))).toBe(
      false,
    );

    const alphaMeta = (
      await import(path.join(directory, "metadata/alpha-answer.ts"))
    ).default;
    const zetaMeta = (
      await import(path.join(directory, "metadata/zeta-answer.ts"))
    ).default;

    expect(alphaMeta.summary.category).toBe("worldbuilding");
    expect(alphaMeta.relatedAnswers).toEqual([]);
    expect(zetaMeta.relatedAnswers).toEqual(["alpha-answer"]);
    expect(zetaMeta.summary).not.toHaveProperty("relatedAnswers");
    expect(zetaMeta.summary).not.toHaveProperty("sections");
  });

  it("keeps optional discovery and canonical data without full article SEO", async () => {
    const entry = answer({
      relatedAnswers: ["other-answer"],
      discovery: {
        parentCluster: "getting-started",
        primaryIntent: "prepare a first scene",
        uniqueValue: "One practical scene.",
        userJob: "create",
      },
      seo: {
        title: "Full article title",
        description: "A first scene.",
        canonical: "/answers/custom-scene",
        image: "https://assets.codexcryptica.com/example.jpg",
      },
    });
    await writeAnswerMetadata({ [entry.slug]: entry }, metadataPath);
    const {
      default: { summary, relatedAnswers },
    } = await import(path.join(directory, "metadata/first-answer.ts"));

    expect(summary.discovery).toEqual(entry.discovery);
    expect(summary.labels).toEqual([]);
    expect(summary.seo).toEqual({
      description: entry.seo.description,
      canonical: entry.seo.canonical,
    });
    expect(relatedAnswers).toEqual(["other-answer"]);
    expect(summary).not.toHaveProperty("sections");
    expect(summary).not.toHaveProperty("relatedAnswers");
    expect(summary.seo).not.toHaveProperty("title");
    expect(summary.seo).not.toHaveProperty("image");
  });

  it("omits absent optional fields and does not rewrite formatted output", async () => {
    const entry = answer();
    const entries = { [entry.slug]: entry };
    await writeAnswerMetadata(entries, metadataPath);
    const summaryPath = path.join(directory, "metadata/first-answer.ts");
    const {
      default: { summary, relatedAnswers },
    } = await import(summaryPath);
    const originalMtime = fs.statSync(summaryPath).mtimeMs;

    expect(summary).not.toHaveProperty("discovery");
    expect(summary.seo).not.toHaveProperty("canonical");
    expect(relatedAnswers).toEqual([]);
    expect(await writeAnswerMetadata(entries, metadataPath)).toEqual({
      changed: false,
      count: 1,
    });
    expect(fs.statSync(summaryPath).mtimeMs).toBe(originalMtime);

    fs.writeFileSync(summaryPath, "// stale summary\n");
    expect(await writeAnswerMetadata(entries, metadataPath)).toEqual({
      changed: true,
      count: 1,
    });
    expect(fs.readFileSync(summaryPath, "utf8")).toContain(entry.question);
  });

  it("supports an empty library", async () => {
    expect(await writeAnswerMetadata({}, metadataPath)).toEqual({
      changed: false,
      count: 0,
    });
    expect(fs.existsSync(metadataPath)).toBe(false);
  });

  it("removes stale metadata and legacy categories while preserving unowned files", async () => {
    const first = answer();
    const second = answer({ slug: "second-answer", category: "worldbuilding" });
    await writeAnswerMetadata(
      { [first.slug]: first, [second.slug]: second },
      metadataPath,
    );
    const notesPath = path.join(directory, "metadata/notes.ts");
    const testPath = path.join(directory, "metadata/catalogue.test.ts");
    const legacyCategoryDir = path.join(directory, "metadata/categories");
    const legacyCategoryPath = path.join(legacyCategoryDir, "worldbuilding.ts");
    fs.mkdirSync(legacyCategoryDir, { recursive: true });
    fs.writeFileSync(notesPath, "// Handwritten notes\n");
    fs.writeFileSync(
      testPath,
      "// Shared listing and discovery metadata test\n",
    );
    fs.writeFileSync(
      legacyCategoryPath,
      "// Auto-generated by scripts/sync-answers.ts. Do not edit directly.\n",
    );

    expect(
      await writeAnswerMetadata({ [first.slug]: first }, metadataPath),
    ).toEqual({
      changed: true,
      count: 1,
    });
    expect(
      fs.existsSync(path.join(directory, "metadata/second-answer.ts")),
    ).toBe(false);
    expect(fs.existsSync(legacyCategoryPath)).toBe(false);
    expect(fs.existsSync(legacyCategoryDir)).toBe(false);
    expect(fs.readFileSync(notesPath, "utf8")).toBe("// Handwritten notes\n");
    expect(fs.existsSync(testPath)).toBe(true);

    await writeAnswerMetadata({}, metadataPath);
    expect(
      fs.existsSync(path.join(directory, "metadata/first-answer.ts")),
    ).toBe(false);
    expect(await writeAnswerMetadata({}, metadataPath)).toEqual({
      changed: false,
      count: 0,
    });
  });

  it("keeps syncAnswerMetadata's custom index and authored relatedAnswers", async () => {
    metadataPath = path.join(directory, "listing.ts");
    const input = {
      ...answer(),
      discovery: { parentCluster: "getting-started" },
      relatedAnswers: [],
    };
    const symmetrizedEntry = AnswerConfigSchema.parse({
      ...input,
      relatedAnswers: ["second-answer"],
    });
    const indexPath = path.join(directory, "index.ts");
    fs.writeFileSync(
      indexPath,
      `export const answers = ${JSON.stringify({ [symmetrizedEntry.slug]: symmetrizedEntry })};`,
    );
    fs.writeFileSync(
      path.join(directory, "first-answer.ts"),
      `export const firstAnswer = ${JSON.stringify(input).replace('"slug":', "slug:")};`,
    );
    fs.writeFileSync(
      path.join(directory, "utility.ts"),
      "export const value = 1;",
    );
    expect(await syncAnswerMetadata(indexPath, metadataPath)).toEqual({
      changed: true,
      count: 1,
    });
    const {
      default: { summary, discovery, relatedAnswers },
    } = await import(path.join(directory, "listing/first-answer.ts"));
    expect(discovery).toEqual(input.discovery);
    expect(discovery).not.toHaveProperty("userJob");
    expect(summary.discovery).toEqual(symmetrizedEntry.discovery);
    expect(relatedAnswers).toEqual([]);
    expect(await syncAnswerMetadata(indexPath, metadataPath)).toEqual({
      changed: false,
      count: 1,
    });
  });

  it("preserves the previous registry if a summary cannot be written", async () => {
    fs.writeFileSync(metadataPath, "// previous registry\n");
    fs.writeFileSync(path.join(directory, "metadata"), "blocked");
    await expect(
      writeAnswerMetadata({ first: answer() }, metadataPath),
    ).rejects.toThrow();
    expect(fs.readFileSync(metadataPath, "utf8")).toBe(
      "// previous registry\n",
    );
  });
});
